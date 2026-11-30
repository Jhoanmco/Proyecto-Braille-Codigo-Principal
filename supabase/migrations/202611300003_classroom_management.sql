create or replace function public.find_auth_user_by_email(p_email text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select auth_user.id
  from auth.users as auth_user
  where pg_catalog.lower(auth_user.email) = pg_catalog.lower(pg_catalog.btrim(p_email))
    and auth_user.email_confirmed_at is not null
  limit 1;
$$;

revoke all on function public.find_auth_user_by_email(text)
  from public, anon, authenticated;
grant execute on function public.find_auth_user_by_email(text)
  to service_role;

create or replace function public.rotate_classroom_code(
  p_classroom_id uuid,
  p_teacher_id uuid,
  p_new_code_hash text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_code_hash text;
begin
  if p_new_code_hash !~ '^[a-f0-9]{64}$'
    or not exists (
      select 1
      from public.profiles as profile
      where profile.id = p_teacher_id
        and profile.role = 'docente'
    )
  then
    raise exception 'Invalid classroom code request';
  end if;

  select classroom.code_hash
    into v_old_code_hash
  from public.classrooms as classroom
  where classroom.id = p_classroom_id
    and classroom.teacher_id = p_teacher_id
  for update;

  if v_old_code_hash is null then
    raise exception 'Classroom not found';
  end if;

  update public.classrooms
  set code_hash = p_new_code_hash
  where id = p_classroom_id
    and teacher_id = p_teacher_id;

  update public.student_login_credentials
  set class_code_hash = p_new_code_hash
  where class_code_hash = v_old_code_hash;
end;
$$;

revoke all on function public.rotate_classroom_code(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.rotate_classroom_code(uuid, uuid, text)
  to service_role;

create policy "Teachers can read linked guardian profiles"
  on public.profiles for select to authenticated
  using (
    exists (
      select 1
      from public.student_guardians as relation
      join public.classroom_students as membership
        on membership.student_id = relation.student_id
      join public.classrooms as classroom
        on classroom.id = membership.classroom_id
      where relation.guardian_id = profiles.id
        and classroom.teacher_id = (select auth.uid())
    )
  );
