-- Phase 4 test-mode sender: claim messages atomically before processing.
alter table public.message_log
  drop constraint if exists message_log_status_check;
alter table public.message_log
  add constraint message_log_status_check
  check (status in ('queued','processing','sent','failed','skipped'));

alter table public.message_log
  add column if not exists processing_started_at timestamptz;

create index if not exists message_log_processing_started_idx
  on public.message_log (processing_started_at)
  where status = 'processing';
