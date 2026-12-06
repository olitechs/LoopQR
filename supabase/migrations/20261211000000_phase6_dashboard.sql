-- LoopQR Phase 6: authenticated owner dashboard
--
-- Security model:
--   * Every dashboard table is readable only by members of that business.
--   * Public landing pages keep their narrow anon access (business display
--     columns and active QR codes).
--   * Metrics come from a security-invoker RPC, so Postgres RLS filters the
--     rows the same way it filters direct API requests.
--   * staff_pin_hash never gets a column grant for anon or authenticated.
--   * Team management and PIN changes run inside authenticated Edge Functions
--     with the service role.

begin;

-- ---------------------------------------------------------------------------
-- Profiles + memberships
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  is_platform_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.business_members (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'manager' check (role in ('owner', 'manager')),
  created_at timestamptz not null default now(),
  constraint business_members_business_user_unique unique (business_id, user_id)
);

create index if not exists business_members_user_idx
  on public.business_members (user_id);
create index if not exists business_members_business_idx
  on public.business_members (business_id);

-- A profile is created automatically for every new Auth user.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'display_name', ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), '')
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Membership helpers are SECURITY DEFINER so RLS policies can call them
-- without recursively querying business_members/profiles.
create or replace function public.is_business_member(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    exists (
      select 1
      from public.business_members m
      where m.business_id = p_business_id
        and m.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.is_platform_admin = true
    );
$$;

create or replace function public.is_business_owner(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.business_members m
    where m.business_id = p_business_id
      and m.user_id = auth.uid()
      and m.role = 'owner'
  );
$$;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.is_platform_admin = true
  );
$$;

revoke execute on function public.is_business_member(uuid) from public, anon;
revoke execute on function public.is_business_owner(uuid) from public, anon;
revoke execute on function public.is_platform_admin() from public, anon;
grant execute on function public.is_business_member(uuid) to authenticated;
grant execute on function public.is_business_owner(uuid) to authenticated;
grant execute on function public.is_platform_admin() to authenticated;

-- ---------------------------------------------------------------------------
-- New business/QR columns
-- ---------------------------------------------------------------------------

alter table public.businesses
  add column if not exists staff_pin_changed_at timestamptz;

alter table public.qr_codes
  add column if not exists active boolean not null default true;

alter table public.scans
  add column if not exists customer_id uuid
    references public.customers(id) on delete set null;

create index if not exists qr_codes_business_active_idx
  on public.qr_codes (business_id, active);
create index if not exists scans_customer_created_idx
  on public.scans (customer_id, created_at desc);

-- ---------------------------------------------------------------------------
-- RLS helpers
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.business_members enable row level security;

revoke all on table public.profiles, public.business_members
  from anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (display_name) on table public.profiles to authenticated;
grant select on table public.business_members to authenticated;

drop policy if exists "Members can read their profile" on public.profiles;
create policy "Members can read their profile"
  on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_platform_admin());

drop policy if exists "Members can update their profile" on public.profiles;
create policy "Members can update their profile"
  on public.profiles for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

drop policy if exists "Members can read their memberships" on public.business_members;
create policy "Members can read their memberships"
  on public.business_members for select to authenticated
  using (user_id = auth.uid() or public.is_business_member(business_id));

-- ---------------------------------------------------------------------------
-- Businesses: public display stays public, owner settings need membership
-- ---------------------------------------------------------------------------

revoke select on table public.businesses from anon, authenticated;
grant select (
  id, slug, name, logo_url, brand_color, business_type, headline, created_at
) on public.businesses to anon;
grant select (
  id, slug, name, logo_url, brand_color, business_type, headline, created_at,
  timezone, sms_enabled, email_enabled, quiet_start, quiet_end,
  google_place_id, tripadvisor_url, yelp_url, review_platforms, owner_email,
  owner_notify_low_ratings, staff_pin_changed_at
) on public.businesses to authenticated;
grant update (
  name, logo_url, brand_color, business_type, headline,
  timezone, sms_enabled, email_enabled, quiet_start, quiet_end,
  google_place_id, tripadvisor_url, yelp_url, review_platforms, owner_email,
  owner_notify_low_ratings
) on public.businesses to authenticated;

