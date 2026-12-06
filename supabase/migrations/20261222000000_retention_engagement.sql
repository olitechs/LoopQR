-- LoopQR — Client retention & engagement (profile, loyalty wallet, offers,
-- reservations/waitlist, guest notifications, reviews, hotel services).
-- Additive only: extends customers / booking_requests / catalog_items and
-- adds new tables. Guest access is always through token-authenticated Edge
-- Functions (service role); members manage their own business rows via RLS.

begin;

-- ---------------------------------------------------------------------------
-- 1) Guest profile preferences on customers
-- ---------------------------------------------------------------------------

alter table public.customers
  add column if not exists preferred_language text,
  add column if not exists dietary_preferences text[] not null default '{}',
  add column if not exists allergy_notes text,
  add column if not exists favorite_table_or_room text,
  add column if not exists preferred_order_type text
    check (preferred_order_type is null or preferred_order_type in ('takeaway', 'dine_in', 'dine-in', 'pickup', 'delivery')),
  add column if not exists anniversary_month smallint
    check (anniversary_month between 1 and 12),
  add column if not exists anniversary_day smallint
    check (anniversary_day between 1 and 31),
  add column if not exists profile_photo_url text;

alter table public.customers
  drop constraint if exists customers_anniversary_pair;
alter table public.customers
  add constraint customers_anniversary_pair
  check (
    (anniversary_month is null and anniversary_day is null)
    or (anniversary_month is not null and anniversary_day is not null)
  );

-- ---------------------------------------------------------------------------
-- 2) Catalog: stock + variants (boutique / availability)
-- ---------------------------------------------------------------------------

alter table public.catalog_items
  add column if not exists stock_quantity integer
    check (stock_quantity is null or stock_quantity >= 0),
  add column if not exists variants jsonb not null default '[]'::jsonb;

-- ---------------------------------------------------------------------------
-- 3) Loyalty settings + ledger + reward catalog + vouchers
-- ---------------------------------------------------------------------------

create table if not exists public.loyalty_settings (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  enabled boolean not null default false,
  -- currency cents (minor units) of spend that earns 1 point
  cents_per_point integer not null default 100 check (cents_per_point > 0),
  review_points integer not null default 0 check (review_points >= 0),
  birthday_points integer not null default 0 check (birthday_points >= 0),
  -- [{ "name": "Bronze", "min_lifetime_points": 0 }, ...] ascending
  tiers jsonb not null default '[{"name":"Bronze","min_lifetime_points":0},{"name":"Silver","min_lifetime_points":500},{"name":"Gold","min_lifetime_points":2000},{"name":"Platinum","min_lifetime_points":5000}]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.loyalty_transactions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  delta integer not null,
  reason text not null check (reason in (
    'order_earn', 'review', 'birthday', 'referral', 'offer_claim',
    'redemption', 'expiry', 'adjustment'
  )),
  note text,
  reference_type text,
  reference_id uuid,
  -- idempotency: one earn/redeem per logical event
  idempotency_key text,
  created_at timestamptz not null default now()
);

create unique index if not exists loyalty_transactions_idempotency_uidx
  on public.loyalty_transactions (business_id, customer_id, idempotency_key)
  where idempotency_key is not null;

create index if not exists loyalty_transactions_customer_idx
  on public.loyalty_transactions (business_id, customer_id, created_at desc);

create table if not exists public.loyalty_reward_catalog (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  title text not null,
  description text,
  points_cost integer not null check (points_cost > 0),
  -- optional reward template issued alongside the voucher on redemption
  template_id uuid references public.reward_templates (id) on delete set null,
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.vouchers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  catalog_id uuid references public.loyalty_reward_catalog (id) on delete set null,
  reward_id uuid references public.rewards (id) on delete set null,
  code text not null,
  title text not null,
  points_cost integer not null default 0,
  status text not null default 'active' check (status in ('active', 'redeemed', 'expired')),
  expires_at timestamptz,
  redeemed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint vouchers_business_code_unique unique (business_id, code)
);

create index if not exists vouchers_business_customer_idx
  on public.vouchers (business_id, customer_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 4) Offers / campaigns + claims
-- ---------------------------------------------------------------------------

create table if not exists public.offers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  kind text not null default 'seasonal' check (kind in (
    'welcome', 'birthday', 'happy_hour', 'seasonal', 'referral',
    'boutique_discount', 'room_upgrade', 'free_item', 'other'
  )),
  title text not null,
  description text,
  template_id uuid references public.reward_templates (id) on delete set null,
  points_bonus integer not null default 0 check (points_bonus >= 0),
  starts_at timestamptz,
  ends_at timestamptz,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.offer_claims (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  offer_id uuid not null references public.offers (id) on delete cascade,
  reward_id uuid references public.rewards (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint offer_claims_once_per_guest unique (business_id, customer_id, offer_id)
);

-- ---------------------------------------------------------------------------
-- 5) Favorites (dishes / products) with restock & price-drop alerts
-- ---------------------------------------------------------------------------

