import type Stripe from 'stripe'
import { getStripe, createServiceClient } from '@/lib/stripe'
import { subscriptionRow, shouldApply } from '@/lib/stripe-sync'

// Avisos de Stripe: guarda la suscripción de la constructora. Siempre se vuelve a leer
// la suscripción en Stripe, así no importa si los avisos llegan repetidos o en desorden.
export const runtime = 'nodejs'

function idOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null
  return typeof value === 'string' ? value : value.id
}

function subscriptionIdOf(event: Stripe.Event): string | null {
  switch (event.type) {
    case 'checkout.session.completed':
      return idOf(event.data.object.subscription)
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      return event.data.object.id
    case 'invoice.payment_failed':
      return idOf(event.data.object.parent?.subscription_details?.subscription)
    default:
      return null
  }
}

export async function POST(req: Request) {
  const stripe = getStripe()
  const secret = process.env.STRIPE_WEBHOOK_SECRET
  const service = createServiceClient()
  if (!stripe || !secret || !service) {
    console.error('Webhook de Stripe sin configurar (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET o SUPABASE_SERVICE_ROLE_KEY)')
    return new Response('Pagos sin configurar', { status: 500 })
  }

  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(await req.text(), req.headers.get('stripe-signature') || '', secret)
  } catch {
    return new Response('Firma no válida', { status: 400 })
  }

  const subscriptionId = subscriptionIdOf(event)
  if (!subscriptionId) return new Response('ok')

  try {
    const sub = await stripe.subscriptions.retrieve(subscriptionId)
    const row = subscriptionRow(sub)
    if (!row) {
      console.error(`Webhook de Stripe: la suscripción ${sub.id} no trae company_id o su precio no es de un plan`)
      return new Response('ok')
    }
    const { data: existing, error: readError } = await service
      .from('company_subscriptions')
      .select('stripe_subscription_id, status')
      .eq('company_id', row.company_id)
      .maybeSingle()
    if (readError) throw readError
    if (!shouldApply(existing, row)) return new Response('ok')

    const { error } = await service
      .from('company_subscriptions')
      .upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: 'company_id' })
    if (error) throw error
    return new Response('ok')
  } catch (err) {
    // 500: Stripe vuelve a intentar más tarde
    console.error('Webhook de Stripe:', err)
    return new Response('Error al guardar', { status: 500 })
  }
}
