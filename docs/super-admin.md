# Super Admin (platform operator)

The super-admin area lives at `/super/*`. It is built **on top of the Phase 8
billing schema** instead of creating a parallel billing system.

## Identity and access

- Super admin = `public.profiles.is_platform_admin = true` (Phase 6 RBAC).
- Business owners/manager access stays in `public.business_members`.
- There is **no** `profiles.role` column and no second auth system.
- `/super/login` uses Supabase Auth (email + password), then verifies
  `profiles.is_platform_admin`.
- `SuperAdminGuard` redirects unauthenticated users and non-admins to
  `/super/login`.
- The existing `/platform` read-only view is kept and remains available from the
  super-admin sidebar.

Bootstrap the first super admin. Pick one method.

### Option A — create or reset the login with the script

The script needs the **service-role key** (server-side only, never commit it):

```bash
# PowerShell
$env:SUPABASE_URL="https://YOUR-PROJECT.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY="eyJ..."
npm run admin:create -- --email admin@example.com --password "YOUR-PASSWORD" --name "Platform Admin"
```

```bash
# bash
SUPABASE_URL="https://YOUR-PROJECT.supabase.co" \
SUPABASE_SERVICE_ROLE_KEY="eyJ..." \
npm run admin:create -- --email admin@example.com --password "YOUR-PASSWORD" --name "Platform Admin"
```

It creates a confirmed email/password auth user (or resets the password of an
existing one) and sets `profiles.is_platform_admin = true`. Then sign in at
`/super/login`.

### Option B — Supabase Dashboard

1. **Authentication → Users → Add user**: enter the email and password, and
   mark the email as confirmed.
2. Run the SQL below in the **SQL Editor**.

### Option C — SQL Editor only

This creates a confirmed auth user, its email identity, and the platform-admin
profile in one paste. Run it as the project owner in the Supabase SQL Editor.

```sql
do $$
declare
  v_email text := 'you@example.com';
  v_password text := 'YOUR-PASSWORD';
  v_name text := 'Platform Admin';
  v_user_id uuid;
begin
  select id into v_user_id from auth.users where email = v_email;

  if v_user_id is null then
    v_user_id := gen_random_uuid();

    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, created_at, updated_at,
      raw_app_meta_data, raw_user_meta_data
    ) values (
      '00000000-0000-0000-0000-000000000000', v_user_id,
      'authenticated', 'authenticated', v_email,
      crypt(v_password, gen_salt('bf')),
      now(), now(), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('display_name', v_name)
    );

    insert into auth.identities (
      id, user_id, provider_id, identity_data, provider,
      last_sign_in_at, created_at, updated_at
    ) values (
      gen_random_uuid(), v_user_id, v_user_id::text,
      jsonb_build_object('sub', v_user_id::text, 'email', v_email),
      'email', now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = crypt(v_password, gen_salt('bf')),
        email_confirmed_at = coalesce(email_confirmed_at, now()),
        updated_at = now()
    where id = v_user_id;
  end if;

  insert into public.profiles (id, display_name, is_platform_admin)
  values (v_user_id, v_name, true)
  on conflict (id) do update
    set is_platform_admin = true,
        display_name = coalesce(public.profiles.display_name, excluded.display_name);
end $$;
```

If the email already exists and you only need to grant access, this is enough:

```sql
update public.profiles
set is_platform_admin = true,
    display_name = 'Super Admin'
where id = (select id from auth.users where email = 'you@example.com');
```

## Schema additions (`20261219000000_super_admin.sql`)

Additive only; Phase 8 tables remain the source of truth.

| Object | Purpose |
|---|---|
| `businesses.suspended`, `suspended_at`, `suspended_by` | Operator suspension. Writes only via `super-update-business`. |
| `subscriptions.billing_cycle`, `notes` | Admin metadata (`monthly` / `yearly` / `manual`, internal notes). |
| `invoices` | Manual/platform invoice ledger. Stripe invoices stay in Stripe. |
| `platform_audit_log` | Append-only record of every super-admin write. |
| Wider `plans.key` / `subscriptions.plan_key` checks | Lets admins add plans without a migration. Entitlements still come from `plans.limits`. |

RLS:

- `plans`: anonymous callers read active plans; authenticated owners/admins read
  active plans and admins read all. The anon branch does not call
  `is_platform_admin()`, which anon cannot execute.
