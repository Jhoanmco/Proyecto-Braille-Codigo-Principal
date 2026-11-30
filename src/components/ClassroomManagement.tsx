import React, { useEffect, useState } from 'react';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { useCamino } from '../context/CaminoContext';
import { StudentRecord } from '../types/camino';
import { supabase } from '../lib/supabase';

interface Classroom {
  id: string;
  name: string;
}

interface GuardianLink {
  id: string;
  name: string;
}

interface ClassroomAdminResponse {
  classroom?: Classroom;
  code?: string;
  student?: { id: string; name: string };
  guardian?: GuardianLink;
}

const fieldClass =
  'min-h-[44px] w-full px-3 bg-[var(--surface)] border border-[var(--line)] rounded-[4px]';

const FRIENDLY_ERRORS: Record<string, string> = {
  classroom_code_generation_failed:
    'No se pudo generar un código único. Inténtalo otra vez.',
  classroom_code_rotation_failed:
    'No se pudo cambiar el código del aula. Inténtalo otra vez.',
  classroom_creation_failed: 'No se pudo crear el aula.',
  classroom_not_found: 'No tienes acceso a esa aula.',
  guardian_not_found:
    'No existe una cuenta con ese correo. Pídele que cree su cuenta primero.',
  account_is_not_a_companion:
    'Ese correo pertenece a una cuenta que no tiene el rol acompañante.',
  guardian_link_failed: 'No se pudo vincular la cuenta acompañante.',
  guardian_unlink_failed: 'No se pudo quitar el vínculo.',
  invalid_classroom_name: 'El nombre del aula debe tener entre 2 y 80 caracteres.',
  invalid_email: 'Escribe un correo válido.',
  invalid_student_details: 'Revisa el nombre y el PIN de 4 a 8 dígitos.',
  pin_already_used: 'Ese PIN ya está asignado en esta aula. Elige otro.',
  student_creation_failed: 'No se pudo crear la cuenta del estudiante.',
  student_enrollment_failed:
    'No se pudo completar el registro. Verifica que el PIN no esté repetido.',
  student_not_in_classroom:
    'El estudiante ya no pertenece al aula seleccionada.',
  unauthorized: 'La sesión expiró. Vuelve a iniciar sesión.',
};

async function errorMessage(error: unknown): Promise<string> {
  if (error instanceof FunctionsHttpError) {
    try {
      const body = (await error.context.clone().json()) as { error?: string };
      if (body.error && FRIENDLY_ERRORS[body.error]) {
        return FRIENDLY_ERRORS[body.error];
      }
    } catch {
      return 'El servidor no pudo completar la operación.';
    }
  }
  return error instanceof Error
    ? error.message
    : 'No se pudo completar la operación.';
}

async function runAdminAction(
  body: Record<string, string>
): Promise<ClassroomAdminResponse> {
  if (!supabase) throw new Error('Supabase no está configurado.');
  const { data, error } = await supabase.functions.invoke<ClassroomAdminResponse>(
    'classroom-admin',
    { body }
  );
  if (error) throw error;
  if (!data) throw new Error('El servidor devolvió una respuesta vacía.');
  return data;
}

