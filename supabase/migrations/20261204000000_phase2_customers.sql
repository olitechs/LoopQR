-- LoopQR — Phase 2: customers + submission rate limiting
--
-- Customer writes are service-role only. The public browser never gets SELECT
-- or INSERT privileges on these tables; the register-customer Edge Function
-- validates requests and writes with the service-role key.

begin;

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  first_name text not null,
  phone text not null
    check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  email text,
  birthday_month smallint
    check (birthday_month between 1 and 12),
  birthday_day smallint
    check (birthday_day between 1 and 31),
  source_qr_id uuid references public.qr_codes(id) on delete set null,
  consent_sms boolean not null default false,
  consent_email boolean not null default false,
  consent_at timestamptz,
  consent_text text,
  visit_count integer not null default 1
    check (visit_count >= 1),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  constraint customers_business_phone_unique unique (business_id, phone),
  constraint customers_birthday_pair
    check (
      (birthday_month is null and birthday_day is null)
      or (birthday_month is not null and birthday_day is not null)
    )
);

create index if not exists customers_business_id_idx
  on public.customers (business_id);

create index if not exists customers_last_seen_at_idx
  on public.customers (business_id, last_seen_at desc);

-- Infrastructure table for the Edge Function's rate limiter. It is
-- intentionally not tenant-scoped: the limit is per IP across the project.
create table if not exists public.customer_submission_attempts (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  created_at timestamptz not null default now()
);

create index if not exists customer_submission_attempts_ip_time_idx
  on public.customer_submission_attempts (ip_hash, created_at desc);

alter table public.customers enable row level security;
alter table public.customer_submission_attempts enable row level security;

-- No public policies. The service role bypasses RLS and is used only inside
-- the Edge Function.
revoke all on table public.customers, public.customer_submission_attempts
  from anon, authenticated;

grant usage on schema public to service_role;
grant all on table public.customers, public.customer_submission_attempts
  to service_role;

commit;