drop policy if exists "Members can update their business" on public.businesses;
create policy "Members can update their business"
  on public.businesses for update to authenticated
  using (public.is_business_member(id))
  with check (public.is_business_member(id));

-- ---------------------------------------------------------------------------
-- QR codes: public read for active codes, members manage their own
-- ---------------------------------------------------------------------------

grant select on table public.qr_codes to anon, authenticated;
grant insert, update, delete on table public.qr_codes to authenticated;

drop policy if exists "Members can insert qr codes" on public.qr_codes;
create policy "Members can insert qr codes"
  on public.qr_codes for insert to authenticated
  with check (public.is_business_member(business_id));

drop policy if exists "Members can update qr codes" on public.qr_codes;
create policy "Members can update qr codes"
  on public.qr_codes for update to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

drop policy if exists "Members can delete qr codes" on public.qr_codes;
create policy "Members can delete qr codes"
  on public.qr_codes for delete to authenticated
  using (public.is_business_member(business_id));

-- Public pages only look up active codes. Replace the Phase 1 open policy so a
-- deactivated code stops resolving; signed-in members still see every code.
drop policy if exists "Public can read qr_codes" on public.qr_codes;
drop policy if exists "Public can read active qr codes" on public.qr_codes;
create policy "Public can read active qr codes"
  on public.qr_codes for select to anon
  using (active = true);

drop policy if exists "Members can read qr codes" on public.qr_codes;
create policy "Members can read qr codes"
  on public.qr_codes for select to authenticated
  using (public.is_business_member(business_id));

-- ---------------------------------------------------------------------------
-- Scans: members can read their analytics; public insert stays unchanged
-- ---------------------------------------------------------------------------

grant select on table public.scans to authenticated;

drop policy if exists "Members can read scans" on public.scans;
create policy "Members can read scans"
  on public.scans for select to authenticated
  using (public.is_business_member(business_id));

-- ---------------------------------------------------------------------------
-- Customers
-- ---------------------------------------------------------------------------

grant select, delete on table public.customers to authenticated;

drop policy if exists "Members can read customers" on public.customers;
create policy "Members can read customers"
  on public.customers for select to authenticated
  using (public.is_business_member(business_id));

drop policy if exists "Members can delete customers" on public.customers;
create policy "Members can delete customers"
  on public.customers for delete to authenticated
  using (public.is_business_member(business_id));

-- ---------------------------------------------------------------------------
-- Rewards + templates
-- ---------------------------------------------------------------------------

grant select on table public.rewards to authenticated;
grant select, insert, update on table public.reward_templates to authenticated;

drop policy if exists "Members can read rewards" on public.rewards;
create policy "Members can read rewards"
  on public.rewards for select to authenticated
  using (public.is_business_member(business_id));

drop policy if exists "Members can read reward templates" on public.reward_templates;
create policy "Members can read reward templates"
  on public.reward_templates for select to authenticated
  using (public.is_business_member(business_id));

drop policy if exists "Members can insert reward templates" on public.reward_templates;
create policy "Members can insert reward templates"
  on public.reward_templates for insert to authenticated
  with check (public.is_business_member(business_id));

drop policy if exists "Members can update reward templates" on public.reward_templates;
create policy "Members can update reward templates"
  on public.reward_templates for update to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

-- ---------------------------------------------------------------------------
-- Messaging
-- ---------------------------------------------------------------------------

grant select on table public.message_log to authenticated;
grant select, update on table public.automations to authenticated;
grant select, update on table public.message_templates to authenticated;

drop policy if exists "Members can read message log" on public.message_log;
create policy "Members can read message log"
  on public.message_log for select to authenticated
  using (public.is_business_member(business_id));

drop policy if exists "Members can read automations" on public.automations;
create policy "Members can read automations"
  on public.automations for select to authenticated
  using (public.is_business_member(business_id));

drop policy if exists "Members can update automations" on public.automations;
create policy "Members can update automations"
  on public.automations for update to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

