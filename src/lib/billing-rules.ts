// Reglas puras de los límites (las prueba `npm test`).
import { PLANS, type LimitKind, type PlanKey } from './plans.ts'

export type Usage = { obras: number; usuarios: number; bytes: number; ia: number }

const USAGE_FIELD: Record<LimitKind, keyof Usage> = {
  obras: 'obras',
  usuarios: 'usuarios',
  almacenamiento: 'bytes',
  ia: 'ia',
}

/** ¿Cabe uno más (o `extraBytes` más, en almacenamiento) dentro del plan? */
export function canCreate(kind: LimitKind, usage: Usage, plan: PlanKey, extraBytes = 0): boolean {
  const tope = PLANS[plan].limites[kind]
  const actual = usage[USAGE_FIELD[kind]]
  if (kind === 'almacenamiento') return actual + Math.max(0, extraBytes) <= tope
  return actual < tope
}
