create table if not exists public.curriculum_units (
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  unit_id text not null,
  unit_data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (teacher_id, unit_id),
  check (jsonb_typeof(unit_data) = 'object')
);

alter table public.curriculum_units enable row level security;
revoke all on public.curriculum_units from anon, authenticated;
grant select, insert, update, delete on public.curriculum_units to authenticated;

create or replace function public.can_access_curriculum(p_teacher_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles as actor
    where actor.id = (select auth.uid())
      and (
        (
          actor.role = 'docente'
          and actor.id = p_teacher_id
        )
        or (
          actor.role = 'estudiante'
          and exists (
            select 1
            from public.classroom_students as membership
            join public.classrooms as classroom
              on classroom.id = membership.classroom_id
            where membership.student_id = actor.id
              and classroom.teacher_id = p_teacher_id
          )
        )
        or (
          actor.role = 'acompanante'
          and exists (
            select 1
            from public.student_guardians as relation
            join public.classroom_students as membership
              on membership.student_id = relation.student_id
            join public.classrooms as classroom
              on classroom.id = membership.classroom_id
            where relation.guardian_id = actor.id
              and classroom.teacher_id = p_teacher_id
          )
        )
      )
  );
$$;

revoke all on function public.can_access_curriculum(uuid)
  from public, anon, authenticated;
grant execute on function public.can_access_curriculum(uuid) to authenticated;

create policy "Linked users can read curriculum"
  on public.curriculum_units for select to authenticated
  using (
    public.can_access_curriculum(teacher_id)
    and (
      teacher_id = (select auth.uid())
      or not (unit_data @> '{"oculta": true}'::jsonb)
    )
  );

create or replace function public.get_curriculum_units()
returns table (unit_id text, unit_data jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select
    curriculum.unit_id,
    case
      when curriculum.teacher_id <> (select auth.uid())
        and curriculum.unit_data @> '{"oculta": true}'::jsonb
        then '{"oculta": true}'::jsonb
      else curriculum.unit_data
    end
  from public.curriculum_units as curriculum
  where public.can_access_curriculum(curriculum.teacher_id);
$$;

revoke all on function public.get_curriculum_units()
  from public, anon, authenticated;
grant execute on function public.get_curriculum_units() to authenticated;

create policy "Teachers can create curriculum"
  on public.curriculum_units for insert to authenticated
  with check (
    teacher_id = (select auth.uid())
    and exists (
      select 1
      from public.profiles as actor
      where actor.id = (select auth.uid())
        and actor.role = 'docente'
    )
  );

create policy "Teachers can update curriculum"
  on public.curriculum_units for update to authenticated
  using (
    teacher_id = (select auth.uid())
    and exists (
      select 1
      from public.profiles as actor
      where actor.id = (select auth.uid())
        and actor.role = 'docente'
    )
  )
  with check (
    teacher_id = (select auth.uid())
    and exists (
      select 1
      from public.profiles as actor
      where actor.id = (select auth.uid())
        and actor.role = 'docente'
    )
  );

create policy "Teachers can delete curriculum"
  on public.curriculum_units for delete to authenticated
  using (
    teacher_id = (select auth.uid())
    and exists (
      select 1
      from public.profiles as actor
      where actor.id = (select auth.uid())
        and actor.role = 'docente'
    )
  );

do $$
begin
  if exists (
    select 1
    from pg_catalog.pg_publication
    where pubname = 'supabase_realtime'
  ) and not exists (
    select 1
    from pg_catalog.pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'curriculum_units'
  ) then
    alter publication supabase_realtime add table public.curriculum_units;
  end if;
end;
$$;
