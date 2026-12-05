-- LoopQR Super Admin (platform operator) layer.
--
-- Additive on top of Phase 8 billing. The existing schema is reused:
--   * profiles.is_platform_admin is the super-admin flag (no duplicate roles)
--   * plans / subscriptions / usage_counters stay the billing source of truth
--   * plan limits stay in plans.limits (jsonb)
--
-- New in this migration:
--   * businesses.suspended + audit columns
--   * subscriptions.billing_cycle + notes (admin metadata)
--   * invoices (manual/platform invoices; Stripe invoices remain in Stripe)
--   * platform_audit_log (who changed what)
--   * wider plan-key check so super admins can add plans beyond starter/growth/pro

begin;

-- ---------------------------------------------------------------------------
-- Businesses: suspension state (writes go through super-update-business)
-- ---------------------------------------------------------------------------

alter table public.businesses
  add column if not exists suspended boolean not null default false,
  add column if not exists suspended_at timestamptz,
  add column if not exists suspended_by uuid references auth.users(id) on delete set null;

create index if not exists businesses_suspended_idx
  on public.businesses (suspended);

-- Super admins read via the service role. Owners may see their own suspension
-- state, but cannot change it.
grant select (suspended, suspended_at) on public.businesses to authenticated;

-- ---------------------------------------------------------------------------
-- Subscriptions: admin metadata (billing cycle + notes)
-- ---------------------------------------------------------------------------

alter table public.subscriptions
  add column if not exists billing_cycle text not null default 'monthly'
    check (billing_cycle in ('monthly', 'yearly', 'manual')),
  add column if not exists notes text;

-- ---------------------------------------------------------------------------
-- Plan keys: allow super admins to add plans without breaking entitlements.
-- Limits stay in plans.limits, so new plans are still enforced server-side.
-- ---------------------------------------------------------------------------

alter table public.plans drop constraint if exists plans_key_check;
alter table public.plans
  add constraint plans_key_check
  check (key ~ '^[a-z0-9][a-z0-9_-]{0,40}$');

alter table public.subscriptions drop constraint if exists subscriptions_plan_key_check;
alter table public.subscriptions
  add constraint subscriptions_plan_key_check
  check (plan_key ~ '^[a-z0-9][a-z0-9_-]{0,40}$');

-- ---------------------------------------------------------------------------
-- Plans RLS. Split the anonymous and authenticated branches so anon never has
-- to evaluate public.is_platform_admin() (anon has no EXECUTE grant on it).
-- Anonymous callers still see active plans; authenticated admins see all.
-- ---------------------------------------------------------------------------

drop policy if exists "Anyone can read active plans" on public.plans;
drop policy if exists "Anon read active plans" on public.plans;
drop policy if exists "Authenticated read plans" on public.plans;

create policy "Anon read active plans"
  on public.plans for select to anon
  using (active = true);

create policy "Authenticated read plans"
  on public.plans for select to authenticated
  using (active = true or public.is_platform_admin());

-- ---------------------------------------------------------------------------
-- Invoices (manual/platform invoices)
-- ---------------------------------------------------------------------------

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid references public.subscriptions(id) on delete set null,
  business_id uuid not null references public.businesses(id) on delete cascade,
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null default 'USD' check (char_length(currency) = 3),
  status text not null default 'open'
    check (status in ('draft', 'open', 'paid', 'void', 'uncollectable')),
  due_at timestamptz,
  paid_at timestamptz,
  invoice_number text,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists invoices_business_created_idx
  on public.invoices (business_id, created_at desc);
create index if not exists invoices_status_created_idx
  on public.invoices (status, created_at desc);
create unique index if not exists invoices_invoice_number_idx
  on public.invoices (invoice_number)
  where invoice_number is not null;

-- ---------------------------------------------------------------------------
-- Platform audit log
-- ---------------------------------------------------------------------------

create table if not exists public.platform_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists platform_audit_log_created_idx
  on public.platform_audit_log (created_at desc);
create index if not exists platform_audit_log_target_idx
  on public.platform_audit_log (target_type, target_id, created_at desc);

-- ---------------------------------------------------------------------------
-- RLS + grants
-- ---------------------------------------------------------------------------

alter table public.invoices enable row level security;
alter table public.platform_audit_log enable row level security;

revoke all on table public.invoices from anon, authenticated;
revoke all on table public.platform_audit_log from anon, authenticated;

grant select, insert, update, delete on table public.invoices to authenticated;
grant select on table public.platform_audit_log to authenticated;
grant all on table public.invoices, public.platform_audit_log to service_role;

drop policy if exists "Super admins manage invoices" on public.invoices;
create policy "Super admins manage invoices"
  on public.invoices for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists "Owners read own invoices" on public.invoices;
create policy "Owners read own invoices"
  on public.invoices for select to authenticated
  using (
    exists (
      select 1
      from public.business_members m
      where m.business_id = invoices.business_id
        and m.user_id = auth.uid()
    )
  );

drop policy if exists "Super admins read audit log" on public.platform_audit_log;
create policy "Super admins read audit log"
  on public.platform_audit_log for select to authenticated
  using (public.is_platform_admin());

comment on table public.invoices is
  'Manual/platform invoices. Stripe invoices stay in Stripe; this is the operator ledger and owner-visible record.';
comment on table public.platform_audit_log is
  'Append-only audit trail for super-admin writes (plan, subscription, suspension, invoice).';

commit;
