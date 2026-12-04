-- Keep the internal RLS helper callable only by database owners.
-- The helper is not present in every clean-install schema; guard the
-- privilege change so fresh database resets remain safe and deterministic.
do $migration$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke execute on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end
$migration$;
