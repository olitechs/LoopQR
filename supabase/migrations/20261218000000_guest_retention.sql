-- LoopQR Guest Retention (visit strikes + guest dashboard). Additive.
-- Phase 1A + 1B + 1C. Existing routes/RLS not touched except confirming
-- no public read on customers; dashboard_token is server-generated.

begin;

-- ---------------------------------------------------------------------------
-- 1A reward_templates.visits_required + milestone copy
-- ---------------------------------------------------------------------------

alter table public.reward_templates
  add column if not exists visits_required integer default 5 check (visits_required > 0);

alter table public.reward_templates
  add column if not exists milestone_title text;

alter table public.reward_templates
  add column if not exists milestone_description text;

-- Seed existing templates. NULL = no stamp-card mechanic.
update public.reward_templates
  set visits_required = 5
  where visits_required is null;

-- ---------------------------------------------------------------------------
-- 1B customers.dashboard_token (HMAC-SHA256 hex) + expiry
-- ---------------------------------------------------------------------------

alter table public.customers
  add column if not exists dashboard_token text unique;

alter table public.customers
  add column if not exists dashboard_token_expires_at timestamptz;

-- ---------------------------------------------------------------------------
-- 1C RLS: no anon read on customers; no public read.
-- dashboard_token is never readable via anon. Service-role Edge Functions
-- validate it; it is not returned by get-customer-dashboard.
-- ---------------------------------------------------------------------------

revoke all on table public.customers from anon;
revoke select on table public.customers from anon;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'customers'
      and policyname = 'No public read on customers'
  ) then
    create policy "No public read on customers"
      on public.customers for select using (false);
  end if;
end $$;

commit;
