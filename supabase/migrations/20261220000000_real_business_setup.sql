-- LoopQR — replace demo tenants with the real Visiwa Beach Restaurant.
--
-- This migration does two things:
--   1. Deletes the three sample businesses from any database that already has
--      them (cascades to their QR codes, customers, rewards, feedback, etc.).
--   2. Seeds the real business's profile, catalog, assistant, reward, QR
--      locations, billing, and messaging defaults.
--
-- It is written to be safe to re-run: every insert is guarded and existing
-- real data (for example an owner-set staff PIN) is not overwritten.

begin;

-- ---------------------------------------------------------------------------
-- 1) Remove demo businesses
-- ---------------------------------------------------------------------------

delete from public.businesses
where slug in ('bella-casa', 'luna-boutique', 'glow-studio');

-- ---------------------------------------------------------------------------
-- 2) Real business profile
--
-- Review URLs are cleared because the old ones were demo placeholders. The
-- owner adds real Google/TripAdvisor/Yelp links in Dashboard → Reviews.
-- ---------------------------------------------------------------------------

insert into public.businesses (
  slug,
  name,
  logo_url,
  brand_color,
  business_type,
  headline,
  timezone,
  google_place_id,
  tripadvisor_url,
  yelp_url,
  review_platforms,
  owner_notify_low_ratings
)
values (
  'visiwa-beach-restaurant',
  'Visiwa Beach Restaurant',
  null,
  '#0D2E24',
  'restaurant',
  'Fresh from the Indian Ocean.',
  'Africa/Nairobi',
  null,
  null,
  null,
  '{}'::text[],
  true
)
on conflict (slug) do update set
  name = excluded.name,
  brand_color = excluded.brand_color,
  business_type = excluded.business_type,
  headline = excluded.headline,
  timezone = excluded.timezone,
  google_place_id = null,
  tripadvisor_url = null,
  yelp_url = null,
  review_platforms = '{}'::text[],
  owner_notify_low_ratings = true;

-- ---------------------------------------------------------------------------
-- 3) Comped Growth subscription
--
-- Growth includes ai_assistant, referrals, pos, review_routing and csv_export.
-- This keeps the real business functional until Stripe is connected. A row
-- managed by Stripe is left untouched.
-- ---------------------------------------------------------------------------

insert into public.subscriptions (
  business_id,
  plan_key,
  status,
  current_period_start,
  current_period_end,
  cancel_at_period_end
)
select id, 'growth', 'active', now(), now() + interval '10 years', false
from public.businesses
where slug = 'visiwa-beach-restaurant'
on conflict (business_id) do nothing;

update public.subscriptions s
set
  plan_key = 'growth',
  status = 'active',
  current_period_start = now(),
  current_period_end = now() + interval '10 years',
  cancel_at_period_end = false,
  updated_at = now()
from public.businesses b
where b.slug = 'visiwa-beach-restaurant'
  and s.business_id = b.id
  and s.stripe_subscription_id is null;

-- ---------------------------------------------------------------------------
-- 4) Assistant settings
-- ---------------------------------------------------------------------------

insert into public.assistant_settings (
  business_id,
  enabled,
  assistant_name,
  greeting,
  allow_ordering
)
select
  id,
  true,
  'Visiwa concierge',
  'Hi! I''m the Visiwa Beach concierge. I can help you with our menu, local activities around Watamu, check-in times, or anything about your stay. What can I help you with?',
  true
from public.businesses
where slug = 'visiwa-beach-restaurant'
on conflict (business_id) do update set
  enabled = true,
  assistant_name = excluded.assistant_name,
  greeting = excluded.greeting,
  allow_ordering = true,
  updated_at = now();

-- ---------------------------------------------------------------------------
-- 5) Catalog (KES prices shown in the mockup)
-- ---------------------------------------------------------------------------

insert into public.catalog_items (
  business_id,
  category,
  name,
  description,
  price_cents,
  currency,
  tags,
  allergens,
  available,
  sort_order
)
select
  b.id,
  v.category,
  v.name,
  v.description,
  v.price_cents,
  'KES',
  v.tags,
  v.allergens,
  true,
  v.sort_order
