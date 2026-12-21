-- UZINmove foundation schema
-- Additive migration: preserves existing rows in public.clients and public.admin_users.
-- Apply only to the intended Supabase project after reviewing the target project.

begin;

-- Link future authenticated client accounts to existing registration records.
alter table public.clients
  add column if not exists auth_user_id uuid references auth.users(id) on delete set null;

create unique index if not exists clients_auth_user_id_unique
  on public.clients(auth_user_id)
  where auth_user_id is not null;

create index if not exists clients_registration_status_created_at_idx
  on public.clients(registration_status, created_at desc);

-- One profile per Supabase Auth account. Privilege/role data is deliberately
-- not stored in a user-editable profile row.
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text,
  avatar_url text,
  locale text not null default 'ru',
  timezone text not null default 'Asia/Tashkent',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.training_exercises (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  instructions text,
  muscle_group text,
  equipment text,
  video_url text,
  image_url text,
  difficulty text check (difficulty in ('beginner','intermediate','advanced')),
  is_published boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.training_programs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  goal text,
  duration_weeks integer check (duration_weeks is null or duration_weeks > 0),
  level text check (level is null or level in ('beginner','intermediate','advanced')),
  is_published boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.program_exercises (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.training_programs(id) on delete cascade,
  exercise_id uuid not null references public.training_exercises(id) on delete restrict,
  week_number integer not null default 1 check (week_number > 0),
  day_number integer not null default 1 check (day_number > 0),
  sort_order integer not null default 0,
  sets integer check (sets is null or sets > 0),
  reps text,
  duration_seconds integer check (duration_seconds is null or duration_seconds > 0),
  rest_seconds integer check (rest_seconds is null or rest_seconds >= 0),
  notes text,
  created_at timestamptz not null default now(),
  unique (program_id, week_number, day_number, sort_order)
);

create table if not exists public.client_programs (
  id uuid primary key default gen_random_uuid(),
  client_user_id uuid not null references auth.users(id) on delete cascade,
  program_id uuid not null references public.training_programs(id) on delete restrict,
  trainer_user_id uuid references auth.users(id) on delete set null,
  status text not null default 'active'
    check (status in ('active','paused','completed','cancelled')),
  started_at timestamptz not null default now(),
  target_end_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists client_programs_client_status_idx
  on public.client_programs(client_user_id, status);

create table if not exists public.workout_sessions (
  id uuid primary key default gen_random_uuid(),
  client_user_id uuid not null references auth.users(id) on delete cascade,
  client_program_id uuid references public.client_programs(id) on delete set null,
  session_date timestamptz not null default now(),
  status text not null default 'completed'
    check (status in ('planned','in_progress','completed','skipped')),
  duration_minutes integer check (duration_minutes is null or duration_minutes >= 0),
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.exercise_logs (
  id uuid primary key default gen_random_uuid(),
  workout_session_id uuid not null references public.workout_sessions(id) on delete cascade,
  program_exercise_id uuid references public.program_exercises(id) on delete set null,
  exercise_name text not null,
  sets_completed integer check (sets_completed is null or sets_completed >= 0),
  reps_completed text,
  weight_kg numeric(8,2) check (weight_kg is null or weight_kg >= 0),
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.client_subscriptions (
  id uuid primary key default gen_random_uuid(),
  client_user_id uuid not null references auth.users(id) on delete cascade,
  plan_code text not null default 'trial',
  status text not null default 'trial'
    check (status in ('trial','active','past_due','cancelled','expired')),
  trial_started_at timestamptz,
  trial_ends_at timestamptz,
  current_period_start timestamptz,
  current_period_end timestamptz,
  auto_renew boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists client_subscriptions_one_open_per_client
  on public.client_subscriptions(client_user_id)
  where status in ('trial','active','past_due');

create table if not exists public.payment_records (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid references public.client_subscriptions(id) on delete set null,
  client_user_id uuid not null references auth.users(id) on delete cascade,
  amount numeric(12,2) not null check (amount >= 0),
  currency text not null default 'UZS',
  provider text,
  provider_reference text,
  status text not null default 'pending'
    check (status in ('pending','succeeded','failed','refunded')),
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists payment_records_client_created_idx
  on public.payment_records(client_user_id, created_at desc);

-- Keep updated_at consistent for editable records.
create or replace function public.uzinmove_set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.uzinmove_set_updated_at();

drop trigger if exists training_exercises_set_updated_at on public.training_exercises;
create trigger training_exercises_set_updated_at
before update on public.training_exercises
for each row execute function public.uzinmove_set_updated_at();

drop trigger if exists training_programs_set_updated_at on public.training_programs;
create trigger training_programs_set_updated_at
before update on public.training_programs
for each row execute function public.uzinmove_set_updated_at();

drop trigger if exists client_subscriptions_set_updated_at on public.client_subscriptions;
create trigger client_subscriptions_set_updated_at
before update on public.client_subscriptions
for each row execute function public.uzinmove_set_updated_at();

-- Create a profile automatically when a new Auth user is created.
create or replace function public.uzinmove_handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id, full_name, phone)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    nullif(new.phone, '')
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_uzinmove on auth.users;
create trigger on_auth_user_created_uzinmove
after insert on auth.users
for each row execute function public.uzinmove_handle_new_auth_user();

-- Enable row-level security on all user-facing tables.
alter table public.profiles enable row level security;
alter table public.training_exercises enable row level security;
alter table public.training_programs enable row level security;
alter table public.program_exercises enable row level security;
alter table public.client_programs enable row level security;
alter table public.workout_sessions enable row level security;
alter table public.exercise_logs enable row level security;
alter table public.client_subscriptions enable row level security;
alter table public.payment_records enable row level security;

-- Profiles: users may read and edit only their own non-privileged profile fields.
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles
for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- Published exercise catalogue is readable; only its creator manages an exercise.
drop policy if exists exercises_read_published_or_owner on public.training_exercises;
create policy exercises_read_published_or_owner on public.training_exercises
for select to authenticated
using (is_published or created_by = (select auth.uid()));

drop policy if exists exercises_insert_owner on public.training_exercises;
create policy exercises_insert_owner on public.training_exercises
for insert to authenticated with check (created_by = (select auth.uid()));

drop policy if exists exercises_update_owner on public.training_exercises;
create policy exercises_update_owner on public.training_exercises
for update to authenticated
using (created_by = (select auth.uid()))
with check (created_by = (select auth.uid()));

-- Published programs and a user's own/assigned programs are visible to that user.
drop policy if exists programs_read_published_owner_or_assigned on public.training_programs;
create policy programs_read_published_owner_or_assigned on public.training_programs
for select to authenticated
using (
  is_published
  or created_by = (select auth.uid())
  or exists (
    select 1 from public.client_programs cp
    where cp.program_id = id
      and (cp.client_user_id = (select auth.uid())
           or cp.trainer_user_id = (select auth.uid()))
  )
);

drop policy if exists programs_insert_owner on public.training_programs;
create policy programs_insert_owner on public.training_programs
for insert to authenticated with check (created_by = (select auth.uid()));

drop policy if exists programs_update_owner on public.training_programs;
create policy programs_update_owner on public.training_programs
for update to authenticated
using (created_by = (select auth.uid()))
with check (created_by = (select auth.uid()));

drop policy if exists program_exercises_read_visible_program on public.program_exercises;
create policy program_exercises_read_visible_program on public.program_exercises
for select to authenticated
using (
  exists (
    select 1 from public.training_programs p
    where p.id = program_id
      and (
        p.is_published
        or p.created_by = (select auth.uid())
        or exists (
          select 1 from public.client_programs cp
          where cp.program_id = p.id
            and (cp.client_user_id = (select auth.uid())
                 or cp.trainer_user_id = (select auth.uid()))
        )
      )
  )
);

-- Assignments are readable by the client and assigned trainer.
drop policy if exists client_programs_read_participants on public.client_programs;
create policy client_programs_read_participants on public.client_programs
for select to authenticated
using (
  client_user_id = (select auth.uid())
  or trainer_user_id = (select auth.uid())
);

-- A client can read/write only their own workout sessions.
drop policy if exists workout_sessions_select_own on public.workout_sessions;
create policy workout_sessions_select_own on public.workout_sessions
for select to authenticated using (client_user_id = (select auth.uid()));

drop policy if exists workout_sessions_insert_own on public.workout_sessions;
create policy workout_sessions_insert_own on public.workout_sessions
for insert to authenticated with check (client_user_id = (select auth.uid()));

drop policy if exists workout_sessions_update_own on public.workout_sessions;
create policy workout_sessions_update_own on public.workout_sessions
for update to authenticated
using (client_user_id = (select auth.uid()))
with check (client_user_id = (select auth.uid()));

drop policy if exists exercise_logs_select_own on public.exercise_logs;
create policy exercise_logs_select_own on public.exercise_logs
for select to authenticated
using (
  exists (
    select 1 from public.workout_sessions ws
    where ws.id = workout_session_id
      and ws.client_user_id = (select auth.uid())
  )
);

drop policy if exists exercise_logs_insert_own on public.exercise_logs;
create policy exercise_logs_insert_own on public.exercise_logs
for insert to authenticated
with check (
  exists (
    select 1 from public.workout_sessions ws
    where ws.id = workout_session_id
      and ws.client_user_id = (select auth.uid())
  )
);

drop policy if exists subscriptions_read_own on public.client_subscriptions;
create policy subscriptions_read_own on public.client_subscriptions
for select to authenticated
using (client_user_id = (select auth.uid()));

drop policy if exists payments_read_own on public.payment_records;
create policy payments_read_own on public.payment_records
for select to authenticated
using (client_user_id = (select auth.uid()));

commit;
