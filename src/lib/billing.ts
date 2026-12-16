import type { SupabaseClient } from '@supabase/supabase-js'
import { isDirectorRole } from '@/lib/roles'
import { effectivePlan, limitMessage, type BillingInterval, type LimitKind, type PlanKey } from '@/lib/plans'
import { canCreate, type Usage } from '@/lib/billing-rules'

// Plan, uso y límites de la constructora del usuario, leídos en el servidor.
// Si la migración 20261216_planes_y_pagos aún no está aplicada (o la base falla),
// la app sigue funcionando sin límites: `migrated` queda en false.

export type SubscriptionRow = {
  stripeCustomerId: string | null
  stripeSubscriptionId: string | null
  plan: string | null
  billingInterval: BillingInterval | null
  status: string | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
}

export type CompanyBilling = {
  userId: string
  companyId: string
  isDirector: boolean
  plan: PlanKey
  usage: Usage
  subscription: SubscriptionRow | null
  migrated: boolean
}

const EMPTY_USAGE: Usage = { obras: 0, usuarios: 0, bytes: 0, ia: 0 }

export type LimitResult = { ok: true } | { ok: false; error: string }

export async function getCompanyBilling(supabase: SupabaseClient): Promise<CompanyBilling | null> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data: profile } = await supabase.from('profiles').select('role, invited_by').eq('id', user.id).maybeSingle()
  const companyId: string = profile?.invited_by || user.id
  const base = { userId: user.id, companyId, isDirector: isDirectorRole(profile?.role) }

  const [usageRes, subRes] = await Promise.all([
    supabase.rpc('company_usage', { p_company: companyId }),
    supabase
      .from('company_subscriptions')
      .select('stripe_customer_id, stripe_subscription_id, plan, billing_interval, status, current_period_end, cancel_at_period_end')
      .eq('company_id', companyId)
      .maybeSingle(),
  ])

  if (usageRes.error || subRes.error) {
    console.error('Plan y uso no disponibles (¿falta la migración 20261216_planes_y_pagos?):', usageRes.error?.message || subRes.error?.message)
    return { ...base, plan: 'gratis', usage: EMPTY_USAGE, subscription: null, migrated: false }
  }

  const row = Array.isArray(usageRes.data) ? usageRes.data[0] : usageRes.data
  const usage: Usage = {
    obras: Number(row?.obras) || 0,
    usuarios: Number(row?.usuarios) || 0,
    bytes: Number(row?.bytes) || 0,
    ia: Number(row?.ia) || 0,
  }
  const s = subRes.data
  const subscription: SubscriptionRow | null = s
    ? {
        stripeCustomerId: s.stripe_customer_id,
        stripeSubscriptionId: s.stripe_subscription_id,
        plan: s.plan,
        billingInterval: s.billing_interval,
        status: s.status,
        currentPeriodEnd: s.current_period_end,
        cancelAtPeriodEnd: !!s.cancel_at_period_end,
      }
    : null

  return { ...base, plan: effectivePlan(s ? { plan: s.plan, status: s.status } : null), usage, subscription, migrated: true }
}

/** ¿La constructora puede crear uno más de `kind`? Sin migración, siempre sí. */
export async function checkLimit(supabase: SupabaseClient, kind: LimitKind, extraBytes = 0): Promise<LimitResult> {
  const billing = await getCompanyBilling(supabase)
  if (!billing) return { ok: false, error: 'No autorizado' }
  if (!billing.migrated) return { ok: true }
  if (canCreate(kind, billing.usage, billing.plan, extraBytes)) return { ok: true }
  return { ok: false, error: limitMessage(kind, billing.plan, billing.isDirector) }
}

/** Gasta una acción de IA del mes. Sin migración, siempre se permite. */
export async function spendAiAction(supabase: SupabaseClient): Promise<LimitResult> {
  const { data, error } = await supabase.rpc('use_ai_action')
  if (error) {
    console.error('No se pudo contar la acción de IA (¿falta la migración?):', error.message)
    return { ok: true }
  }
  if (data === true) return { ok: true }
  const billing = await getCompanyBilling(supabase)
  return { ok: false, error: limitMessage('ia', billing?.plan || 'gratis', !!billing?.isDirector) }
}

/** Respuesta HTTP para las rutas de IA cuando se acabó el tope del mes. */
export function aiLimitResponse(error: string): Response {
  return new Response(JSON.stringify({ error, limit: true }), {
    status: 402,
    headers: { 'Content-Type': 'application/json' },
  })
}
