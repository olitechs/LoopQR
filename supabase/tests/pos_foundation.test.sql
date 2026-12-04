-- Phase 7d pgTAP tests. Run with:
--   supabase db reset && supabase test db
--
-- These exercise the atomic apply RPC, retry bookkeeping, rate limiter, and
-- currency-aware overview against a disposable local database.

create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

begin;

select no_plan();

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------

select has_column('public', 'pos_connections', 'credential_key_version', 'connections track credential key version');
select has_column('public', 'pos_connections', 'locations', 'connections store provider locations');
select has_column('public', 'pos_connections', 'backfill_cursor', 'connections store a backfill cursor');
select has_column('public', 'pos_connections', 'last_success_at', 'connections track last success');
select has_column('public', 'pos_events', 'applied_at', 'events track atomic apply');
select has_column('public', 'pos_events', 'next_attempt_at', 'events track retry backoff');
select has_column('public', 'pos_events', 'provider_event_type', 'events keep the provider event type');
select has_column('public', 'visits', 'currency', 'visits keep currency');
select has_column('public', 'visits', 'location_id', 'visits keep location');
select has_table('public', 'pos_audit_log', 'audit log exists');
select has_table('public', 'pos_rate_limits', 'rate limit table exists');
select has_table('public', 'pos_backfill_runs', 'backfill runs table exists');

select has_function('public', 'apply_pos_event', array['uuid'], 'apply_pos_event exists');
select has_function('public', 'fail_pos_event', array['uuid', 'text', 'integer'], 'fail_pos_event exists');
select has_function('public', 'consume_pos_rate_limit', array['text', 'text', 'integer', 'integer'], 'rate limiter exists');
select has_function('public', 'dashboard_spend_overview_currency', array['uuid', 'timestamptz', 'timestamptz', 'text'], 'currency overview exists');

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------

insert into public.businesses (id, slug, name, business_type)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'pos-test-biz', 'POS Test Biz', 'restaurant');

insert into public.customers (id, business_id, first_name, phone, visit_count)
values (
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'Test',
  '+15551234567',
  1
);

insert into public.pos_connections (
  id, business_id, provider, status, currency, location_id, locations
) values (
  'cccccccc-cccc-cccc-cccc-cccccccccccc',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'mock',
  'active',
  'USD',
  'mock_main',
  '[{"id":"mock_main","name":"Main","currency":"USD"}]'::jsonb
);

-- ---------------------------------------------------------------------------
-- Atomic apply: purchase
-- ---------------------------------------------------------------------------

insert into public.pos_events (
  id, business_id, connection_id, external_id, type, total_cents, currency,
  location_id, provider_event_type, raw, status
) values (
  'dddddddd-dddd-dddd-dddd-dddddddddddd',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'cccccccc-cccc-cccc-cccc-cccccccccccc',
  'payment:test-1',
  'purchase',
  2450,
  'USD',
  'mock_main',
  'mock.simulated',
  jsonb_build_object(
    'external_id', 'payment:test-1',
    'type', 'purchase',
    'occurred_at', now(),
    'total_cents', 2450,
    'currency', 'USD',
    'customer_phone', '+15551234567',
    'location_id', 'mock_main'
  ),
  'pending'
);

select is(
  (public.apply_pos_event('dddddddd-dddd-dddd-dddd-dddddddddddd')->>'status'),
  'processed',
  'purchase event applies'
);

select is(
  (select visit_count from public.customers where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),
  2,
  'purchase increments visit_count'
);

select is(
  (select lifetime_spend_cents from public.customers where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),
  2450::bigint,
  'purchase adds lifetime spend'
);

select is(
  (select count(*) from public.visits where pos_event_id = 'dddddddd-dddd-dddd-dddd-dddddddddddd'),
  1::bigint,
  'purchase inserts one visit'
);

select is(
  (public.apply_pos_event('dddddddd-dddd-dddd-dddd-dddddddddddd')->>'duplicate')::boolean,
  true,
  'apply is idempotent on replay'
);

select is(
  (select visit_count from public.customers where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),
  2,
  'replay does not increment visit_count'
);

select is(
  (select count(*) from public.visits where pos_event_id = 'dddddddd-dddd-dddd-dddd-dddddddddddd'),
  1::bigint,
  'replay does not insert a second visit'
);

-- ---------------------------------------------------------------------------
-- Atomic apply: refund
-- ---------------------------------------------------------------------------

