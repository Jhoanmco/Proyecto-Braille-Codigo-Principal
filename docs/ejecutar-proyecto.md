# Cómo ejecutar Camino Táctil

## Requisitos

- Node.js `20.19+` o `22.12+`.
- npm, incluido con Node.js.

## Instalación y arranque local

Desde PowerShell, abre la carpeta del proyecto y ejecuta:

```powershell
npm ci
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000) en el navegador. Para detener
el servidor, vuelve a la terminal y presiona `Ctrl+C`.

No hace falta Docker ni configurar Supabase para probar el modo local. Sin la
configuración de Supabase, el progreso se guarda en el almacenamiento local del
navegador.

## Ejecución con Docker Compose

Desde la carpeta raíz del repositorio (donde están `compose.yaml` y
`Dockerfile`), construye y arranca el contenedor:

```powershell
docker compose up --build -d
```

Abre [http://localhost:3000](http://localhost:3000). Para ver el estado y los
logs, ejecuta `docker compose ps` y `docker compose logs -f`. Para detener y
retirar el contenedor, ejecuta:

```powershell
docker compose down
```

La configuración de Supabase es opcional. Si quieres incluirla en la
compilación local de la imagen, define las dos variables en la terminal antes
de `docker compose up --build`:

```powershell
$env:VITE_SUPABASE_URL = "https://TU_PROJECT_REF.supabase.co"
$env:VITE_SUPABASE_ANON_KEY = "TU_CLAVE_PUBLICABLE"
docker compose up --build -d
```

Estas variables `VITE_` se incorporan al JavaScript que recibe el navegador;
solo usa la clave publicable de Supabase y nunca una clave `service_role`.
Cambiar sus valores requiere reconstruir la imagen. No se copian archivos
`.env*` dentro de la imagen.

## Conectar con Supabase (opcional)

Para usar cuentas y sincronizar datos con Supabase:

1. Crea el archivo local de variables de entorno:

   ```powershell
   Copy-Item .env.example .env.local
   ```

2. Edita `.env.local` y asigna los valores reales a `VITE_SUPABASE_URL` y
   `VITE_SUPABASE_ANON_KEY`.
3. Reinicia el servidor de desarrollo si ya estaba en marcha.

No pongas contraseñas, PIN, tokens ni la clave `service_role` en el código o en
variables `VITE_`. No subas `.env.local` a GitHub. Para completar la configuración
del proyecto remoto, migraciones y Edge Functions, sigue la guía de Supabase en
el [README](../README.md).

## Comprobar la compilación

Desde la raíz del repositorio, instala las dependencias de forma reproducible
y ejecuta todas las validaciones:

```powershell
npm ci
npm run lint
npm run types
npm test
npm run build
```

`npm run lint` ejecuta ESLint, `npm run types` conserva la comprobación
`tsc --noEmit` y `npm test` ejecuta las pruebas con Vitest. GitHub Actions
ejecuta estos mismos comandos al abrir/actualizar Pull Requests hacia `main` y
al hacer push a `main`.

Para previsualizar localmente la compilación:

```powershell
npm run preview
```

## Publicación de imagen en GHCR

El workflow de GitHub Actions publica
`ghcr.io/jhoanmco/proyecto-braille-codigo-principal` al hacer push a `main` o
al crear una etiqueta `v*` (por ejemplo, `v1.0.0`), y solo después de pasar
lint, tipos, pruebas y build. Los Pull Requests, incluidos los de forks, no
publican imágenes. No hace falta crear un token adicional: el workflow usa
`GITHUB_TOKEN` con permiso de escritura de paquetes únicamente en el job de
publicación.

## Despliegue en Render

`render.yaml` configura un servicio web Docker con `Dockerfile` en la raíz y
despliegues automáticos por cada commit de `main`. El servicio usa el plan
gratuito de Render de forma predeterminada; puedes cambiarlo en el panel si
necesitas otro plan.

La creación y autorización externas siguen siendo manuales:

1. Inicia sesión en Render y conecta/autoriza la cuenta de GitHub que puede
   acceder a este repositorio.
2. En Render, crea un **Blueprint** y selecciona este repositorio y la rama
   `main`. Render leerá el `render.yaml`; confirma la creación del servicio
   `camino-tactil` y el primer despliegue. El Blueprint no crea ni autoriza la
   integración de GitHub por ti.
3. Si la app debe usar Supabase, configura en el panel de Render las variables
   `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` con los valores reales del
   proyecto y vuelve a desplegar. Son opcionales: sin ellas, la app arranca en
   modo local. La clave publicable se incrusta en el cliente durante la
   compilación y no es un secreto; nunca configures una clave `service_role`.
4. No configures `GEMINI_API_KEY` ni `APP_URL` en Render por esta
   infraestructura: aunque aparecen como ejemplos en `.env.example`, la
   aplicación actual no los lee.

Cuando Render solicite las variables `sync: false` durante la creación, puedes
dejarlas vacías si no vas a conectar Supabase y añadirlas después en
**Environment**.
