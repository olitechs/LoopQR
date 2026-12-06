-- LoopQR Phase 5: post-visit review flow
--
-- Security model:
--   * review_tokens and feedback have RLS enabled, no public policies, and no
--     privileges for anon/authenticated. Every read/write goes through a
--     service-role Edge Function.
--   * businesses keeps its Phase 3 column-level public grant. The new review
--     settings (google_place_id, URLs, owner_email, notify toggle) are never
--     exposed to the anon key.
--   * Public endpoints return business display data and the customer's first
--     name only. Phone and email never leave the service role except in the
--     owner-only low-rating email.

begin;

-- ---------------------------------------------------------------------------
-- Business review settings
-- ---------------------------------------------------------------------------

alter table public.businesses
  add column if not exists google_place_id text,
  add column if not exists tripadvisor_url text,
  add column if not exists yelp_url text,
  add column if not exists review_platforms text[] not null default '{google}',
  add column if not exists owner_email text,
  add column if not exists owner_notify_low_ratings boolean not null default true;

alter table public.businesses
  drop constraint if exists businesses_review_platforms_valid;
alter table public.businesses
  add constraint businesses_review_platforms_valid
  check (review_platforms <@ array['google','tripadvisor','yelp']::text[]);

alter table public.businesses
  drop constraint if exists businesses_owner_email_format;
alter table public.businesses
  add constraint businesses_owner_email_format
  check (
    owner_email is null
    or owner_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  );

-- Before Phase 5, Phase 3 replaced the table-wide public grant with explicit
-- display columns. Re-assert it after adding columns so owner_email and the
-- review settings can never be selected with the anon key.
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
-- Review tokens
-- ---------------------------------------------------------------------------

create table if not exists public.review_tokens (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  reward_id uuid references public.rewards(id) on delete set null,
  token text not null unique
    check (token ~ '^[A-Za-z0-9_-]{32,128}$'),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  constraint review_tokens_expiry_after_creation
    check (expires_at > created_at)
);

create index if not exists review_tokens_token_idx
  on public.review_tokens (token);
create index if not exists review_tokens_business_created_idx
  on public.review_tokens (business_id, created_at desc);
create index if not exists review_tokens_customer_created_idx
  on public.review_tokens (customer_id, created_at desc);

-- One stable review link per redeemed reward. Retries reuse the token instead
-- of creating a second link for the same visit.
create unique index if not exists review_tokens_reward_unique
  on public.review_tokens (reward_id)
  where reward_id is not null;

-- ---------------------------------------------------------------------------
-- Feedback
-- ---------------------------------------------------------------------------

create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  reward_id uuid references public.rewards(id) on delete set null,
  token_id uuid not null unique
    references public.review_tokens(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text,
  contact_ok boolean not null default false,
  platform_clicked text
    check (platform_clicked is null
      or platform_clicked in ('google', 'tripadvisor', 'yelp')),
  status text not null default 'new'
    check (status in ('new', 'in_progress', 'resolved')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index if not exists feedback_business_created_idx
  on public.feedback (business_id, created_at desc);
create index if not exists feedback_status_created_idx
  on public.feedback (status, created_at desc);
create index if not exists feedback_rating_created_idx
  on public.feedback (rating, created_at desc);

-- ---------------------------------------------------------------------------
-- RLS / privileges
-- ---------------------------------------------------------------------------

alter table public.review_tokens enable row level security;
alter table public.feedback enable row level security;

revoke all on table public.review_tokens, public.feedback
  from anon, authenticated;

grant usage on schema public to service_role;
grant all on table public.review_tokens, public.feedback to service_role;

-- ---------------------------------------------------------------------------
-- Activate the review request automation
--
-- Review requests are transactional (is_marketing = false), but send-message
-- still applies consent, opt-outs, channel settings, and quiet hours.
-- Delay: 3 hours after a restaurant visit, 24 hours for boutique/service.
-- ---------------------------------------------------------------------------

insert into public.message_templates
  (business_id, key, channel, subject, body, active)
select
  b.id,
  'review_request',
  'sms',
  null,
  'Hi {{first_name}}, how was your visit to {{business_name}}? Tell us in 10 seconds: {{review_link}} Reply STOP to opt out.',
  true
from public.businesses b
on conflict (business_id, key, channel) do update
set
  subject = excluded.subject,
  body = excluded.body,
  active = true;

update public.message_templates
set active = true,
    body = 'Hi {{first_name}}, thanks for visiting {{business_name}}. How was it? Tell us in 10 seconds: {{review_link}}'
where key = 'review_request' and channel = 'email';

insert into public.automations
  (business_id, key, name, trigger_type, delay_value, delay_unit,
   channel, template_key, is_marketing, active)
select
  b.id,
  'review_request',
  'Review request SMS',
  'after_redeem',
  case b.business_type when 'restaurant' then 3 else 24 end,
  'hours',
  'sms',
  'review_request',
  false,
  true
from public.businesses b
on conflict (business_id, key, channel) do update
set
  name = excluded.name,
  trigger_type = 'after_redeem',
  delay_value = excluded.delay_value,
  delay_unit = 'hours',
  template_key = 'review_request',
  is_marketing = false,
  active = true;

insert into public.automations
  (business_id, key, name, trigger_type, delay_value, delay_unit,
   channel, template_key, is_marketing, active)
select
  b.id,
  'review_request',
  'Review request email',
  'after_redeem',
  case b.business_type when 'restaurant' then 3 else 24 end,
  'hours',
  'email',
  'review_request',
  false,
  true
from public.businesses b
on conflict (business_id, key, channel) do update
set
  name = excluded.name,
  trigger_type = 'after_redeem',
  delay_value = excluded.delay_value,
  delay_unit = 'hours',
  template_key = 'review_request',
  is_marketing = false,
  active = true;

-- ---------------------------------------------------------------------------
-- Review settings
--
-- No demo review URLs or place IDs are seeded. The real business's review
-- settings are left empty until the owner adds them in Dashboard → Reviews
-- (and are reset in 20261220000000_real_business_setup.sql).
-- ---------------------------------------------------------------------------

notify pgrst, 'reload schema';

commit;