insert into public.pos_events (
  id, business_id, connection_id, external_id, type, total_cents, currency,
  location_id, provider_event_type, raw, status
) values (
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'cccccccc-cccc-cccc-cccc-cccccccccccc',
  'refund:test-1',
  'refund',
  500,
  'USD',
  'mock_main',
  'refund.updated',
  jsonb_build_object(
    'external_id', 'refund:test-1',
    'type', 'refund',
    'occurred_at', now(),
    'total_cents', 500,
    'currency', 'USD',
    'customer_phone', '+15551234567',
    'location_id', 'mock_main'
  ),
  'pending'
);

select is(
  (public.apply_pos_event('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee')->>'status'),
  'processed',
  'refund event applies'
);

select is(
  (select lifetime_spend_cents from public.customers where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),
  1950::bigint,
  'refund reduces lifetime spend'
);

select is(
  (select amount_cents from public.visits where pos_event_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'),
  -500::bigint,
  'refund visit amount is negative'
);

-- Refund below zero is floored.
insert into public.pos_events (
  id, business_id, connection_id, external_id, type, total_cents, currency,
  raw, status
) values (
  'ffffffff-ffff-ffff-ffff-ffffffffffff',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'cccccccc-cccc-cccc-cccc-cccccccccccc',
  'refund:test-2',
  'refund',
  999999,
  'USD',
  jsonb_build_object(
    'external_id', 'refund:test-2',
    'type', 'refund',
    'occurred_at', now(),
    'total_cents', 999999,
    'currency', 'USD',
    'customer_phone', '+15551234567'
  ),
  'pending'
);
select public.apply_pos_event('ffffffff-ffff-ffff-ffff-ffffffffffff');
select is(
  (select lifetime_spend_cents from public.customers where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),
  0::bigint,
  'lifetime spend never goes below zero'
);

-- ---------------------------------------------------------------------------
-- Retry backoff + rate limits
-- ---------------------------------------------------------------------------

insert into public.pos_events (
  id, business_id, connection_id, external_id, type, total_cents, currency,
  raw, status
) values (
  '99999999-9999-9999-9999-999999999999',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'cccccccc-cccc-cccc-cccc-cccccccccccc',
  'payment:retry-1',
  'purchase',
  100,
  'USD',
  jsonb_build_object('external_id', 'payment:retry-1', 'type', 'purchase', 'occurred_at', now(), 'total_cents', 100, 'currency', 'USD'),
  'pending'
);

select is(
  (public.fail_pos_event('99999999-9999-9999-9999-999999999999', 'boom', 6)->>'attempts')::int,
  1,
  'fail_pos_event increments attempts'
);
select ok(
  (select next_attempt_at is not null from public.pos_events where id = '99999999-9999-9999-9999-999999999999'),
  'fail_pos_event schedules a retry'
);
select ok(
  (select processing_started_at is null from public.pos_events where id = '99999999-9999-9999-9999-999999999999'),
  'fail_pos_event clears processing_started_at'
);
select is(
  (public.fail_pos_event('99999999-9999-9999-9999-999999999999', 'boom', 1)->>'retry_at')::text,
  null,
  'fail_pos_event stops retrying at max attempts'
);

-- A failed-then-applied event cannot be mutated by fail_pos_event.
select public.apply_pos_event('99999999-9999-9999-9999-999999999999');
select is(
  (public.fail_pos_event('99999999-9999-9999-9999-999999999999', 'boom', 6)->>'attempts')::int,
  0,
  'fail_pos_event ignores already-applied events'
);
select ok(
  (select applied_at is not null from public.pos_events where id = '99999999-9999-9999-9999-999999999999'),
  'fail_pos_event does not clear applied_at'
);
select has_column('public', 'pos_events', 'processing_started_at', 'events track processing start time');

select is(
  (public.consume_pos_rate_limit('test', 'key', 2, 60)->>'allowed')::boolean,
  true,
  'rate limit first request allowed'
);
select is(
  (public.consume_pos_rate_limit('test', 'key', 2, 60)->>'allowed')::boolean,
  true,
  'rate limit second request allowed'
);
select is(
  (public.consume_pos_rate_limit('test', 'key', 2, 60)->>'allowed')::boolean,
  false,
  'rate limit third request blocked'
);

-- ---------------------------------------------------------------------------
-- Currency-aware overview
-- ---------------------------------------------------------------------------

select is(
  (public.dashboard_spend_overview_currency(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    timestamptz '2000-01-01',
    timestamptz '2100-01-01',
    'USD'
  )->>'total_spend_cents')::bigint,
  1950::bigint,
  'currency overview sums USD visits'
);

select is(
  (public.dashboard_spend_overview_currency(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    timestamptz '2000-01-01',
    timestamptz '2100-01-01',
    'EUR'
  )->>'has_data')::boolean,
  false,
  'currency overview filters other currencies'
);

select * from finish();

rollback;