drop policy if exists "Members can read message templates" on public.message_templates;
create policy "Members can read message templates"
  on public.message_templates for select to authenticated
  using (public.is_business_member(business_id));

drop policy if exists "Members can update message templates" on public.message_templates;
create policy "Members can update message templates"
  on public.message_templates for update to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

-- ---------------------------------------------------------------------------
-- Feedback
-- ---------------------------------------------------------------------------

grant select on table public.feedback to authenticated;
grant update (status, resolved_at) on table public.feedback to authenticated;

drop policy if exists "Members can read feedback" on public.feedback;
create policy "Members can read feedback"
  on public.feedback for select to authenticated
  using (public.is_business_member(business_id));

drop policy if exists "Members can update feedback" on public.feedback;
create policy "Members can update feedback"
  on public.feedback for update to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

-- ---------------------------------------------------------------------------
-- Dashboard overview RPC (security invoker: RLS applies to every table)
-- ---------------------------------------------------------------------------

create or replace function public.dashboard_overview(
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
with
bounds as (
  select
    p_start as start_at,
    p_end as end_at,
    p_start - (p_end - p_start) as prev_start_at,
    p_start as prev_end_at
),
current_scans as (
  select count(*)::int as value
  from public.scans s, bounds b
  where s.business_id = p_business_id
    and s.created_at >= b.start_at and s.created_at < b.end_at
),
previous_scans as (
  select count(*)::int as value
  from public.scans s, bounds b
  where s.business_id = p_business_id
    and s.created_at >= b.prev_start_at and s.created_at < b.prev_end_at
),
current_signups as (
  select count(*)::int as value
  from public.customers c, bounds b
  where c.business_id = p_business_id
    and c.created_at >= b.start_at and c.created_at < b.end_at
),
previous_signups as (
  select count(*)::int as value
  from public.customers c, bounds b
  where c.business_id = p_business_id
    and c.created_at >= b.prev_start_at and c.created_at < b.prev_end_at
),
current_issued as (
  select count(*)::int as value
  from public.rewards r, bounds b
  where r.business_id = p_business_id
    and r.issued_at >= b.start_at and r.issued_at < b.end_at
),
previous_issued as (
  select count(*)::int as value
  from public.rewards r, bounds b
  where r.business_id = p_business_id
    and r.issued_at >= b.prev_start_at and r.issued_at < b.prev_end_at
),
current_redeemed as (
  select count(*)::int as value
  from public.rewards r, bounds b
  where r.business_id = p_business_id
    and r.redeemed_at >= b.start_at and r.redeemed_at < b.end_at
),
previous_redeemed as (
  select count(*)::int as value
  from public.rewards r, bounds b
  where r.business_id = p_business_id
    and r.redeemed_at >= b.prev_start_at and r.redeemed_at < b.prev_end_at
),
customer_snapshot as (
  select
    count(*)::int as total,
    count(*) filter (where c.visit_count >= 2)::int as repeat
  from public.customers c
  where c.business_id = p_business_id
),
current_feedback as (
  select
    count(*)::int as count,
    avg(f.rating)::numeric as avg_rating
  from public.feedback f, bounds b
  where f.business_id = p_business_id
    and f.created_at >= b.start_at and f.created_at < b.end_at
),
previous_feedback as (
  select
    count(*)::int as count,
    avg(f.rating)::numeric as avg_rating
  from public.feedback f, bounds b
  where f.business_id = p_business_id
    and f.created_at >= b.prev_start_at and f.created_at < b.prev_end_at
),
current_messages as (
  select
    count(*) filter (where m.status = 'sent')::int as sent,
    count(*) filter (where m.status = 'failed')::int as failed
  from public.message_log m, bounds b
  where m.business_id = p_business_id
    and m.created_at >= b.start_at and m.created_at < b.end_at
),
previous_messages as (
  select count(*) filter (where m.status = 'sent')::int as sent
  from public.message_log m, bounds b
  where m.business_id = p_business_id
    and m.created_at >= b.prev_start_at and m.created_at < b.prev_end_at
),
day_series as (
  select generate_series(
    b.start_at::date,
    (b.end_at - interval '1 second')::date,
    interval '1 day'
  )::date as day
  from bounds b
),
scan_series as (
  select s.created_at::date as day, count(*)::int as value
  from public.scans s, bounds b
  where s.business_id = p_business_id
    and s.created_at >= b.start_at and s.created_at < b.end_at
  group by 1
),
signup_series as (
  select c.created_at::date as day, count(*)::int as value
  from public.customers c, bounds b
  where c.business_id = p_business_id
    and c.created_at >= b.start_at and c.created_at < b.end_at
  group by 1
),
issued_series as (
  select r.issued_at::date as day, count(*)::int as value
  from public.rewards r, bounds b
  where r.business_id = p_business_id
    and r.issued_at >= b.start_at and r.issued_at < b.end_at
  group by 1
),
redeemed_series as (
  select r.redeemed_at::date as day, count(*)::int as value
  from public.rewards r, bounds b
  where r.business_id = p_business_id
    and r.redeemed_at >= b.start_at and r.redeemed_at < b.end_at
  group by 1
),
qr_series as (
  select
    coalesce(q.label, 'Direct link') as label,
    count(*)::int as scans
  from public.scans s
  left join public.qr_codes q on q.id = s.qr_code_id
  , bounds b
  where s.business_id = p_business_id
    and s.created_at >= b.start_at and s.created_at < b.end_at
  group by 1
  order by scans desc
  limit 8
),
low_ratings as (
  select jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc) as items
  from (
    select
      f.id,
      f.rating,
      f.comment,
      f.created_at,
      c.first_name as customer_first_name
    from public.feedback f
    left join public.customers c on c.id = f.customer_id
    where f.business_id = p_business_id
      and f.status = 'new'
      and f.rating <= 3
    order by f.created_at desc
    limit 5
  ) x
),
expiring_rewards as (
  select jsonb_agg(row_to_json(x)::jsonb order by x.expires_at asc) as items
  from (
    select
      r.id,
      r.code,
      r.expires_at,
      t.title,
      c.first_name as customer_first_name
    from public.rewards r
    left join public.reward_templates t on t.id = r.template_id
    left join public.customers c on c.id = r.customer_id
    where r.business_id = p_business_id
      and r.status = 'active'
      and r.expires_at >= now()
      and r.expires_at < now() + interval '3 days'
    order by r.expires_at asc
    limit 5
  ) x
),
failed_messages as (
  select jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc) as items
  from (
    select
      m.id,
      m.channel,
      m.to_address,
      m.error,
      m.created_at,
      c.first_name as customer_first_name
    from public.message_log m
    left join public.customers c on c.id = m.customer_id
    where m.business_id = p_business_id
      and m.status = 'failed'
      and m.created_at >= now() - interval '7 days'
    order by m.created_at desc
    limit 5
  ) x
)
select jsonb_build_object(
  'current', jsonb_build_object(
    'scans', (select value from current_scans),
    'signups', (select value from current_signups),
    'scan_to_signup_rate', case
      when (select value from current_scans) > 0
        then round(((select value from current_signups)::numeric / (select value from current_scans)) * 100, 1)
      else null end,
    'rewards_issued', (select value from current_issued),
    'rewards_redeemed', (select value from current_redeemed),
    'redemption_rate', case
      when (select value from current_issued) > 0
        then round(((select value from current_redeemed)::numeric / (select value from current_issued)) * 100, 1)
      else null end,
    'customers_total', (select total from customer_snapshot),
    'repeat_customers', (select repeat from customer_snapshot),
    'repeat_visit_rate', case
      when (select total from customer_snapshot) > 0
        then round(((select repeat from customer_snapshot)::numeric / (select total from customer_snapshot)) * 100, 1)
      else null end,
    'average_rating', (select round(avg_rating, 2) from current_feedback),
    'feedback_count', (select count from current_feedback),
    'messages_sent', (select sent from current_messages),
    'messages_failed', (select failed from current_messages)
  ),
  'previous', jsonb_build_object(
    'scans', (select value from previous_scans),
    'signups', (select value from previous_signups),
    'scan_to_signup_rate', case
      when (select value from previous_scans) > 0
        then round(((select value from previous_signups)::numeric / (select value from previous_scans)) * 100, 1)
      else null end,
    'rewards_issued', (select value from previous_issued),
    'rewards_redeemed', (select value from previous_redeemed),
    'redemption_rate', case
      when (select value from previous_issued) > 0
        then round(((select value from previous_redeemed)::numeric / (select value from previous_issued)) * 100, 1)
      else null end,
    'average_rating', (select round(avg_rating, 2) from previous_feedback),
    'feedback_count', (select count from previous_feedback),
    'messages_sent', (select sent from previous_messages)
  ),
  'series', coalesce((
    select jsonb_agg(jsonb_build_object(
      'date', d.day,
      'scans', coalesce(ss.value, 0),
      'signups', coalesce(su.value, 0)
    ) order by d.day)
    from day_series d
    left join scan_series ss on ss.day = d.day
    left join signup_series su on su.day = d.day
  ), '[]'::jsonb),
  'rewards_series', coalesce((
    select jsonb_agg(jsonb_build_object(
      'date', d.day,
      'issued', coalesce(i.value, 0),
      'redeemed', coalesce(r.value, 0)
    ) order by d.day)
    from day_series d
    left join issued_series i on i.day = d.day
    left join redeemed_series r on r.day = d.day
  ), '[]'::jsonb),
  'qr_scans', coalesce((select jsonb_agg(jsonb_build_object('label', label, 'scans', scans)) from qr_series), '[]'::jsonb),
  'needs_attention', jsonb_build_object(
    'low_ratings', coalesce((select items from low_ratings), '[]'::jsonb),
    'expiring_rewards', coalesce((select items from expiring_rewards), '[]'::jsonb),
    'failed_messages', coalesce((select items from failed_messages), '[]'::jsonb)
  )
);
$$;

