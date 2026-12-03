-- Correct the per-business win-back cadence.
update public.automations a
set delay_value = case b.business_type
  when 'restaurant' then 7
  when 'service' then 30
  when 'boutique' then 45
  else 30
end,
delay_unit = 'days'
from public.businesses b
where a.business_id = b.id
  and a.key = 'winback';

update public.automations
set delay_value = 2, delay_unit = 'days'
where key = 'reward_reminder';

update public.automations
set delay_value = 7, delay_unit = 'days'
where key = 'birthday';
