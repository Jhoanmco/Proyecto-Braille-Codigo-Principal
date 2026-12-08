<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/4a367bd0-7505-46f8-b041-9030d7a1e715

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Inicio de sesión y roles (primera etapa)

La app conserva el modo local mientras no se configuren las variables de
Supabase. Al configurar Supabase, muestra el inicio de sesión y no carga los
perfiles ni el progreso local del navegador.

1. Crea un proyecto de Supabase y copia `.env.example` como `.env.local`.
2. Completa `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` en `.env.local`.
   Esta clave publicable puede estar en el navegador; nunca pongas la clave
   `service_role` en una variable `VITE_` ni en el código del cliente.
3. La CLI de Supabase se instala junto con las dependencias del proyecto.
   Inicia sesión, enlaza el proyecto y aplica las migraciones:

   ```powershell
   npx supabase login
   npx supabase link --project-ref TU_PROJECT_REF
   npx supabase db push --remote
   ```

   Usa `--remote` para aplicar las migraciones al proyecto enlazado; sin esa
   opción, la CLI intenta conectarse a la base local de Docker.

4. Configura los secretos de la función de acceso estudiantil y despliega la
   función:

   ```powershell
   npx supabase secrets set STUDENT_LOGIN_PEPPER="SECRETO_ALEATORIO_LARGO" APP_ORIGIN="http://localhost:3000"
   npx supabase functions deploy student-login --no-verify-jwt
   ```

   En producción, cambia `APP_ORIGIN` por el origen HTTPS exacto de la app. La
   función usa las variables de Supabase `SUPABASE_URL`, `SUPABASE_ANON_KEY` y
   `SUPABASE_SERVICE_ROLE_KEY` disponibles en el entorno de Edge Functions.
   Limita los intentos fallidos de PIN por dirección IP.
5. Desactiva el registro público en los ajustes de Auth de Supabase. Crea las
   cuentas desde el panel de Supabase: correo y contraseña para docentes y
   acompañantes; asigna los roles en `public.profiles`. Toda cuenta nueva
   comienza como `acompanante`; el navegador no puede cambiar su propio rol.

Para asignar una cuenta existente como docente, usa su UUID de Auth en el SQL
Editor:

```sql
update public.profiles
set role = 'docente'
where id = 'UUID_DE_AUTH';
```

Para el acceso de estudiante, crea en Supabase Auth una cuenta confirmada con
un correo interno no entregable y una contraseña aleatoria que no se comparta.
Asígnale el rol `estudiante`. Después de crear el aula y vincular la cuenta
según los pasos de la segunda etapa, registra su credencial PIN:

```sql
update public.profiles
set role = 'estudiante', display_name = 'NOMBRE_DE_PRUEBA'
where id = 'UUID_DE_AUTH';
```

Cada PIN debe ser único dentro del aula. La base guarda el PIN con bcrypt; la
función Edge valida el código y PIN y emite una sesión de Supabase sin revelar
la cuenta interna del estudiante. Para pruebas, usa credenciales ficticias y
no guardes PIN reales en archivos del proyecto.

## Progreso sincronizado y aulas (segunda etapa)

La migración `202611300002_classrooms_and_student_progress.sql` guarda pasos,
prácticas digitales, intentos, cierres de unidad y notas por cuenta de
estudiante. Las notas del docente solo son legibles por el docente asignado. La
app carga solo estudiantes autorizados para la cuenta:

- Un docente ve los estudiantes de sus aulas y puede abrir cualquier unidad.
- Un acompañante solo ve estudiantes vinculados a su cuenta.
- Un estudiante solo ve su propio progreso. Acompañantes y estudiantes deben
  completar las unidades anteriores para desbloquear la siguiente.
- La base de datos rechaza que una cuenta no docente cierre una unidad antes de
  la anterior o cierre varias unidades nuevas en una sola operación.

Para la configuración inicial o una recuperación, las cuentas y vínculos se
pueden provisionar en Supabase SQL Editor. Usa UUID ficticios en estos ejemplos
y no pongas PIN ni claves de servicio en el código:

```sql
-- Crea el aula asociada a un perfil cuyo rol ya sea docente.
insert into public.classrooms (teacher_id, name, code_hash)
values (
  'UUID_DEL_DOCENTE',
  'Aula 1',
  encode(extensions.digest(upper(btrim('CODIGO-AULA')), 'sha256'), 'hex')
)
returning id;

-- Asocia perfiles que ya tengan rol estudiante con el aula creada.
insert into public.classroom_students (classroom_id, student_id)
values ('UUID_DEL_AULA', 'UUID_DEL_ESTUDIANTE');

-- Vincula una cuenta acompañante solamente con el estudiante a su cargo.
insert into public.student_guardians (student_id, guardian_id)
values ('UUID_DEL_ESTUDIANTE', 'UUID_DEL_ACOMPANANTE');

-- Ejecuta después de crear el aula y asociar al estudiante.
select public.create_student_login_credential(
  'UUID_DEL_ESTUDIANTE',
  encode(extensions.digest(upper(btrim('CODIGO-AULA')), 'sha256'), 'hex'),
  'PIN_DE_4_A_8_DIGITOS'
);
```

Al crear la credencial PIN del estudiante, usa el mismo código de aula que se
guardó en `classrooms.code_hash`. Aplica todas las migraciones con
`npx supabase db push --remote`. Si los roles y vínculos no están configurados,
la app informa que no hay estudiantes disponibles; no crea perfiles locales
para una sesión autenticada.

## Administración de aulas (tercera etapa)

El panel docente permite crear aulas, generar o rotar el código de acceso,
registrar estudiantes con PIN y vincular/desvincular acompañantes existentes
por correo. Al rotar el código, la base actualiza las credenciales de los
estudiantes del aula; comunica el código nuevo a las familias. El PIN se crea
con hash bcrypt y nunca se devuelve ni se almacena en claro.

Despliega la función administrativa, que valida el token y el rol docente antes
de usar la clave de servicio:

```powershell
npx supabase functions deploy classroom-admin --no-verify-jwt
```

La cuenta confirmada de acompañante debe existir primero en Supabase Auth; la
función no crea ni invita cuentas adultas. Las cuentas de estudiantes sí se
provisionan desde el panel docente y entran con el código del aula y el PIN.

El currículo personalizado y sus ediciones aún no se sincronizan entre
dispositivos. La secuencia de autorización del servidor cubre las diez unidades
base `m1u1`–`m1u10`; al ampliar el currículo, actualiza `curriculum_sequence`
en una migración antes de publicar esas unidades.
