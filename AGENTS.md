<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# bitacor.ai — contexto del proyecto

App de control de obra para constructoras en México: obras, bitácoras diarias con
fotos y firmas, cronograma, materiales, finanzas, solicitudes y expediente en PDF.
Toda la interfaz y los textos van en español de México.

## Cómo se trabaja
- El dueño pidió trabajar **directo en `main`**, sin ramas ni pull requests.
  Haz `git pull origin main` antes de empezar: puede haber cambios de otras sesiones.
- Antes de subir: `npx tsc --noEmit`, `npx next build` y `npx eslint .`. El lint ya
  trae errores antiguos; no agregues nuevos.
- Despliegue: AWS Amplify (`amplify.yml`) publica cada push a `main`.
- El dueño no programa: explícale en español sencillo y con pasos concretos.

## Base de datos (Supabase)
- La base real es el proyecto **BogoArc** (`iywpzfbossgjemvspnll`). El proyecto
  "proyecto1" (`tikcvrkbjudbwimxcmsv`) **no** es la base de la app.
- No hay acceso a Supabase desde las sesiones en la nube: las migraciones las
  ejecuta el dueño en el SQL Editor de BogoArc. Dale el enlace de GitHub al archivo.
- Las migraciones de `supabase/migrations/` deben ser idempotentes (se pueden
  correr dos veces). Ya aplicadas en BogoArc: `20261022_trazabilidad`,
  `20261026_fotos_bitacora`, `20261028_ingresos_y_archivos`, `20261103_cronograma_y_avance`,
  `20261110_archivo_y_colores` (su columna `color` ya no se usa), `20261119_imagen_de_areas`,
  `20261109_seguridad_por_constructora` (reglas por constructora: cada director ve solo sus obras;
  el rol y el equipo solo cambian con las funciones `complete_signup` y `update_team_member`).
  `20261204_bitacoras_borrador` (borradores de bitácora), `20261216_planes_y_pagos` (planes y
  Stripe; guía en `docs/stripe-configuracion.md`). No hay migraciones pendientes.
  Una migración nueva que cree tablas debe incluir sus políticas RLS por constructora
  (usa `can_access_project()`, `is_project_director()`, `my_company()`).
- `supabase/setup.sql` es el esquema original; las migraciones lo amplían
  (por ejemplo, `incomes` usa `description`/`income_date`, no `concept`/`date`).
- Si el código depende de una migración nueva, haz que funcione (o falle con un
  mensaje claro) mientras aún no se aplica.
