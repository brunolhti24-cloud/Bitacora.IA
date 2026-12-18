'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Check, Loader2 } from 'lucide-react'
import { PLANS, formatBytes, type BillingInterval, type PaidPlanKey, type PlanKey } from '@/lib/plans'
import { startCheckout, openBillingPortal } from '@/app/dashboard/plan/actions'

const ORDER: PlanKey[] = ['gratis', 'profesional', 'empresarial']
const mxn = (n: number) => `$${n.toLocaleString('es-MX')}`

function usePaymentRedirect() {
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const go = (fn: () => Promise<{ url: string } | { error: string }>) => {
    setError(null)
    startTransition(async () => {
      const res = await fn()
      if ('url' in res) window.location.href = res.url
      else setError(res.error)
    })
  }
  return { error, pending, go }
}

export function PlanCards({
  currentPlan,
  currentInterval,
  hasLiveSubscription,
  canBuy,
  autoStart,
}: {
  currentPlan: PlanKey
  currentInterval: BillingInterval | null
  hasLiveSubscription: boolean
  canBuy: boolean
  autoStart: PaidPlanKey | null
}) {
  const [interval, setBillingInterval] = useState<BillingInterval>(currentInterval || 'mensual')
  const [chosen, setChosen] = useState<PaidPlanKey | null>(null)
  const { error, pending, go } = usePaymentRedirect()

  const buy = (plan: PaidPlanKey) => {
    setChosen(plan)
    go(() => (hasLiveSubscription ? openBillingPortal() : startCheckout(plan, interval)))
  }

  // Desde el sitio web (?contratar=profesional): abre el pago una sola vez
  const router = useRouter()
  const started = useRef(false)
  useEffect(() => {
    if (autoStart && canBuy && !started.current) {
      started.current = true
      // Se quita ?contratar= de la dirección: con «Atrás» desde Stripe no vuelve a abrir el pago
      router.replace('/dashboard/plan')
      buy(autoStart)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, canBuy])

  return (
    <div>
      <div role="radiogroup" aria-label="Forma de pago" className="mb-4 inline-flex rounded-full bg-slate-100 p-1 text-sm font-bold">
        {(['mensual', 'anual'] as const).map((i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={interval === i}
            onClick={() => setBillingInterval(i)}
            className={`rounded-full px-4 py-1.5 transition-colors ${interval === i ? 'bg-[#031033] text-white' : 'text-slate-600 hover:text-[#031033]'}`}
          >
            {i === 'mensual' ? 'Mensual' : 'Anual'}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        {ORDER.map((key) => {
          const p = PLANS[key]
          const isCurrent = key === currentPlan
          const price = interval === 'mensual' ? p.mensual : p.anual
          const featured = key === 'profesional'
          return (
            <div
              key={key}
              className={`flex flex-col rounded-2xl border bg-white p-5 shadow-sm ${featured ? 'border-2 border-[#144CC9]' : 'border-slate-200'}`}
            >
              <p className="text-lg font-black text-[#031033]">{p.nombre}</p>
              <p className="mt-2">
                <span className="text-3xl font-black text-[#031033]">{mxn(price)}</span>
                {key !== 'gratis' && (
                  <span className="ml-1 text-sm text-slate-500">MXN {interval === 'mensual' ? 'al mes' : 'al año'}, IVA incluido</span>
                )}
              </p>
              <ul className="mt-4 flex-1 space-y-2 text-sm text-slate-700">
                {[
                  `${p.limites.obras} ${p.limites.obras === 1 ? 'obra activa' : 'obras activas'}`,
                  `${p.limites.usuarios} usuarios en total`,
                  `${formatBytes(p.limites.almacenamiento)} de almacenamiento`,
                  `${p.limites.ia} acciones de IA al mes`,
                ].map((t) => (
                  <li key={t} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#144CC9]" aria-hidden />
                    {t}
                  </li>
                ))}
              </ul>
              <div className="mt-5">
                {isCurrent ? (
                  <p className="rounded-full bg-slate-100 py-2.5 text-center text-sm font-bold text-slate-600">Plan actual</p>
                ) : key === 'gratis' ? (
                  hasLiveSubscription ? (
                    <Button type="button" variant="outline" className="h-11 w-full rounded-full" disabled={pending} onClick={() => go(openBillingPortal)}>
                      Cambiar a Gratis
                    </Button>
                  ) : null
                ) : (
                  <Button
                    type="button"
                    className={`h-11 w-full rounded-full font-bold ${featured ? 'bg-[#144CC9] hover:bg-[#0f3da3]' : 'bg-[#031033] hover:bg-[#031033]/90'} text-white`}
                    disabled={pending || !canBuy}
                    onClick={() => buy(key)}
                  >
                    {pending && chosen === key ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
                    {hasLiveSubscription ? `Cambiar a ${p.nombre}` : `Contratar ${p.nombre}`}
                  </Button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function ManageBillingButton() {
  const { error, pending, go } = usePaymentRedirect()
  return (
    <div className="text-right">
      <Button type="button" variant="outline" className="h-10 rounded-full" disabled={pending} onClick={() => go(openBillingPortal)}>
        {pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
        Administrar pago
      </Button>
      {error && <p role="alert" className="mt-2 max-w-xs text-xs text-red-700">{error}</p>}
    </div>
  )
}

/** Al volver de Stripe el aviso puede tardar unos segundos: se recarga hasta 30 s. */
export function ConfirmingPayment() {
  const router = useRouter()
  const [waiting, setWaiting] = useState(true)
  useEffect(() => {
    const started = Date.now()
    const timer = window.setInterval(() => {
      if (Date.now() - started > 30000) {
        window.clearInterval(timer)
        setWaiting(false)
        return
      }
      router.refresh()
    }, 3000)
    return () => window.clearInterval(timer)
  }, [router])
  return (
    <div role="status" className="flex items-center gap-3 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
      {waiting && <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />}
      {waiting
        ? 'Estamos confirmando tu pago…'
        : 'Tu pago se está procesando. Si en unos minutos no ves tu plan activo, recarga la página o escríbenos.'}
    </div>
  )
}
