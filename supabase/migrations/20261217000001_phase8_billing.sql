-- LoopQR Phase 8: subscription billing with Stripe, plan limits, SMS credits.
-- Additive. Members read own business; writes via Edge Functions with service role.

begin;

-- ---------------------------------------------------------------------------
-- Plans
-- ---------------------------------------------------------------------------

create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key in ('starter', 'growth', 'pro')),
  name text not null,
  price_monthly_cents integer not null default 0 check (price_monthly_cents >= 0),
  price_yearly_cents integer not null default 0 check (price_yearly_cents >= 0),
  stripe_price_monthly_id text,
  stripe_price_yearly_id text,
  limits jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.plans (key, name, price_monthly_cents, price_yearly_cents, limits)
values
  ('starter', 'Starter', 0, 0, jsonb_build_object(
    'locations', 1, 'sms_credits_monthly', 100, 'customers_max', 500,
    'features', jsonb_build_array('review_routing'))),
  ('growth', 'Growth', 2900, 29000, jsonb_build_object(
    'locations', 5, 'sms_credits_monthly', 1000, 'customers_max', null,
    'features', jsonb_build_array('ai_assistant', 'referrals', 'pos', 'review_routing', 'csv_export'))),
  ('pro', 'Pro', 7900, 79000, jsonb_build_object(
    'locations', null, 'sms_credits_monthly', 5000, 'customers_max', null,
    'features', jsonb_build_array('ai_assistant', 'referrals', 'pos', 'review_routing', 'csv_export')))
on conflict (key) do update set
  name = excluded.name,
  price_monthly_cents = excluded.price_monthly_cents,
  price_yearly_cents = excluded.price_yearly_cents,
  limits = excluded.limits,
  active = excluded.active,
  updated_at = now();

-- ---------------------------------------------------------------------------
-- Subscriptions
-- ---------------------------------------------------------------------------

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null unique references public.businesses (id) on delete cascade,
  stripe_customer_id text,
  stripe_subscription_id text,
  plan_key text not null default 'growth' check (plan_key in ('starter', 'growth', 'pro')),
  status text not null default 'trialing'
    check (status in ('trialing', 'active', 'past_due', 'canceled', 'paused')),
  trial_ends_at timestamptz,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  grace_period_ends_at timestamptz,           -- 7-day past_due grace
  customer_grace_until timestamptz,           -- 14-day printed-QR grace after expiry
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists subscriptions_stripe_customer_idx on public.subscriptions (stripe_customer_id);
create index if not exists subscriptions_stripe_subscription_idx on public.subscriptions (stripe_subscription_id);
create index if not exists subscriptions_status_idx on public.subscriptions (status);

-- ---------------------------------------------------------------------------
-- Usage counters (one row per business + billing period)
-- ---------------------------------------------------------------------------

create table if not exists public.usage_counters (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  period_start timestamptz not null,
  period_end timestamptz not null,
  sms_sent integer not null default 0 check (sms_sent >= 0),
  email_sent integer not null default 0 check (email_sent >= 0),
  sms_credits_granted integer not null default 0 check (sms_credits_granted >= 0),
  sms_credits_topup integer not null default 0 check (sms_credits_topup >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, period_start)
);

create index if not exists usage_counters_business_period_idx
  on public.usage_counters (business_id, period_start desc);

-- ---------------------------------------------------------------------------
-- Billing events (Stripe webhook idempotency + internal notices)
-- ---------------------------------------------------------------------------

create table if not exists public.billing_events (
  id uuid primary key default gen_random_uuid(),
  stripe_event_id text not null unique,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  processed_at timestamptz,
  error text,
  created_at timestamptz not null default now()
);

create index if not exists billing_events_type_idx on public.billing_events (type, created_at desc);

-- ---------------------------------------------------------------------------
-- RLS + grants: members read own business; writes are service-role only.
-- ---------------------------------------------------------------------------

alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.usage_counters enable row level security;
alter table public.billing_events enable row level security;

revoke all on table public.plans from anon, authenticated;
revoke all on table public.subscriptions from anon, authenticated;
revoke all on table public.usage_counters from anon, authenticated;
revoke all on table public.billing_events from anon, authenticated;

grant select on table public.plans to anon, authenticated;
grant select on table public.subscriptions to authenticated;
grant select on table public.usage_counters to authenticated;
grant all on table public.plans, public.subscriptions, public.usage_counters, public.billing_events to service_role;

drop policy if exists "Anyone can read active plans" on public.plans;
create policy "Anyone can read active plans" on public.plans for select to anon, authenticated
  using (active = true or public.is_platform_admin());

drop policy if exists "Members read their subscription" on public.subscriptions;
create policy "Members read their subscription" on public.subscriptions for select to authenticated
  using (public.is_business_member(business_id) or public.is_platform_admin());

drop policy if exists "Members read their usage" on public.usage_counters;
create policy "Members read their usage" on public.usage_counters for select to authenticated
  using (public.is_business_member(business_id) or public.is_platform_admin());

-- No client policy for billing_events: service-role only.

-- ---------------------------------------------------------------------------
-- 14-day Growth trial, no card. Backfill existing businesses.
-- ---------------------------------------------------------------------------

