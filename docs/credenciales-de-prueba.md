# Accesos de prueba

Este documento describe los perfiles de prueba disponibles, pero no contiene credenciales activas.

## Perfiles

| Perfil | Usuario o identificador | Secreto |
|---|---|---|
| Docente | `<correo-del-docente>` | `<guardar-fuera-de-Git>` |
| Acompañante | `<correo-del-acompañante>` | `<guardar-fuera-de-Git>` |
| Estudiante | `<código-del-aula>` + `<nombre-del-estudiante>` | `<PIN-guardar-fuera-de-Git>` |

## Manejo seguro

- No agregues contraseñas, PIN, tokens ni códigos de acceso activos a este repositorio, incluso si es privado.
- Guarda los valores reales en un gestor de contraseñas y compártelos por un canal privado.
- Si una credencial se publica por error, rótala de inmediato en Supabase.
- Para pruebas automatizadas, usa secretos del entorno de CI; nunca los escribas en archivos versionados.
