'use client'

import { useActionState, useState } from 'react'
import Link from 'next/link'
import { X } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { updateDailyReport } from '@/app/dashboard/projects/[id]/actions'
import { ReportDateField } from '@/components/report-date-field'
import { ReportPhotosInput } from '@/components/report-photos-input'
import { AiBitacoraEnhancer } from '@/components/ai-bitacora-enhancer'

const initialState: { error?: string | null; success?: boolean } = { error: null, success: false }

const textareaClass =
  'flex w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2'

/** Formulario para corregir un borrador de bitácora antes de enviarlo a aprobación. */
export function EditBitacoraForm({
  projectId,
  backHref,
  areaName,
  projectName,
  report,
}: {
  projectId: string
  backHref: string
  areaName: string
  projectName: string
  report: { id: string; report_date: string; progress_notes: string; special_request: string; photos: { id: string; photo_url: string }[] }
}) {
  const [notes, setNotes] = useState(report.progress_notes)
  const [removed, setRemoved] = useState<string[]>([])
  const [uploadingPhotos, setUploadingPhotos] = useState(false)
  const [state, action, isPending] = useActionState(updateDailyReport.bind(null, projectId), initialState)

  const kept = report.photos.filter((p) => !removed.includes(p.id))

  return (
    <div className="mx-auto max-w-lg space-y-6 pb-20 md:pb-0">
      <Link href={backHref} className="text-sm text-blue-600 hover:underline">&larr; Volver al área</Link>

      <Card className="border-0 shadow-none md:border md:shadow-sm">
        <CardHeader className="px-0 md:px-6">
          <CardTitle className="text-2xl">Editar borrador</CardTitle>
          <CardDescription>
            Corrige lo que haga falta. Cuando esté lista, en el área presiona “Enviar a aprobación”.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0 md:px-6">
          <form action={action} className="space-y-6">
            <input type="hidden" name="report_id" value={report.id} />
            {removed.map((id) => (
              <input key={id} type="hidden" name="remove_photo" value={id} />
            ))}

            <ReportDateField projectId={projectId} defaultValue={report.report_date} />

            <div className="space-y-2">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <Label htmlFor="progress_notes">Avances y Actividades *</Label>
                <AiBitacoraEnhancer getDraftNotes={() => notes} setNotes={setNotes} areaName={areaName} projectName={projectName} />
              </div>
              <textarea id="progress_notes" name="progress_notes" required rows={6} value={notes} onChange={(e) => setNotes(e.target.value)} className={textareaClass} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="special_request">Solicitud para el director (opcional)</Label>
              <textarea id="special_request" name="special_request" rows={2} defaultValue={report.special_request} className={textareaClass} />
            </div>

            {kept.length > 0 && (
              <div className="space-y-2">
                <span className="text-sm font-medium">Fotos actuales ({kept.length})</span>
                <ul className="grid grid-cols-3 gap-2">
                  {kept.map((ph, i) => (
                    <li key={ph.id} className="relative aspect-square overflow-hidden rounded-lg border bg-slate-100">
                      <img src={ph.photo_url} alt={`Foto ${i + 1}`} className="h-full w-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setRemoved((r) => [...r, ph.id])}
                        aria-label={`Quitar foto ${i + 1}`}
                        className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
                      >
                        <X className="h-4 w-4" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <ReportPhotosInput projectId={projectId} onUploadingChange={setUploadingPhotos} />

            {state?.error && <p role="alert" className="text-sm font-medium text-red-600">{state.error}</p>}

            <Button type="submit" className="h-12 w-full text-lg font-semibold" disabled={isPending || uploadingPhotos}>
              {isPending ? 'Guardando…' : uploadingPhotos ? 'Subiendo fotos…' : 'Guardar cambios'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
