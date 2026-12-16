'use server'

import { headers } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { getCompanyBilling, type CompanyBilling } from '@/lib/billing'
import { getStripe, createServiceClient } from '@/lib/stripe'
import { isPaidPlan, lookupKey, type BillingInterval } from '@/lib/plans'
import { hasOpenSubscription, stripeErrorMessage, isMissingCustomer } from '@/lib/stripe-sync'

type UrlResult = { url: string } | { error: string }

const NOT_CONFIGURED = 'Los pagos aún no están configurados. Intenta más tarde.'

// Dirección de la app para que Stripe regrese a ella
async function appBase(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '')
  if (configured) return configured
  const h = await headers()
  const host = h.get('x-forwarded-host') || h.get('host') || 'localhost:3000'
  const proto = h.get('x-forwarded-proto') || (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host.split(',')[0].trim()}`
}

async function directorBilling(): Promise<
  | { error: string }
  | { supabase: Awaited<ReturnType<typeof createClient>>; billing: CompanyBilling }
> {
  const supabase = await createClient()
  const billing = await getCompanyBilling(supabase)
  if (!billing) return { error: 'No autorizado' }
  if (!billing.isDirector) return { error: 'Solo el director de obra puede administrar el plan y los pagos.' }
  if (!billing.migrated) return { error: 'Falta aplicar la migración 20261216_planes_y_pagos.sql.' }
  return { supabase, billing }
}

/** Abre el pago de Stripe para contratar un plan. Si ya hay suscripción, manda al portal. */
export async function startCheckout(plan: string, interval: string): Promise<UrlResult> {
  if (!isPaidPlan(plan) || (interval !== 'mensual' && interval !== 'anual')) return { error: 'Plan no válido.' }
  const ctx = await directorBilling()
  if ('error' in ctx) return { error: ctx.error }
  const { supabase, billing } = ctx

  const stripe = getStripe()
  const service = createServiceClient()
  const taxRate = process.env.STRIPE_TAX_RATE_IVA
  if (!stripe || !service || !taxRate) {
    console.error('Pagos sin configurar: faltan STRIPE_SECRET_KEY, SUPABASE_SERVICE_ROLE_KEY o STRIPE_TAX_RATE_IVA')
    return { error: NOT_CONFIGURED }
  }

  const sub = billing.subscription

  try {
    const key = lookupKey(plan, interval as BillingInterval)
    const { data: prices } = await stripe.prices.list({ lookup_keys: [key], active: true, limit: 1 })
    const price = prices[0]
    if (!price) {
      console.error(`Stripe: no hay un precio activo con lookup key ${key}`)
      return { error: NOT_CONFIGURED }
    }

    let customerId = sub?.stripeCustomerId || null
    // Stripe manda: si ya hay una suscripción en curso (p. ej. el aviso del pago aún no
    // llega), se abre el portal en vez de cobrar otra vez
    if (customerId) {
      try {
        const { data: existing } = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 10 })
        if (hasOpenSubscription(existing)) return openBillingPortal()
      } catch (err) {
        // Cliente guardado con llaves de prueba: con las reales no existe y se crea uno nuevo
        if (!isMissingCustomer(err)) throw err
        customerId = null
      }
    }
    if (!customerId) {
      const { data: { user } } = await supabase.auth.getUser()
      const { data: profile } = await supabase.from('profiles').select('full_name, company_name').eq('id', billing.companyId).maybeSingle()
      const customer = await stripe.customers.create(
        {
          email: user?.email || undefined,
          name: profile?.company_name || profile?.full_name || undefined,
          metadata: { company_id: billing.companyId },
        },
        { idempotencyKey: `customer-${billing.companyId}` }
      )
      customerId = customer.id
      const { error } = await service
        .from('company_subscriptions')
        // Cliente nuevo: no puede tener suscripción, así que se limpia cualquier dato anterior
        .upsert(
          {
            company_id: billing.companyId,
            stripe_customer_id: customerId,
            stripe_subscription_id: null,
            plan: 'gratis',
            billing_interval: null,
            status: null,
            current_period_end: null,
            cancel_at_period_end: false,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'company_id' }
        )
      if (error) throw new Error(`No se pudo guardar el cliente de Stripe: ${error.message}`)
    }

    const base = await appBase()
    // Doble clic o dos pestañas en el mismo minuto devuelven la misma página de pago
    const minute = Math.floor(Date.now() / 60000)
    const session = await stripe.checkout.sessions.create(
      {
        mode: 'subscription',
        customer: customerId,
        line_items: [{ price: price.id, quantity: 1 }],
        subscription_data: { metadata: { company_id: billing.companyId }, default_tax_rates: [taxRate] },
        metadata: { company_id: billing.companyId },
        client_reference_id: billing.companyId,
        success_url: `${base}/dashboard/plan?pago=listo`,
        cancel_url: `${base}/dashboard/plan`,
        locale: 'es',
      },
      { idempotencyKey: `checkout-${billing.companyId}-${key}-${minute}` }
    )
    if (!session.url) return { error: 'Stripe no devolvió la página de pago. Intenta de nuevo.' }
    return { url: session.url }
  } catch (err) {
    console.error('Stripe checkout:', err)
    return { error: stripeErrorMessage(err) || 'No se pudo abrir el pago. Intenta de nuevo en unos minutos.' }
  }
}

/** Portal de Stripe: cambiar tarjeta o plan, cancelar y ver recibos. */
export async function openBillingPortal(): Promise<UrlResult> {
  const ctx = await directorBilling()
  if ('error' in ctx) return { error: ctx.error }
  const customerId = ctx.billing.subscription?.stripeCustomerId
  if (!customerId) return { error: 'Aún no tienes pagos registrados.' }
  const stripe = getStripe()
  if (!stripe) return { error: NOT_CONFIGURED }
  try {
    const session = await stripe.billingPortal.sessions.create({ customer: customerId, return_url: `${await appBase()}/dashboard/plan`, locale: 'es' })
    return { url: session.url }
  } catch (err) {
    if (isMissingCustomer(err)) {
      // El registro de pago era de prueba: se limpia para poder contratar con las llaves reales
      await createServiceClient()?.from('company_subscriptions').delete().eq('company_id', ctx.billing.companyId)
      return { error: 'Tu registro de pago era de una prueba y ya no existe en Stripe. Recarga la página y vuelve a contratar tu plan.' }
    }
    console.error('Stripe portal:', err)
    return { error: stripeErrorMessage(err) || 'No se pudo abrir la administración de pagos. Intenta de nuevo en unos minutos.' }
  }
}
