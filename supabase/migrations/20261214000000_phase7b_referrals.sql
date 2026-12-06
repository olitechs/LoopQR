-- LoopQR Phase 7b: Referral program. Additive. No POS.
--
-- customers referral fields + referral_settings + referrals.
-- RLS: members manage own business; public has no direct access; Edge
-- Functions use service role for public paths. Never expose private data;
-- public endpoints expose only referrer first name.

begin;

-- ---------------------------------------------------------------------------
-- customers additions
-- ---------------------------------------------------------------------------

alter table public.customers add column if not exists referral_code text;
alter table public.customers add column if not exists referred_by_customer_id uuid references public.customers (id) on delete set null;
alter table public.customers add column if not exists referral_count int not null default 0;

-- unique per business? referral_code UNIQUE (8 chars A-Z2-9 excl 0,O,1,I,L).
-- Customers table is per-business; uniqueness enforced globally + per business.
create unique index if not exists customers_referral_code_uidx on public.customers (referral_code) where referral_code is not null;

-- referral code alphabet: A-Z 2-9 excluding 0,O,1,I,L  (23 chars)
create or replace function public.generate_referral_code()
returns text
language plpgsql
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; -- no 0,O,1,I,L
  code text;
  attempts int := 0;
begin
  loop
    code := '';
    for i in 1..8 loop
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.customers where referral_code = code);
    attempts := attempts + 1;
    if attempts > 20 then
      raise exception 'could not generate unique referral_code';
    end if;
  end loop;
  return code;
end;
$$;

-- Backfill existing customers.
update public.customers
set referral_code = public.generate_referral_code()
where referral_code is null;

-- Assign on insert.
create or replace function public.assign_referral_code()
returns trigger
language plpgsql
as $$
begin
  if new.referral_code is null then
    new.referral_code := public.generate_referral_code();
  end if;
  return new;
end;
$$;

drop trigger if exists customers_assign_referral_code on public.customers;
create trigger customers_assign_referral_code before insert on public.customers
  for each row execute function public.assign_referral_code();

-- ---------------------------------------------------------------------------
-- referral_settings
-- ---------------------------------------------------------------------------

create table if not exists public.referral_settings (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  enabled boolean not null default false,
  referrer_template_id uuid references public.reward_templates (id) on delete set null,
  friend_template_id uuid references public.reward_templates (id) on delete set null,
  trigger text not null default 'friend_first_redemption'
    check (trigger in ('friend_signup', 'friend_first_redemption')),
  max_rewards_per_referrer int not null default 10,
  message_copy text,
  updated_at timestamptz not null default now()
);

drop trigger if exists referral_settings_touch on public.referral_settings;
create trigger referral_settings_touch before update on public.referral_settings
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- referrals
-- ---------------------------------------------------------------------------

create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  referrer_id uuid not null references public.customers (id) on delete cascade,
  friend_id uuid not null references public.customers (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'qualified', 'rewarded', 'rejected')),
  reject_reason text,
  referrer_reward_id uuid references public.rewards (id) on delete set null,
  friend_reward_id uuid references public.rewards (id) on delete set null,
  created_at timestamptz not null default now(),
  qualified_at timestamptz
);

-- A friend can only ever be referred once per business.
create unique index if not exists referrals_business_friend_uidx on public.referrals (business_id, friend_id);
create index if not exists referrals_business_referrer_idx on public.referrals (business_id, referrer_id, status);

-- ---------------------------------------------------------------------------
-- referral rate-limit / abuse log (salted hash; never raw IP)
-- ---------------------------------------------------------------------------

create table if not exists public.referral_abuse_log (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses (id) on delete cascade,
  kind text not null check (kind in ('ip', 'device', 'self', 'duplicate', 'cap', 'invalid', 'other')),
  key_hash text not null,
  created_at timestamptz not null default now()
);
create index if not exists referral_abuse_log_idx on public.referral_abuse_log (business_id, kind, key_hash, created_at desc);

-- ---------------------------------------------------------------------------
-- message templates + automation for referral
-- ---------------------------------------------------------------------------

-- referral message templates + automation. Seed per business.
insert into public.message_templates (business_id, key, channel, subject, body, active)
select b.id, 'referral_reward_referrer', ch, subj, body, true
from public.businesses b
cross join (values
  ('sms', null, 'Your friend joined! You earned a reward. Redeem at {{reward_link}}'),
  ('email', 'You earned a referral reward', 'Hi {{first_name}}, your friend joined. You earned a reward. Redeem at {{reward_link}}')
) as v(ch, subj, body)
on conflict do nothing;

