create table if not exists public.classrooms (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  code_hash text not null unique
    check (code_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.classroom_students (
  classroom_id uuid not null references public.classrooms (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (classroom_id, student_id),
  unique (student_id)
);

create table if not exists public.student_guardians (
  student_id uuid not null references public.profiles (id) on delete cascade,
  guardian_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (student_id, guardian_id),
  check (student_id <> guardian_id)
);

create table if not exists public.student_progress (
  student_id uuid primary key references public.profiles (id) on delete cascade,
  student_profile jsonb not null default '{}'::jsonb,
  done jsonb not null default '{}'::jsonb,
  checks jsonb not null default '{}'::jsonb,
  activities jsonb not null default '{}'::jsonb,
  attempts jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  check (jsonb_typeof(student_profile) = 'object'),
  check (jsonb_typeof(done) = 'object'),
  check (jsonb_typeof(checks) = 'object'),
  check (jsonb_typeof(activities) = 'object'),
  check (jsonb_typeof(attempts) = 'object')
);

create table if not exists public.student_teacher_notes (
  student_id uuid primary key references public.profiles (id) on delete cascade,
  note text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.curriculum_sequence (
  unit_id text primary key,
  position integer not null unique check (position > 0)
);

insert into public.curriculum_sequence (unit_id, position)
values
  ('m1u1', 1),
  ('m1u2', 2),
  ('m1u3', 3),
  ('m1u4', 4),
  ('m1u5', 5),
  ('m1u6', 6),
  ('m1u7', 7),
  ('m1u8', 8),
  ('m1u9', 9),
  ('m1u10', 10)
on conflict (unit_id) do update set position = excluded.position;

alter table public.classrooms enable row level security;
alter table public.classroom_students enable row level security;
alter table public.student_guardians enable row level security;
alter table public.student_progress enable row level security;
alter table public.student_teacher_notes enable row level security;
alter table public.curriculum_sequence enable row level security;

revoke all on public.classrooms, public.classroom_students,
  public.student_guardians, public.student_progress,
  public.student_teacher_notes, public.curriculum_sequence
  from anon, authenticated;

grant select (id, teacher_id, name, created_at)
  on public.classrooms to authenticated;
grant select on public.classroom_students, public.student_guardians,
  public.student_progress, public.student_teacher_notes to authenticated;

create or replace function public.can_access_student(p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    auth.uid() = p_student_id
    or exists (
      select 1
      from public.classroom_students as membership
      join public.classrooms as classroom
        on classroom.id = membership.classroom_id
      where membership.student_id = p_student_id
        and classroom.teacher_id = auth.uid()
    )
    or exists (
      select 1
      from public.student_guardians as relation
      where relation.student_id = p_student_id
        and relation.guardian_id = auth.uid()
    );
$$;

revoke all on function public.can_access_student(uuid) from public, anon;
grant execute on function public.can_access_student(uuid) to authenticated;

create policy "Teachers and linked users can read their classrooms"
  on public.classrooms for select to authenticated
  using (
    teacher_id = (select auth.uid())
    or exists (
      select 1
      from public.classroom_students as membership
      where membership.classroom_id = id
        and public.can_access_student(membership.student_id)
    )
  );

create policy "Users can read their student links"
  on public.classroom_students for select to authenticated
  using (public.can_access_student(student_id));

create policy "Users can read their guardian links"
  on public.student_guardians for select to authenticated
  using (
    guardian_id = (select auth.uid())
    or public.can_access_student(student_id)
  );

create policy "Users can read authorized student progress"
  on public.student_progress for select to authenticated
  using (public.can_access_student(student_id));

create policy "Teachers can read notes for their students"
  on public.student_teacher_notes for select to authenticated
  using (
    exists (
      select 1
      from public.classroom_students as membership
      join public.classrooms as classroom
        on classroom.id = membership.classroom_id
      where membership.student_id = student_teacher_notes.student_id
        and classroom.teacher_id = (select auth.uid())
    )
  );

drop policy if exists "Users can read linked profiles" on public.profiles;
create policy "Users can read linked profiles"
  on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or public.can_access_student(id)
  );

create or replace function public.save_student_progress(
  p_student_id uuid,
  p_payload jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_done jsonb;
  v_previous_done jsonb;
  v_new_unit text;
  v_new_position integer;
  v_next_position integer;
  v_new_count integer;
begin
  if v_actor is null
    or p_payload is null
    or jsonb_typeof(p_payload) <> 'object'
  then
    raise exception 'Invalid progress request';
  end if;

  select profile.role
    into v_role
  from public.profiles as profile
  where profile.id = v_actor;

  if v_role is null or not (
    v_actor = p_student_id
    or (
      v_role = 'docente'
      and exists (
        select 1
        from public.classroom_students as membership
        join public.classrooms as classroom
          on classroom.id = membership.classroom_id
        where membership.student_id = p_student_id
          and classroom.teacher_id = v_actor
      )
    )
    or (
      v_role = 'acompanante'
      and exists (
        select 1
        from public.student_guardians as relation
        where relation.student_id = p_student_id
          and relation.guardian_id = v_actor
      )
    )
  ) then
    raise exception 'Not authorized to update this student';
  end if;

  v_done := coalesce(p_payload -> 'done', '{}'::jsonb);
  if jsonb_typeof(v_done) <> 'object'
    or jsonb_typeof(coalesce(p_payload -> 'checks', '{}'::jsonb)) <> 'object'
    or jsonb_typeof(coalesce(p_payload -> 'activities', '{}'::jsonb)) <> 'object'
    or jsonb_typeof(coalesce(p_payload -> 'attempts', '{}'::jsonb)) <> 'object'
    or jsonb_typeof(coalesce(p_payload -> 'profile', '{}'::jsonb)) <> 'object'
  then
    raise exception 'Invalid progress data';
  end if;

  select coalesce(progress.done, '{}'::jsonb)
    into v_previous_done
  from public.student_progress as progress
  where progress.student_id = p_student_id;
  v_previous_done := coalesce(v_previous_done, '{}'::jsonb);

  if v_role <> 'docente' then
    if v_role = 'estudiante' and exists (
      select 1
      from public.student_progress as existing
      where existing.student_id = p_student_id
        and coalesce(p_payload -> 'profile', '{}'::jsonb)
          is distinct from existing.student_profile
    ) then
      raise exception 'Only a teacher or guardian can edit the student profile';
    end if;

    if exists (
      select 1
      from jsonb_object_keys(v_previous_done) as previous(unit_id)
      where not (v_done ? previous.unit_id)
    ) then
      raise exception 'Only a teacher can reset completed units';
    end if;

    if exists (
      select 1
      from jsonb_each(v_previous_done) as previous(unit_id, value)
      where v_done -> previous.unit_id is distinct from previous.value
    ) then
      raise exception 'Completed unit records cannot be changed';
    end if;

    select count(*) into v_new_count
    from jsonb_object_keys(v_done) as entry(unit_id)
    where not (v_previous_done ? entry.unit_id);

    if v_new_count > 1 then
      raise exception 'Complete one unit at a time';
    end if;

    select min(sequence.position)
      into v_next_position
    from public.curriculum_sequence as sequence
    where not (v_previous_done ? sequence.unit_id);

    if exists (
      select 1
      from (
        select jsonb_object_keys(coalesce(p_payload -> 'checks', '{}'::jsonb)) as unit_id
        union
        select jsonb_object_keys(coalesce(p_payload -> 'activities', '{}'::jsonb))
        union
        select jsonb_object_keys(coalesce(p_payload -> 'attempts', '{}'::jsonb))
      ) as changed_units
      left join public.curriculum_sequence as sequence
        on sequence.unit_id = changed_units.unit_id
      where sequence.position is null
        or (
          not (v_previous_done ? changed_units.unit_id)
          and (
          v_next_position is null
          or sequence.position > v_next_position
          )
        )
    ) then
      raise exception 'Complete earlier units before recording progress';
    end if;

    if v_new_count = 1 then
      select entry.unit_id into v_new_unit
      from jsonb_object_keys(v_done) as entry(unit_id)
      where not (v_previous_done ? entry.unit_id)
      limit 1;

      select sequence.position
        into v_new_position
      from public.curriculum_sequence as sequence
      where sequence.unit_id = v_new_unit;

      if v_new_position is null or v_new_position is distinct from v_next_position then
        raise exception 'Complete earlier units before advancing';
      end if;
    end if;
  end if;

  insert into public.student_progress (
    student_id,
    student_profile,
    done,
    checks,
    activities,
    attempts,
    updated_at
  )
  values (
    p_student_id,
    coalesce(p_payload -> 'profile', '{}'::jsonb),
    v_done,
    coalesce(p_payload -> 'checks', '{}'::jsonb),
    coalesce(p_payload -> 'activities', '{}'::jsonb),
    coalesce(p_payload -> 'attempts', '{}'::jsonb),
    now()
  )
  on conflict (student_id) do update set
    student_profile = excluded.student_profile,
    done = excluded.done,
    checks = excluded.checks,
    activities = excluded.activities,
    attempts = excluded.attempts,
    updated_at = excluded.updated_at;

  if v_role = 'docente' then
    insert into public.student_teacher_notes (student_id, note, updated_at)
    values (
      p_student_id,
      coalesce(p_payload ->> 'teacher_note', ''),
      now()
    )
    on conflict (student_id) do update set
      note = excluded.note,
      updated_at = excluded.updated_at;
  end if;
end;
$$;

revoke all on function public.save_student_progress(uuid, jsonb)
  from public, anon;
grant execute on function public.save_student_progress(uuid, jsonb)
  to authenticated;