create or replace function public.billing_start_trial_for_business(p_business_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_now timestamptz := now();
  v_trial_end timestamptz := v_now + interval '14 days';
  v_sms integer;
begin
  select coalesce((limits->>'sms_credits_monthly')::integer, 1000)
    into v_sms
  from public.plans where key = 'growth';

  insert into public.subscriptions (
    business_id, plan_key, status, trial_ends_at, current_period_start,
    current_period_end, cancel_at_period_end
  ) values (
    p_business_id, 'growth', 'trialing', v_trial_end, v_now, v_trial_end, false
  ) on conflict (business_id) do nothing;

  insert into public.usage_counters (
    business_id, period_start, period_end, sms_sent, email_sent,
    sms_credits_granted, sms_credits_topup
  ) values (
    p_business_id, v_now, v_trial_end, 0, 0, coalesce(v_sms, 1000), 0
  ) on conflict (business_id, period_start) do nothing;
end;
$$;

create or replace function public.handle_new_business_billing()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.billing_start_trial_for_business(new.id);
  return new;
end;
$$;

drop trigger if exists on_business_created_start_trial on public.businesses;
create trigger on_business_created_start_trial
  after insert on public.businesses
  for each row execute function public.handle_new_business_billing();

-- Backfill existing businesses without overwriting Stripe-managed rows.
insert into public.subscriptions (business_id, plan_key, status, trial_ends_at, current_period_start, current_period_end)
select
  b.id,
  'growth',
  'trialing',
  now() + interval '14 days',
  now(),
  now() + interval '14 days'
from public.businesses b
on conflict (business_id) do nothing;

insert into public.usage_counters (business_id, period_start, period_end, sms_credits_granted)
select
  s.business_id,
  s.current_period_start,
  s.current_period_end,
  coalesce((p.limits->>'sms_credits_monthly')::integer, 1000)
from public.subscriptions s
join public.plans p on p.key = s.plan_key
where s.current_period_start is not null and s.current_period_end is not null
on conflict (business_id, period_start) do nothing;

-- ---------------------------------------------------------------------------
-- Usage helpers
-- ---------------------------------------------------------------------------

create or replace function public.current_usage_period(p_business_id uuid)
returns table (period_start timestamptz, period_end timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    coalesce(s.current_period_start, date_trunc('month', now())),
    coalesce(s.current_period_end, date_trunc('month', now()) + interval '1 month')
  from public.subscriptions s
  where s.business_id = p_business_id
  union all
  select date_trunc('month', now()), date_trunc('month', now()) + interval '1 month'
  limit 1;
$$;

create or replace function public.reset_usage_for_period(
  p_business_id uuid,
  p_period_start timestamptz,
  p_period_end timestamptz
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_plan text;
  v_sms integer;
begin
  select s.plan_key into v_plan from public.subscriptions s where s.business_id = p_business_id;
  select coalesce((p.limits->>'sms_credits_monthly')::integer, 1000)
    into v_sms
  from public.plans p where p.key = coalesce(v_plan, 'growth');

  insert into public.usage_counters (
    business_id, period_start, period_end, sms_sent, email_sent,
    sms_credits_granted, sms_credits_topup
  ) values (
    p_business_id, p_period_start, p_period_end, 0, 0, coalesce(v_sms, 1000), 0
  )
  on conflict (business_id, period_start) do update set
    period_end = excluded.period_end,
    sms_credits_granted = excluded.sms_credits_granted,
    updated_at = now();
  -- sms_sent is NOT reset on conflict; reset only happens on a NEW period_start.
end;
$$;

-- ---------------------------------------------------------------------------
-- Location limit (server-side; cannot be bypassed by direct API calls)
-- ---------------------------------------------------------------------------

create or replace function public.enforce_qr_location_limit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_limit integer;
  v_count integer;
begin
  select case
    when not p.limits ? 'locations' then 1
    when jsonb_typeof(p.limits->'locations') = 'null' then null
    else (p.limits->>'locations')::integer
  end into v_limit
  from public.subscriptions s
  join public.plans p on p.key = s.plan_key
  where s.business_id = new.business_id;

  if not found then v_limit := 1; end if;
  select count(*)::integer into v_count
  from public.qr_codes where business_id = new.business_id;

  if v_limit is not null and v_count >= v_limit then
    raise exception 'location_limit_reached'
      using errcode = 'P0001',
            hint = 'Upgrade your plan to add more QR-code locations.';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_qr_location_limit on public.qr_codes;
create trigger enforce_qr_location_limit
  before insert on public.qr_codes
  for each row execute function public.enforce_qr_location_limit();

-- ---------------------------------------------------------------------------
-- Customer-facing grace (printed QR codes keep working; not a customer feature)
-- ---------------------------------------------------------------------------

create or replace function public.customer_facing_allowed(p_business_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  s public.subscriptions%rowtype;
  v_grace_until timestamptz;
begin
  select * into s from public.subscriptions where business_id = p_business_id;
  if not found then return true; end if;

  if s.status in ('trialing', 'active', 'past_due', 'paused') then
    if s.status = 'past_due'
       and s.grace_period_ends_at is not null
       and s.grace_period_ends_at < now() then
      -- past_due keeps working through grace; after grace, customer pages still
      -- have 14 days from current_period_end before unavailable.
      v_grace_until := greatest(s.grace_period_ends_at, s.current_period_end) + interval '14 days';
      return now() < v_grace_until;
    end if;
    if s.status = 'trialing' and s.trial_ends_at is not null and s.trial_ends_at < now() then
      return now() < s.trial_ends_at + interval '14 days';
    end if;
    return true;
  end if;

  -- canceled / expired: keep printed QR pages working for 14 days.
  v_grace_until := coalesce(
    s.customer_grace_until,
    coalesce(s.current_period_end, s.updated_at) + interval '14 days'
  );
  return now() < v_grace_until;
end;
$$;

grant execute on function public.customer_facing_allowed(uuid) to anon, authenticated, service_role;

commit;