insert into public.message_templates (business_id, key, channel, subject, body, active)
select b.id, 'referral_reward_friend', ch, subj, body, true
from public.businesses b
cross join (values
  ('sms', null, 'Welcome! You earned a bonus reward. Redeem at {{reward_link}}'),
  ('email', 'Your bonus reward', 'Hi {{first_name}}, you earned a bonus reward. Redeem at {{reward_link}}')
) as v(ch, subj, body)
on conflict do nothing;

-- The automations trigger check predates referrals; allow the
-- first_redemption trigger used by refer_a_friend below.
alter table public.automations drop constraint if exists automations_trigger_type_check;
alter table public.automations add constraint automations_trigger_type_check
  check (trigger_type in (
    'immediate',
    'before_expiry',
    'inactive_days',
    'before_birthday',
    'after_redeem',
    'first_redemption'
  ));

-- refer_a_friend automation: marketing, OFF by default, sent once 2 days after first redemption.
insert into public.automations (business_id, key, name, trigger_type, delay_value, delay_unit, channel, template_key, is_marketing, active)
select b.id, 'refer_a_friend', 'Refer a friend', 'first_redemption', 2, 'days', ch, 'refer_a_friend', true, false
from public.businesses b
cross join (values ('sms'), ('email')) as v(ch)
on conflict do nothing;

insert into public.message_templates (business_id, key, channel, subject, body, active)
select b.id, 'refer_a_friend', ch, subj, body, true
from public.businesses b
cross join (values
  ('sms', null, 'Share your link and you both get a reward: {{reward_link}}'),
  ('email', 'Bring a friend', 'Share your link and you both get a reward: {{reward_link}}')
) as v(ch, subj, body)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Seed referral reward templates by business type (both parties), + disabled settings
-- ---------------------------------------------------------------------------

with seeded as (
  insert into public.reward_templates (business_id, title, description, type, value, valid_days, terms, active, created_at)
  select b.id,
    case b.business_type
      when 'restaurant' then 'Free dessert'
      when 'boutique' then '15% off'
      when 'service' then 'Free add-on'
      else 'Free reward'
    end,
    'Referral reward',
    case b.business_type
      when 'boutique' then 'percent'
      else 'free_item'
    end,
    case when b.business_type = 'boutique' then 15 else null end,
    30,
    'One per customer.',
    true,
    now() - interval '1 second'
  from public.businesses b
  where not exists (
    select 1 from public.reward_templates t
    where t.business_id = b.id and t.description = 'Referral reward'
  )
  returning id, business_id
)
insert into public.referral_settings (business_id, enabled, trigger, max_rewards_per_referrer)
select business_id, false, 'friend_first_redemption', 10 from seeded
on conflict (business_id) do nothing;

insert into public.referral_settings (business_id, enabled, trigger, max_rewards_per_referrer)
select id, false, 'friend_first_redemption', 10 from public.businesses
on conflict (business_id) do nothing;

-- Point referrer/friend template ids at the seeded referral template.
update public.referral_settings rs
set referrer_template_id = t.id, friend_template_id = t.id
from public.reward_templates t
where t.business_id = rs.business_id
  and t.description = 'Referral reward'
  and rs.referrer_template_id is null;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.referral_settings enable row level security;
alter table public.referrals enable row level security;
alter table public.referral_abuse_log enable row level security;

revoke all on table public.referral_settings, public.referrals, public.referral_abuse_log from public, anon;

create policy "Members manage referral_settings" on public.referral_settings
  for all to authenticated using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));
create policy "Members manage referrals" on public.referrals
  for all to authenticated using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));
create policy "Members read referral_abuse_log" on public.referral_abuse_log
  for select to authenticated using (public.is_business_member(business_id));

grant select, insert, update, delete on table public.referral_settings to authenticated;
grant select, insert, update, delete on table public.referrals to authenticated;
grant select on table public.referral_abuse_log to authenticated;

create or replace function public.increment_referral_count(p_customer_id uuid)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.customers set referral_count = referral_count + 1 where id = p_customer_id;
$$;
revoke execute on function public.increment_referral_count(uuid) from public, anon;
grant execute on function public.increment_referral_count(uuid) to authenticated, service_role;

commit;
