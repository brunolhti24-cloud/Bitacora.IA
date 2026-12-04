'use client'

import { useState, useTransition } from 'react'
import { Send } from 'lucide-react'
import { submitDailyReport } from '@/app/dashboard/projects/[id]/actions'

/** Envía un borrador de bitácora a aprobación. Después ya no se puede editar. */
export function SubmitReportButton({ reportId, projectId }: { reportId: string; projectId: string }) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const submit = () => {
    if (!confirm('¿Enviar esta bitácora a aprobación? Después ya no podrás editarla.')) return
    setError(null)
    startTransition(async () => {
      const res = await submitDailyReport(reportId, projectId)
      if (res?.error) setError(res.error)
    })
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={submit}
        disabled={pending}
        className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#144CC9] px-3 text-xs font-bold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:opacity-50"
      >
        <Send className="h-3.5 w-3.5" aria-hidden />
        {pending ? 'Enviando…' : 'Enviar a aprobación'}
      </button>
      {error && <span role="alert" className="max-w-56 text-right text-[11px] text-red-600">{error}</span>}
    </span>
  )
}
