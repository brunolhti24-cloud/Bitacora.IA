# Pagos con Stripe y límites por plan — diseño

Fecha: 2026-12-16 · Aprobado por el dueño en la conversación ("bueno si preparalo").

## Para qué

Los planes y precios ya están publicados en www.bitacor.ai (`src/data/planes.ts` del repo
BitacoraWeb). Falta poder cobrarlos: que el director contrate un plan desde la app, pague con
tarjeta en Stripe y el plan se active solo, y que cada plan tenga sus límites de verdad
(hoy la app no limita nada).

## Planes (los del sitio, sin cambios)

| Plan | Mensual | Anual | Obras activas | Usuarios en total | Almacenamiento | IA al mes |
|---|---|---|---|---|---|---|
| Gratis | $0 | $0 | 1 | 2 | 1 GB | 10 |
| Profesional | $699 | $6,990 | 3 | 10 | 10 GB | 200 |
| Empresarial | $1,499 | $14,990 | 10 | 25 | 30 GB | 600 |

Precios en MXN **más IVA (16 %)**. "Usuarios en total" incluye al director.

## Metas

- El director ve su plan, lo que lleva usado y puede contratar, cambiar o cancelar.
- El plan se activa y se da de baja solo, según lo que diga Stripe.
- Los límites se aplican en el servidor (no basta ocultar botones).
- Desde el sitio, "Solicitar Profesional/Empresarial" lleva al pago de ese plan.

## No metas (por ahora)

- Facturas fiscales (CFDI). Stripe manda recibos, no CFDI; si un cliente pide factura se
  hace aparte.
- Pagos en OXXO o transferencia. Solo tarjeta.
- Planes a la medida o descuentos (se pueden dar con cupones de Stripe sin tocar código).

## Lo que sería un fracaso aunque "funcione"

- Borrar, ocultar o bloquear la lectura de información de un cliente por su plan.
- Que alguien obtenga un plan sin pagar porque el navegador lo marcó como pagado.
- Que un cliente con pago atrasado pierda acceso de golpe sin aviso.

## Enfoques considerados

1. **Stripe Checkout + portal de clientes + webhook (elegido).** Stripe aloja la pantalla de
   pago y la de administrar la suscripción; la app solo guarda el estado que llega por webhook.
   Menos código, Stripe se encarga de tarjetas, 3D Secure, reintentos y recibos.
2. **Formulario de tarjeta propio (Stripe Elements).** Más control visual, pero mucho más
   código y riesgo (cambios de plan, prorrateos, tarjetas fallidas) sin beneficio para el dueño.
3. **Links de pago sin integración.** Descartado por el dueño: la app no sabría quién pagó.

## Cómo se comporta

**Pantalla "Plan y pagos"** (`/dashboard/plan`, solo directores; enlace en el menú):
- Plan actual, estado ("Activo", "Pago pendiente", "Se cancela el 15 de enero") y uso:
  obras activas, usuarios, almacenamiento y acciones de IA del mes, cada uno "x de y".
- Selector Mensual / Anual y las tres tarjetas de plan con el precio "+ IVA".
- "Contratar" abre Stripe Checkout; al volver, aviso "¡Listo! Tu plan Profesional está activo"
  (si el webhook aún no llega: "Estamos confirmando tu pago…" y se recarga).
- Con suscripción: "Administrar pago" abre el portal de Stripe (tarjeta, cambiar de plan,
  cancelar, recibos).

**Estados de la suscripción** (vienen solo del webhook):
- `active` / `trialing`: plan contratado.
- `past_due` (Stripe reintenta cobrar): conserva el plan y se muestra un aviso al director
  para actualizar su tarjeta.
- `canceled` / `unpaid` / `incomplete_expired`, o sin suscripción: Gratis.
- Cancelar desde el portal: conserva el plan hasta el fin del periodo pagado.

**Límites** (se cuentan por constructora = el director dueño, `my_company()`):
- Obras activas: al crear una obra y al reactivar una terminada/archivada.
- Usuarios: al unirse alguien con código de invitación (dentro de `complete_signup`, en la
  base, porque ahí se completa el registro) y como aviso al crear invitaciones.
- IA: cada llamada a las rutas de `src/app/api/ai/*` y `src/app/api/chat` suma 1 acción del
  mes (mes calendario, zona America/Mexico_City). Al llegar al tope responde con el mensaje
  del límite.
