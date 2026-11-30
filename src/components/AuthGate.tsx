import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { RolUsuario } from '../types/camino';

const ROLE_LABELS: Record<RolUsuario, string> = {
  docente: 'Docente',
  acompanante: 'Acompañante',
  estudiante: 'Estudiante',
};

const inputClass =
  'min-h-[48px] w-full px-3 bg-[var(--surface)] border border-[var(--line)] rounded-[4px] text-[var(--ink)]';

const AuthFrame: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <main className="min-h-screen bg-[var(--bg)] text-[var(--ink)] px-4 py-10 flex items-center justify-center">
    <div className="w-full max-w-xl bg-[var(--surface)] border border-[var(--line)] rounded-[4px] p-6 md:p-9 space-y-6">
      <header className="space-y-2">
        <p className="text-[0.78rem] font-bold uppercase tracking-[0.06em] text-[var(--muted)]">
          Camino Táctil
        </p>
        <h1 className="font-editorial text-[2rem] leading-tight">
          Inicio de sesión
        </h1>
      </header>
      {children}
    </div>
  </main>
);

export const AuthGate: React.FC = () => {
  const {
    configurationError,
    loading,
    session,
    profile,
    profileError,
    authError,
    signInWithEmail,
    signInStudent,
    requestPasswordReset,
    signOut,
    clearAuthError,
  } = useAuth();

  const [method, setMethod] = useState<'email' | 'student'>('email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [classCode, setClassCode] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const runAuthAction = async (action: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  if (configurationError) {
    return (
      <AuthFrame>
        <div
          role="alert"
          className="border border-[var(--warn)] bg-[var(--warn-soft)] rounded-[4px] p-4"
        >
          {configurationError}
        </div>
      </AuthFrame>
    );
  }

  if (loading) {
    return (
      <AuthFrame>
        <p role="status" aria-live="polite">
          Verificando sesión…
        </p>
      </AuthFrame>
    );
  }

  if (session && profile) {
    return (
      <AuthFrame>
        <div className="space-y-4">
          <div
            role="status"
            className="border border-[var(--ok)] bg-[var(--ok-soft)] rounded-[4px] p-4 space-y-1"
          >
            <p className="font-bold">Sesión verificada</p>
            <p>
              {profile.displayName || session.user.email || 'Cuenta'}
              {' · '}
              {ROLE_LABELS[profile.role]}
            </p>
          </div>
          {profileError && (
            <div
              role="alert"
              className="border border-[var(--warn)] bg-[var(--warn-soft)] rounded-[4px] p-4"
            >
              {profileError}
            </div>
          )}
          <p className="text-[0.94rem] text-[var(--muted)]">
            La sesión está verificada. Se está preparando el aula y el progreso
            asociado a esta cuenta.
          </p>
          {authError && (
            <p role="alert" className="text-[var(--warn)]">
              {authError}
            </p>
          )}
          <button
            type="button"
            onClick={() => void signOut()}
            className="min-h-[44px] px-5 border border-[var(--line)] rounded-[4px] font-semibold cursor-pointer"
          >
            Cerrar sesión
          </button>
        </div>
      </AuthFrame>
    );
  }

  if (session && profileError) {
    return (
      <AuthFrame>
        <div
          role="alert"
          className="border border-[var(--warn)] bg-[var(--warn-soft)] rounded-[4px] p-4"
        >
          {profileError}
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="min-h-[44px] px-5 border border-[var(--line)] rounded-[4px] font-semibold cursor-pointer"
        >
          Cerrar sesión
        </button>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame>
      <div
        role="group"
        aria-label="Método de inicio de sesión"
        className="grid grid-cols-2 gap-2"
      >
        <button
          type="button"
          aria-pressed={method === 'email'}
          onClick={() => {
            setMethod('email');
            clearAuthError();
          }}
          className={`min-h-[44px] px-3 rounded-[4px] border font-semibold cursor-pointer ${
            method === 'email'
              ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--surface)]'
              : 'border-[var(--line)]'
          }`}
        >
          Docente / acompañante
        </button>
        <button
          type="button"
          aria-pressed={method === 'student'}
          onClick={() => {
            setMethod('student');
            clearAuthError();
          }}
          className={`min-h-[44px] px-3 rounded-[4px] border font-semibold cursor-pointer ${
            method === 'student'
              ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--surface)]'
              : 'border-[var(--line)]'
          }`}
        >
          Estudiante
        </button>
      </div>

      {authError && (
        <p
          role="alert"
          className="border border-[var(--warn)] bg-[var(--warn-soft)] rounded-[4px] p-3"
        >
          {authError}
        </p>
      )}
      {message && (
        <p role="status" className="border border-[var(--ok)] rounded-[4px] p-3">
          {message}
        </p>
      )}

      {method === 'email' ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void runAuthAction(() => signInWithEmail(email, password));
          }}
          className="space-y-4"
        >
          <label className="block space-y-1.5 font-semibold text-[0.9rem]">
            <span>Correo electrónico</span>
            <input
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={inputClass}
            />
          </label>
          <label className="block space-y-1.5 font-semibold text-[0.9rem]">
            <span>Contraseña</span>
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={inputClass}
            />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={!email.trim() || busy}
              onClick={async () => {
                setBusy(true);
                setMessage(null);
                try {
                  const sent = await requestPasswordReset(email);
                  if (sent) {
                    setMessage(
                      'Si el correo está registrado, recibirás un enlace para restablecer la contraseña.'
                    );
                  }
                } finally {
                  setBusy(false);
                }
              }}
              className="min-h-[44px] text-[0.9rem] font-semibold underline disabled:opacity-50 cursor-pointer"
            >
              Recuperar contraseña
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] px-5 bg-[var(--accent)] text-[var(--accent-ink)] rounded-[4px] font-bold disabled:opacity-60 cursor-pointer"
            >
              {busy ? 'Ingresando…' : 'Ingresar'}
            </button>
          </div>
        </form>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void runAuthAction(() => signInStudent(classCode, pin));
          }}
          className="space-y-4"
        >
          <p className="text-[0.92rem] text-[var(--muted)]">
            Usa el código que te dio tu docente y tu PIN personal.
          </p>
          <label className="block space-y-1.5 font-semibold text-[0.9rem]">
            <span>Código de aula</span>
            <input
              autoComplete="off"
              required
              maxLength={20}
              value={classCode}
              onChange={(event) =>
                setClassCode(event.target.value.toUpperCase())
              }
              className={inputClass}
            />
          </label>
          <label className="block space-y-1.5 font-semibold text-[0.9rem]">
            <span>PIN</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              required
              minLength={4}
              maxLength={8}
              pattern="[0-9]{4,8}"
              value={pin}
              onChange={(event) => setPin(event.target.value)}
              className={inputClass}
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] px-5 bg-[var(--accent)] text-[var(--accent-ink)] rounded-[4px] font-bold disabled:opacity-60 cursor-pointer"
          >
            {busy ? 'Ingresando…' : 'Ingresar como estudiante'}
          </button>
        </form>
      )}

      <p className="text-[0.82rem] text-[var(--muted)]">
        Las cuentas y los roles los asigna el administrador. No hay registro
        público.
      </p>
    </AuthFrame>
  );
};
