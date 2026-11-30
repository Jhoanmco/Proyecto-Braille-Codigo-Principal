create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'acompanante'
    check (role in ('docente', 'acompanante', 'estudiante')),
  display_name text,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;

create policy "Users can read their own profile"
  on public.profiles
  for select
  to authenticated
  using (id = (select auth.uid()));

create or replace function public.create_profile_for_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, role, display_name)
  values (
    new.id,
    'acompanante',
    nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'display_name'), '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.create_profile_for_auth_user() from public, anon, authenticated;
grant execute on function public.create_profile_for_auth_user() to supabase_auth_admin;

drop trigger if exists create_profile_after_auth_user_insert on auth.users;
create trigger create_profile_after_auth_user_insert
  after insert on auth.users
  for each row execute function public.create_profile_for_auth_user();

create table if not exists public.student_login_credentials (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  class_code_hash text not null,
  pin_hash text not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.student_login_credentials enable row level security;
revoke all on public.student_login_credentials from anon, authenticated;

create table if not exists public.student_login_rate_limits (
  bucket_hash text primary key,
  window_started_at timestamptz not null,
  attempts integer not null check (attempts > 0)
);

alter table public.student_login_rate_limits enable row level security;
revoke all on public.student_login_rate_limits from anon, authenticated;

create or replace function public.create_student_login_credential(
  p_user_id uuid,
  p_class_code_hash text,
  p_pin text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_class_code_hash !~ '^[a-f0-9]{64}$'
    or p_pin !~ '^[0-9]{4,8}$'
  then
    raise exception 'Invalid student credential format';
  end if;

  if not exists (
    select 1
    from public.profiles
    where id = p_user_id
      and role = 'estudiante'
  ) then
    raise exception 'User must have the student role';
  end if;

  if exists (
    select 1
    from public.student_login_credentials as credentials
    where credentials.class_code_hash = p_class_code_hash
      and credentials.pin_hash = extensions.crypt(p_pin, credentials.pin_hash)
  ) then
    raise exception 'PIN already assigned in this classroom';
  end if;

  insert into public.student_login_credentials (
    user_id,
    class_code_hash,
    pin_hash
  )
  values (
    p_user_id,
    p_class_code_hash,
    extensions.crypt(p_pin, extensions.gen_salt('bf', 10))
  );
end;
$$;

revoke all on function public.create_student_login_credential(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.create_student_login_credential(uuid, text, text)
  to service_role;

create or replace function public.verify_student_login(
  p_class_code_hash text,
  p_pin text,
  p_rate_limit_key text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempts integer;
  v_match_count integer;
  v_user_id uuid;
begin
  if p_class_code_hash !~ '^[a-f0-9]{64}$'
    or p_rate_limit_key !~ '^[a-f0-9]{64}$'
    or p_pin !~ '^[0-9]{4,8}$'
  then
    return null;
  end if;

  select rate_limits.attempts
  into v_attempts
  from public.student_login_rate_limits as rate_limits
  where rate_limits.bucket_hash = p_rate_limit_key
    and rate_limits.window_started_at > pg_catalog.now() - interval '15 minutes';

  if coalesce(v_attempts, 0) >= 30 then
    return null;
  end if;

  select count(*), (pg_catalog.array_agg(credentials.user_id))[1]
  into v_match_count, v_user_id
  from public.student_login_credentials as credentials
  join public.profiles as profile on profile.id = credentials.user_id
  where credentials.class_code_hash = p_class_code_hash
    and credentials.enabled
    and profile.role = 'estudiante'
    and credentials.pin_hash = extensions.crypt(p_pin, credentials.pin_hash);

  if v_match_count = 1 then
    return v_user_id;
  end if;

  insert into public.student_login_rate_limits as current_bucket (
    bucket_hash,
    window_started_at,
    attempts
  )
  values (p_rate_limit_key, pg_catalog.now(), 1)
  on conflict (bucket_hash) do update
  set
    window_started_at = case
      when current_bucket.window_started_at <= pg_catalog.now() - interval '15 minutes'
        then pg_catalog.now()
      else current_bucket.window_started_at
    end,
    attempts = case
      when current_bucket.window_started_at <= pg_catalog.now() - interval '15 minutes'
        then 1
      else current_bucket.attempts + 1
    end
  returning attempts into v_attempts;
  return null;
end;
$$;

revoke all on function public.verify_student_login(text, text, text)
  from public, anon, authenticated;
grant execute on function public.verify_student_login(text, text, text)
  to service_role;
