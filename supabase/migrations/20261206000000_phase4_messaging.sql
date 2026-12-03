-- LoopQR Phase 4: messaging and retention foundation
begin;

alter table public.businesses
  add column if not exists timezone text not null default 'America/New_York',
  add column if not exists sms_enabled boolean not null default true,
  add column if not exists email_enabled boolean not null default true,
  add column if not exists quiet_start time not null default '21:00',
  add column if not exists quiet_end time not null default '09:00';

alter table public.customers
  add column if not exists last_visit_at timestamptz,
  add column if not exists sms_opted_out boolean not null default false,
  add column if not exists email_opted_out boolean not null default false,
  add column if not exists opted_out_at timestamptz;

create index if not exists customers_business_last_visit_idx
  on public.customers (business_id, last_visit_at);

create table if not exists public.message_templates (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  key text not null,
  channel text not null check (channel in ('sms','email')),
  subject text,
  body text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, key, channel)
);

create table if not exists public.automations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  key text not null,
  name text not null,
  trigger_type text not null check (trigger_type in ('immediate','before_expiry','inactive_days','before_birthday','after_redeem')),
  delay_value integer not null default 0 check (delay_value >= 0),
  delay_unit text not null default 'minutes' check (delay_unit in ('minutes','hours','days')),
  channel text not null check (channel in ('sms','email')),
  template_key text not null,
  is_marketing boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, key, channel)
);

create table if not exists public.message_log (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  automation_key text not null,
  channel text not null check (channel in ('sms','email')),
  to_address text not null,
  body text not null,
  status text not null default 'queued' check (status in ('queued','sent','failed','skipped')),
  skip_reason text,
  provider_message_id text,
  error text,
  reference_id text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz,
  unique (customer_id, automation_key, channel, reference_id)
);

create index if not exists message_log_customer_created_idx
  on public.message_log (customer_id, created_at desc);
create index if not exists message_log_business_created_idx
  on public.message_log (business_id, created_at desc);
create index if not exists message_log_queue_idx
  on public.message_log (status, next_attempt_at, created_at);

alter table public.message_templates enable row level security;
alter table public.automations enable row level security;
alter table public.message_log enable row level security;
revoke all on table public.message_templates, public.automations, public.message_log from anon, authenticated;
grant all on table public.message_templates, public.automations, public.message_log to service_role;
grant all on table public.businesses, public.customers to service_role;

-- Brand-friendly templates. Review requests are staged inactive for Phase 5.
insert into public.message_templates (business_id,key,channel,subject,body,active)
select b.id,v.key,v.channel,v.subject,v.body,v.active
from public.businesses b
cross join (values
 ('welcome','sms',null,'Hi {{first_name}}! Your {{reward_title}} at {{business_name}} is ready: {{reward_link}} Reply STOP to opt out.',true),
 ('welcome','email','Your {{business_name}} reward is ready','Hi {{first_name}}, your {{reward_title}} is ready at {{business_name}}. View it here: {{reward_link}}',true),
 ('reward_reminder','sms',null,'Hi {{first_name}}, your {{reward_title}} at {{business_name}} expires {{expires_date}}. Use it here: {{reward_link}}',true),
 ('reward_reminder','email','A reminder about your reward','Hi {{first_name}}, your {{reward_title}} at {{business_name}} expires {{expires_date}}. View your reward: {{reward_link}}',true),
 ('winback','sms',null,'Hi {{first_name}}, we would love to see you again at {{business_name}}. Come by when you can!',true),
 ('winback','email','We would love to see you again','Hi {{first_name}}, it has been a little while. We would love to welcome you back to {{business_name}}.',true),
 ('birthday','sms',null,'Happy birthday, {{first_name}}! A little gift from {{business_name}}: {{reward_title}}. Enjoy it: {{reward_link}}',true),
 ('birthday','email','A birthday treat from {{business_name}}','Happy birthday, {{first_name}}! We have a little birthday treat for you: {{reward_title}}. Enjoy it here: {{reward_link}}',true),
 ('review_request','sms',null,'Thanks for visiting {{business_name}}, {{first_name}}! We would love your feedback. {{unsubscribe_link}}',false),
 ('review_request','email','How was your visit?','Thanks for visiting {{business_name}}, {{first_name}}. We would appreciate your feedback. {{unsubscribe_link}}',false)
) as v(key,channel,subject,body,active)
on conflict (business_id,key,channel) do nothing;

insert into public.automations (business_id,key,name,trigger_type,delay_value,delay_unit,channel,template_key,is_marketing,active)
select b.id,v.key,v.name,v.trigger_type,v.delay_value,v.delay_unit,v.channel,v.template_key,v.is_marketing,v.active
from public.businesses b
cross join (values
 ('welcome','Welcome SMS','immediate',0,'minutes','sms','welcome',false,true),
 ('welcome','Welcome email','immediate',0,'minutes','email','welcome',false,true),
 ('reward_reminder','Reward expiry reminder','before_expiry',2,'days','sms','reward_reminder',true,true),
 ('winback','Win-back SMS','inactive_days',0,'days','sms','winback',true,true),
 ('winback','Win-back email','inactive_days',0,'days','email','winback',true,true),
 ('birthday','Birthday SMS','before_birthday',7,'days','sms','birthday',true,true),
 ('birthday','Birthday email','before_birthday',7,'days','email','birthday',true,true),
 ('review_request','Review request','after_redeem',1,'days','email','review_request',true,false)
) as v(key,name,trigger_type,delay_value,delay_unit,channel,template_key,is_marketing,active)
on conflict (business_id,key,channel) do nothing;

notify pgrst, 'reload schema';
commit;