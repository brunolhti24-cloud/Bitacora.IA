# Cómo activar los pagos con Stripe

Sigue los pasos en orden. Primero todo en **modo de prueba** (no se cobra dinero real).
Cuando funcione, repites los pasos 2 a 6 con el modo de prueba apagado.

> Nunca pegues llaves de Stripe o de Supabase en el chat ni en el código.
> Solo van en Amplify (paso 6).

## 1. Base de datos (una sola vez)

1. Abre Supabase → proyecto **BogoArc** → **SQL Editor** → **New query**.
2. Copia todo el archivo
   [`supabase/migrations/20261216_planes_y_pagos.sql`](../supabase/migrations/20261216_planes_y_pagos.sql)
   y pégalo.
3. Toca **Run**. Debe decir "Success". (Se puede correr dos veces sin problema.)

Desde este momento ya aplican los límites del plan Gratis a todas las constructoras que no
tengan un plan pagado. Nada se borra: quien ya tenga más obras o usuarios los sigue viendo y
editando; solo no puede agregar más.

## 2. Modo de prueba

En Stripe, arriba a la derecha, activa **Modo de prueba** (Test mode).

## 3. Productos y precios

En **Catálogo de productos** → **Agregar producto**:

Los precios en Stripe van **antes de IVA**; con el 16 % el cliente paga $590 / $1,290 al mes
o $5,900 / $12,900 al año (IVA incluido). Ver `precioSinIva()` en `src/lib/plans.ts`.

| Producto | Precio | Periodo | Lookup key (exacta) |
|---|---|---|---|
| Profesional | 508.62 MXN | Mensual | `profesional_mensual` |
| Profesional | 5,086.21 MXN | Anual | `profesional_anual` |
| Empresarial | 1,112.07 MXN | Mensual | `empresarial_mensual` |
| Empresarial | 11,120.69 MXN | Anual | `empresarial_anual` |

- Crea el producto "Profesional" con su precio mensual; luego, dentro del producto,
  **Agregar otro precio** para el anual. Igual con "Empresarial".
- Cada precio: **Recurrente**, moneda **MXN**.
- La **lookup key** está en las opciones avanzadas del precio. Escríbela exactamente como
  en la tabla (minúsculas, con guion bajo). La app busca los precios con esas claves.

## 4. IVA

En **Catálogo de productos** → **Tasas de impuestos** (Tax rates) → **Nueva**:

- Nombre: `IVA`, Porcentaje: `16`, Región: México.
- Tipo: **Excluido** (se suma al precio: $508.62 + $81.38 de IVA = $590.00).
- Guarda y copia su identificador (empieza con `txr_`). Lo usas en el paso 6.

## 5. Portal de clientes y webhook

**Portal de clientes:** Configuración → Facturación → **Portal de clientes**. Activa:
- Actualizar método de pago.
- Cancelar suscripciones → **al final del periodo de facturación**.
- Cambiar de plan: agrega los productos Profesional y Empresarial con sus 4 precios.
- Ver historial de facturas. Guarda.

**Webhook:** Desarrolladores → **Webhooks** → **Agregar destino** (endpoint):
- URL: `https://bitacor.ai/api/stripe/webhook`
  (si la app vive en otro dominio, p. ej. `app.bitacor.ai`, usa ese).
- Eventos:
  - `checkout.session.completed`
  - `customer.subscription.created`
  - `customer.subscription.updated`
  - `customer.subscription.deleted`
  - `invoice.payment_failed`
- Guarda y copia el **secreto de firma** (empieza con `whsec_`).

**Llave secreta:** Desarrolladores → **Claves de API** → **Clave secreta** (empieza con
`sk_test_` en pruebas, `sk_live_` en real).

## 6. Variables en Amplify

Amplify → la app → **Hosting** → **Variables de entorno** → **Administrar variables**:

| Variable | Valor |
|---|---|
| `STRIPE_SECRET_KEY` | la clave secreta (`sk_test_…`) |
| `STRIPE_WEBHOOK_SECRET` | el secreto del webhook (`whsec_…`) |
| `STRIPE_TAX_RATE_IVA` | el id del IVA (`txr_…`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API keys → **service_role** (si aún no está) |

Guarda y vuelve a desplegar la app (Amplify → **Redeploy this version**).

## 7. Probar

1. Entra a la app como director → menú **Plan y pagos**.
2. **Contratar Profesional** → en Stripe usa la tarjeta de prueba `4242 4242 4242 4242`,
   cualquier fecha futura y cualquier CVC.
3. Al volver debe decir "¡Listo! Tu plan Profesional está activo" y el uso debe mostrar
   "de 3" obras.
4. **Administrar pago** → cancela → en la app debe decir "Se cancela el …".
5. Si algo no cambia: Stripe → Webhooks → tu destino → revisa que los eventos salgan con 200.

## 8. Cobros reales

Apaga el modo de prueba y repite los pasos 3, 4 y 5 (los productos, el IVA y el webhook de
prueba no pasan solos al modo real). Cambia en Amplify `STRIPE_SECRET_KEY`,
`STRIPE_WEBHOOK_SECRET` y `STRIPE_TAX_RATE_IVA` por los valores reales y vuelve a desplegar.

Por último, publica los botones del sitio web (rama `planes-stripe` del repositorio
BitacoraWeb): "Solicitar Profesional/Empresarial" llevarán a contratar en la app.

## Bueno saber

- Stripe manda recibos por correo, **no facturas fiscales (CFDI)**. Si un cliente pide factura,
  se hace aparte.
- Solo se aceptan tarjetas.
- Si Stripe no logra cobrar, el cliente conserva su plan mientras Stripe reintenta y ve un
  aviso para actualizar su tarjeta. Si al final no se cobra, pasa a Gratis.
