import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getCompanyBilling } from '@/lib/billing'
import { formatDateTime } from '@/lib/dates'
import { PLANS, formatBytes, isPaidPlan, type LimitKind } from '@/lib/plans'
import { PlanCards, ManageBillingButton, ConfirmingPayment } from '@/components/plan-cards'
import { AlertTriangle, CreditCard } from 'lucide-react'

const USO: { kind: LimitKind; label: string }[] = [
  { kind: 'obras', label: 'Obras activas' },
  { kind: 'usuarios', label: 'Usuarios' },
  { kind: 'almacenamiento', label: 'Almacenamiento' },
  { kind: 'ia', label: 'Acciones de IA este mes' },
]

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ pago?: string; contratar?: string }> }) {
  const { pago, contratar } = await searchParams
  const supabase = await createClient()
  const billing = await getCompanyBilling(supabase)
  if (!billing) redirect('/login')
  if (!billing.isDirector) redirect('/dashboard')

  const { plan, usage, subscription: sub } = billing
  const limites = PLANS[plan].limites
  const used: Record<LimitKind, number> = { obras: usage.obras, usuarios: usage.usuarios, almacenamiento: usage.bytes, ia: usage.ia }
  const show = (kind: LimitKind, n: number) => (kind === 'almacenamiento' ? formatBytes(n) : n.toLocaleString('es-MX'))
  const liveSub = !!sub?.stripeSubscriptionId && ['active', 'trialing', 'past_due'].includes(sub.status || '')
  const periodEnd = sub?.currentPeriodEnd ? formatDateTime(sub.currentPeriodEnd, { day: 'numeric', month: 'long', year: 'numeric' }) : ''

  let estado = plan === 'gratis' ? 'Sin costo' : 'Activo'
  if (sub?.status === 'past_due') estado = 'Pago pendiente'
  else if (liveSub && sub?.cancelAtPeriodEnd && periodEnd) estado = `Se cancela el ${periodEnd}`
  else if (liveSub && periodEnd) estado = `Activo · se renueva el ${periodEnd}`

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-1 py-2 sm:px-4">
      <div>
        <h1 className="text-2xl font-black tracking-tight text-[#031033] sm:text-3xl">Plan y pagos</h1>
        <p className="mt-1 text-sm text-slate-500">Tu plan cubre a todo tu equipo. Los precios son en pesos mexicanos, con IVA incluido.</p>
      </div>

      {!billing.migrated && (
        <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Falta aplicar la migración <b>20261216_planes_y_pagos.sql</b> en la base. Mientras tanto no hay límites y no se puede contratar.
        </div>
      )}

      {pago === 'listo' && plan === 'gratis' && <ConfirmingPayment />}
      {pago === 'listo' && plan !== 'gratis' && (
        <div role="status" className="rounded-2xl border border-green-200 bg-green-50 p-4 text-sm font-semibold text-green-900">
          ¡Listo! Tu plan {PLANS[plan].nombre} está activo.
        </div>
      )}

      {sub?.status === 'past_due' && (
        <div role="alert" className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <div>
            <p className="font-bold">No pudimos cobrar tu plan.</p>
            <p className="mt-0.5">Actualiza tu tarjeta para no perder tu plan. Mientras tanto sigues con todo funcionando.</p>
          </div>
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-slate-500">Tu plan</p>
            <p className="mt-1 text-2xl font-black text-[#031033]">{PLANS[plan].nombre}</p>
            <p className={`mt-0.5 text-sm font-semibold ${sub?.status === 'past_due' ? 'text-red-700' : 'text-[#144CC9]'}`}>{estado}</p>
          </div>
          {sub?.stripeCustomerId && <ManageBillingButton />}
        </div>
        <dl className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {USO.map(({ kind, label }) => {
            const pct = Math.min(100, Math.round((used[kind] / limites[kind]) * 100))
            const full = used[kind] >= limites[kind]
            return (
              <div key={kind} className="rounded-xl bg-slate-50 p-3">
                <dt className="text-xs font-semibold text-slate-500">{label}</dt>
                <dd className="mt-1 text-sm font-bold text-[#031033]">
                  {show(kind, used[kind])} <span className="font-medium text-slate-500">de {show(kind, limites[kind])}</span>
                </dd>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200" aria-hidden>
                  <div className={`h-full rounded-full ${full ? 'bg-red-500' : 'bg-[#144CC9]'}`} style={{ width: `${pct}%` }} />
                </div>
              </div>
            )
          })}
        </dl>
      </section>

      <section>
        <h2 className="mb-3 flex items-center gap-2 text-lg font-black text-[#031033]">
          <CreditCard className="h-5 w-5 text-[#144CC9]" aria-hidden /> Planes
        </h2>
        <PlanCards
          currentPlan={plan}
          currentInterval={sub?.billingInterval || null}
          hasLiveSubscription={liveSub}
          // Mientras se confirma un pago recién hecho no se ofrece pagar otra vez
          canBuy={billing.migrated && !(pago === 'listo' && plan === 'gratis')}
          autoStart={isPaidPlan(contratar) && !liveSub ? contratar : null}
        />
        <p className="mt-3 text-xs text-slate-500">
          El pago se hace con tarjeta en Stripe. Puedes cambiar de plan o cancelar cuando quieras; si cancelas, conservas tu plan hasta que termine el periodo pagado.
        </p>
      </section>
    </div>
  )
}
