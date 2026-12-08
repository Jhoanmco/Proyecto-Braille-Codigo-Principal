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

```powershell
npm run build
```

Para previsualizar localmente la compilación:

```powershell
npm run preview
```
