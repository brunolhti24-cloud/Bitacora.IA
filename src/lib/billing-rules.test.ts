import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canCreate } from './billing-rules.ts'

const GB = 1024 ** 3
const vacio = { obras: 0, usuarios: 1, bytes: 0, ia: 0 }

test('obras: Gratis permite 1', () => {
  assert.equal(canCreate('obras', { ...vacio, obras: 0 }, 'gratis'), true)
  assert.equal(canCreate('obras', { ...vacio, obras: 1 }, 'gratis'), false)
})

test('cuenta existente pasada de su límite no puede crear más', () => {
  assert.equal(canCreate('obras', { ...vacio, obras: 3 }, 'gratis'), false)
})

test('almacenamiento cuenta lo que se va a subir', () => {
  assert.equal(canCreate('almacenamiento', { ...vacio, bytes: GB - 10 }, 'gratis', 100), false)
  assert.equal(canCreate('almacenamiento', { ...vacio, bytes: GB - 100 }, 'gratis', 100), true)
})

test('ia y usuarios según el plan', () => {
  assert.equal(canCreate('ia', { ...vacio, ia: 199 }, 'profesional'), true)
  assert.equal(canCreate('ia', { ...vacio, ia: 200 }, 'profesional'), false)
  assert.equal(canCreate('usuarios', { ...vacio, usuarios: 2 }, 'gratis'), false)
  assert.equal(canCreate('usuarios', { ...vacio, usuarios: 24 }, 'empresarial'), true)
})
