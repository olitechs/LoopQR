-- Phase 7c follow-up: exclude refund rows from paid-visit counts while
-- retaining negative amounts in net spend and repeat-customer revenue.

create or replace function public.dashboard_spend_overview(
  p_business_id uuid,
  p_start timestamptz,
  p_end timestamptz
)
returns jsonb
language sql
stable
security invoker
set search_path = public, pg_temp
as $function$
with visit_rows as (
  select v.amount_cents, c.visit_count
  from public.visits v
  join public.customers c on c.id = v.customer_id
  where v.business_id = p_business_id
    and v.occurred_at >= p_start
    and v.occurred_at < p_end
    and v.amount_cents is not null
),
summary as (
  select
    count(*) filter (where amount_cents > 0)::int as paid_visits,
    coalesce(sum(amount_cents), 0)::bigint as total_cents,
    coalesce(sum(amount_cents) filter (where visit_count >= 2), 0)::bigint as repeat_cents,
    count(*) filter (where amount_cents > 0 and visit_count >= 2)::int as repeat_visits
  from visit_rows
)
select jsonb_build_object(
  'paid_visits', paid_visits,
  'total_spend_cents', total_cents,
  'average_spend_cents', case
    when paid_visits > 0 then round(total_cents::numeric / paid_visits)::bigint
    else null
  end,
  'repeat_revenue_cents', repeat_cents,
  'repeat_visits', repeat_visits,
  'has_data', paid_visits > 0
)
from summary;
$function$;
