-- LoopQR — Guest PWA: menu photos, WhatsApp ordering, order workflow, AI prompt.
--
-- This migration extends the existing catalog/order/assistant tables rather
-- than introducing a second, duplicate menu/order model. It is additive and
-- safe to re-run.

begin;

-- ---------------------------------------------------------------------------
-- 1) Business contact + AI prompt
-- ---------------------------------------------------------------------------

alter table public.businesses
  add column if not exists whatsapp_number text;

alter table public.businesses
  add column if not exists ai_system_prompt text;

-- WhatsApp number is intentionally public: the guest PWA opens a wa.me link
-- with the order pre-filled. The rest of the owner settings stay private.
grant select (whatsapp_number) on public.businesses to anon;
grant select (whatsapp_number, ai_system_prompt) on public.businesses to authenticated;
grant update (whatsapp_number, ai_system_prompt) on public.businesses to authenticated;

-- ---------------------------------------------------------------------------
-- 2) Catalog: photos + featured flag for the guest menu
-- ---------------------------------------------------------------------------

alter table public.catalog_items
  add column if not exists image_url text;

alter table public.catalog_items
  add column if not exists featured boolean not null default false;

-- Existing "popular" items become the initial featured row.
update public.catalog_items
set featured = true
where featured = false
  and tags && array['popular']::text[];

-- ---------------------------------------------------------------------------
-- 3) Orders: customer name, order type, totals, WhatsApp state
--
-- order_requests already exists and is used by submit-order-request. The new
-- columns let the dashboard show a real order card without parsing the note.
-- Old statuses stay valid so existing rows and the Assistant inbox keep working.
-- ---------------------------------------------------------------------------

alter table public.order_requests
  add column if not exists customer_name text;

alter table public.order_requests
  add column if not exists order_type text;

alter table public.order_requests
  add column if not exists subtotal_cents integer;

alter table public.order_requests
  add column if not exists currency text;

alter table public.order_requests
  add column if not exists whatsapp_sent boolean not null default false;

alter table public.order_requests
  drop constraint if exists order_requests_status_check;

alter table public.order_requests
  add constraint order_requests_status_check
  check (status in (
    'new',
    'acknowledged',
    'done',
    'pending',
    'confirmed',
    'ready',
    'collected',
    'cancelled'
  ));

alter table public.order_requests
  drop constraint if exists order_requests_order_type_check;

alter table public.order_requests
  add constraint order_requests_order_type_check
  check (order_type is null or order_type in ('takeaway', 'dine_in', 'dine-in'));

create index if not exists order_requests_business_status_idx
  on public.order_requests (business_id, status, created_at desc);

-- ---------------------------------------------------------------------------
-- 4) Menu image storage
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'menu-images',
  'menu-images',
  true,
  2097152,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set public = true,
    file_size_limit = 2097152,
    allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];

drop policy if exists "Public can read menu images" on storage.objects;
create policy "Public can read menu images"
  on storage.objects for select to public
  using (bucket_id = 'menu-images');

drop policy if exists "Members can upload menu images" on storage.objects;
create policy "Members can upload menu images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'menu-images'
    and public.is_business_member((storage.foldername(name))[1]::uuid)
  );

drop policy if exists "Members can update menu images" on storage.objects;
create policy "Members can update menu images"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'menu-images'
    and public.is_business_member((storage.foldername(name))[1]::uuid)
  )
  with check (
    bucket_id = 'menu-images'
    and public.is_business_member((storage.foldername(name))[1]::uuid)
  );

drop policy if exists "Members can delete menu images" on storage.objects;
create policy "Members can delete menu images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'menu-images'
    and public.is_business_member((storage.foldername(name))[1]::uuid)
  );

-- ---------------------------------------------------------------------------
-- 5) Visiwa defaults (only when the owner has not set a custom prompt)
-- ---------------------------------------------------------------------------

update public.businesses
set ai_system_prompt = 'You are the friendly AI concierge for Visiwa Beach Restaurant in Watamu, Kenya. You help guests with the menu, local activities, booking information, and general resort questions. Be warm, brief, and helpful. When a guest asks about food, use only the live menu supplied in this conversation. When they want to arrange activities, offer to inform the front desk. Never invent prices, dishes, or availability — if you are unsure, say you will check with the team.'
where slug = 'visiwa-beach-restaurant'
  and ai_system_prompt is null;

notify pgrst, 'reload schema';

commit;
