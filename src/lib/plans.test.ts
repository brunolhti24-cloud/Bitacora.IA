import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PLANS, lookupKey, parseLookupKey, effectivePlan, limitMessage, formatBytes } from './plans.ts'

const GB = 1024 ** 3

test('topes de cada plan', () => {
  assert.deepEqual(PLANS.gratis.limites, { obras: 1, usuarios: 2, almacenamiento: GB, ia: 10 })
  assert.deepEqual(PLANS.profesional.limites, { obras: 3, usuarios: 10, almacenamiento: 10 * GB, ia: 200 })
  assert.deepEqual(PLANS.empresarial.limites, { obras: 10, usuarios: 25, almacenamiento: 30 * GB, ia: 600 })
})

test('precios en MXN sin IVA', () => {
  assert.equal(PLANS.profesional.mensual, 699)
  assert.equal(PLANS.profesional.anual, 6990)
  assert.equal(PLANS.empresarial.mensual, 1499)
  assert.equal(PLANS.empresarial.anual, 14990)
})

test('lookup keys de ida y vuelta', () => {
  assert.equal(lookupKey('profesional', 'mensual'), 'profesional_mensual')
  assert.deepEqual(parseLookupKey(lookupKey('empresarial', 'anual')), { plan: 'empresarial', interval: 'anual' })
  assert.equal(parseLookupKey('otra'), null)
  assert.equal(parseLookupKey('gratis_mensual'), null)
  assert.equal(parseLookupKey(null), null)
})

test('plan efectivo según el estado de Stripe', () => {
  assert.equal(effectivePlan({ plan: 'profesional', status: 'past_due' }), 'profesional')
  assert.equal(effectivePlan({ plan: 'empresarial', status: 'active' }), 'empresarial')
  assert.equal(effectivePlan({ plan: 'profesional', status: 'canceled' }), 'gratis')
  assert.equal(effectivePlan({ plan: 'raro', status: 'active' }), 'gratis')
  assert.equal(effectivePlan(null), 'gratis')
})

test('mensajes de límite', () => {
  assert.equal(limitMessage('obras', 'gratis', true), 'Tu plan Gratis permite 1 obra activa. Mejora tu plan para agregar más.')
  assert.equal(limitMessage('obras', 'profesional', true), 'Tu plan Profesional permite 3 obras activas. Mejora tu plan para agregar más.')
  assert.equal(limitMessage('obras', 'gratis', false), 'Llegaron al límite del plan. Pídele a tu director que lo mejore.')
  assert.match(limitMessage('ia', 'gratis', true), /10 acciones de IA al mes/)
})

test('formato de tamaño', () => {
  assert.equal(formatBytes(GB), '1 GB')
  assert.equal(formatBytes(350 * 1024 ** 2), '350 MB')
  assert.equal(formatBytes(1.5 * GB), '1.5 GB')
})