- `invoices`: super admins manage; owners read their own business invoices.
- `platform_audit_log`: super admins read; writes are service-role only.
- No anon access to `invoices`, `platform_audit_log`, `subscriptions`, or `profiles`.

## Edge Functions

All four require a valid Supabase JWT **and** `profiles.is_platform_admin`:

| Function | Actions |
|---|---|
| `get-super-dashboard` | `dashboard`, `business_detail`, `invoices`, `messaging`, `audit` |
| `super-update-business` | `change_plan`, `update_subscription`, `suspend`, `unsuspend`, `update_business` |
| `super-add-invoice` | `create`, `mark_paid`, `void` |
| `super-manage-plan` | `create`, `update`, `set_active` |

They use the service role for writes and return no secrets (no `staff_pin_hash`,
no customer phone/email, no auth tokens). Every successful write appends to
`platform_audit_log`.

## UI

| Route | Page |
|---|---|
| `/super/login` | `SuperLogin` |
| `/super` | Dashboard: KPIs, MRR trend, plan distribution, alerts, business table |
| `/super/businesses` | Searchable business list |
| `/super/businesses/:businessId` | Overview / Subscription / Customers / Invoices |
| `/super/plans` | Plan CRUD, feature flags, active toggle |
| `/super/invoices` | All manual invoices, add/mark paid/void |
| `/super/messaging` | Provider mode + recent message log |
| `/super/audit` | Audit trail |

The business detail page can change plan, status, billing cycle, trial and period
dates, cancel-at-period-end, and internal notes; suspend/unsuspend; add manual
invoices; and mark them paid.

## Deploy

```bash
supabase db push

supabase functions deploy get-super-dashboard
supabase functions deploy super-update-business
supabase functions deploy super-add-invoice
supabase functions deploy super-manage-plan

npx vercel --prod
```

No new secrets are required. These functions use the existing Supabase JWT and
service-role key.

## Verification checklist

```
[ ] Supabase migration 20261219000000_super_admin.sql applies cleanly
[ ] /super/login loads and accepts a super-admin email + password
[ ] Wrong credentials show an inline error (no toast-only failure)
[ ] /super/* redirects to /super/login when signed out
[ ] /super/* redirects to /super/login for a business_owner account
[ ] /platform still loads read-only
[ ] Dashboard business, subscription, customer and MRR totals match the database
[ ] Business row opens /super/businesses/:id
[ ] Plan change updates subscriptions.plan_key
[ ] Status / trial / billing cycle / notes save and persist
[ ] Suspend sets businesses.suspended = true and pauses the subscription
[ ] Unsuspend clears suspended and restores an active paused subscription
[ ] Add invoice creates a row in invoices with an LQ-... number
[ ] Mark paid sets status = 'paid' and paid_at
[ ] Void is blocked on paid invoices
[ ] Plan create / edit / deactivate work
[ ] Expiring trials appear in "Needs attention"
[ ] Audit log records every write with actor, action, target and metadata
[ ] Anonymous key cannot read profiles, subscriptions, invoices or audit log
[ ] Existing public routes /b/:slug, /r/:code, /staff/redeem/:slug are unchanged
[ ] npm run check passes (build + Edge parse + POS tests)
```

## Differences from the original prompt (intentional)

The prompt assumed a second billing model (`plans.slug`, `plans.price_monthly`,
`subscriptions.plan_id`, `profiles.role`, `businesses.plan_slug`). That would
conflict with the already-shipped Phase 8 schema and Stripe webhook. This
implementation maps the same capabilities onto the existing model:

| Prompt | Actual |
|---|---|
| `profiles.role = 'super_admin'` | `profiles.is_platform_admin = true` |
| `plans.slug` | `plans.key` |
| `plans.price_monthly` numeric | `plans.price_monthly_cents` integer |
| `plans.messaging/automations/...` booleans | `plans.limits.features` + limits (`locations`, `sms_credits_monthly`, `customers_max`) |
| `subscriptions.plan_id` | `subscriptions.plan_key` |
| `businesses.plan_slug` | `subscriptions.plan_key` (single source of truth) |
| `invoices.amount` numeric | `invoices.amount_cents` integer |

This keeps Stripe webhooks, `assertEntitlement`, SMS credits, usage counters and
the owner Billing tab working without a destructive rewrite.
