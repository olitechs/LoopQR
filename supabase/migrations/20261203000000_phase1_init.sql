-- LoopQR — Phase 1 database foundation
-- Run this in the Supabase SQL editor, or apply it with the Supabase CLI.
--
-- Security model:
--   * anon/authenticated can read businesses + qr_codes (the public landing page)
--   * anon/authenticated can insert scans (analytics only)
--   * no public read/update/delete on scans
--   * no public writes to businesses or qr_codes

begin;

create extension if not exists "pgcrypto";

create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  logo_url text,
  brand_color text not null default '#1C1917'
    check (brand_color ~ '^#[0-9A-Fa-f]{6}$'),
  business_type text not null
    check (business_type in ('restaurant', 'boutique', 'service')),
  headline text not null default 'Welcome! Your reward is waiting.',
  created_at timestamptz not null default now(),
  constraint businesses_slug_format
    check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$')
);

create table if not exists public.qr_codes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  label text not null,
  code text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.scans (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  qr_code_id uuid references public.qr_codes(id) on delete set null,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists qr_codes_business_id_idx
  on public.qr_codes (business_id);

create index if not exists scans_business_id_created_at_idx
  on public.scans (business_id, created_at desc);

create index if not exists scans_qr_code_id_idx
  on public.scans (qr_code_id);

alter table public.businesses enable row level security;
alter table public.qr_codes enable row level security;
alter table public.scans enable row level security;

-- Be explicit about which table privileges the public API roles get.
revoke all on table public.businesses, public.qr_codes, public.scans
  from anon, authenticated;

grant usage on schema public to anon, authenticated;
grant select on table public.businesses to anon, authenticated;
grant select on table public.qr_codes to anon, authenticated;
grant insert on table public.scans to anon, authenticated;

drop policy if exists "Public can read businesses" on public.businesses;
create policy "Public can read businesses"
  on public.businesses
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Public can read qr_codes" on public.qr_codes;
create policy "Public can read qr_codes"
  on public.qr_codes
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Public can insert scans" on public.scans;
create policy "Public can insert scans"
  on public.scans
  for insert
  to anon, authenticated
  with check (true);

-- Seed businesses. Placeholder logos are intentionally null; the UI renders
-- a branded circle with the business initials.
insert into public.businesses (slug, name, logo_url, brand_color, business_type, headline)
values
  (
    'bella-casa',
    'Bella Casa',
    null,
    '#B45309',
    'restaurant',
    'Your next table treat is waiting.'
  ),
  (
    'luna-boutique',
    'Luna Boutique',
    null,
    '#BE185D',
    'boutique',
    'A little thank-you for stopping by.'
  ),
  (
    'glow-studio',
    'Glow Studio',
    null,
    '#0F766E',
    'service',
    'Your next glow-up is on us.'
  )
on conflict (slug) do nothing;

insert into public.qr_codes (business_id, label, code)
select b.id, seed.label, seed.code
from public.businesses b
join (
  values
    ('Table 1', 'bella-table-1'),
    ('Table 2', 'bella-table-2'),
    ('Counter', 'bella-counter')
) as seed(label, code) on true
where b.slug = 'bella-casa'
on conflict (code) do nothing;

insert into public.qr_codes (business_id, label, code)
select b.id, seed.label, seed.code
from public.businesses b
join (
  values
    ('Fitting Room', 'luna-fitting-room'),
    ('Register', 'luna-register')
) as seed(label, code) on true
where b.slug = 'luna-boutique'
on conflict (code) do nothing;

insert into public.qr_codes (business_id, label, code)
select b.id, seed.label, seed.code
from public.businesses b
join (
  values
    ('Reception', 'glow-reception'),
    ('Waiting Area', 'glow-waiting-area')
) as seed(label, code) on true
where b.slug = 'glow-studio'
on conflict (code) do nothing;

commit;
