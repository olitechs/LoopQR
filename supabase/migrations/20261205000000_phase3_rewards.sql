-- LoopQR — Phase 3: reward engine
--
-- Security model:
--   * No public policies or privileges on reward_templates, rewards, or the
--     infrastructure rate-limit table.
--   * businesses keeps its public SELECT policy, but the public roles only get
--     column-level SELECT on the display columns. staff_pin_hash is never
--     readable with the anon key.
--   * All reward reads/writes happen inside Edge Functions using the
--     service-role key.

begin;

-- ---------------------------------------------------------------------------
-- Staff PIN
-- ---------------------------------------------------------------------------

alter table public.businesses
  add column if not exists staff_pin_hash text;

-- Phase 1 granted table-wide SELECT. Replace it with column grants so the PIN
-- hash cannot be selected, even with `select=*`.
revoke select on table public.businesses from anon, authenticated;
grant select (
  id,
  slug,
  name,
  logo_url,
  brand_color,
  business_type,
  headline,
  created_at
) on public.businesses to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Reward templates
-- ---------------------------------------------------------------------------

create table if not exists public.reward_templates (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  title text not null,
  description text,
  type text not null
    check (type in ('free_item', 'percent', 'amount', 'custom')),
  value numeric,
  valid_days integer not null default 14
    check (valid_days between 1 and 365),
  terms text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists reward_templates_business_active_idx
  on public.reward_templates (business_id, active);

-- ---------------------------------------------------------------------------
-- Issued rewards
-- ---------------------------------------------------------------------------

create table if not exists public.rewards (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  template_id uuid references public.reward_templates(id) on delete set null,
  code text not null unique
    check (code ~ '^[A-Z]{2}-[A-HJ-KM-NP-Z2-9]{4}$'),
  status text not null default 'active'
    check (status in ('active', 'redeemed', 'expired')),
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  redeemed_at timestamptz,
  redeemed_by text,
  constraint rewards_redeemed_at_required
    check (status <> 'redeemed' or redeemed_at is not null),
  constraint rewards_expiry_after_issue
    check (expires_at > issued_at)
);

create index if not exists rewards_business_status_idx
  on public.rewards (business_id, status);

create index if not exists rewards_customer_idx
  on public.rewards (customer_id);

-- Safety net for the "one welcome reward per customer" rule. The function
-- checks for existing rewards before issuing, and this index closes the
-- concurrent-first-submission window. A future campaign can still issue a
-- reward from a different template.
create unique index if not exists rewards_customer_template_unique
  on public.rewards (customer_id, template_id)
  where template_id is not null;

-- ---------------------------------------------------------------------------
-- Edge Function rate limiting (hashed IPs only, not tenant-scoped)
-- ---------------------------------------------------------------------------

create table if not exists public.function_rate_attempts (
  id bigint generated always as identity primary key,
  scope text not null,
  ip_hash text not null,
  success boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists function_rate_attempts_key_idx
  on public.function_rate_attempts (scope, ip_hash, created_at desc);

-- ---------------------------------------------------------------------------
-- RLS / privileges
-- ---------------------------------------------------------------------------

alter table public.reward_templates enable row level security;
alter table public.rewards enable row level security;
alter table public.function_rate_attempts enable row level security;

revoke all on table public.reward_templates, public.rewards,
  public.function_rate_attempts
  from anon, authenticated;

grant usage on schema public to service_role;
grant all on table public.businesses, public.qr_codes to service_role;
grant all on table public.reward_templates, public.rewards,
  public.function_rate_attempts
  to service_role;

-- ---------------------------------------------------------------------------
-- Reward templates
--
-- No demo templates are seeded by this migration. The real business's
-- template is seeded in 20261220000000_real_business_setup.sql, and additional
-- businesses get a template through the dashboard.
-- ---------------------------------------------------------------------------

-- Staff PINs are deliberately not seeded. Set a real PIN in Dashboard →
-- Settings (or with scripts/hash-staff-pin.mjs) before using staff redemption.

notify pgrst, 'reload schema';

commit;