create table if not exists public.guest_favorites (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  item_id uuid not null references public.catalog_items (id) on delete cascade,
  alert_restock boolean not null default false,
  alert_price_drop boolean not null default false,
  price_at_save_cents integer,
  created_at timestamptz not null default now(),
  constraint guest_favorites_once unique (business_id, customer_id, item_id)
);

-- ---------------------------------------------------------------------------
-- 6) Reservations: extend booking_requests
-- ---------------------------------------------------------------------------

alter table public.booking_requests
  add column if not exists kind text not null default 'table'
    check (kind in ('table', 'room', 'spa', 'gym', 'experience', 'hotel_service', 'service')),
  add column if not exists reservation_date date,
  add column if not exists reservation_time text,
  add column if not exists party_size integer check (party_size is null or (party_size >= 1 and party_size <= 50)),
  add column if not exists seating_area text;

alter table public.booking_requests
  drop constraint if exists booking_requests_status_check;
alter table public.booking_requests
  add constraint booking_requests_status_check
  check (status in (
    'new', 'contacted', 'confirmed', 'declined',
    'cancelled', 'completed', 'waitlisted'
  ));

create table if not exists public.waitlist_entries (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid references public.customers (id) on delete set null,
  name text not null,
  phone text,
  reservation_date date,
  reservation_time text,
  party_size integer check (party_size is null or (party_size >= 1 and party_size <= 50)),
  status text not null default 'waiting'
    check (status in ('waiting', 'notified', 'seated', 'cancelled')),
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists waitlist_business_status_idx
  on public.waitlist_entries (business_id, status, created_at);

-- ---------------------------------------------------------------------------
-- 7) Hotel service requests
-- ---------------------------------------------------------------------------

create table if not exists public.service_requests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid references public.customers (id) on delete set null,
  type text not null check (type in (
    'wake_up', 'housekeeping', 'concierge', 'late_checkout',
    'room_service', 'maintenance', 'other'
  )),
  room_number text,
  note text,
  status text not null default 'new'
    check (status in ('new', 'in_progress', 'done', 'cancelled')),
  created_at timestamptz not null default now()
);

create index if not exists service_requests_business_idx
  on public.service_requests (business_id, status, created_at desc);

-- ---------------------------------------------------------------------------
-- 8) Guest reviews (item / venue) with moderation + management response
-- ---------------------------------------------------------------------------

create table if not exists public.guest_reviews (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  item_id uuid references public.catalog_items (id) on delete set null,
  order_id uuid references public.order_requests (id) on delete set null,
  rating smallint not null check (rating between 1 and 5),
  comment text,
  photos text[] not null default '{}',
  helpful_count integer not null default 0 check (helpful_count >= 0),
  management_response text,
  status text not null default 'published' check (status in ('published', 'hidden')),
  created_at timestamptz not null default now()
);

create index if not exists guest_reviews_business_idx
  on public.guest_reviews (business_id, status, created_at desc);
create index if not exists guest_reviews_item_idx
  on public.guest_reviews (item_id, status, created_at desc);

-- ---------------------------------------------------------------------------
-- 9) Guest notifications (in-app inbox) + preferences
-- ---------------------------------------------------------------------------

create table if not exists public.guest_notifications (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  kind text not null check (kind in (
    'order_status', 'reservation', 'offer', 'points', 'review', 'system'
  )),
  title text not null,
  body text,
  path text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists guest_notifications_customer_idx
  on public.guest_notifications (business_id, customer_id, created_at desc);

create table if not exists public.notification_preferences (
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  order_updates boolean not null default true,
  offers boolean not null default true,
  reservation_reminders boolean not null default true,
  points_activity boolean not null default true,
  review_replies boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (business_id, customer_id)
);

-- ---------------------------------------------------------------------------
-- 10) Status-change triggers -> guest notifications
-- ---------------------------------------------------------------------------

create or replace function public.notify_guest_on_order_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pref boolean := true;
  v_title text;
  v_body text;
begin
  if new.customer_id is null or new.status is not distinct from old.status then
    return new;
  end if;

  select coalesce(order_updates, true) into v_pref
  from public.notification_preferences
  where business_id = new.business_id and customer_id = new.customer_id;
  if v_pref is false then
    return new;
  end if;

  v_title := case new.status
    when 'new' then 'Order received'
    when 'pending' then 'Order received'
    when 'acknowledged' then 'Order confirmed'
    when 'confirmed' then 'Order confirmed'
    when 'ready' then 'Your order is ready'
    when 'done' then 'Order completed'
    when 'collected' then 'Order collected'
    when 'cancelled' then 'Order cancelled'
    else 'Order update'
  end;
  v_body := 'Status: ' || new.status;

  insert into public.guest_notifications (business_id, customer_id, kind, title, body, path)
  values (new.business_id, new.customer_id, 'order_status', v_title, v_body, '/order');

  return new;
end;
$$;

drop trigger if exists order_requests_guest_notify on public.order_requests;
create trigger order_requests_guest_notify
  after update of status on public.order_requests
  for each row execute function public.notify_guest_on_order_status();

