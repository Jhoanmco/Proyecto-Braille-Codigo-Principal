import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const allowedOrigin = Deno.env.get('APP_ORIGIN') || 'http://localhost:3000';
const corsHeaders = {
  'Access-Control-Allow-Origin': allowedOrigin,
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
};
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface RequestBody {
  action?: unknown;
  classroomId?: unknown;
  name?: unknown;
  pin?: unknown;
  email?: unknown;
  studentId?: unknown;
  guardianId?: unknown;
}

function respond(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value
    )
  );
}

function isEmail(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
  );
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value)
  );
  return toHex(new Uint8Array(digest));
}

function makeClassCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const code = Array.from(
    bytes,
    (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]
  ).join('');
  return `CT-${code}`;
}

async function requireTeacher(
  authorization: string,
  url: string,
  anonKey: string,
  admin: ReturnType<typeof createClient>
) {
  const token = authorization.replace(/^Bearer\s+/i, '');
  const userClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const {
    data: { user },
    error: userError,
  } = await userClient.auth.getUser(token);
  if (userError || !user) return { error: 'unauthorized' as const };

  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();
  if (profileError) throw profileError;
  if (profile?.role !== 'docente') {
    return { error: 'teacher_role_required' as const };
  }
  return { user };
}

async function requireOwnedStudent(
  admin: ReturnType<typeof createClient>,
  teacherId: string,
  classroomId: string,
  studentId: string
) {
  const { data: classroom, error: classroomError } = await admin
    .from('classrooms')
    .select('id')
    .eq('id', classroomId)
    .eq('teacher_id', teacherId)
    .maybeSingle();
  if (classroomError) throw classroomError;
  if (!classroom) return false;

  const { data: membership, error: membershipError } = await admin
    .from('classroom_students')
    .select('student_id')
    .eq('classroom_id', classroomId)
    .eq('student_id', studentId)
    .maybeSingle();
  if (membershipError) throw membershipError;
  return !!membership;
}