- Almacenamiento: se suma el tamaño de los archivos de las obras de la constructora en los
  buckets de Supabase. Se revisa antes de subir fotos, comprobantes e imágenes; es un tope
  "suave" (las subidas directas del navegador no se pueden frenar al byte).
- Al pasar un límite solo se bloquea **crear** más. Mensaje al director: "Tu plan Gratis
  permite 1 obra activa. Mejora tu plan para agregar más." con botón a `/dashboard/plan`.
  Al equipo: "Llegaron al límite del plan. Pídele a tu director que lo mejore."
- Cuentas que ya estén pasadas de su límite: siguen viendo y editando todo; nada se borra.

**Desde el sitio web:** "Solicitar Profesional/Empresarial" lleva a
`https://bitacor.ai/login?registro&plan=profesional` (o `empresarial`). Después de entrar o
crear la cuenta, la app manda al director a `/dashboard/plan?contratar=profesional`, que abre
el pago de ese plan. Si quien entra no es director, solo ve su tablero.

## Partes técnicas (decisiones del builder)

- Paquete `stripe` (SDK oficial) en el servidor. Nada de Stripe en el navegador.
- Precios en Stripe identificados por **lookup key**: `profesional_mensual`,
  `profesional_anual`, `empresarial_mensual`, `empresarial_anual`. Así no hace falta una
  variable de entorno por precio.
- IVA: una **Tax Rate** de Stripe "IVA 16 %" *exclusiva* (se suma al precio), aplicada como
  `default_tax_rates` de la suscripción. Su id va en `STRIPE_TAX_RATE_IVA`.
- Variables nuevas en Amplify: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
  `STRIPE_TAX_RATE_IVA`. `SUPABASE_SERVICE_ROLE_KEY` pasa a ser **obligatoria** (el webhook
  escribe la suscripción). `NEXT_PUBLIC_APP_URL` se usa para las URL de regreso de Stripe; si
  no está, se usa el origen de la petición.
- Migración `supabase/migrations/20261216_planes_y_pagos.sql` (idempotente):
  - `company_subscriptions` (una fila por constructora): `company_id` (PK, = id del director
    dueño), `stripe_customer_id`, `stripe_subscription_id`, `plan`, `billing_interval`,
    `status`, `current_period_end`, `cancel_at_period_end`, `updated_at`. RLS: lectura solo
    `company_id = my_company()`; sin escritura desde el cliente (solo llave de servicio).
  - `ai_usage` (`company_id`, `month` DATE, `count`), con función `use_ai_action()` que
    revisa el tope y suma de forma atómica. RLS por constructora.
  - Funciones `company_plan(p_company)`, `company_usage(p_company)` (obras activas, usuarios,
    bytes, IA del mes) y los topes de cada plan en una función `plan_limits(plan)`; los mismos
    números viven en `src/lib/plans.ts` para la pantalla.
  - `complete_signup` revisa el tope de usuarios de la constructora de la invitación.
- Webhook `POST /api/stripe/webhook`: verifica la firma; maneja
  `checkout.session.completed`, `customer.subscription.created|updated|deleted` y
  `invoice.payment_failed`; vuelve a leer la suscripción de Stripe y la guarda (idempotente).
  El middleware lo deja pasar sin sesión y sin redirecciones de dominio.
- La constructora se liga a Stripe con `metadata.company_id` en el Customer y la Subscription.
  Un Customer por constructora; se reutiliza al volver a contratar.
- Si la migración aún no se aplica, la app sigue funcionando sin límites y la pantalla de plan
  dice "Falta aplicar la migración 20261216_planes_y_pagos.sql".
- Sin llaves de Stripe, "Contratar" muestra "Los pagos aún no están configurados".

## Lo que hace el dueño (con pasos que se le darán)

1. Correr la migración en el SQL Editor de BogoArc.
2. En Stripe (modo de prueba primero): crear los productos con sus 4 precios y lookup keys,
   la Tax Rate de IVA, activar el portal de clientes y crear el webhook.
3. Poner las variables en Amplify.
4. Probar con la tarjeta de prueba 4242 4242 4242 4242 y, cuando esté bien, repetir 2 y 3 con
   las llaves reales.

## Queda a criterio del builder

Diseño visual de la pantalla de plan (siguiendo los colores de la app), redacción exacta de
los mensajes, y en qué orden se hacen las piezas.
