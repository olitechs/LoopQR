-- LoopQR Phase 7d: Square provider + POS reliability hardening. Additive.
--
-- Adds:
--   * connection health, currency, multi-location, backfill cursor
--   * credential key versioning
--   * event retry/backoff + applied marker + provider type/location
--   * atomic event application RPC (idempotent replay)
--   * audit log, per-provider rate limits, backfill run history
--   * currency-aware spend overview
--
-- Writes remain service-role only. Browser grants are safe columns only.

begin;

-- ---------------------------------------------------------------------------
-- Connections: health, currency, locations, key version, backfill
-- ---------------------------------------------------------------------------

alter table public.pos_connections
  add column if not exists currency text not null default 'USD',
  add column if not exists location_id text,
  add column if not exists locations jsonb not null default '[]'::jsonb,
  add column if not exists webhook_url text,
  add column if not exists external_webhook_id text,
  add column if not exists credential_key_version integer not null default 1,
  add column if not exists last_success_at timestamptz,
  add column if not exists last_error text,
  add column if not exists last_error_at timestamptz,
  add column if not exists consecutive_failures integer not null default 0,
  add column if not exists last_backfill_at timestamptz,
  add column if not exists backfill_cursor timestamptz;

alter table public.pos_connections
  drop constraint if exists pos_connections_currency_check;
alter table public.pos_connections
  add constraint pos_connections_currency_check
  check (currency ~ '^[A-Z]{3}$');

-- ---------------------------------------------------------------------------
-- Events: retry/backoff, provider metadata, applied marker
-- ---------------------------------------------------------------------------

alter table public.pos_events
  add column if not exists location_id text,
  add column if not exists provider_event_type text,
  add column if not exists attempts integer not null default 0,
  add column if not exists next_attempt_at timestamptz,
  add column if not exists last_error_at timestamptz,
  add column if not exists applied_at timestamptz,
  add column if not exists processing_started_at timestamptz;

create index if not exists pos_events_retry_idx
  on public.pos_events (status, next_attempt_at)
  where status in ('pending', 'failed');

-- ---------------------------------------------------------------------------
-- Visits: currency + location
-- ---------------------------------------------------------------------------

alter table public.visits
  add column if not exists currency text not null default 'USD',
  add column if not exists location_id text;

alter table public.visits
  drop constraint if exists visits_currency_check;
alter table public.visits
  add constraint visits_currency_check
  check (currency ~ '^[A-Z]{3}$');

-- ---------------------------------------------------------------------------
-- Audit log (never stores secrets, tokens, phone, or email)
-- ---------------------------------------------------------------------------

