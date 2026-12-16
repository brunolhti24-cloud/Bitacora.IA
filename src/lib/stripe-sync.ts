// Traduce una suscripción de Stripe a la fila de company_subscriptions (puro: lo prueba `npm test`).
import { parseLookupKey, type BillingInterval, type PaidPlanKey } from './plans.ts'

type StripeSubscriptionLike = {
  id: string
  status: string
  customer: string | { id: string }
  cancel_at_period_end: boolean
  cancel_at?: number | null
  metadata?: Record<string, string> | null
  items: { data: { current_period_end?: number | null; price?: { lookup_key?: string | null } | null }[] }
}

export type SubscriptionDbRow = {
  company_id: string
  stripe_customer_id: string
  stripe_subscription_id: string
  plan: PaidPlanKey
  billing_interval: BillingInterval
  status: string
  current_period_end: string | null
  cancel_at_period_end: boolean
}

export function subscriptionRow(sub: StripeSubscriptionLike): SubscriptionDbRow | null {
  const companyId = sub.metadata?.company_id
  const item = sub.items?.data?.[0]
  const parsed = parseLookupKey(item?.price?.lookup_key)
  if (!companyId || !parsed) return null
  const periodEnd = item?.current_period_end
  return {
    company_id: companyId,
    stripe_customer_id: typeof sub.customer === 'string' ? sub.customer : sub.customer.id,
    stripe_subscription_id: sub.id,
    plan: parsed.plan,
    billing_interval: parsed.interval,
    status: sub.status,
    current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
    // El portal puede programar la baja con cancel_at en vez de cancel_at_period_end
    cancel_at_period_end: !!sub.cancel_at_period_end || !!sub.cancel_at,
  }
}

const LIVE_STATUSES = ['active', 'trialing', 'past_due']

/**
 * ¿Se guarda este cambio? Los avisos de Stripe pueden llegar tarde o en desorden:
 * si la constructora ya tiene otra suscripción vigente, un aviso de una suscripción
 * distinta que ya no está vigente (p. ej. la anterior, cancelada) no la reemplaza.
 */
export function shouldApply(
  existing: { stripe_subscription_id: string | null; status: string | null } | null,
  row: SubscriptionDbRow
): boolean {
  if (!existing?.stripe_subscription_id) return true
  if (existing.stripe_subscription_id === row.stripe_subscription_id) return true
  return LIVE_STATUSES.includes(row.status) || !LIVE_STATUSES.includes(existing.status || '')
}

// Estados en los que la suscripción sigue viva o esperando pago: contratar otra cobraría doble
const OPEN_STATUSES = ['active', 'trialing', 'past_due', 'incomplete', 'unpaid']

/** ¿El cliente ya tiene en Stripe una suscripción que no ha terminado? */
export function hasOpenSubscription(subs: { status: string }[]): boolean {
  return subs.some((s) => OPEN_STATUSES.includes(s.status))
}

/**
 * Errores de configuración de Stripe explicados para el director (qué revisar en Amplify).
 * Otros errores (red, Stripe caído) devuelven null y se muestra el mensaje general.
 */
export function stripeErrorMessage(err: unknown): string | null {
  const e = (err && typeof err === 'object' ? err : {}) as { type?: string; code?: string; param?: string }
  if (e.type === 'StripeAuthenticationError') {
    return 'Stripe rechazó la llave de la app. Revisa STRIPE_SECRET_KEY en Amplify (que esté completa y no se haya rotado) y vuelve a desplegar.'
  }
  if (e.type === 'StripePermissionError') {
    return 'La llave de Stripe no tiene permiso para esta operación. Crea una llave con más permisos y ponla en STRIPE_SECRET_KEY.'
  }
  if (e.type === 'StripeInvalidRequestError' && e.code === 'resource_missing' && (e.param || '').includes('tax_rates')) {
    return 'El IVA configurado no existe en esta cuenta de Stripe. Revisa que STRIPE_TAX_RATE_IVA sea el ID (txr_…) del modo activo.'
  }
  return null
}

/** ¿Stripe no encontró al cliente guardado? (p. ej. se guardó con llaves de prueba y ya se usan las reales) */
export function isMissingCustomer(err: unknown): boolean {
  const e = (err && typeof err === 'object' ? err : {}) as { code?: string; param?: string }
  return e.code === 'resource_missing' && e.param === 'customer'
}