- Dominios: www.bitacor.ai es el sitio web (fuera de este repo). Con `NEXT_PUBLIC_APP_URL`
  (p. ej. https://app.bitacor.ai) el middleware manda bitacor.ai/dashboard, /login, /auth y /api a
  la app; bitacor.ai/ siempre va al sitio web.
- Confirmación de correo: el registro guarda nombre y código de invitación en la cuenta y
  `/auth/callback` + `finishPendingSignup()` crean el perfil al confirmar.
- Variables de entorno (en Amplify): `NEXT_PUBLIC_SUPABASE_URL`,
  `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `OPENAI_API_KEY`, opcionales `NEXT_PUBLIC_APP_URL`,
  `RESEND_API_KEY`; para pagos `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_TAX_RATE_IVA`
  y `SUPABASE_SERVICE_ROLE_KEY` (el webhook escribe con ella).
- **Nunca** escribas llaves en el código ni pidas al dueño que pegue llaves o
  contraseñas en el chat.

## Roles y permisos
- Roles en `profiles.role`: `admin` y `director` (ambos "Director de obra"),
  `residente`, `administracion`, `subcontratista` (contratista), `operador`.
  Usa `isDirectorRole()` de `src/lib/roles.ts`.
- El equipo se une con códigos de invitación; `profiles.invited_by` apunta al
  director. El rol lo asigna el servidor (`completeSignup` en `src/app/login/actions.ts`),
  nunca el navegador.
- Cada server action verifica obra y rol con `getProjectAccess()` de
  `src/lib/permissions.ts`. Ocultar un botón no basta: revisa también en el servidor.
- Solo el director ve ingresos y saldo de caja (en pantalla, en el PDF y en el asistente).

## Planes y pagos
- Topes y precios en `src/lib/plans.ts` y en la función SQL `plan_limits` (deben coincidir con
  el sitio web). Gratis 1 obra/2 usuarios/1 GB/10 IA; Profesional 3/10/10 GB/200; Empresarial 10/25/30 GB/600.
- La suscripción es por constructora (`company_subscriptions.company_id` = id del director) y solo
  la escribe el webhook `src/app/api/stripe/webhook`. `past_due` conserva el plan.
- Stripe está en **modo activo** (cuenta Ironsoft, llave restringida `bitacor.ai`); cobros reales desde
  la app y desde los botones del sitio web. No uses ni rotes las otras llaves de esa cuenta (Odoo).
- Antes de crear obras, invitar, subir archivos o usar IA: `checkLimit()` / `spendAiAction()` de
  `src/lib/billing.ts`. Solo se bloquea crear; nada se borra ni se oculta por el plan.
- Pruebas: `npm test` (lógica pura) y `supabase/tests/planes_y_pagos.test.sql` en un Postgres local.

## Reglas del negocio
- Fechas: usa `src/lib/dates.ts` (`formatDateOnly`, `formatDateTime`, `todayInObra`,
  zona `America/Mexico_City`). Las columnas DATE no se pasan por `new Date()`.
- Dinero: `src/lib/finance.ts`. El presupuesto autorizado no es efectivo;
  saldo de caja = ingresos − gastos. Formato en pantalla: `−$2,550.00 MXN` (`formatMXN`).
- Firmas de bitácora (`src/lib/signatures.ts`): "Borrador" (`submitted_at` vacío: quien la
  hizo la edita y la envía) → "Pendiente de firma del responsable" → "Pendiente de visto bueno
  del director" → "Firmas completas". Los borradores no cuentan como pendientes ni van al expediente.
- El avance físico de la obra se captura a mano (con quién y cuándo); el avance
  de las actividades del cronograma no lo modifica.
- Materiales: no se permite sacar más de lo que hay (formulario, server action y
  la función `record_material_movement` en la base).
- No afirmes validez oficial o legal de reportes ni PDF.
- Obras: `projects.status` activa, terminada o archivada (`projectStatus()` en
  `src/lib/permissions.ts`). El tablero muestra las activas ("En proceso"); las demás viven en
  `/dashboard/archivo?estado=terminada|archivada`. Al terminar una obra se muestra un logro. En una obra cerrada no se registran cambios (`closedProjectError`).
- Archivos en formularios: las fotos se reducen en el navegador con `prepareUpload()`
  de `src/lib/image.ts`; los server actions aceptan hasta 4 MB (`next.config.ts`).
- La IA de redacción solo mejora el texto del usuario: no agrega datos ni repite
  obra, fecha o responsable. Las notas se muestran con `cleanNotes()` (`src/lib/text.ts`).

## Diseño
- La marca se escribe **bitacor.ai**, toda en minúsculas, también al inicio de una frase
  (cuidado con clases `uppercase`). El ícono de pestaña sale de `public/logo.png`.
- El cliente prefirió el diseño original: azul `#144CC9`, marino `#031033`, fondos
  blancos; verde `#A7EC80` solo como acento. Prioriza visualmente lo pendiente
  (solicitudes, actividades vencidas, bitácoras por firmar).
- PDF: `src/lib/pdf.ts` incrusta Plus Jakarta Sans (`public/fonts/`) y cae a
  Helvetica si no carga. Encabezado (`drawPdfHeader`, elegido por el dueño): sobre blanco, a la
  izquierda el logotipo (esquinas redondeadas) y el nombre de la empresa; a la derecha el tipo de
  documento en azul y mayúsculas, sin folio; debajo, una línea azul delgada. Sin franja azul ni
  marca bitacor.ai en el encabezado: la marca va en el pie («Generado … con bitacor.ai»).
- Áreas (`areaCover()` en `src/lib/area-images.ts`): foto propia del área (`project_areas.image_url`,
  la sube el director en "Editar área"), si no una imagen de referencia hecha con IA según el
  nombre (`public/areas/*.webp`), si no gris oscuro. Nada de colores tipo arcoíris.
- Revisa en móvil (390 px de ancho) que no haya scroll horizontal.
