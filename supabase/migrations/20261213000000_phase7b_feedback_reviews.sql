-- LoopQR Phase 7b: additive Feedback & Reviews layer.
--
-- Reuses existing public.feedback (Phase 5), review_tokens, review platform
-- settings on businesses. Adds optional per-aspect ratings + updated_at,
-- feedback_requests (invitation tracking), review_destinations (independent
-- public review links incl. Facebook + custom), review_link_events.
-- RLS preserved; no broad public access; no service-role exposure.

-- ---------------------------------------------------------------------------
-- Extend existing feedback (additive)
-- ---------------------------------------------------------------------------

alter table public.feedback add column if not exists service_rating smallint check (service_rating is null or service_rating between 1 and 5);
alter table public.feedback add column if not exists food_rating smallint check (food_rating is null or food_rating between 1 and 5);
alter table public.feedback add column if not exists atmosphere_rating smallint check (atmosphere_rating is null or atmosphere_rating between 1 and 5);
alter table public.feedback add column if not exists updated_at timestamptz not null default now();

-- allow facebook + custom destinations for platform_clicked
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'feedback_platform_clicked_check') then
    alter table public.feedback drop constraint feedback_platform_clicked_check;
  end if;
end $$;

alter table public.feedback
  add constraint feedback_platform_clicked_check
  check (
    platform_clicked is null
    or platform_clicked in ('google', 'tripadvisor', 'yelp', 'facebook', 'other')
    or platform_clicked like 'dest:%'
  );

drop trigger if exists feedback_touch on public.feedback;
create trigger feedback_touch before update on public.feedback
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Feedback requests (invitation tracking)
-- ---------------------------------------------------------------------------

create table if not exists public.feedback_requests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid references public.customers (id) on delete cascade,
  trigger_type text not null default 'visit'
    check (trigger_type in ('visit', 'redeem', 'completed_visit', 'manual')),
  status text not null default 'shown'
    check (status in ('pending', 'shown', 'submitted', 'dismissed', 'suppressed')),
  shown_at timestamptz,
  submitted_at timestamptz,
  dismissed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists feedback_requests_business_idx on public.feedback_requests (business_id, created_at desc);
create index if not exists feedback_requests_customer_idx on public.feedback_requests (business_id, customer_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Review destinations (independent per business)
-- ---------------------------------------------------------------------------

create table if not exists public.review_destinations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  platform_name text not null,
  review_url text not null check (review_url ~* '^https://'),
  is_enabled boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists review_destinations_business_idx on public.review_destinations (business_id, sort_order);

drop trigger if exists review_destinations_touch on public.review_destinations;
create trigger review_destinations_touch before update on public.review_destinations
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Review link events (external clicks, separate from confirmed reviews)
-- ---------------------------------------------------------------------------

create table if not exists public.review_link_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid references public.customers (id) on delete set null,
  destination_id uuid references public.review_destinations (id) on delete set null,
  platform_name text,
  clicked_at timestamptz not null default now()
);

create index if not exists review_link_events_business_idx on public.review_link_events (business_id, clicked_at desc);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.feedback_requests enable row level security;
alter table public.review_destinations enable row level security;
alter table public.review_link_events enable row level security;

revoke all on table public.feedback_requests, public.review_destinations, public.review_link_events from public, anon;

-- feedback_requests: members manage own; customers can create + read own (no cross-tenant)
create policy "Members manage feedback_requests" on public.feedback_requests
  for all to authenticated
  using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));

-- review_destinations: members manage own; safe public read handled by Edge Function, not anon RLS.
create policy "Members manage review_destinations" on public.review_destinations
  for all to authenticated
  using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));

-- review_link_events: members read own; no public direct access (tracked via Edge Function service role).
create policy "Members read review_link_events" on public.review_link_events
  for select to authenticated using (public.is_business_member(business_id));

grant select, insert, update, delete on table public.feedback_requests to authenticated;
grant select, insert, update, delete on table public.review_destinations to authenticated;
grant select on table public.review_link_events to authenticated;

-- NOTE: existing feedback/review_tokens RLS from Phase 5 + Phase 6 remains intact.
-- Customers cannot read other customers' feedback; public review links come from
-- review_destinations via service-role Edge Functions, never anon RLS.
