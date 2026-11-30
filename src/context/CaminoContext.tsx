import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  AjustesUsuario,
  DoneRecord,
  ModoPersistencia,
  PerfilAcompanamiento,
  RolUsuario,
  RutaApp,
  StudentRecord,
  UnitDef,
} from '../types/camino';
import { callar } from '../utils/audio';

/* =========================================================
   LOCALSTORAGE WRAPPER
   ========================================================= */
export const LS = {
  get<T>(k: string, d: T): T {
    try {
      const v = localStorage.getItem(k);
      return v ? (JSON.parse(v) as T) : d;
    } catch {
      return d;
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {
      // storage full or unavailable
    }
  },
};

const KEY_ALUMNOS = 'ct-alumnos';
const KEY_ACTIVO = 'ct-activo';

interface ProgresoGuardado {
  perfil?: PerfilAcompanamiento | null;
  done?: Record<string, DoneRecord>;
  checks?: Record<string, boolean[]>;
  actividades?: Record<string, boolean>;
  intentos?: Record<string, number>;
  notaDocente?: string;
}

function nuevoIdAlumno(): string {
  return `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function registroDesde(
  id: string,
  perfil: PerfilAcompanamiento,
  prog?: ProgresoGuardado | null
): StudentRecord {
  return {
    id,
    perfil,
    done: prog?.done || {},
    checks: prog?.checks || {},
    actividades: prog?.actividades || {},
    intentos: prog?.intentos || {},
    notaDocente: prog?.notaDocente || '',
    actualizado: Date.now(),
  };
}

function cargarRoster(): { alumnos: StudentRecord[]; activoId: string | null } {
  let alumnos = LS.get<StudentRecord[]>(KEY_ALUMNOS, []).filter((a) => !!a?.perfil);
  let activoId = LS.get<string | null>(KEY_ACTIVO, null);

  if (!alumnos.length) {
    const prog = LS.get<ProgresoGuardado | null>('ct-progreso', null);
    if (prog?.perfil) {
      const id = nuevoIdAlumno();
      alumnos = [registroDesde(id, prog.perfil, prog)];
      activoId = id;
      LS.set(KEY_ALUMNOS, alumnos);
      LS.set(KEY_ACTIVO, id);
    }
  }

  if (!alumnos.some((a) => a.id === activoId)) {
    activoId = alumnos[0]?.id ?? null;
    LS.set(KEY_ACTIVO, activoId);
  }

  return { alumnos, activoId };
}

/* =========================================================
   TIPOS DE CONECTOR CLOUD (window.claude.use)
   ========================================================= */
interface CloudUser {
  id: () => Promise<string>;
  canEdit: () => Promise<boolean>;
  isOwner: () => Promise<boolean>;
}
interface DocSnap {
  exists: boolean;
  metadata: { hasPendingWrites: boolean; fromCache: boolean };
  data: () => Record<string, unknown>;
}
interface ColSnap {
  docs: Array<{ id: string; data: () => Record<string, unknown> }>;
}
interface CloudDocRef {
  path: string;
  set: (d: unknown) => Promise<void>;
  update: (d: unknown) => Promise<void>;
  delete: () => Promise<void>;
  onSnapshot: (
    cb: (sn: DocSnap) => void,
    err?: (e: unknown) => void
  ) => () => void;
}
interface CloudDB {
  doc: (path: string) => CloudDocRef;
  collection: (path: string) => {
    onSnapshot: (
      cb: (sn: ColSnap) => void,
      err?: (e: unknown) => void
    ) => () => void;
  };
}

declare global {
  interface Window {
    claude?: {
      use?: (name: 'user' | 'db' | 'tts' | 'downloads') => Promise<unknown>;
    };
  }
}

export function parseHash(hash: string): RutaApp {
  const h = (hash || '').replace(/^#/, '');
  if (!h || h === 'landing') return { vista: 'landing' };
  if (h === 'aula') return { vista: 'aula' };
  if (h === 'docente') return { vista: 'docente' };
  if (h === 'taller') return { vista: 'taller' };
  if (h === 'evaluacion') return { vista: 'evaluacion' };
  if (h.startsWith('evaluacion/')) {
    return { vista: 'evaluacion', alumnoId: decodeURIComponent(h.slice('evaluacion/'.length)) };
  }
  if (h.startsWith('u-')) return { vista: 'unidad', unitId: h.slice(2) };
  return { vista: 'aula' };
}

interface CaminoContextValue {
  ruta: RutaApp;
  navegar: (hash: string) => void;
  modo: ModoPersistencia;
  rol: RolUsuario;
  setRol: (rol: RolUsuario) => void;
  puedeDocente: boolean;
  uid: string | null;
  soloLectura: boolean;
  cargando: boolean;
  perfil: PerfilAcompanamiento | null;
  setPerfil: (p: PerfilAcompanamiento) => void;
  done: Record<string, DoneRecord>;
  checks: Record<string, boolean[]>;
  actividades: Record<string, boolean>;
  intentos: Record<string, number>;
  notaDocente: string;
  setNotaLocal: (nota: string) => void;
  contenido: Record<string, Partial<UnitDef>>;
  alumnos: StudentRecord[];
  activoId: string | null;
  crearAlumno: (perfil: PerfilAcompanamiento) => void;
  seleccionarAlumno: (id: string) => void;
  eliminarAlumno: (id: string) => void;
  ajustes: AjustesUsuario;
  actualizarAjustes: (patch: Partial<AjustesUsuario>) => void;
  tabUnidad: 'guia' | 'lamina' | 'docente';
  setTabUnidad: (tab: 'guia' | 'lamina' | 'docente') => void;
  marcarPaso: (unitId: string, idx: number, checked: boolean) => void;
  completarActividadDigital: (unitId: string) => void;
  registrarCierreUnidad: (unitId: string, logro: 'solo' | 'ayuda' | 'aun') => void;
  guardarContenido: (id: string, obj: Partial<UnitDef> | null) => void;
  guardarNotaAlumnoCloud: (alumnoId: string, nota: string) => Promise<void>;
  reiniciarAvanceAlumno: (alumnoId: string, perfilAlumno: PerfilAcompanamiento, notaPrev?: string) => Promise<void>;
  toastMsg: string | null;
  mostrarToast: (msg: string) => void;
  anunciarVivo: (msg: string) => void;
  vivoText: string;
  modalAjustesAbierto: boolean;
  setModalAjustesAbierto: (open: boolean) => void;
  modalPerfilAbierto: boolean;
  setModalPerfilAbierto: (open: boolean) => void;
}

const CaminoContext = createContext<CaminoContextValue | null>(null);

const DEFAULT_AJUSTES: AjustesUsuario = {
  voz: true,
  grande: false,
  contraste: false,
  escala: 1,
};

export const CaminoProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const rosterInicial = cargarRoster();
  const sesionInicial =
    rosterInicial.alumnos.find((a) => a.id === rosterInicial.activoId) || null;

  const [ruta, setRuta] = useState<RutaApp>(() => parseHash(window.location.hash));
  const [modo, setModo] = useState<ModoPersistencia>('local');
  const [rol, setRolState] = useState<RolUsuario>(() =>
    LS.get<RolUsuario>('ct-rol', 'acompanante')
  );
  const [puedeDocente, setPuedeDocente] = useState<boolean>(false);
  const [uid, setUid] = useState<string | null>(null);
  const [soloLectura, setSoloLectura] = useState<boolean>(false);
  const [cargando, setCargando] = useState<boolean>(false);

  const [perfil, setPerfilState] = useState<PerfilAcompanamiento | null>(
    sesionInicial?.perfil || null
  );
  const [done, setDone] = useState<Record<string, DoneRecord>>(
    sesionInicial?.done || {}
  );
  const [checks, setChecks] = useState<Record<string, boolean[]>>(
    sesionInicial?.checks || {}
  );
  const [actividades, setActividades] = useState<Record<string, boolean>>(
    sesionInicial?.actividades || {}
  );
  const [intentos, setIntentos] = useState<Record<string, number>>(
    sesionInicial?.intentos || {}
  );
  const [notaDocente, setNotaDocente] = useState<string>(
    sesionInicial?.notaDocente || ''
  );

  const [contenido, setContenido] = useState<Record<string, Partial<UnitDef>>>(
    () => LS.get<Record<string, Partial<UnitDef>>>('ct-contenido', {})
  );
  const [alumnos, setAlumnos] = useState<StudentRecord[]>(rosterInicial.alumnos);
  const [activoId, setActivoId] = useState<string | null>(rosterInicial.activoId);
  const [ajustes, setAjustes] = useState<AjustesUsuario>(() => ({
    ...DEFAULT_AJUSTES,
    ...LS.get<Partial<AjustesUsuario>>('ct-ajustes', {}),
  }));
  const [tabUnidad, setTabUnidad] = useState<'guia' | 'lamina' | 'docente'>('guia');

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [vivoText, setVivoText] = useState<string>('');
  const [modalAjustesAbierto, setModalAjustesAbierto] = useState<boolean>(false);
  const [modalPerfilAbierto, setModalPerfilAbierto] = useState<boolean>(false);

  const alumnosRef = useRef<StudentRecord[]>(rosterInicial.alumnos);
  const activoRef = useRef<string | null>(rosterInicial.activoId);
  const dbRef = useRef<CloudDB | null>(null);
  const existeRef = useRef<boolean>(false);
  const pendienteRef = useRef<boolean>(false);
  const soloLecturaRef = useRef<boolean>(false);
  const tGuardarRef = useRef<number | null>(null);
  const colasRef = useRef<Record<string, Promise<unknown>>>({});
  const toastTimerRef = useRef<number | null>(null);

  const stateSnapshotRef = useRef({
    perfil,
    done,
    checks,
    actividades,
    intentos,
    notaDocente,
    modo,
    uid,
  });

  useEffect(() => {
    stateSnapshotRef.current = {
      perfil,
      done,
      checks,
      actividades,
      intentos,
      notaDocente,
      modo,
      uid,
    };
  }, [perfil, done, checks, actividades, intentos, notaDocente, modo, uid]);

  const mostrarToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 3200);
  }, []);

  const anunciarVivo = useCallback((msg: string) => {
    setVivoText(msg);
  }, []);

  // Aplicar clases funcionales html.grande y :root.contraste
  useEffect(() => {
    const r = document.documentElement;
    r.classList.toggle('grande', !!ajustes.grande);
    r.classList.toggle('contraste', !!ajustes.contraste);
    LS.set('ct-ajustes', ajustes);
  }, [ajustes]);

  const actualizarAjustes = useCallback((patch: Partial<AjustesUsuario>) => {
    setAjustes((prev) => {
      const next = { ...prev, ...patch };
      if (patch.voz === false) callar();
      return next;
    });
  }, []);

  const errorDb = useCallback(
    (e: unknown) => {
      const c = (e as { code?: string } | null)?.code;
      if (c === 'invalid_argument' && !soloLecturaRef.current) {
        soloLecturaRef.current = true;
        setSoloLectura(true);
        mostrarToast(
          'No se pudo guardar en la nube. El avance queda guardado en este dispositivo.'
        );
      } else if (c === 'quota_exceeded') {
        mostrarToast('La base de datos está llena. Avísale al docente.');
      } else if (c === 'unavailable') {
        mostrarToast('Sin conexión por ahora. Intentaremos de nuevo.');
      }
    },
    [mostrarToast]
  );

  const enCola = useCallback(
    (path: string, fn: () => Promise<unknown>) => {
      const colas = colasRef.current;
      colas[path] = (colas[path] || Promise.resolve())
        .then(fn)
        .catch((e) => errorDb(e));
      return colas[path];
    },
    [errorDb]
  );

  const persistirProgreso = useCallback(
    (override?: {
      perfil?: PerfilAcompanamiento | null;
      done?: Record<string, DoneRecord>;
      checks?: Record<string, boolean[]>;
      actividades?: Record<string, boolean>;
      intentos?: Record<string, number>;
      notaDocente?: string;
    }) => {
      const cur = stateSnapshotRef.current;
      const payload = {
        perfil: override?.perfil !== undefined ? override.perfil : cur.perfil,
        done: override?.done !== undefined ? override.done : cur.done,
        checks: override?.checks !== undefined ? override.checks : cur.checks,
        actividades:
          override?.actividades !== undefined
            ? override.actividades
            : cur.actividades,
        intentos:
          override?.intentos !== undefined ? override.intentos : cur.intentos,
        notaDocente:
          override?.notaDocente !== undefined
            ? override.notaDocente
            : cur.notaDocente,
        actualizado: Date.now(),
      };
      LS.set('ct-progreso', payload);

      const idActivo = activoRef.current;
      const perfilActual = payload.perfil;
      if (idActivo && perfilActual) {
        const next = alumnosRef.current.map((a) =>
          a.id === idActivo
            ? {
                ...a,
                perfil: perfilActual,
                done: payload.done || {},
                checks: payload.checks || {},
                actividades: payload.actividades || {},
                intentos: payload.intentos || {},
                notaDocente: payload.notaDocente || '',
                actualizado: payload.actualizado,
              }
            : a
        );
        alumnosRef.current = next;
        LS.set(KEY_ALUMNOS, next);
        setAlumnos(next);
      }

      if (
        cur.modo !== 'nube' ||
        soloLecturaRef.current ||
        !cur.uid ||
        !dbRef.current
      ) {
        return;
      }

      pendienteRef.current = true;
      if (tGuardarRef.current) window.clearTimeout(tGuardarRef.current);
      tGuardarRef.current = window.setTimeout(() => {
        const db = dbRef.current;
        if (!db || !cur.uid) return;
        const ref = db.doc(`progreso/${cur.uid}`);
        enCola(ref.path, async () => {
          if (existeRef.current) {
            await ref.update(payload);
          } else {
            await ref.set(payload);
            existeRef.current = true;
          }
        }).finally(() => {
          pendienteRef.current = false;
        });
      }, 500);
    },
    [enCola]
  );

  // El conector window.claude queda en pausa. Todo el avance vive en este dispositivo.

  // Hash routing listener
  useEffect(() => {
    const onHashChange = () => {
      callar();
      const parsed = parseHash(window.location.hash);
      if (parsed.vista === 'unidad') {
        setTabUnidad('guia');
      }
      setRuta(parsed);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navegar = useCallback((hash: string) => {
    const clean = hash.startsWith('#') ? hash : `#${hash}`;
    if (window.location.hash === clean) {
      setRuta(parseHash(clean));
      window.scrollTo(0, 0);
    } else {
      window.location.hash = clean;
    }
  }, []);

  const setRol = useCallback(
    (nextRol: RolUsuario) => {
      setRolState(nextRol);
      LS.set('ct-rol', nextRol);
      if (nextRol !== 'docente' && window.location.hash === '#docente') {
        navegar('#aula');
      }
    },
    [navegar]
  );

  const cargarEnSesion = useCallback((a: StudentRecord) => {
    activoRef.current = a.id;
    setActivoId(a.id);
    LS.set(KEY_ACTIVO, a.id);
    setPerfilState(a.perfil);
    setDone({ ...(a.done || {}) });
    setChecks({ ...(a.checks || {}) });
    setActividades({ ...(a.actividades || {}) });
    setIntentos({ ...(a.intentos || {}) });
    setNotaDocente(a.notaDocente || '');
    LS.set('ct-progreso', {
      perfil: a.perfil,
      done: a.done || {},
      checks: a.checks || {},
      actividades: a.actividades || {},
      intentos: a.intentos || {},
      notaDocente: a.notaDocente || '',
    });
  }, []);

  const setPerfil = useCallback(
    (p: PerfilAcompanamiento) => {
      setPerfilState(p);
      if (!activoRef.current) {
        const rec = registroDesde(nuevoIdAlumno(), p);
        const next = [...alumnosRef.current, rec];
        alumnosRef.current = next;
        LS.set(KEY_ALUMNOS, next);
        setAlumnos(next);
        cargarEnSesion(rec);
        return;
      }
      persistirProgreso({ perfil: p });
    },
    [cargarEnSesion, persistirProgreso]
  );

  const crearAlumno = useCallback(
    (p: PerfilAcompanamiento) => {
      if (activoRef.current) persistirProgreso();
      const rec = registroDesde(nuevoIdAlumno(), p);
      const next = [...alumnosRef.current, rec];
      alumnosRef.current = next;
      LS.set(KEY_ALUMNOS, next);
      setAlumnos(next);
      cargarEnSesion(rec);
      mostrarToast(`Camino de ${p.nino} listo. Empiecen por la Unidad 1.`);
    },
    [cargarEnSesion, mostrarToast, persistirProgreso]
  );

  const seleccionarAlumno = useCallback(
    (id: string) => {
      if (id === activoRef.current) return;
      if (activoRef.current) persistirProgreso();
      const found = alumnosRef.current.find((a) => a.id === id);
      if (!found) return;
      cargarEnSesion(found);
      mostrarToast(`Ahora el aula es de ${found.perfil.nino}.`);
    },
    [cargarEnSesion, mostrarToast, persistirProgreso]
  );

  const eliminarAlumno = useCallback(
    (id: string) => {
      const next = alumnosRef.current.filter((a) => a.id !== id);
      alumnosRef.current = next;
      LS.set(KEY_ALUMNOS, next);
      setAlumnos(next);
      if (activoRef.current === id) {
        const otro = next[0];
        if (otro) {
          cargarEnSesion(otro);
        } else {
          activoRef.current = null;
          setActivoId(null);
          LS.set(KEY_ACTIVO, null);
          setPerfilState(null);
          setDone({});
          setChecks({});
          setActividades({});
          setIntentos({});
          setNotaDocente('');
          LS.set('ct-progreso', null);
        }
      }
      mostrarToast('Niño quitado de este dispositivo.');
    },
    [cargarEnSesion, mostrarToast]
  );

  const setNotaLocal = useCallback(
    (nota: string) => {
      setNotaDocente(nota);
      persistirProgreso({ notaDocente: nota });
    },
    [persistirProgreso]
  );

  const marcarPaso = useCallback(
    (unitId: string, idx: number, checked: boolean) => {
      setChecks((prev) => {
        const arr = (prev[unitId] || []).slice();
        arr[idx] = checked;
        const next = { ...prev, [unitId]: arr };
        persistirProgreso({ checks: next });
        return next;
      });
    },
    [persistirProgreso]
  );

  const completarActividadDigital = useCallback(
    (unitId: string) => {
      setActividades((prev) => {
        if (prev[unitId]) return prev;
        const next = { ...prev, [unitId]: true };
        persistirProgreso({ actividades: next });
        return next;
      });
    },
    [persistirProgreso]
  );

  const registrarCierreUnidad = useCallback(
    (unitId: string, logro: 'solo' | 'ayuda' | 'aun') => {
      if (logro === 'aun') {
        setIntentos((prev) => {
          const next = { ...prev, [unitId]: (prev[unitId] || 0) + 1 };
          persistirProgreso({ intentos: next });
          return next;
        });
        return;
      }
      setDone((prev) => {
        const next: Record<string, DoneRecord> = {
          ...prev,
          [unitId]: { t: Date.now(), logro },
        };
        persistirProgreso({ done: next });
        return next;
      });
    },
    [persistirProgreso]
  );

  const guardarContenido = useCallback(
    (id: string, obj: Partial<UnitDef> | null) => {
      setContenido((prev) => {
        const next = { ...prev };
        if (obj === null) delete next[id];
        else next[id] = obj;
        LS.set('ct-contenido', next);
        return next;
      });
      if (modo === 'nube' && dbRef.current) {
        const ref = dbRef.current.doc(`contenido/${id}`);
        enCola(ref.path, () => (obj === null ? ref.delete() : ref.set(obj)));
      }
    },
    [enCola, modo]
  );

  const guardarNotaAlumnoCloud = useCallback(
    async (alumnoId: string, nota: string) => {
      const next = alumnosRef.current.map((a) =>
        a.id === alumnoId
          ? { ...a, notaDocente: nota, actualizado: Date.now() }
          : a
      );
      alumnosRef.current = next;
      LS.set(KEY_ALUMNOS, next);
      setAlumnos(next);
      if (activoRef.current === alumnoId) {
        setNotaLocal(nota);
      }
      mostrarToast('Nota guardada.');
    },
    [mostrarToast, setNotaLocal]
  );

  const reiniciarAvanceAlumno = useCallback(
    async (
      alumnoId: string,
      perfilAlumno: PerfilAcompanamiento,
      notaPrev = ''
    ) => {
      const vacio = {
        done: {} as Record<string, DoneRecord>,
        checks: {} as Record<string, boolean[]>,
        actividades: {} as Record<string, boolean>,
        intentos: {} as Record<string, number>,
      };
      const next = alumnosRef.current.map((a) =>
        a.id === alumnoId
          ? {
              ...a,
              perfil: perfilAlumno,
              notaDocente: notaPrev,
              ...vacio,
              actualizado: Date.now(),
            }
          : a
      );
      alumnosRef.current = next;
      LS.set(KEY_ALUMNOS, next);
      setAlumnos(next);
      if (activoRef.current === alumnoId) {
        setDone({});
        setChecks({});
        setActividades({});
        setIntentos({});
        persistirProgreso(vacio);
      }
      mostrarToast('Avance reiniciado.');
    },
    [mostrarToast, persistirProgreso]
  );

  return (
    <CaminoContext.Provider
      value={{
        ruta,
        navegar,
        modo,
        rol,
        setRol,
        puedeDocente,
        uid,
        soloLectura,
        cargando,
        perfil,
        setPerfil,
        done,
        checks,
        actividades,
        intentos,
        notaDocente,
        setNotaLocal,
        contenido,
        alumnos,
        activoId,
        crearAlumno,
        seleccionarAlumno,
        eliminarAlumno,
        ajustes,
        actualizarAjustes,
        tabUnidad,
        setTabUnidad,
        marcarPaso,
        completarActividadDigital,
        registrarCierreUnidad,
        guardarContenido,
        guardarNotaAlumnoCloud,
        reiniciarAvanceAlumno,
        toastMsg,
        mostrarToast,
        anunciarVivo,
        vivoText,
        modalAjustesAbierto,
        setModalAjustesAbierto,
        modalPerfilAbierto,
        setModalPerfilAbierto,
      }}
    >
      {children}
    </CaminoContext.Provider>
  );
};

export function useCamino(): CaminoContextValue {
  const ctx = useContext(CaminoContext);
  if (!ctx) throw new Error('useCamino debe usarse dentro de CaminoProvider');
  return ctx;
}
