import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const allowedOrigin = Deno.env.get('APP_ORIGIN') || 'http://localhost:3000';
const corsHeaders = {
  'Access-Control-Allow-Origin': allowedOrigin,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
};

function respond(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: corsHeaders,
  });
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

async function hmacSha256(value: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(value)
  );
  return toHex(new Uint8Array(signature));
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return respond(400, { error: 'invalid_request' });
  }

  if (typeof body !== 'object' || body === null) {
    return respond(400, { error: 'invalid_request' });
  }

  const input = body as Record<string, unknown>;
  const classCode =
    typeof input.classCode === 'string' ? input.classCode.trim().toUpperCase() : '';
  const pin = typeof input.pin === 'string' ? input.pin.trim() : '';
  if (!/^[A-Z0-9-]{4,20}$/.test(classCode) || !/^[0-9]{4,8}$/.test(pin)) {
    return respond(401, { error: 'invalid_credentials' });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const pepper = Deno.env.get('STUDENT_LOGIN_PEPPER');
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !pepper) {
    console.error('Student login function is missing required secrets.');
    return respond(500, { error: 'login_unavailable' });
  }

  const forwardedFor = request.headers.get('x-forwarded-for') || 'unknown';
  const clientIp = forwardedFor.split(',')[0].trim();
  const [classCodeHash, rateLimitKey] = await Promise.all([
    sha256(classCode),
    hmacSha256(clientIp, pepper),
  ]);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: userId, error: lookupError } = await admin.rpc(
    'verify_student_login',
    {
      p_class_code_hash: classCodeHash,
      p_pin: pin,
      p_rate_limit_key: rateLimitKey,
    }
  );

  if (lookupError) {
    console.error('Student login verification failed:', lookupError.message);
    return respond(500, { error: 'login_unavailable' });
  }
  if (!userId) {
    return respond(401, { error: 'invalid_credentials' });
  }

  const {
    data: { user },
    error: userError,
  } = await admin.auth.admin.getUserById(userId);
  if (userError || !user?.email) {
    console.error('Student auth account is unavailable.');
    return respond(500, { error: 'login_unavailable' });
  }

  const { data: linkData, error: linkError } =
    await admin.auth.admin.generateLink({
      type: 'magiclink',
      email: user.email,
    });
  const tokenHash = linkData?.properties?.hashed_token;
  if (linkError || !tokenHash) {
    console.error('Could not generate a student session link.');
    return respond(500, { error: 'login_unavailable' });
  }

  const publicClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: sessionData, error: sessionError } =
    await publicClient.auth.verifyOtp({
      token_hash: tokenHash,
      type: 'magiclink',
    });
  if (sessionError || !sessionData.session) {
    console.error('Could not exchange the student login link for a session.');
    return respond(500, { error: 'login_unavailable' });
  }

  return respond(200, {
    access_token: sessionData.session.access_token,
    refresh_token: sessionData.session.refresh_token,
  });
});
