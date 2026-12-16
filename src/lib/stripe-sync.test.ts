import { test } from 'node:test'
import assert from 'node:assert/strict'
import { subscriptionRow, shouldApply, hasOpenSubscription, stripeErrorMessage, isMissingCustomer } from './stripe-sync.ts'

function fakeSub(over: Record<string, unknown> = {}, lookup = 'profesional_anual') {
  return {
    id: 'sub_1',
    status: 'active',
    customer: 'cus_1',
    cancel_at_period_end: false,
    cancel_at: null,
    metadata: { company_id: 'c1' },
    items: { data: [{ current_period_end: 1767225600, price: { lookup_key: lookup } }] },
    ...over,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- suscripción de prueba mínima
  } as any
}

test('convierte la suscripción de Stripe en la fila de la constructora', () => {
  assert.deepEqual(subscriptionRow(fakeSub()), {
    company_id: 'c1',
    stripe_customer_id: 'cus_1',
    stripe_subscription_id: 'sub_1',
    plan: 'profesional',
    billing_interval: 'anual',
    status: 'active',
    current_period_end: '2026-01-01T00:00:00.000Z',
    cancel_at_period_end: false,
  })
})

test('sin company_id o con precio desconocido no se guarda', () => {
  assert.equal(subscriptionRow(fakeSub({ metadata: {} })), null)
  assert.equal(subscriptionRow(fakeSub({}, 'x')), null)
})

test('cliente expandido y cancelación programada', () => {
  const row = subscriptionRow(fakeSub({ customer: { id: 'cus_9' }, cancel_at: 1767225600 }))
  assert.equal(row?.stripe_customer_id, 'cus_9')
  assert.equal(row?.cancel_at_period_end, true)
})

test('el mismo evento dos veces da la misma fila', () => {
  assert.deepEqual(subscriptionRow(fakeSub()), subscriptionRow(fakeSub()))
})

test('una suscripción vieja cancelada no pisa la vigente', () => {
  const vigente = { stripe_subscription_id: 'sub_new', status: 'active' }
  const vieja = subscriptionRow(fakeSub({ id: 'sub_old', status: 'canceled' }))!
  assert.equal(shouldApply(vigente, vieja), false)
  const nueva = subscriptionRow(fakeSub({ id: 'sub_new', status: 'past_due' }))!
  assert.equal(shouldApply(vigente, nueva), true)
  assert.equal(shouldApply(null, vieja), true)
  assert.equal(shouldApply({ stripe_subscription_id: null, status: null }, vieja), true)
  const otraActiva = subscriptionRow(fakeSub({ id: 'sub_other', status: 'active' }))!
  assert.equal(shouldApply({ stripe_subscription_id: 'sub_new', status: 'canceled' }, otraActiva), true)
})

test('no se abre otro pago si Stripe ya tiene una suscripción en curso', () => {
  assert.equal(hasOpenSubscription([{ status: 'canceled' }, { status: 'incomplete_expired' }]), false)
  assert.equal(hasOpenSubscription([]), false)
  for (const status of ['active', 'trialing', 'past_due', 'incomplete', 'unpaid']) {
    assert.equal(hasOpenSubscription([{ status: 'canceled' }, { status }]), true, status)
  }
})

test('errores de configuración de Stripe con mensaje claro para el director', () => {
  assert.match(stripeErrorMessage({ type: 'StripeAuthenticationError' })!, /STRIPE_SECRET_KEY/)
  assert.match(stripeErrorMessage({ type: 'StripePermissionError' })!, /permiso/)
  assert.match(
    stripeErrorMessage({ type: 'StripeInvalidRequestError', code: 'resource_missing', param: 'subscription_data[default_tax_rates][0]' })!,
    /STRIPE_TAX_RATE_IVA/
  )
  assert.equal(stripeErrorMessage({ type: 'StripeConnectionError' }), null)
  assert.equal(stripeErrorMessage(new Error('x')), null)
  assert.equal(stripeErrorMessage(null), null)
})

test('cliente guardado que no existe en Stripe (p. ej. de modo de prueba)', () => {
  assert.equal(isMissingCustomer({ type: 'StripeInvalidRequestError', code: 'resource_missing', param: 'customer' }), true)
  assert.equal(isMissingCustomer({ type: 'StripeInvalidRequestError', code: 'resource_missing', param: 'subscription_data[default_tax_rates][0]' }), false)
  assert.equal(isMissingCustomer({ type: 'StripeAuthenticationError' }), false)
  assert.equal(isMissingCustomer(null), false)
})