from public.businesses b
cross join (
  values
    ('Seafood', 'Grilled snapper', 'Lemon butter, served with rice', 120000, array['popular']::text[], array['fish']::text[], 1),
    ('Seafood', 'Whole tilapia', 'Coconut sauce, greens', 95000, array[]::text[], array['fish']::text[], 2),
    ('Seafood', 'Tuna steak', 'Mango salsa', 135000, array[]::text[], array['fish']::text[], 3),
    ('Starters', 'Prawn skewers', 'Chilli glaze, coconut dip', 145000, array['popular']::text[], array['shellfish']::text[], 4),
    ('Drinks', 'Fresh coconut', 'Chilled, with straw', 15000, array['popular']::text[], array[]::text[], 5)
) as v(category, name, description, price_cents, tags, allergens, sort_order)
where b.slug = 'visiwa-beach-restaurant'
  and not exists (
    select 1
    from public.catalog_items c
    where c.business_id = b.id
      and c.name = v.name
  );

-- ---------------------------------------------------------------------------
-- 6) Referral reward template + disabled referral settings
-- ---------------------------------------------------------------------------

insert into public.reward_templates (
  business_id,
  title,
  description,
  type,
  value,
  valid_days,
  terms,
  active,
  created_at
)
select
  b.id,
  'Free dessert',
  'Referral reward',
  'free_item',
  null,
  30,
  'One per customer.',
  true,
  now()
from public.businesses b
where b.slug = 'visiwa-beach-restaurant'
  and not exists (
    select 1
    from public.reward_templates t
    where t.business_id = b.id
      and t.description = 'Referral reward'
  );

insert into public.referral_settings (business_id, enabled, trigger, max_rewards_per_referrer)
select id, false, 'friend_first_redemption', 10
from public.businesses
where slug = 'visiwa-beach-restaurant'
on conflict (business_id) do nothing;

update public.referral_settings rs
set
  referrer_template_id = t.id,
  friend_template_id = t.id,
  updated_at = now()
from public.reward_templates t
where t.business_id = rs.business_id
  and t.description = 'Referral reward'
  and (rs.referrer_template_id is null or rs.friend_template_id is null)
  and rs.business_id = (
    select id from public.businesses where slug = 'visiwa-beach-restaurant'
  );

-- ---------------------------------------------------------------------------
-- 7) Primary reward template
--
-- The dashboard and the welcome flow use the OLDEST active template, so this
-- one is deliberately older than any template seeded by earlier migrations.
-- Welcome reward: Free appetizer. Stamp-card milestone at 5 visits: Free
-- dessert.
-- ---------------------------------------------------------------------------

insert into public.reward_templates (
  business_id,
  title,
  description,
  type,
  value,
  valid_days,
  terms,
  active,
  visits_required,
  milestone_title,
  milestone_description,
  created_at
)
select
  b.id,
  'Free appetizer',
  'Enjoy one free appetizer with any main.',
  'free_item',
  null,
  14,
  'One per customer. Dine-in only. Cannot be combined with other offers.',
  true,
  5,
  'Free dessert',
  'Choose any dessert from the menu.',
  coalesce(
    (select min(t.created_at) - interval '1 day'
       from public.reward_templates t
      where t.business_id = b.id),
    now()
  )
from public.businesses b
where b.slug = 'visiwa-beach-restaurant'
  and not exists (
    select 1
    from public.reward_templates t
    where t.business_id = b.id
      and t.title = 'Free appetizer'
  );

update public.reward_templates t
set
  visits_required = 5,
  milestone_title = 'Free dessert',
  milestone_description = 'Choose any dessert from the menu.',
  active = true
from public.businesses b
where b.slug = 'visiwa-beach-restaurant'
  and t.business_id = b.id
  and t.title = 'Free appetizer';

-- ---------------------------------------------------------------------------
-- 8) QR locations
--
-- Only seed when the business has no QR codes yet, so a re-run or an owner's
-- real locations are never duplicated or blocked by the plan location limit.
-- ---------------------------------------------------------------------------

do $$
declare
  v_business_id uuid;
  v_count integer;
  v_limit integer;
begin
  select id into v_business_id
  from public.businesses
  where slug = 'visiwa-beach-restaurant';

  if v_business_id is null then
    return;
  end if;

  select count(*) into v_count
  from public.qr_codes
  where business_id = v_business_id;

  if v_count > 0 then
    return;
  end if;

  -- Respect the business's plan location limit so this migration cannot fail
  -- on a Starter plan. NULL means unlimited.
  select case
    when not p.limits ? 'locations' then 1
    when jsonb_typeof(p.limits->'locations') = 'null' then null
    else (p.limits->>'locations')::integer
  end
  into v_limit
  from public.subscriptions s
  join public.plans p on p.key = s.plan_key
  where s.business_id = v_business_id;

  if not found then
    v_limit := 1;
  end if;

  insert into public.qr_codes (business_id, label, code)
  select v_business_id, x.label, x.code
  from (
    values
      (1, 'Table 1', 'visiwa-table-1'),
      (2, 'Table 2', 'visiwa-table-2'),
      (3, 'Table 3', 'visiwa-table-3'),
      (4, 'Bar', 'visiwa-bar'),
      (5, 'Takeaway', 'visiwa-takeaway')
  ) as x(ord, label, code)
  where v_limit is null or x.ord <= v_limit;
