import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() || '';
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() || '';
let validSupabaseUrl = false;

if (supabaseUrl) {
  try {
    const parsedUrl = new URL(supabaseUrl);
    validSupabaseUrl =
      parsedUrl.protocol === 'https:' ||
      (parsedUrl.protocol === 'http:' &&
        ['localhost', '127.0.0.1'].includes(parsedUrl.hostname));
  } catch {
    validSupabaseUrl = false;
  }
}

export const supabaseConfigurationError =
  !supabaseUrl && !supabaseKey
    ? null
    : !supabaseUrl || !supabaseKey
      ? 'Configura VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en .env.local.'
      : !validSupabaseUrl
        ? 'VITE_SUPABASE_URL debe ser una URL HTTPS válida (HTTP solo se permite en localhost).'
      : null;

export const isSupabaseConfigured =
  !!supabaseUrl && !!supabaseKey && validSupabaseUrl;

export const supabase =
  isSupabaseConfigured && !supabaseConfigurationError
    ? createClient(supabaseUrl, supabaseKey, {
        auth: {
          autoRefreshToken: true,
          detectSessionInUrl: true,
          persistSession: true,
        },
      })
    : null;