create or replace function public.notify_guest_on_booking_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pref boolean := true;
  v_title text;
begin
  if new.customer_id is null or new.status is not distinct from old.status then
    return new;
  end if;

  select coalesce(reservation_reminders, true) into v_pref
  from public.notification_preferences
  where business_id = new.business_id and customer_id = new.customer_id;
  if v_pref is false then
    return new;
  end if;

  v_title := case new.status
    when 'confirmed' then 'Reservation confirmed'
    when 'declined' then 'Reservation declined'
    when 'cancelled' then 'Reservation cancelled'
    when 'completed' then 'Thanks for visiting'
    when 'waitlisted' then 'You are on the waitlist'
    when 'contacted' then 'We are preparing your reservation'
    else 'Reservation update'
  end;

  insert into public.guest_notifications (business_id, customer_id, kind, title, body, path)
  values (
    new.business_id, new.customer_id, 'reservation', v_title,
    coalesce(new.reservation_date::text, '') || coalesce(' ' || new.reservation_time, ''),
    '/book'
  );

  return new;
end;
$$;

drop trigger if exists booking_requests_guest_notify on public.booking_requests;
create trigger booking_requests_guest_notify
  after update of status on public.booking_requests
  for each row execute function public.notify_guest_on_booking_status();

-- ---------------------------------------------------------------------------
-- 11) Storage: guest-media bucket for profile photos (service-role writes)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('guest-media', 'guest-media', true)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 12) RLS: members manage their business rows; anon gets nothing.
-- ---------------------------------------------------------------------------

alter table public.loyalty_settings enable row level security;
alter table public.loyalty_transactions enable row level security;
alter table public.loyalty_reward_catalog enable row level security;
alter table public.vouchers enable row level security;
alter table public.offers enable row level security;
alter table public.offer_claims enable row level security;
alter table public.guest_favorites enable row level security;
alter table public.waitlist_entries enable row level security;
alter table public.service_requests enable row level security;
alter table public.guest_reviews enable row level security;
alter table public.guest_notifications enable row level security;
alter table public.notification_preferences enable row level security;

revoke all on table
  public.loyalty_settings, public.loyalty_transactions,
  public.loyalty_reward_catalog, public.vouchers, public.offers,
  public.offer_claims, public.guest_favorites, public.waitlist_entries,
  public.service_requests, public.guest_reviews, public.guest_notifications,
  public.notification_preferences
from anon;

grant select, insert, update, delete on table
  public.loyalty_settings, public.loyalty_reward_catalog, public.vouchers,
  public.offers, public.offer_claims, public.guest_favorites,
  public.waitlist_entries, public.service_requests, public.guest_reviews,
  public.guest_notifications, public.notification_preferences
to authenticated;

grant select on table public.loyalty_transactions to authenticated;

-- members read/write their business rows
create policy "Members manage loyalty settings"
  on public.loyalty_settings for all to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

create policy "Members read loyalty transactions"
  on public.loyalty_transactions for select to authenticated
  using (public.is_business_member(business_id));

create policy "Members manage loyalty reward catalog"
  on public.loyalty_reward_catalog for all to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

create policy "Members manage vouchers"
  on public.vouchers for all to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

create policy "Members manage offers"
  on public.offers for all to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

create policy "Members manage offer claims"
  on public.offer_claims for all to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

create policy "Members read guest favorites"
  on public.guest_favorites for select to authenticated
  using (public.is_business_member(business_id));

create policy "Members manage waitlist"
  on public.waitlist_entries for all to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

create policy "Members manage service requests"
  on public.service_requests for all to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

create policy "Members manage guest reviews"
  on public.guest_reviews for all to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

create policy "Members read guest notifications"
  on public.guest_notifications for select to authenticated
  using (public.is_business_member(business_id));

create policy "Members read notification preferences"
  on public.notification_preferences for select to authenticated
  using (public.is_business_member(business_id));

-- ---------------------------------------------------------------------------
-- 13) Seed: loyalty settings + welcome offer per existing business
-- ---------------------------------------------------------------------------

insert into public.loyalty_settings (business_id, enabled)
select id, true from public.businesses b
where not exists (
  select 1 from public.loyalty_settings s where s.business_id = b.id
);

insert into public.offers (business_id, kind, title, description, points_bonus, active)
select b.id, 'welcome', 'Welcome back',
  'A little thank-you for returning. Claim your bonus points in the app.',
  10, true
from public.businesses b
where not exists (
  select 1 from public.offers o
  where o.business_id = b.id and o.kind = 'welcome' and o.title = 'Welcome back'
);

-- One starter points-reward tied to each business's first active template.
insert into public.loyalty_reward_catalog (business_id, title, description, points_cost, template_id)
select t.business_id, 'Free reward', t.milestone_title ?? t.title, 500, t.id
from public.reward_templates t
where t.active
  and not exists (
    select 1 from public.loyalty_reward_catalog c where c.business_id = t.business_id
  )
  and t.id = (
    select t2.id from public.reward_templates t2
    where t2.business_id = t.business_id and t2.active
    order by t2.created_at limit 1
  );

commit;