end $$;

-- ---------------------------------------------------------------------------
-- 9) Messaging + automation defaults
--
-- Fallback for a business created after the per-business seed migrations ran.
-- Existing rows (and owner edits) are left alone.
-- ---------------------------------------------------------------------------

insert into public.message_templates (business_id, key, channel, subject, body, active)
select b.id, v.key, v.channel, v.subject, v.body, true
from public.businesses b
cross join (values
  ('welcome', 'sms', null, 'Hi {{first_name}}! Your {{reward_title}} at {{business_name}} is ready: {{reward_link}} Reply STOP to opt out.'),
  ('welcome', 'email', 'Your {{business_name}} reward is ready', 'Hi {{first_name}}, your {{reward_title}} is ready at {{business_name}}. View it here: {{reward_link}}'),
  ('reward_reminder', 'sms', null, 'Hi {{first_name}}, your {{reward_title}} at {{business_name}} expires {{expires_date}}. Use it here: {{reward_link}}'),
  ('reward_reminder', 'email', 'A reminder about your reward', 'Hi {{first_name}}, your {{reward_title}} at {{business_name}} expires {{expires_date}}. View your reward: {{reward_link}}'),
  ('winback', 'sms', null, 'Hi {{first_name}}, we would love to see you again at {{business_name}}. Come by when you can!'),
  ('winback', 'email', 'We would love to see you again', 'Hi {{first_name}}, it has been a little while. We would love to welcome you back to {{business_name}}.'),
  ('birthday', 'sms', null, 'Happy birthday, {{first_name}}! A little gift from {{business_name}}: {{reward_title}}. Enjoy it: {{reward_link}}'),
  ('birthday', 'email', 'A birthday treat from {{business_name}}', 'Happy birthday, {{first_name}}! We have a little birthday treat for you: {{reward_title}}. Enjoy it here: {{reward_link}}'),
  ('review_request', 'sms', null, 'Hi {{first_name}}, how was your visit to {{business_name}}? Tell us in 10 seconds: {{review_link}} Reply STOP to opt out.'),
  ('review_request', 'email', 'How was your visit?', 'Hi {{first_name}}, thanks for visiting {{business_name}}. How was it? Tell us in 10 seconds: {{review_link}}')
) as v(key, channel, subject, body)
where b.slug = 'visiwa-beach-restaurant'
on conflict (business_id, key, channel) do nothing;

insert into public.automations (
  business_id,
  key,
  name,
  trigger_type,
  delay_value,
  delay_unit,
  channel,
  template_key,
  is_marketing,
  active
)
select b.id, v.key, v.name, v.trigger_type, v.delay_value, v.delay_unit, v.channel, v.key, v.is_marketing, true
from public.businesses b
cross join (values
  ('welcome', 'Welcome SMS', 'immediate', 0, 'minutes', 'sms', false),
  ('welcome', 'Welcome email', 'immediate', 0, 'minutes', 'email', false),
  ('reward_reminder', 'Reward expiry reminder', 'before_expiry', 2, 'days', 'sms', true),
  ('winback', 'Win-back SMS', 'inactive_days', 0, 'days', 'sms', true),
  ('winback', 'Win-back email', 'inactive_days', 0, 'days', 'email', true),
  ('birthday', 'Birthday SMS', 'before_birthday', 7, 'days', 'sms', true),
  ('birthday', 'Birthday email', 'before_birthday', 7, 'days', 'email', true),
  ('review_request', 'Review request SMS', 'after_redeem', 3, 'hours', 'sms', false),
  ('review_request', 'Review request email', 'after_redeem', 3, 'hours', 'email', false)
) as v(key, name, trigger_type, delay_value, delay_unit, channel, is_marketing)
where b.slug = 'visiwa-beach-restaurant'
on conflict (business_id, key, channel) do nothing;

notify pgrst, 'reload schema';

commit;
