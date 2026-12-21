-- Run this once in the Supabase SQL Editor before deploying the approval flow.
alter table public.clients
  add column if not exists client_session_token_hash text,
  add column if not exists client_session_expires_at timestamptz;

create unique index if not exists clients_client_session_token_hash_uidx
  on public.clients (client_session_token_hash)
  where client_session_token_hash is not null;

create index if not exists clients_pending_telegram_approval_idx
  on public.clients (created_at desc)
  where registration_status = 'pending' and telegram_id is not null;