export const ClassroomManagement: React.FC = () => {
  const { uid, alumnos, refrescarDatos, mostrarToast } = useCamino();
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [studentClass, setStudentClass] = useState<Record<string, string>>({});
  const [guardians, setGuardians] = useState<Record<string, GuardianLink[]>>({});
  const [className, setClassName] = useState('');
  const [studentName, setStudentName] = useState('');
  const [studentPin, setStudentPin] = useState('');
  const [guardianEmails, setGuardianEmails] = useState<Record<string, string>>(
    {}
  );
  const [displayedCode, setDisplayedCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState('');

  useEffect(() => {
    const client = supabase;
    if (!client || !uid) return;
    let active = true;

    const loadManagementData = async () => {
      try {
        const { data: classRows, error: classError } = await client
          .from('classrooms')
          .select('id, name')
          .eq('teacher_id', uid);
        if (classError) throw classError;
        if (!active) return;

        const loadedClasses = classRows || [];
        setClassrooms(loadedClasses);
        setSelectedClassId((current) =>
          loadedClasses.some((item) => item.id === current)
            ? current
            : loadedClasses[0]?.id || ''
        );

        const studentIds = alumnos.map((student) => student.id);
        if (!studentIds.length) {
          setStudentClass({});
          setGuardians({});
          return;
        }

        const { data: memberships, error: membershipError } = await client
          .from('classroom_students')
          .select('classroom_id, student_id')
          .in('student_id', studentIds);
        if (membershipError) throw membershipError;
        const classByStudent = Object.fromEntries(
          (memberships || []).map((row) => [row.student_id, row.classroom_id])
        );
        setStudentClass(classByStudent);

        const { data: links, error: linksError } = await client
          .from('student_guardians')
          .select('student_id, guardian_id')
          .in('student_id', studentIds);
        if (linksError) throw linksError;
        const guardianIds = [...new Set((links || []).map((link) => link.guardian_id))];
        const { data: guardianProfiles, error: guardianProfilesError } =
          guardianIds.length
            ? await client
                .from('profiles')
                .select('id, display_name')
                .in('id', guardianIds)
            : { data: [], error: null };
        if (guardianProfilesError) throw guardianProfilesError;

        const names = new Map(
          (guardianProfiles || []).map((profile) => [
            profile.id,
            profile.display_name || 'Acompañante',
          ])
        );
        const grouped: Record<string, GuardianLink[]> = {};
        (links || []).forEach((link) => {
          grouped[link.student_id] ||= [];
          grouped[link.student_id].push({
            id: link.guardian_id,
            name: names.get(link.guardian_id) || 'Acompañante',
          });
        });
        setGuardians(grouped);
        setErrorText('');
      } catch (error) {
        console.error('Could not load classroom management data:', error);
        if (active) {
          setErrorText('No se pudo cargar la gestión del aula y sus vínculos.');
        }
      }
    };

    void loadManagementData();
    return () => {
      active = false;
    };
  }, [alumnos, uid]);

  const handleCreateClassroom = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setErrorText('');
    try {
      const result = await runAdminAction({
        action: 'create_classroom',
        name: className.trim(),
      });
      if (!result.classroom || !result.code) {
        throw new Error('El servidor no devolvió el aula y su código.');
      }
      setClassrooms((current) => [...current, result.classroom!]);
      setSelectedClassId(result.classroom.id);
      setDisplayedCode(result.code);
      setClassName('');
    } catch (error) {
      setErrorText(await errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleRotateCode = async () => {
    if (!selectedClassId) return;
    setBusy(true);
    setErrorText('');
    try {
      const result = await runAdminAction({
        action: 'rotate_class_code',
        classroomId: selectedClassId,
      });
      if (!result.code) throw new Error('El servidor no devolvió el código.');
      setDisplayedCode(result.code);
      mostrarToast('Código nuevo listo. El anterior dejó de funcionar.');
    } catch (error) {
      setErrorText(await errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleEnrollStudent = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedClassId) return;
    setBusy(true);
    setErrorText('');
    try {
      await runAdminAction({
        action: 'enroll_student',
        classroomId: selectedClassId,
        name: studentName.trim(),
        pin: studentPin,
      });
      setStudentName('');
      setStudentPin('');
      mostrarToast('Estudiante registrado en el aula.');
      refrescarDatos();
    } catch (error) {
      setErrorText(await errorMessage(error));
      setBusy(false);
    }
  };

  const handleLinkGuardian = async (
    event: React.FormEvent,
    student: StudentRecord
  ) => {
    event.preventDefault();
    const classroomId = studentClass[student.id];
    const email = guardianEmails[student.id]?.trim();
    if (!classroomId || !email) return;
    setBusy(true);
    setErrorText('');
    try {
      await runAdminAction({
        action: 'link_guardian',
        classroomId,
        studentId: student.id,
        email,
      });
      setGuardianEmails((current) => ({ ...current, [student.id]: '' }));
      mostrarToast(`Acompañante vinculado a ${student.perfil.nino}.`);
      refrescarDatos();
    } catch (error) {
      setErrorText(await errorMessage(error));
      setBusy(false);
    }
  };

  const handleUnlinkGuardian = async (
    student: StudentRecord,
    guardian: GuardianLink
  ) => {
    const classroomId = studentClass[student.id];
    if (!classroomId) return;
    setBusy(true);
    setErrorText('');
    try {
      await runAdminAction({
        action: 'unlink_guardian',
        classroomId,
        studentId: student.id,
        guardianId: guardian.id,
      });
      mostrarToast('Acompañante desvinculado.');
      refrescarDatos();
    } catch (error) {
      setErrorText(await errorMessage(error));
      setBusy(false);
    }
  };

  return (
    <section className="space-y-5 border-t border-[var(--line)] pt-8">
      <div className="space-y-2">
        <h2 className="font-editorial text-[1.5rem] text-[var(--ink)]">
          Gestión del aula en línea
        </h2>
        <p className="text-[0.94rem] text-[var(--muted)]">
          Crea aulas, registra estudiantes con su PIN y vincula las cuentas de
          acompañantes. Cada vínculo limita el acceso a los estudiantes
          asignados.
        </p>
      </div>

      {errorText && (
        <p
          role="alert"
          className="border border-[var(--warn)] bg-[var(--warn-soft)] rounded-[4px] p-3"
        >
          {errorText}
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form
          onSubmit={(event) => void handleCreateClassroom(event)}
          className="bg-[var(--surface)] border border-[var(--line)] rounded-[4px] p-5 space-y-3"
        >
          <h3 className="font-bold">Crear aula</h3>
          <label className="block space-y-1.5 text-[0.9rem] font-semibold">
            <span>Nombre del aula</span>
            <input
              required
              minLength={2}
              maxLength={80}
              value={className}
              onChange={(event) => setClassName(event.target.value)}
              className={fieldClass}
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] px-4 bg-[var(--accent)] text-[var(--accent-ink)] rounded-[4px] font-bold disabled:opacity-60 cursor-pointer"
          >
            Crear aula y generar código
          </button>
        </form>

        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[4px] p-5 space-y-3">
          <h3 className="font-bold">Código de acceso</h3>
          <label className="block space-y-1.5 text-[0.9rem] font-semibold">
            <span>Aula</span>
            <select
              value={selectedClassId}
              onChange={(event) => {
                setSelectedClassId(event.target.value);
                setDisplayedCode('');
              }}
              disabled={!classrooms.length || busy}
              className={fieldClass}
            >
              {classrooms.map((classroom) => (
                <option key={classroom.id} value={classroom.id}>
                  {classroom.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={!selectedClassId || busy}
            onClick={() => void handleRotateCode()}
            className="min-h-[44px] px-4 border border-[var(--line)] rounded-[4px] font-semibold disabled:opacity-50 cursor-pointer"
          >
            Generar o cambiar código
          </button>
          {displayedCode && (
            <p
              role="status"
              className="rounded-[4px] bg-[var(--accent-soft)] p-3 font-mono text-lg font-bold tracking-wider"
            >
              {displayedCode}
              <span className="block pt-1 font-sans text-xs font-normal tracking-normal">
                Guarda y comparte este código. Solo se muestra al generarlo; un
                cambio invalida el anterior.
              </span>
            </p>
          )}
        </div>
      </div>

      {selectedClassId && (
        <form
          onSubmit={(event) => void handleEnrollStudent(event)}
          className="bg-[var(--surface)] border border-[var(--line)] rounded-[4px] p-5 grid grid-cols-1 md:grid-cols-[1fr_180px_auto] gap-3 items-end"
        >
          <label className="block space-y-1.5 text-[0.9rem] font-semibold">
            <span>Nombre del estudiante</span>
            <input
              required
              maxLength={100}
              value={studentName}
              onChange={(event) => setStudentName(event.target.value)}
              className={fieldClass}
            />
          </label>
          <label className="block space-y-1.5 text-[0.9rem] font-semibold">
            <span>PIN (4–8 dígitos)</span>
            <input
              required
              type="password"
              inputMode="numeric"
              minLength={4}
              maxLength={8}
              pattern="[0-9]{4,8}"
              value={studentPin}
              onChange={(event) => setStudentPin(event.target.value)}
              className={fieldClass}
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] px-4 bg-[var(--accent)] text-[var(--accent-ink)] rounded-[4px] font-bold disabled:opacity-60 cursor-pointer"
          >
            Registrar estudiante
          </button>
        </form>
      )}

      <div className="space-y-3">
        <h3 className="font-bold">Cuentas de acompañantes vinculadas</h3>
        {alumnos.length ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {alumnos.map((student) => {
              const classroomId = studentClass[student.id];
              return (
                <article
                  key={student.id}
                  className="bg-[var(--surface)] border border-[var(--line)] rounded-[4px] p-4 space-y-3"
                >
                  <h4 className="font-semibold">{student.perfil.nino}</h4>
                  {guardians[student.id]?.length ? (
                    <ul className="space-y-2 text-sm">
                      {guardians[student.id].map((guardian) => (
                        <li
                          key={guardian.id}
                          className="flex items-center justify-between gap-2"
                        >
                          <span>{guardian.name}</span>
                          <button
                            type="button"
                            disabled={busy || !classroomId}
                            onClick={() =>
                              void handleUnlinkGuardian(student, guardian)
                            }
                            className="min-h-[36px] px-2 border border-[var(--warn)] text-[var(--warn)] rounded-[4px] text-xs font-semibold disabled:opacity-50 cursor-pointer"
                          >
                            Desvincular
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-[var(--muted)]">
                      Sin acompañantes vinculados.
                    </p>
                  )}
                  <form
                    onSubmit={(event) =>
                      void handleLinkGuardian(event, student)
                    }
                    className="flex flex-col sm:flex-row gap-2"
                  >
                    <input
                      type="email"
                      required
                      placeholder="Correo de cuenta acompañante"
                      aria-label={`Correo de acompañante de ${student.perfil.nino}`}
                      value={guardianEmails[student.id] || ''}
                      onChange={(event) =>
                        setGuardianEmails((current) => ({
                          ...current,
                          [student.id]: event.target.value,
                        }))
                      }
                      className={fieldClass}
                    />
                    <button
                      type="submit"
                      disabled={busy || !classroomId}
                      className="min-h-[44px] px-3 border border-[var(--line)] rounded-[4px] text-sm font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      Vincular
                    </button>
                  </form>
                </article>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-[var(--muted)]">
            Registra un estudiante en un aula para poder vincular cuentas de
            acompañantes.
          </p>
        )}
      </div>
    </section>
  );
};
