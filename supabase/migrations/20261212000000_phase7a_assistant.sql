-- LoopQR Phase 7a: AI assistant grounded in each business's own catalog.
--
-- Owner members manage their own business rows. The public has NO direct
-- access; customer-facing reads/writes go through Edge Functions that use
-- the service-role key. RLS is enforced for any authenticated member access.

-- ---------------------------------------------------------------------------
-- Catalog items
-- ---------------------------------------------------------------------------

create table if not exists public.catalog_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  category text,
  name text not null,
  description text,
  price_cents integer,
  currency text not null default 'USD',
  tags text[] not null default '{}',
  allergens text[] not null default '{}',
  duration_minutes integer,
  available boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists catalog_items_business_idx
  on public.catalog_items (business_id, sort_order);
create index if not exists catalog_items_available_idx
  on public.catalog_items (business_id, available);

-- ---------------------------------------------------------------------------
-- Assistant settings
-- ---------------------------------------------------------------------------

create table if not exists public.assistant_settings (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  enabled boolean not null default false,
  assistant_name text not null default 'Menu assistant',
  greeting text,
  extra_rules text,
  allow_ordering boolean not null default true,
  daily_message_cap integer not null default 2000,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Conversations and messages
-- ---------------------------------------------------------------------------

create table if not exists public.assistant_conversations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  session_id text not null,
  customer_id uuid references public.customers (id) on delete set null,
  started_at timestamptz not null default now(),
  message_count integer not null default 0
);

create index if not exists assistant_conversations_business_idx
  on public.assistant_conversations (business_id, started_at desc);
create index if not exists assistant_conversations_session_idx
  on public.assistant_conversations (business_id, session_id);

create table if not exists public.assistant_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.assistant_conversations (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamptz not null default now()
);

create index if not exists assistant_messages_conversation_idx
  on public.assistant_messages (conversation_id, created_at);

-- ---------------------------------------------------------------------------
-- Order requests (no payment, no checkout)
-- ---------------------------------------------------------------------------

create table if not exists public.order_requests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid references public.customers (id) on delete set null,
  session_id text,
  items jsonb not null default '[]'::jsonb,
  note text,
  status text not null default 'new' check (status in ('new', 'acknowledged', 'done')),
  created_at timestamptz not null default now()
);

create index if not exists order_requests_business_idx
  on public.order_requests (business_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Booking requests (service businesses)
-- ---------------------------------------------------------------------------

create table if not exists public.booking_requests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid references public.customers (id) on delete set null,
  item_id uuid references public.catalog_items (id) on delete set null,
  preferred_time text,
  contact_name text,
  contact_phone text,
  note text,
  status text not null default 'new' check (status in ('new', 'contacted', 'confirmed', 'declined')),
  created_at timestamptz not null default now()
);

create index if not exists booking_requests_business_idx
  on public.booking_requests (business_id, created_at desc);

-- ---------------------------------------------------------------------------
-- RLS: members of a business manage their own rows; public has no access.
-- ---------------------------------------------------------------------------

alter table public.catalog_items enable row level security;
alter table public.assistant_settings enable row level security;
alter table public.assistant_conversations enable row level security;
alter table public.assistant_messages enable row level security;
alter table public.order_requests enable row level security;
alter table public.booking_requests enable row level security;

revoke all on table
  public.catalog_items,
  public.assistant_settings,
  public.assistant_conversations,
  public.assistant_messages,
  public.order_requests,
  public.booking_requests
from public, anon;

-- Members read + write their own business rows.
do $$
declare
  t text;
begin
  foreach t in array array[
    'catalog_items',
    'assistant_settings',
    'assistant_conversations',
    'order_requests',
    'booking_requests'
  ]
  loop
    execute format('drop policy if exists "Members manage %1$s" on public.%1$s', t);
    execute format(
      'create policy "Members manage %1$s" on public.%1$s for all to authenticated using (public.is_business_member(business_id)) with check (public.is_business_member(business_id))',
      t
    );
  end loop;
end $$;

-- assistant_messages has no business_id; scope through its conversation.
drop policy if exists "Members manage assistant_messages" on public.assistant_messages;
create policy "Members manage assistant_messages" on public.assistant_messages
  for all to authenticated
  using (
    exists (
      select 1 from public.assistant_conversations c
      where c.id = assistant_messages.conversation_id
        and public.is_business_member(c.business_id)
    )
  )
  with check (
    exists (
      select 1 from public.assistant_conversations c
      where c.id = assistant_messages.conversation_id
        and public.is_business_member(c.business_id)
    )
  );

grant select, insert, update, delete on table
  public.catalog_items,
  public.assistant_settings,
  public.assistant_conversations,
  public.assistant_messages,
  public.order_requests,
  public.booking_requests
to authenticated;

-- Keep updated_at fresh.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists catalog_items_touch on public.catalog_items;
create trigger catalog_items_touch before update on public.catalog_items
  for each row execute function public.touch_updated_at();

drop trigger if exists assistant_settings_touch on public.assistant_settings;
create trigger assistant_settings_touch before update on public.assistant_settings
  for each row execute function public.touch_updated_at();

-- Increment message_count after a turn.
create or replace function public.increment_assistant_message_count(p_conversation_id uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.assistant_conversations
  set message_count = message_count + 1
  where id = p_conversation_id;
$$;

revoke execute on function public.increment_assistant_message_count(uuid) from public, anon;
grant execute on function public.increment_assistant_message_count(uuid) to authenticated, service_role;
