import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { isDraft } from '@/lib/signatures'
import { isDirectorRole } from '@/lib/roles'
import { EditBitacoraForm } from '@/components/edit-bitacora-form'

// Editar una bitácora mientras sigue en borrador (antes de enviarla a aprobación)
export default async function EditarBitacoraPage({ params }: { params: Promise<{ id: string; areaId: string; reportId: string }> }) {
  const { id: projectId, areaId, reportId } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  const [{ data: report }, { data: profile }] = await Promise.all([
    supabase.from('daily_reports').select('*, report_photos(id, photo_url), project_areas(name), projects(name)').eq('id', reportId).maybeSingle(),
    supabase.from('profiles').select('role').eq('id', user?.id || '').maybeSingle(),
  ])
  if (!report || report.project_id !== projectId) notFound()

  const back = `/dashboard/projects/${projectId}/areas/${areaId}`
  const canEdit = isDraft(report) && (report.created_by === user?.id || isDirectorRole(profile?.role))

  if (!canEdit) {
    return (
      <div className="mx-auto max-w-lg space-y-4 py-8 text-center">
        <p className="text-sm text-slate-600">
          {isDraft(report) ? 'Solo quien elaboró la bitácora puede editarla.' : 'Esta bitácora ya se envió a aprobación y no se puede editar.'}
        </p>
        <Link href={back} className="text-sm font-semibold text-blue-600 hover:underline">&larr; Volver al área</Link>
      </div>
    )
  }

  return (
    <EditBitacoraForm
      projectId={projectId}
      backHref={back}
      areaName={(report.project_areas as { name?: string } | null)?.name || ''}
      projectName={(report.projects as { name?: string } | null)?.name || ''}
      report={{
        id: report.id,
        report_date: report.report_date,
        progress_notes: report.progress_notes || '',
        special_request: report.special_request || '',
        photos: ((report.report_photos as { id: string; photo_url: string }[] | null) || []),
      }}
    />
  )
}