revoke execute on function public.dashboard_overview(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.dashboard_overview(uuid, timestamptz, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- Logo storage
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'business-logos',
  'business-logos',
  true,
  1048576,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set public = true,
    file_size_limit = 1048576,
    allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];

drop policy if exists "Public can read business logos" on storage.objects;
create policy "Public can read business logos"
  on storage.objects for select to public
  using (bucket_id = 'business-logos');

drop policy if exists "Members can upload business logos" on storage.objects;
create policy "Members can upload business logos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'business-logos'
    and public.is_business_member((storage.foldername(name))[1]::uuid)
  );

drop policy if exists "Members can update business logos" on storage.objects;
create policy "Members can update business logos"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'business-logos'
    and public.is_business_member((storage.foldername(name))[1]::uuid)
  )
  with check (
    bucket_id = 'business-logos'
    and public.is_business_member((storage.foldername(name))[1]::uuid)
  );

drop policy if exists "Members can delete business logos" on storage.objects;
create policy "Members can delete business logos"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'business-logos'
    and public.is_business_member((storage.foldername(name))[1]::uuid)
  );

-- Realtime is optional; the dashboard uses it for the low-rating chime.
do $$
begin
  alter publication supabase_realtime add table public.feedback;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;

notify pgrst, 'reload schema';

commit;

-- ---------------------------------------------------------------------------
-- First owner setup (run once, in the SQL editor)
--
-- 1. Create an Auth user in Authentication > Users (email + password).
-- 2. Copy the user's UUID and run:
--
--    insert into public.business_members (business_id, user_id, role)
--    select b.id, '<auth-user-id>', 'owner'
--    from public.businesses b
--    where b.slug = 'visiwa-beach-restaurant'
--    on conflict (business_id, user_id) do nothing;
--
-- 3. Optional platform admin:
--
--    update public.profiles
--    set is_platform_admin = true
--    where id = '<auth-user-id>';
--
-- Managers are invited from Dashboard > Settings after the owner signs in.
-- ---------------------------------------------------------------------------