create table if not exists public.pos_audit_log (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  connection_id uuid references public.pos_connections (id) on delete set null,
  provider text,
  action text not null,
  actor_type text not null check (actor_type in ('owner', 'system', 'webhook', 'cron')),
  actor_id text,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists pos_audit_business_created_idx
  on public.pos_audit_log (business_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Rate limits (fixed-window counters, service-role only)
-- ---------------------------------------------------------------------------

create table if not exists public.pos_rate_limits (
  scope text not null,
  key text not null,
  window_start timestamptz not null,
  count integer not null default 0,
  primary key (scope, key, window_start)
);

create index if not exists pos_rate_limits_window_idx
  on public.pos_rate_limits (window_start);

-- ---------------------------------------------------------------------------
-- Backfill runs
-- ---------------------------------------------------------------------------

create table if not exists public.pos_backfill_runs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  connection_id uuid not null references public.pos_connections (id) on delete cascade,
  status text not null default 'running'
    check (status in ('running', 'completed', 'failed')),
  since timestamptz,
  until timestamptz,
  events_seen integer not null default 0,
  events_imported integer not null default 0,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists pos_backfill_business_created_idx
  on public.pos_backfill_runs (business_id, started_at desc);

-- ---------------------------------------------------------------------------
-- Grants / RLS
-- ---------------------------------------------------------------------------

alter table public.pos_audit_log enable row level security;
alter table public.pos_rate_limits enable row level security;
alter table public.pos_backfill_runs enable row level security;

revoke all on table public.pos_audit_log, public.pos_rate_limits, public.pos_backfill_runs
  from anon, authenticated;

-- Additional safe connection columns.
grant select (
  currency,
  location_id,
  locations,
  last_success_at,
  last_error,
  last_error_at,
  consecutive_failures,
  last_backfill_at
) on table public.pos_connections to authenticated;

-- Additional safe event columns.
grant select (
  location_id,
  provider_event_type,
  attempts,
  next_attempt_at,
  last_error_at,
  applied_at,
  processing_started_at
) on table public.pos_events to authenticated;

grant select on table public.pos_audit_log to authenticated;
grant select on table public.pos_backfill_runs to authenticated;

grant all on table public.pos_audit_log, public.pos_rate_limits, public.pos_backfill_runs
  to service_role;

drop policy if exists "Members read their POS audit log" on public.pos_audit_log;
create policy "Members read their POS audit log"
  on public.pos_audit_log for select to authenticated
  using (public.is_business_member(business_id));

drop policy if exists "Members read their POS backfill runs" on public.pos_backfill_runs;
create policy "Members read their POS backfill runs"
  on public.pos_backfill_runs for select to authenticated
  using (public.is_business_member(business_id));

-- ---------------------------------------------------------------------------
-- Atomic event application.
--
-- The visit insert, customer counters, win-back reset, and event status change
-- all happen in one transaction. Replaying the same event is a no-op because
-- the visit unique index is checked before counters are touched.
-- ---------------------------------------------------------------------------

create or replace function public.apply_pos_event(p_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_event public.pos_events%rowtype;
  v_customer_id uuid;
  v_reward_id uuid;
  v_phone text;
  v_email text;
  v_code text;
  v_amount bigint;
  v_occurred timestamptz;
  v_visit_id uuid;
  v_currency text;
  v_location text;
begin
  select * into v_event
  from public.pos_events
  where id = p_event_id
  for update;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  if v_event.applied_at is not null then
    return jsonb_build_object(
      'status', v_event.status,
      'customer_id', v_event.matched_customer_id,
      'reward_id', v_event.matched_reward_id,
      'duplicate', true
    );
  end if;

  v_phone := nullif(regexp_replace(coalesce(v_event.raw->>'customer_phone', ''), '\D', '', 'g'), '');
  if v_phone is not null then
    v_phone := '+' || v_phone;
  end if;

  v_email := nullif(lower(trim(coalesce(v_event.raw->>'customer_email', ''))), '');
  v_code := nullif(upper(trim(coalesce(v_event.raw->>'reward_code', ''))), '');
  v_currency := coalesce(nullif(upper(trim(v_event.currency)), ''), 'USD');
  v_location := coalesce(nullif(v_event.location_id, ''), nullif(v_event.raw->>'location_id', ''));

  select id into v_customer_id
  from public.customers
  where business_id = v_event.business_id
    and v_phone is not null
    and phone = v_phone
  limit 1;

  if v_customer_id is null and v_email is not null then
    select id into v_customer_id
    from public.customers
    where business_id = v_event.business_id
      and lower(email) = v_email
    limit 1;
  end if;

  if v_code is not null then
    select id into v_reward_id
    from public.rewards
    where business_id = v_event.business_id
      and code = v_code
    limit 1;

    if v_customer_id is null and v_reward_id is not null then
      select customer_id into v_customer_id
      from public.rewards
      where id = v_reward_id;
    end if;
  end if;

  if v_customer_id is null and v_event.type = 'refund' then
    -- Square refunds do not carry customer contact details. Link the refund to
    -- the customer matched on the original payment event.
    select matched_customer_id into v_customer_id
    from public.pos_events
    where business_id = v_event.business_id
      and matched_customer_id is not null
      and external_id = coalesce(
        nullif(v_event.raw->'metadata'->>'refund_for_external_id', ''),
        'payment:' || nullif(v_event.raw->'metadata'->>'square_refund_payment_id', '')
      )
    limit 1;
  end if;

  if v_customer_id is null then
    update public.pos_events
    set status = 'ignored',
        error = 'customer_not_found',
        processed_at = now(),
        applied_at = now(),
        attempts = attempts + 1,
        last_error_at = now(),
        next_attempt_at = null,
        processing_started_at = null
    where id = p_event_id;

    return jsonb_build_object(
      'status', 'ignored',
      'error', 'customer_not_found',
      'customer_id', null,
      'reward_id', v_reward_id
    );
  end if;

  v_occurred := coalesce(
    (v_event.raw->>'occurred_at')::timestamptz,
    v_event.created_at,
    now()
  );
  v_amount := abs(v_event.total_cents);
  if v_event.type = 'refund' then
    v_amount := -v_amount;
  end if;

  insert into public.visits (
    business_id, customer_id, source, amount_cents, currency, location_id,
    occurred_at, pos_event_id
  )
  values (
    v_event.business_id, v_customer_id, 'pos', v_amount, v_currency, v_location,
    v_occurred, v_event.id
  )
  on conflict do nothing
  returning id into v_visit_id;

  if v_visit_id is not null then
    if v_event.type = 'refund' then
      update public.customers
      set lifetime_spend_cents = greatest(0, lifetime_spend_cents + v_amount)
      where id = v_customer_id;
    else
      update public.customers
      set visit_count = visit_count + 1,
          last_seen_at = now(),
          last_visit_at = greatest(coalesce(last_visit_at, v_occurred), v_occurred),
          lifetime_spend_cents = lifetime_spend_cents + v_amount
      where id = v_customer_id;

      -- A new purchase restarts the win-back clock.
      delete from public.message_log
      where customer_id = v_customer_id
        and automation_key = 'winback'
        and status = 'queued';
    end if;
  end if;

  update public.pos_events
  set status = 'processed',
      matched_customer_id = v_customer_id,
      matched_reward_id = v_reward_id,
      error = null,
      processed_at = now(),
      applied_at = now(),
      attempts = attempts + 1,
      last_error_at = null,
      next_attempt_at = null,
      processing_started_at = null
  where id = p_event_id;

  return jsonb_build_object(
    'status', 'processed',
    'customer_id', v_customer_id,
    'reward_id', v_reward_id,
    'visit_inserted', v_visit_id is not null,
    'currency', v_currency,
    'location_id', v_location
  );
end;
$$;

revoke execute on function public.apply_pos_event(uuid) from public, anon, authenticated;
grant execute on function public.apply_pos_event(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Failed-event bookkeeping with exponential backoff.
-- ---------------------------------------------------------------------------

create or replace function public.fail_pos_event(
  p_event_id uuid,
  p_error text,
  p_max_attempts integer default 6
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_attempts integer;
  v_delay_minutes integer;
begin
  update public.pos_events
  set status = 'failed',
      error = left(coalesce(p_error, 'pos_processing_failed'), 500),
      last_error_at = now(),
      processed_at = null,
      attempts = attempts + 1,
      next_attempt_at = null,
      processing_started_at = null
  where id = p_event_id
    and applied_at is null
  returning attempts into v_attempts;

  if v_attempts is null then
    return jsonb_build_object('attempts', 0, 'retry_at', null);
  end if;

  if v_attempts < greatest(1, p_max_attempts) then
    v_delay_minutes := least(60, (2 ^ least(v_attempts, 6))::integer);
    update public.pos_events
    set next_attempt_at = now() + make_interval(mins => v_delay_minutes)
    where id = p_event_id
      and applied_at is null;
    return jsonb_build_object(
      'attempts', v_attempts,
      'retry_at', now() + make_interval(mins => v_delay_minutes)
    );
  end if;

  return jsonb_build_object('attempts', v_attempts, 'retry_at', null);
end;
$$;

revoke execute on function public.fail_pos_event(uuid, text, integer)
  from public, anon, authenticated;
grant execute on function public.fail_pos_event(uuid, text, integer)
  to service_role;

-- ---------------------------------------------------------------------------
-- Fixed-window rate limiter. Returns allowed + count.
-- ---------------------------------------------------------------------------

create or replace function public.consume_pos_rate_limit(
  p_scope text,
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_window timestamptz;
  v_count integer;
begin
  if p_limit <= 0 or p_window_seconds <= 0 or p_key is null or p_key = '' then
    return jsonb_build_object('allowed', false, 'count', 0, 'limit', p_limit);
  end if;

  v_window := to_timestamp(
    floor(extract(epoch from clock_timestamp()) / p_window_seconds) * p_window_seconds
  );

  insert into public.pos_rate_limits (scope, key, window_start, count)
  values (p_scope, p_key, v_window, 1)
  on conflict (scope, key, window_start)
  do update set count = public.pos_rate_limits.count + 1
  returning count into v_count;

  -- Opportunistic cleanup keeps the table small without a scheduled job.
  delete from public.pos_rate_limits
  where window_start < now() - interval '1 day';

  return jsonb_build_object(
    'allowed', v_count <= p_limit,
    'count', v_count,
    'limit', p_limit,
    'window_start', v_window
  );
end;
$$;

revoke execute on function public.consume_pos_rate_limit(text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.consume_pos_rate_limit(text, text, integer, integer)
  to service_role;

-- ---------------------------------------------------------------------------
-- Currency-aware spend overview for Overview KPIs.
-- ---------------------------------------------------------------------------

create or replace function public.dashboard_spend_overview_currency(
  p_business_id uuid,
  p_start timestamptz,
  p_end timestamptz,
  p_currency text
)
returns jsonb
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
with paid_visit_rows as (
  select v.amount_cents, c.visit_count
  from public.visits v
  join public.customers c on c.id = v.customer_id
  where v.business_id = p_business_id
    and v.occurred_at >= p_start
    and v.occurred_at < p_end
    and v.amount_cents is not null
    and (p_currency is null or v.currency = p_currency)
),
summary as (
  select
    count(*)::int as paid_visits,
    coalesce(sum(amount_cents), 0)::bigint as total_cents,
    coalesce(sum(amount_cents) filter (where visit_count >= 2), 0)::bigint as repeat_cents,
    count(*) filter (where visit_count >= 2)::int as repeat_visits
  from paid_visit_rows
)
select jsonb_build_object(
  'paid_visits', paid_visits,
  'total_spend_cents', total_cents,
  'average_spend_cents', case
    when paid_visits > 0 then round(total_cents::numeric / paid_visits)::bigint
    else null
  end,
  'repeat_revenue_cents', repeat_cents,
  'repeat_visits', repeat_visits,
  'currency', coalesce(p_currency, 'USD'),
  'has_data', paid_visits > 0
)
from summary;
$$;

revoke execute on function public.dashboard_spend_overview_currency(uuid, timestamptz, timestamptz, text)
  from public, anon;
grant execute on function public.dashboard_spend_overview_currency(uuid, timestamptz, timestamptz, text)
  to authenticated;

commit;
