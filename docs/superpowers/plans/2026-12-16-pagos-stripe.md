# Pagos con Stripe y límites por plan — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** El director contrata un plan en la app con Stripe Checkout, el plan se activa por webhook y los límites de cada plan se aplican en el servidor.

**Architecture:** Catálogo de planes puro en `src/lib/plans.ts` (probado con `node --test`). La base guarda la suscripción por constructora y cuenta el uso (migración SQL, probada en un Postgres local con stubs de `auth`/`storage`). `src/lib/billing.ts` lee plan y uso y decide si se puede crear algo; las acciones existentes lo llaman. Stripe solo en el servidor: acciones para Checkout y portal, y un webhook que escribe con la llave de servicio.

**Tech Stack:** Next.js 16 (App Router, server actions), Supabase (Postgres + RLS), SDK `stripe` ^23, Node 22 `node --test --experimental-strip-types`.

**Spec:** `docs/superpowers/specs/2026-12-16-pagos-stripe-design.md`

## Global Constraints

- Trabajo directo en `main`; `git pull origin main` antes de empezar. Antes de subir: `npx tsc --noEmit`, `npx next build`, `npx eslint .` sin errores nuevos.
- Textos en español de México; la marca se escribe "bitacor.ai" en minúsculas.
- Topes: Gratis 1 obra / 2 usuarios / 1 GB / 10 IA; Profesional 3 / 10 / 10 GB / 200; Empresarial 10 / 25 / 30 GB / 600. "Usuarios" incluye al director.
- Precios MXN + IVA 16 %: Profesional $699/mes, $6,990/año; Empresarial $1,499/mes, $14,990/año.
- Lookup keys: `profesional_mensual`, `profesional_anual`, `empresarial_mensual`, `empresarial_anual`.
- Variables: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_TAX_RATE_IVA`; `SUPABASE_SERVICE_ROLE_KEY` obligatoria para el webhook. Nunca llaves en el código.
- Constructora = `my_company()` = `COALESCE(invited_by, id)` del perfil.
- Nada se borra ni se oculta por el plan; solo se bloquea crear.
- Si la migración no está aplicada, la app funciona sin límites (no lanza errores).
- Mes de IA: mes calendario en `America/Mexico_City`.

## Review Focus

1. Webhook que llega dos veces o en desorden (`updated` antes que `created`) → el estado final es el de Stripe (se vuelve a leer la suscripción), sin filas duplicadas. Test en Task 4 (`subscriptionRow` + upsert por `company_id`).
2. Director que contrata dos veces (doble clic, otra pestaña) → no se crean dos suscripciones; si ya tiene una activa, "Contratar" manda al portal. Test en Task 4.
3. Constructora con 3 obras activas en Gratis (cuenta existente) → puede editar y ver las 3; no puede crear ni reactivar otra. Test SQL en Task 2 y en `canCreate` de Task 3.
4. Dos llamadas de IA simultáneas en el tope → solo una pasa (`use_ai_action` atómico). Test SQL en Task 2.
5. Usuario del equipo (no director) que abre `/dashboard/plan` o llama `startCheckout` → rechazado en el servidor. Test en Task 4.

---

### Task 1: Catálogo de planes y prueba de unidad

**Files:**
- Create: `src/lib/plans.ts`, `src/lib/plans.test.ts`
- Modify: `package.json` (script `"test": "node --test --experimental-strip-types src/**/*.test.ts"`), `tsconfig.json` (`"allowImportingTsExtensions": true`)

**Interfaces:**
- Produces:
  - `type PlanKey = 'gratis' | 'profesional' | 'empresarial'`, `type BillingInterval = 'mensual' | 'anual'`
  - `type LimitKind = 'obras' | 'usuarios' | 'almacenamiento' | 'ia'`
  - `PLANS: Record<PlanKey, { nombre: string; mensual: number; anual: number; limites: Record<LimitKind, number> }>` (almacenamiento en bytes, 1 GB = 1024³)
  - `lookupKey(plan: Exclude<PlanKey,'gratis'>, interval: BillingInterval): string`
  - `parseLookupKey(key: string | null | undefined): { plan: PlanKey; interval: BillingInterval } | null`
  - `effectivePlan(row: { plan: string | null; status: string | null } | null): PlanKey` — `active`, `trialing`, `past_due` conservan el plan; cualquier otro o `null` → `'gratis'`
  - `limitMessage(kind: LimitKind, plan: PlanKey, isDirector: boolean): string`
  - `formatBytes(bytes: number): string` ("1 GB", "350 MB")
- Sin imports con `@/` (debe correr con `node --test`).

- [ ] **Step 1: Write the failing test** `src/lib/plans.test.ts` con `node:test` y `node:assert/strict`:
  - `PLANS.gratis.limites` = `{ obras: 1, usuarios: 2, almacenamiento: 1024**3, ia: 10 }`; profesional `3, 10, 10*1024**3, 200`; empresarial `10, 25, 30*1024**3, 600`.
  - `PLANS.profesional.mensual === 699`, `.anual === 6990`; empresarial `1499`, `14990`.
  - `parseLookupKey(lookupKey('empresarial','anual'))` deep-equals `{ plan: 'empresarial', interval: 'anual' }`; `parseLookupKey('otra')` y `parseLookupKey(null)` → `null`.
  - `effectivePlan({ plan: 'profesional', status: 'past_due' }) === 'profesional'`; `status: 'canceled'` → `'gratis'`; `effectivePlan(null) === 'gratis'`.
  - `limitMessage('obras','gratis',true) === 'Tu plan Gratis permite 1 obra activa. Mejora tu plan para agregar más.'`; `limitMessage('obras','gratis',false) === 'Llegaron al límite del plan. Pídele a tu director que lo mejore.'`.
  - `formatBytes(1024**3) === '1 GB'`, `formatBytes(350*1024**2) === '350 MB'`.
- [ ] **Step 2: Run** `npm test` → FAIL (módulo no existe).
- [ ] **Step 3: Implement** `src/lib/plans.ts`. Mensajes de director por tipo: obras "…permite N obra(s) activa(s)…", usuarios "…permite N usuarios en total…", almacenamiento "…incluye X de almacenamiento…", ia "…incluye N acciones de IA al mes…", todos terminan en "Mejora tu plan para agregar más." (IA: "…para seguir usándola este mes.").
- [ ] **Step 4: Run** `npm test` → PASS; `npx tsc --noEmit` → sin errores.
- [ ] **Step 5: Commit** `feat: catálogo de planes y límites`.

### Task 2: Migración de planes, uso y límites en la base

**Files:**
- Create: `supabase/migrations/20261216_planes_y_pagos.sql`, `supabase/tests/planes_y_pagos.test.sql` (stubs de `auth.uid()`, `auth.users`, `storage.objects`, y casos)
- Modify: nada más

**Interfaces:**
- Consumes: `my_company()`, `is_director()`, `profiles`, `projects (created_by, status)`, `company_invites`, buckets `project_images`, `report_photos`, `receipts` (rutas que empiezan con el id de obra, o archivos sueltos de `project_images` referenciados por `projects.image_url`).
- Produces (SQL):
  - Tabla `company_subscriptions(company_id UUID PK REFERENCES profiles(id) ON DELETE CASCADE, stripe_customer_id TEXT UNIQUE, stripe_subscription_id TEXT UNIQUE, plan TEXT CHECK (plan IN ('gratis','profesional','empresarial')), billing_interval TEXT, status TEXT, current_period_end TIMESTAMPTZ, cancel_at_period_end BOOLEAN DEFAULT false, updated_at TIMESTAMPTZ DEFAULT now())`. RLS: `SELECT` con `company_id = my_company()`; sin políticas de escritura.
  - Tabla `ai_usage(company_id UUID, month DATE, count INT DEFAULT 0, PRIMARY KEY(company_id, month))`, RLS `SELECT` por `my_company()`.
  - `plan_limits(p_plan TEXT) RETURNS TABLE(obras INT, usuarios INT, bytes BIGINT, ia INT)` con los topes del Global Constraints.
  - `company_plan(p_company UUID) RETURNS TEXT` — misma regla que `effectivePlan`.
  - `company_usage(p_company UUID) RETURNS TABLE(obras INT, usuarios INT, bytes BIGINT, ia INT)` — obras con `status = 'activa'` (o `status IS NULL`) creadas por la constructora; usuarios = director + perfiles con `invited_by = p_company`; bytes = suma de `(metadata->>'size')::bigint` de `storage.objects` de las obras; ia = `ai_usage` del mes actual en `America/Mexico_City`. `SECURITY DEFINER`; si `p_company <> my_company()` lanza excepción.
  - `use_ai_action() RETURNS BOOLEAN` — `INSERT … ON CONFLICT DO UPDATE SET count = ai_usage.count + 1 WHERE ai_usage.count < tope RETURNING`; `true` si sumó.
  - `complete_signup` reescrita igual que la actual + antes de unir a un equipo nuevo: si usuarios ≥ tope de `company_plan(inv.created_by)` → `RAISE EXCEPTION 'El equipo llegó al límite de usuarios de su plan. Pídele a tu director que lo mejore.'`.
  - Todo idempotente (`IF NOT EXISTS`, `CREATE OR REPLACE`, `DROP POLICY IF EXISTS`); `GRANT EXECUTE` a `authenticated` de `company_usage`, `company_plan`, `use_ai_action`, `plan_limits`.

- [ ] **Step 1: Instalar Postgres local** (`apt-get install -y postgresql`), crear base `planes_test`, cargar stubs (`CREATE SCHEMA auth; CREATE FUNCTION auth.uid()` que lee `current_setting('test.uid')`; `storage.objects(bucket_id, name, metadata jsonb)`; rol `authenticated`), `supabase/setup.sql` y las migraciones existentes en orden.
- [ ] **Step 2: Write the failing test** `supabase/tests/planes_y_pagos.test.sql` (bloques `DO` con `ASSERT`):
  - Sin suscripción: `company_plan(d) = 'gratis'`; con fila `profesional/past_due` → `'profesional'`; `canceled` → `'gratis'`.
  - 3 obras activas + 1 terminada → `company_usage(d).obras = 3`.
  - Gratis con 10 acciones usadas: `use_ai_action()` → `false` y el conteo sigue en 10; con 9 → `true` y queda 10.
  - Director + 1 invitado en Gratis: `complete_signup` de un tercero con el código → excepción con "límite de usuarios"; con suscripción profesional activa → pasa.
  - Otro usuario de otra constructora: `company_usage(d)` → excepción.
  - Correr la migración dos veces seguidas no falla.
- [ ] **Step 3: Run** `psql -v ON_ERROR_STOP=1 -d planes_test -f supabase/tests/planes_y_pagos.test.sql` → FAIL.
- [ ] **Step 4: Write the migration.**
- [ ] **Step 5: Run** migración (dos veces) y el test → PASS.
- [ ] **Step 6: Commit** `feat: tablas y funciones de planes, uso e IA`.

### Task 3: Lectura de plan y revisión de límites en el servidor

**Files:**
- Create: `src/lib/billing.ts`, `src/lib/billing-rules.ts` (lógica pura), `src/lib/billing-rules.test.ts`
- Modify: `src/app/dashboard/actions.ts` (`createProject`, `updateProject` si sube imagen, `setProjectStatus` al pasar a `activa`, `createCompanyInvite`), `src/app/dashboard/projects/[id]/actions.ts` (comprobantes/imágenes), `src/components/report-photos-input.tsx` y `src/components/edit-area-modal.tsx` (antes de subir llaman a la acción `checkStorageLimit`), rutas `src/app/api/ai/*/route.ts` y `src/app/api/chat/route.ts`

**Interfaces:**
- Consumes: Task 1 (`PLANS`, `effectivePlan`, `limitMessage`, `LimitKind`), Task 2 (funciones SQL).
- Produces:
  - `billing-rules.ts`: `canCreate(kind: LimitKind, usage: Usage, plan: PlanKey, extraBytes?: number): boolean` con `type Usage = { obras: number; usuarios: number; bytes: number; ia: number }`.
  - `billing.ts` (servidor): `getCompanyBilling(supabase): Promise<{ companyId: string; plan: PlanKey; usage: Usage; subscription: SubscriptionRow | null; migrated: boolean }>`; `checkLimit(supabase, kind: LimitKind, extraBytes?: number): Promise<{ ok: true } | { ok: false; error: string }>` (si `migrated` es false → `ok: true`); `useAiAction(supabase): Promise<{ ok: true } | { ok: false; error: string }>` (respuesta HTTP 402 con `{ error }` en las rutas).
  - Acción `checkStorageLimit(bytes: number)` en `src/app/dashboard/actions.ts` → `{ ok } | { error }`.
  - `SubscriptionRow` = columnas de `company_subscriptions` en camelCase.

- [ ] **Step 1: Write the failing test** `billing-rules.test.ts`: `canCreate('obras', {obras:1,…}, 'gratis') === false`; `{obras:0}` → `true`; `canCreate('obras', {obras:3}, 'gratis') === false` (cuenta existente pasada); `canCreate('almacenamiento', {bytes: 1024**3 - 10}, 'gratis', 100) === false`; `canCreate('ia', {ia:199}, 'profesional') === true`.
- [ ] **Step 2: Run** `npm test` → FAIL.
- [ ] **Step 3: Implement** `billing-rules.ts`, luego `billing.ts` (detecta migración faltante por el código de error de "function … does not exist" / relación inexistente → `migrated: false`).
- [ ] **Step 4: Wire the checks** en cada punto listado en Files; el mensaje del error viene de `limitMessage` según `isDirectorRole`. En las rutas de IA, `useAiAction` va después de validar al usuario y antes de llamar al modelo.
- [ ] **Step 5: Run** `npm test`, `npx tsc --noEmit`, `npx eslint` de los archivos tocados → sin errores nuevos.
- [ ] **Step 6: Commit** `feat: aplicar límites de plan en obras, equipo, archivos e IA`.

### Task 4: Stripe — contratar, portal y webhook

**Files:**
- Create: `src/lib/stripe.ts`, `src/lib/stripe-sync.ts`, `src/lib/stripe-sync.test.ts`, `src/app/dashboard/plan/actions.ts`, `src/app/api/stripe/webhook/route.ts`
- Modify: `package.json` (`stripe`), `src/middleware.ts` (excluir `/api/stripe/webhook` de la regla de dominio y de la redirección a `/login`)

**Interfaces:**
- Consumes: Task 1 (`lookupKey`, `parseLookupKey`), Task 3 (`getCompanyBilling`).
- Produces:
  - `stripe.ts`: `getStripe(): Stripe | null` (null sin `STRIPE_SECRET_KEY`); `createServiceClient()` (Supabase con llave de servicio, null si falta).
  - `stripe-sync.ts` (puro, testeable): `subscriptionRow(sub: Pick<Stripe.Subscription,'id'|'status'|'customer'|'cancel_at_period_end'|'items'|'metadata'>): { company_id; stripe_customer_id; stripe_subscription_id; plan; billing_interval; status; current_period_end; cancel_at_period_end } | null` (null sin `metadata.company_id` o lookup key desconocida; `current_period_end` del primer item, en ISO).
  - `plan/actions.ts`: `startCheckout(plan: 'profesional'|'empresarial', interval: BillingInterval): Promise<{ url: string } | { error: string }>`; `openBillingPortal(): Promise<{ url: string } | { error: string }>`.
  - Webhook: `POST` que verifica con `stripe.webhooks.constructEvent(await req.text(), signature, STRIPE_WEBHOOK_SECRET)`; para los eventos del spec obtiene el id de suscripción, hace `stripe.subscriptions.retrieve` y `upsert` en `company_subscriptions` con `onConflict: 'company_id'`; responde 200 a eventos ignorados, 400 a firma inválida, 500 si falla la base (para que Stripe reintente).

- [ ] **Step 1: Write the failing test** `stripe-sync.test.ts`: suscripción fake con `metadata.company_id = 'c1'`, item con `price.lookup_key = 'profesional_anual'`, `current_period_end = 1767225600`, `status = 'active'` → fila con `plan: 'profesional'`, `billing_interval: 'anual'`, `current_period_end: '2026-01-01T00:00:00.000Z'`; sin `company_id` → `null`; lookup key `'x'` → `null`; mismo objeto procesado dos veces → filas iguales.
- [ ] **Step 2: Run** `npm test` → FAIL.
- [ ] **Step 3: Implement** `stripe-sync.ts`, `stripe.ts`, webhook y acciones:
  - `startCheckout`: solo director (`isDirectorRole`, si no → error); si `getStripe()` es null → "Los pagos aún no están configurados."; si ya hay suscripción `active|trialing|past_due` → devuelve la URL del portal; busca el precio con `stripe.prices.list({ lookup_keys: [key] })`; reutiliza `stripe_customer_id` o crea Customer con `metadata.company_id` y el correo del director; `checkout.sessions.create({ mode: 'subscription', customer, line_items: [{ price, quantity: 1 }], subscription_data: { metadata: { company_id }, default_tax_rates: [STRIPE_TAX_RATE_IVA] }, success_url: `${base}/dashboard/plan?pago=listo`, cancel_url: `${base}/dashboard/plan`, locale: 'es' })`. `base` = `NEXT_PUBLIC_APP_URL` o el origen de `headers()`.
  - Al crear el Customer, guardar `stripe_customer_id` con el cliente de servicio (fila con `plan: 'gratis'`, `status: null`).
  - `openBillingPortal`: solo director; `billingPortal.sessions.create({ customer, return_url: base + '/dashboard/plan' })`.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit`. Prueba manual del webhook con firma inválida: `curl -X POST localhost:3000/api/stripe/webhook -d '{}'` → 400 y sin redirección a `/login`.
- [ ] **Step 5: Commit** `feat: contratar planes con Stripe y sincronizar por webhook`.

### Task 5: Pantalla "Plan y pagos", menú, aviso de pago pendiente y llegada desde el sitio

**Files:**
- Create: `src/app/dashboard/plan/page.tsx`, `src/components/plan-cards.tsx` (cliente: selector mensual/anual y botones), `src/components/past-due-banner.tsx`
- Modify: `src/app/dashboard/layout.tsx` y `src/components/mobile-nav.tsx` (enlace "Plan y pagos" solo para directores; banner si `status = 'past_due'`), `src/app/login/page.tsx` y `src/app/login/actions.ts` / `src/app/auth/callback/route.ts` (conservar `?plan=` hasta después de entrar y mandar a `/dashboard/plan?contratar=<plan>` si es director)

**Interfaces:**
- Consumes: Task 3 (`getCompanyBilling`), Task 4 (`startCheckout`, `openBillingPortal`), Task 1 (`PLANS`, `formatBytes`).
- Produces: ruta `/dashboard/plan` con `?pago=listo` y `?contratar=profesional|empresarial`.

- [ ] **Step 1: Implement la página** (servidor): no director → `redirect('/dashboard')`. Muestra plan, estado en español ("Activo", "Pago pendiente: actualiza tu tarjeta", "Se cancela el {formatDateOnly}"), uso "x de y" de los 4 límites, tarjetas con precio "$699 MXN + IVA al mes" / "$6,990 MXN + IVA al año", botón "Contratar" (o "Plan actual"), y "Administrar pago" si hay `stripe_customer_id`. Con `?pago=listo` y plan aún gratis: "Estamos confirmando tu pago…" y `router.refresh()` cada 3 s hasta 30 s. Con `?contratar=` abre el Checkout de ese plan (mensual) al cargar, una sola vez. Sin migración: aviso "Falta aplicar la migración 20261216_planes_y_pagos.sql".
- [ ] **Step 2: Menú, banner y `?plan=`** en login → tras entrar o confirmar correo, director con `plan` → `/dashboard/plan?contratar=<plan>`; los demás → `/dashboard`. Solo se aceptan `profesional` y `empresarial`.
- [ ] **Step 3: Verify** `npx tsc --noEmit`, `npx next build`, `npx eslint .` sin errores nuevos. Con `next start` y variables falsas: `/dashboard/plan` sin sesión → `/login`; captura a 390 px y 1440 px sin scroll horizontal.
- [ ] **Step 4: Commit** `feat: pantalla de plan y pagos`.

### Task 6: Botones del sitio web (repo BitacoraWeb)

**Files:**
- Modify: componente de planes del sitio (`src/components/Planes*.tsx`), `src/config/sitio.ts` (`planUrl(plan)` → `${registroUrl}&plan=${plan}`)

- [ ] **Step 1:** "Solicitar Profesional" → `https://bitacor.ai/login?registro&plan=profesional`; "Solicitar Empresarial" → `…&plan=empresarial`. "Crear cuenta gratis" sin cambios.
- [ ] **Step 2: Verify** `npx tsc -b && npx vite build`; los `href` de los dos botones en el HTML generado.
- [ ] **Step 3: Commit** en BitacoraWeb `Planes: los botones llevan a contratar en la app`. **No se sube** hasta que la app con Stripe esté publicada y probada.

### Task 7: Guía para el dueño y contexto del proyecto

**Files:**
- Create: `docs/stripe-configuracion.md`
- Modify: `AGENTS.md` (migración pendiente `20261216_planes_y_pagos`, variables de Stripe, reglas de límites)

- [ ] **Step 1:** Guía en español sencillo, en orden: correr la migración en BogoArc; en Stripe (modo de prueba) crear "Profesional" y "Empresarial" con sus 4 precios y lookup keys exactas; crear la Tax Rate "IVA" 16 % exclusiva y copiar su id; activar el portal de clientes (permitir cambiar de plan, cancelar al fin del periodo, actualizar tarjeta); crear el webhook a `https://<dominio de la app>/api/stripe/webhook` con los 5 eventos; poner las 4 variables en Amplify; probar con 4242 4242 4242 4242; repetir con llaves reales.
- [ ] **Step 2: Commit** `docs: guía de configuración de Stripe`.
