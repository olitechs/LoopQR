-- LoopQR Phase 7c: POS integration foundation. Additive.
--
-- Only the mock provider is live in this phase. Real Square/Toast/Shopify/
-- Lightspeed OAuth + webhook parsing live behind the same provider interface
-- and can be added without changing dashboard code.
--
-- Security model:
--   * Members can SELECT their own connection/event/visit rows.
--   * Connection credentials and webhook secrets are never granted to the
--     authenticated role, so they can never reach the browser.
--   * All writes happen through Edge Functions using the service role.
--   * The public webhook only exposes a boolean "is POS connected" RPC.

begin;

-- ---------------------------------------------------------------------------
-- customers: lifetime spend
-- ---------------------------------------------------------------------------

alter table public.customers
  add column if not exists lifetime_spend_cents bigint not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'customers_lifetime_spend_nonnegative'
  ) then
    alter table public.customers
      add constraint customers_lifetime_spend_nonnegative
      check (lifetime_spend_cents >= 0);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- pos_connections
-- ---------------------------------------------------------------------------

create table if not exists public.pos_connections (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  provider text not null check (provider in ('mock', 'square', 'toast', 'shopify', 'lightspeed')),
  status text not null default 'active' check (status in ('active', 'error', 'disconnected')),
  external_account_id text,
  -- Server-only. Encrypted at rest by the Edge Function. Never granted to
  -- anon/authenticated.
  credentials_encrypted text,
  -- Server-only per-connection webhook secret. Never granted to the browser.
  webhook_secret text,
  last_event_at timestamptz,
  created_at timestamptz not null default now(),
  constraint pos_connections_business_provider_unique unique (business_id, provider)
);

create index if not exists pos_connections_business_status_idx
  on public.pos_connections (business_id, status);

-- ---------------------------------------------------------------------------
-- pos_events (idempotency key = connection + provider event id)
-- ---------------------------------------------------------------------------

create table if not exists public.pos_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  connection_id uuid not null references public.pos_connections (id) on delete cascade,
  external_id text not null,
  type text not null check (type in ('purchase', 'refund')),
  total_cents bigint not null check (total_cents >= 0),
  currency text not null default 'USD',
  matched_customer_id uuid references public.customers (id) on delete set null,
  matched_reward_id uuid references public.rewards (id) on delete set null,
  raw jsonb,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'processed', 'failed', 'ignored')),
  processed_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  constraint pos_events_connection_external_unique unique (connection_id, external_id)
);

create index if not exists pos_events_business_created_idx
  on public.pos_events (business_id, created_at desc);
create index if not exists pos_events_status_created_idx
  on public.pos_events (status, created_at desc);
create index if not exists pos_events_customer_idx
  on public.pos_events (matched_customer_id, created_at desc);

-- ---------------------------------------------------------------------------
-- visits
-- ---------------------------------------------------------------------------

create table if not exists public.visits (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  source text not null check (source in ('reward_redemption', 'pos', 'manual')),
  amount_cents bigint,
  occurred_at timestamptz not null default now(),
  pos_event_id uuid references public.pos_events (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists visits_business_occurred_idx
  on public.visits (business_id, occurred_at desc);
create index if not exists visits_customer_occurred_idx
  on public.visits (customer_id, occurred_at desc);
-- One visit row per POS event. This is the second idempotency guard.
create unique index if not exists visits_pos_event_unique
  on public.visits (pos_event_id)
  where pos_event_id is not null;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.pos_connections enable row level security;
alter table public.pos_events enable row level security;
alter table public.visits enable row level security;

revoke all on table public.pos_connections, public.pos_events, public.visits
  from anon, authenticated;

-- Safe columns only. credentials_encrypted and webhook_secret are omitted.
grant select (
  id,
  business_id,
  provider,
  status,
  external_account_id,
  last_event_at,
  created_at
) on table public.pos_connections to authenticated;

-- Safe columns only. `raw` is intentionally omitted: it can contain customer
-- phone/email and must never be selectable by the browser.
grant select (
  id,
  business_id,
  connection_id,
  external_id,
  type,
  total_cents,
  currency,
  matched_customer_id,
  matched_reward_id,
  status,
  processed_at,
  error,
  created_at
) on table public.pos_events to authenticated;

grant select on table public.visits to authenticated;

grant all on table public.pos_connections, public.pos_events, public.visits
  to service_role;

drop policy if exists "Members read their POS connections" on public.pos_connections;
create policy "Members read their POS connections"
  on public.pos_connections for select to authenticated
  using (public.is_business_member(business_id));

drop policy if exists "Members read their POS events" on public.pos_events;
create policy "Members read their POS events"
  on public.pos_events for select to authenticated
  using (public.is_business_member(business_id));

drop policy if exists "Members read their visits" on public.visits;
create policy "Members read their visits"
  on public.visits for select to authenticated
  using (public.is_business_member(business_id));

-- ---------------------------------------------------------------------------
-- Public, privacy-safe hint for the staff scanner.
-- Returns only true/false. No connection ids, providers, or secrets.
-- ---------------------------------------------------------------------------

create or replace function public.business_has_active_pos(p_slug text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.businesses b
    join public.pos_connections pc on pc.business_id = b.id
    where b.slug = p_slug
      and pc.status = 'active'
  );
$$;

revoke execute on function public.business_has_active_pos(text) from public;
grant execute on function public.business_has_active_pos(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Spend KPIs for Overview. Kept separate from dashboard_overview so this
-- migration does not rewrite the Phase 6 function.
-- ---------------------------------------------------------------------------

create or replace function public.dashboard_spend_overview(
  p_business_id uuid,
  p_start timestamptz,
  p_end timestamptz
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
  'has_data', paid_visits > 0
)
from summary;
$$;

revoke execute on function public.dashboard_spend_overview(uuid, timestamptz, timestamptz)
  from public, anon;
grant execute on function public.dashboard_spend_overview(uuid, timestamptz, timestamptz)
  to authenticated;


-- ---------------------------------------------------------------------------
-- Atomic spend counters used by the POS event processor.
-- These functions are callable only by service_role (Edge Functions).
-- ---------------------------------------------------------------------------

create or replace function public.record_pos_purchase(
  p_customer_id uuid,
  p_amount_cents bigint,
  p_occurred_at timestamptz
)
returns void
language sql
security invoker
set search_path = public, pg_temp
as $function$
  update public.customers
  set
    visit_count = visit_count + 1,
    last_seen_at = now(),
    last_visit_at = p_occurred_at,
    lifetime_spend_cents = greatest(
      0,
      coalesce(lifetime_spend_cents, 0) + greatest(p_amount_cents, 0)
    )
  where id = p_customer_id;
$function$;

create or replace function public.adjust_customer_lifetime_spend(
  p_customer_id uuid,
  p_delta_cents bigint
)
returns void
language sql
security invoker
set search_path = public, pg_temp
as $function$
  update public.customers
  set lifetime_spend_cents = greatest(
    0,
    coalesce(lifetime_spend_cents, 0) + p_delta_cents
  )
  where id = p_customer_id;
$function$;

revoke all on function public.record_pos_purchase(uuid, bigint, timestamptz)
  from public, anon, authenticated;
revoke all on function public.adjust_customer_lifetime_spend(uuid, bigint)
  from public, anon, authenticated;
grant execute on function public.record_pos_purchase(uuid, bigint, timestamptz)
  to service_role;
grant execute on function public.adjust_customer_lifetime_spend(uuid, bigint)
  to service_role;

commit;
