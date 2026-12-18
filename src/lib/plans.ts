// Planes de bitacor.ai: precios (MXN, con IVA incluido) y topes por constructora.
// En Stripe cada precio se guarda antes de IVA (precioSinIva) y el checkout suma el 16 %.
// Los mismos números están en la base (función plan_limits, migración
// 20261216_planes_y_pagos) y en el sitio web (BitacoraWeb, src/data/planes.ts).
// Sin imports con «@/»: lo prueba `npm test` con node directamente.

export type PlanKey = 'gratis' | 'profesional' | 'empresarial'
export type PaidPlanKey = Exclude<PlanKey, 'gratis'>
export type BillingInterval = 'mensual' | 'anual'
export type LimitKind = 'obras' | 'usuarios' | 'almacenamiento' | 'ia'

const GB = 1024 ** 3

export const PLANS: Record<PlanKey, { nombre: string; mensual: number; anual: number; limites: Record<LimitKind, number> }> = {
  gratis: { nombre: 'Gratis', mensual: 0, anual: 0, limites: { obras: 1, usuarios: 2, almacenamiento: GB, ia: 10 } },
  profesional: { nombre: 'Profesional', mensual: 590, anual: 5900, limites: { obras: 3, usuarios: 10, almacenamiento: 10 * GB, ia: 200 } },
  empresarial: { nombre: 'Empresarial', mensual: 1290, anual: 12900, limites: { obras: 10, usuarios: 25, almacenamiento: 30 * GB, ia: 600 } },
}

/** Precio antes de IVA (16 %), a centavos: el que se captura en Stripe para que el total sea `total`. */
export function precioSinIva(total: number): number {
  return Math.round((total / 1.16) * 100) / 100
}

export const PAID_PLANS: PaidPlanKey[] = ['profesional', 'empresarial']

export function isPaidPlan(value: unknown): value is PaidPlanKey {
  return value === 'profesional' || value === 'empresarial'
}

/** Clave del precio en Stripe, p. ej. «profesional_mensual». */
export function lookupKey(plan: PaidPlanKey, interval: BillingInterval): string {
  return `${plan}_${interval}`
}

export function parseLookupKey(key: string | null | undefined): { plan: PaidPlanKey; interval: BillingInterval } | null {
  const [plan, interval, extra] = (key || '').split('_')
  if (extra !== undefined || !isPaidPlan(plan)) return null
  if (interval !== 'mensual' && interval !== 'anual') return null
  return { plan, interval }
}

// Con pago atrasado (past_due) Stripe sigue reintentando: se conserva el plan.
const PLAN_STATUSES = ['active', 'trialing', 'past_due']

/** Plan que rige hoy según la suscripción guardada; sin suscripción vigente, Gratis. */
export function effectivePlan(row: { plan: string | null; status: string | null } | null): PlanKey {
  if (!row || !PLAN_STATUSES.includes(row.status || '') || !isPaidPlan(row.plan)) return 'gratis'
  return row.plan
}

export function formatBytes(bytes: number): string {
  if (bytes >= GB) return `${Number((bytes / GB).toFixed(1))} GB`
  return `${Math.max(0, Math.round(bytes / 1024 ** 2))} MB`
}

/** Mensaje al llegar a un tope. Al equipo se le pide hablar con su director. */
export function limitMessage(kind: LimitKind, plan: PlanKey, isDirector: boolean): string {
  if (!isDirector) return 'Llegaron al límite del plan. Pídele a tu director que lo mejore.'
  const { nombre, limites } = PLANS[plan]
  const n = limites[kind]
  switch (kind) {
    case 'obras':
      return `Tu plan ${nombre} permite ${n} ${n === 1 ? 'obra activa' : 'obras activas'}. Mejora tu plan para agregar más.`
    case 'usuarios':
      return `Tu plan ${nombre} permite ${n} usuarios en total. Mejora tu plan para agregar más.`
    case 'almacenamiento':
      return `Tu plan ${nombre} incluye ${formatBytes(n)} de almacenamiento y ya no queda espacio. Mejora tu plan para agregar más.`
    case 'ia':
      return `Tu plan ${nombre} incluye ${n} acciones de IA al mes. Mejora tu plan para seguir usándola este mes.`
  }
}