async function removeStudentAccount(
  admin: ReturnType<typeof createClient>,
  studentId: string,
  classroomId: string
) {
  const { error: membershipError } = await admin
    .from('classroom_students')
    .delete()
    .eq('classroom_id', classroomId)
    .eq('student_id', studentId);
  if (membershipError) {
    console.error('Could not roll back student classroom membership:', membershipError.message);
  }
  const { error: userError } = await admin.auth.admin.deleteUser(studentId);
  if (userError) {
    console.error('Could not roll back the provisioned student account:', userError.message);
  }
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (request.method !== 'POST') {
    return respond(405, { error: 'method_not_allowed' });
  }

  const origin = request.headers.get('origin');
  if (allowedOrigin !== '*' && origin && origin !== allowedOrigin) {
    return respond(403, { error: 'origin_not_allowed' });
  }

  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) {
    return respond(401, { error: 'unauthorized' });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error('Classroom admin function is missing required secrets.');
    return respond(500, { error: 'service_unavailable' });
  }

  let parsedBody: unknown;
  try {
    parsedBody = await request.json();
  } catch {
    return respond(400, { error: 'invalid_request' });
  }
  if (typeof parsedBody !== 'object' || parsedBody === null) {
    return respond(400, { error: 'invalid_request' });
  }
  const body = parsedBody as RequestBody;

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  let teacher: { id: string };
  try {
    const result = await requireTeacher(
      authorization,
      supabaseUrl,
      anonKey,
      admin
    );
    if ('error' in result) {
      return respond(result.error === 'unauthorized' ? 401 : 403, {
        error: result.error,
      });
    }
    teacher = result.user;
  } catch (error) {
    console.error('Could not verify classroom administrator:', error);
    return respond(500, { error: 'service_unavailable' });
  }

  if (body.action === 'create_classroom') {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 80) {
      return respond(400, { error: 'invalid_classroom_name' });
    }

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const code = makeClassCode();
      const codeHash = await sha256(code);
      const { data: classroom, error } = await admin
        .from('classrooms')
        .insert({ teacher_id: teacher.id, name, code_hash: codeHash })
        .select('id, name')
        .single();
      if (!error) return respond(201, { classroom, code });
      if (!error.message.toLowerCase().includes('duplicate')) {
        console.error('Could not create classroom:', error.message);
        return respond(500, { error: 'classroom_creation_failed' });
      }
    }
    return respond(503, { error: 'classroom_code_generation_failed' });
  }

  if (
    body.action === 'rotate_class_code' ||
    body.action === 'enroll_student' ||
    body.action === 'link_guardian' ||
    body.action === 'unlink_guardian'
  ) {
    if (!isUuid(body.classroomId)) {
      return respond(400, { error: 'invalid_classroom' });
    }
    const { data: classroom, error: classroomError } = await admin
      .from('classrooms')
      .select('id, code_hash')
      .eq('id', body.classroomId)
      .eq('teacher_id', teacher.id)
      .maybeSingle();
    if (classroomError) {
      console.error('Could not load classroom:', classroomError.message);
      return respond(500, { error: 'classroom_lookup_failed' });
    }
    if (!classroom) return respond(404, { error: 'classroom_not_found' });

    if (body.action === 'rotate_class_code') {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const code = makeClassCode();
        const { error } = await admin.rpc('rotate_classroom_code', {
          p_classroom_id: classroom.id,
          p_teacher_id: teacher.id,
          p_new_code_hash: await sha256(code),
        });
        if (!error) return respond(200, { code });
        if (!error.message.toLowerCase().includes('duplicate')) {
          console.error('Could not rotate classroom code:', error.message);
          return respond(500, { error: 'classroom_code_rotation_failed' });
        }
      }
      return respond(503, { error: 'classroom_code_generation_failed' });
    }

    if (body.action === 'enroll_student') {
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
      if (name.length < 1 || name.length > 100 || !/^[0-9]{4,8}$/.test(pin)) {
        return respond(400, { error: 'invalid_student_details' });
      }

      const studentEmail = `student.${crypto.randomUUID()}@students.camino-tactil.invalid`;
      const temporaryPassword = `${crypto.randomUUID()}${crypto.randomUUID()}!`;
      const { data: created, error: createError } =
        await admin.auth.admin.createUser({
          email: studentEmail,
          password: temporaryPassword,
          email_confirm: true,
          user_metadata: { display_name: name },
        });
      if (createError || !created.user) {
        console.error('Could not create student account:', createError?.message);
        return respond(500, { error: 'student_creation_failed' });
      }

      const studentId = created.user.id;
      try {
        const { error: profileError } = await admin
          .from('profiles')
          .update({ role: 'estudiante', display_name: name })
          .eq('id', studentId);
        if (profileError) throw profileError;

        const { error: membershipError } = await admin
          .from('classroom_students')
          .insert({ classroom_id: classroom.id, student_id: studentId });
        if (membershipError) throw membershipError;

        const { error: credentialError } = await admin.rpc(
          'create_student_login_credential',
          {
            p_user_id: studentId,
            p_class_code_hash: classroom.code_hash,
            p_pin: pin,
          }
        );
        if (credentialError) throw credentialError;
      } catch (error) {
        await removeStudentAccount(admin, studentId, classroom.id);
        const message =
          error instanceof Error ? error.message : 'Student enrollment failed.';
        if (message.includes('PIN already assigned')) {
          return respond(409, { error: 'pin_already_used' });
        }
        console.error('Could not finish student enrollment:', message);
        return respond(500, { error: 'student_enrollment_failed' });
      }
      return respond(201, { student: { id: studentId, name } });
    }

    if (!isUuid(body.studentId)) {
      return respond(400, { error: 'invalid_student' });
    }
    if (
      !(await requireOwnedStudent(
        admin,
        teacher.id,
        classroom.id,
        body.studentId
      ))
    ) {
      return respond(404, { error: 'student_not_in_classroom' });
    }

    if (body.action === 'link_guardian') {
      if (!isEmail(body.email)) {
        return respond(400, { error: 'invalid_email' });
      }
      const { data: guardianId, error: lookupError } = await admin.rpc(
        'find_auth_user_by_email',
        { p_email: body.email.trim().toLowerCase() }
      );
      if (lookupError) {
        console.error('Could not find companion account:', lookupError.message);
        return respond(500, { error: 'guardian_lookup_failed' });
      }
      if (!guardianId) return respond(404, { error: 'guardian_not_found' });

      const { data: guardian, error: guardianError } = await admin
        .from('profiles')
        .select('id, role, display_name')
        .eq('id', guardianId)
        .maybeSingle();
      if (guardianError) {
        console.error('Could not load companion profile:', guardianError.message);
        return respond(500, { error: 'guardian_lookup_failed' });
      }
      if (!guardian || guardian.role !== 'acompanante') {
        return respond(409, { error: 'account_is_not_a_companion' });
      }

      const { error: linkError } = await admin
        .from('student_guardians')
        .upsert(
          { student_id: body.studentId, guardian_id: guardian.id },
          { onConflict: 'student_id,guardian_id', ignoreDuplicates: true }
        );
      if (linkError) {
        console.error('Could not link companion account:', linkError.message);
        return respond(500, { error: 'guardian_link_failed' });
      }
      return respond(200, {
        guardian: {
          id: guardian.id,
          name: guardian.display_name || body.email.trim().toLowerCase(),
        },
      });
    }

    if (!isUuid(body.guardianId)) {
      return respond(400, { error: 'invalid_guardian' });
    }
    const { error: unlinkError } = await admin
      .from('student_guardians')
      .delete()
      .eq('student_id', body.studentId)
      .eq('guardian_id', body.guardianId);
    if (unlinkError) {
      console.error('Could not unlink companion account:', unlinkError.message);
      return respond(500, { error: 'guardian_unlink_failed' });
    }
    return respond(200, { ok: true });
  }

  return respond(400, { error: 'invalid_action' });
});
