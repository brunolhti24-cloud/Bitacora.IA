import { formatDateOnly, formatDateTime } from '@/lib/dates'
import { createClient } from '@/lib/supabase/server'
import Link from 'next/link'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { ExportBitacoraPdfButton } from '@/components/export-bitacora-pdf-button'
import { AcceptBitacoraButton } from '@/components/accept-bitacora-button'
import { SignBitacoraModal } from '@/components/sign-bitacora-modal'
import { EditAreaModal } from '@/components/edit-area-modal'
import { FileCheck2, FilePen, AlertCircle, Clock, Pencil } from 'lucide-react'
import { signatureStage, SIGNATURE_LABELS } from '@/lib/signatures'
import { cleanNotes } from '@/lib/text'
import { AREA_FALLBACK_BG, areaCover } from '@/lib/area-images'
import { PROJECT_STATUS_LABELS, projectStatus } from '@/lib/permissions'
import { ArchiveReportButton } from '@/components/archive-report-button'
import { SubmitReportButton } from '@/components/submit-report-button'

export default async function AreaDetailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string, areaId: string }>
  searchParams: Promise<{ ver?: string }>
}) {
  const resolvedParams = await params
  const showArchived = (await searchParams).ver === 'archivadas'
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  let userRole = 'operador'
  let companyName = ''
  let companyLogoUrl: string | null = null

  if (user) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('role, company_name, company_logo_url')
      .eq('id', user.id)
      .single()

    if (profile?.role) userRole = profile.role
    if (profile?.company_name) companyName = profile.company_name
    if (profile?.company_logo_url) companyLogoUrl = profile.company_logo_url
  }

  const isAdmin = userRole === 'admin' || userRole === 'director'
  const isResidente = userRole === 'residente'

  // Obtener detalles del área y proyecto
  const { data: area } = await supabase
    .from('project_areas')
    .select('*, projects(*, creatorProfile:profiles!projects_created_by_fkey(company_name, company_logo_url))')
    .eq('id', resolvedParams.areaId)
    .single()

  // Fallback si el usuario no tiene logo pero el creador del proyecto sí
  const projectCreator = (area?.projects as any)?.creatorProfile
  if (!companyLogoUrl && projectCreator?.company_logo_url) {
    companyLogoUrl = projectCreator.company_logo_url
  }
  if (!companyName && projectCreator?.company_name) {
    companyName = projectCreator.company_name
  }

  if (!area) {
    return <div>Área no encontrada</div>
  }

  // Obtener las bitácoras del área
  const { data: allReports } = await supabase
    .from('daily_reports')
    .select('*, creator:profiles!daily_reports_created_by_fkey(full_name), acceptor:profiles!daily_reports_accepted_by_fkey(full_name), signer:profiles!daily_reports_signed_by_fkey(full_name), report_photos(id, photo_url)')
    .eq('area_id', resolvedParams.areaId)
    .order('report_date', { ascending: false })

  // Las bitácoras archivadas salen del historial y se consultan aparte (o en Archivo)
  const archivedReports = (allReports || []).filter((r) => r.archived_at)
  const activeReports = (allReports || []).filter((r) => !r.archived_at)
  const reports = showArchived ? archivedReports : activeReports
  const projectState = projectStatus(area.projects?.status)
  const cover = areaCover(area)
  const areaUrl = `/dashboard/projects/${resolvedParams.id}/areas/${area.id}`

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between">
        <div className="space-y-1">
          <Link href={`/dashboard/projects/${resolvedParams.id}`} className="text-sm font-semibold text-blue-600 hover:underline">
            &larr; Volver a {area.projects?.name}
          </Link>
          <div className="flex items-center gap-3">
            <span className="h-11 w-16 shrink-0 overflow-hidden rounded-lg" style={{ backgroundColor: AREA_FALLBACK_BG }} aria-hidden>
              {cover && <img src={cover} alt="" className="h-full w-full object-cover" />}
            </span>
            <h1 className="text-3xl font-bold tracking-tight text-gray-900">
              {area.name}
            </h1>
            {isAdmin && <EditAreaModal areaId={area.id} currentName={area.name} currentImage={area.image_url || null} projectId={resolvedParams.id} />}
          </div>
          <p className="text-gray-500 text-sm">Historial de Bitácoras del Área</p>
        </div>
        {projectState === 'activa' && (
          <Link href={`${areaUrl}/bitacoras/new`}>
            <Button className="bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl">
              + Nueva Bitácora
            </Button>
          </Link>
        )}
      </div>

      {projectState !== 'activa' && (
        <p role="status" className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
          <strong>{PROJECT_STATUS_LABELS[projectState]}.</strong> Solo consulta: para registrar bitácoras, el director debe reactivarla desde Archivo.
        </p>
      )}

      {archivedReports.length > 0 && (
        <nav aria-label="Bitácoras vigentes o archivadas" className="inline-flex rounded-lg bg-slate-100 p-1 text-sm font-semibold">
          <Link href={areaUrl} aria-current={!showArchived ? 'page' : undefined} className={`rounded-md px-3 py-1.5 ${!showArchived ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>
            Vigentes ({activeReports.length})
          </Link>
          <Link href={`${areaUrl}?ver=archivadas`} aria-current={showArchived ? 'page' : undefined} className={`rounded-md px-3 py-1.5 ${showArchived ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>
            Archivadas ({archivedReports.length})
          </Link>
        </nav>
      )}

      <div>
        {reports?.length === 0 ? (
          <Card className="p-8 text-center bg-gray-50 rounded-2xl border-dashed">
            <CardDescription className="text-sm">{showArchived ? 'No hay bitácoras archivadas en esta área.' : 'No hay bitácoras registradas para esta área.'}</CardDescription>
          </Card>
        ) : (
          <div className="space-y-4">
            {reports?.map(report => {
              const status = report.status || 'pendiente'
              const stage = signatureStage(report)
              const creatorName = report.creator?.full_name || 'Personal de Obra'
              const directorName = (report.signer as any)?.full_name || (report.acceptor as any)?.full_name || 'Director de Obra'

              return (
                <Card key={report.id} className="hover:shadow-md transition-all border rounded-2xl overflow-hidden">
                  <CardHeader className="py-4 bg-slate-50/50 border-b">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        {report.folio && (
                          <p className="text-xs font-bold text-blue-600">
                            Folio {report.folio}
                            {(report.version || 1) > 1 && <span className="ml-2 font-medium text-slate-500">Versión {report.version}</span>}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-2">
                          <CardTitle className="text-lg font-bold text-slate-900">
                            Reporte del {formatDateOnly(report.report_date, {
                              day: 'numeric', month: 'long', year: 'numeric'
                            })}
                          </CardTitle>
                          
                          {/* Reporte anterior al inicio de obra registrado */}
                          {area.projects?.start_date && report.report_date < area.projects.start_date && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200" title={`La obra inicia el ${formatDateOnly(area.projects.start_date)}`}>
                              Antes del inicio de obra
                            </span>
                          )}

                          {/* Badges de Estado */}
                          {stage === 'borrador' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-300">
                              <FilePen className="w-3.5 h-3.5" aria-hidden /> {SIGNATURE_LABELS.borrador}
                            </span>
                          ) : stage === 'completa' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300">
                              <FileCheck2 className="w-3.5 h-3.5" aria-hidden /> {SIGNATURE_LABELS.completa}
                            </span>
                          ) : stage === 'director' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-800 border border-blue-300">
                              <Clock className="w-3.5 h-3.5" aria-hidden /> {SIGNATURE_LABELS.director}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300">
                              <Clock className="w-3.5 h-3.5" aria-hidden /> {SIGNATURE_LABELS.responsable}
                            </span>
                          )}
                        </div>
                        
                        <CardDescription className="text-xs text-slate-500 mt-1">
                          Registrado por: <strong className="text-slate-700">{creatorName}</strong>
                        </CardDescription>
                      </div>

                      {/* Botones de Acción: bajan de renglón en pantallas angostas en lugar de cortarse */}
                      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                        {stage === 'borrador' && projectState === 'activa' && (report.created_by === user?.id || isAdmin) && (
                          <>
                            <Link
                              href={`${areaUrl}/bitacoras/${report.id}/editar`}
                              className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden /> Editar
                            </Link>
                            <SubmitReportButton reportId={report.id} projectId={resolvedParams.id} />
                          </>
                        )}

                        {(isResidente || isAdmin) && stage === 'responsable' && (
                          <AcceptBitacoraButton
                            reportId={report.id}
                            projectId={resolvedParams.id}
                            areaId={resolvedParams.areaId}
                          />
                        )}

                        {isAdmin && stage === 'director' && (
                          <SignBitacoraModal
                            reportId={report.id}
                            projectId={resolvedParams.id}
                            areaId={resolvedParams.areaId}
                          />
                        )}

                        {isAdmin && <ArchiveReportButton reportId={report.id} projectId={resolvedParams.id} archived={!!report.archived_at} />}

                        <ExportBitacoraPdfButton
                          report={{
                            id: report.id,
                            report_date: report.report_date,
                            progress_notes: report.progress_notes,
                            created_by_name: creatorName,
                            area_name: area.name,
                            project_name: area.projects?.name,
                            signature_url: report.signature_url,
                            director_signature_url: report.director_signature_url,
                            director_name: directorName,
                            status: status,
                            company_name: companyName,
                            company_logo_url: companyLogoUrl
                          }}
                        />
                      </div>
                    </div>
                  </CardHeader>
                  
                  <CardContent className="py-4 space-y-3">
                    <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-100 text-sm text-slate-800 whitespace-pre-line">
                      <strong className="block text-xs uppercase tracking-wider text-slate-500 mb-1">Avances y Actividades:</strong>
                      {cleanNotes(report.progress_notes)}
                    </div>

                    {/* Evidencia fotográfica */}
                    {(report.report_photos || []).length > 0 && (
                      <div className="space-y-1.5">
                        <strong className="block text-xs uppercase tracking-wider text-slate-500">
                          Fotos del Área ({report.report_photos.length})
                        </strong>
                        <ul className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                          {report.report_photos.map((ph: { id: string; photo_url: string }, i: number) => (
                            <li key={ph.id}>
                              <a
                                href={ph.photo_url}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={`Ver foto ${i + 1} de la bitácora en tamaño completo`}
                                className="block aspect-square overflow-hidden rounded-lg border border-slate-200 bg-slate-100 hover:opacity-90 transition-opacity"
                              >
                                <img src={ph.photo_url} alt="" loading="lazy" className="h-full w-full object-cover" />
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Alerta de Solicitud Especial para Director */}
                    {report.special_request && (
                      <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 space-y-1">
                        <div className="flex items-center gap-1.5 font-bold text-xs uppercase tracking-wider text-amber-800">
                          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>Solicitud para el director:</span>
                        </div>
                        <p className="text-sm font-medium pl-5 text-amber-950">
                          {report.special_request}
                        </p>
                      </div>
                    )}

                    {/* Visualización de Firmas */}
                    {(report.signature_url || report.director_signature_url) && (
                      <div className="pt-3 border-t grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-500">
                        {report.signature_url && report.signature_url !== report.director_signature_url && (
                          <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                            <div>
                              <span className="font-bold text-slate-700 block text-xs">Firma Responsable:</span>
                              <span className="text-[11px] text-slate-500">{creatorName}</span>
                              <span className="block text-[11px] text-slate-500">{formatDateTime(report.created_at)}</span>
                            </div>
                            <img
                              src={report.signature_url}
                              alt="Firma Responsable"
                              className="h-10 border rounded bg-white p-1 max-w-[130px] object-contain shadow-2xs"
                            />
                          </div>
                        )}
                        {report.director_signature_url && (
                          <div className="flex items-center justify-between p-2.5 bg-emerald-50/70 rounded-xl border border-emerald-200">
                            <div>
                              <span className="font-bold text-emerald-800 block text-xs">Firma Director / Vo.Bo.:</span>
                              <span className="text-[11px] text-emerald-600 font-medium">{directorName}</span>
                              {report.signed_at && <span className="block text-[11px] text-emerald-600">{formatDateTime(report.signed_at)}</span>}
                            </div>
                            <img
                              src={report.director_signature_url}
                              alt="Firma Director"
                              className="h-10 border border-emerald-300 rounded bg-white p-1 max-w-[130px] object-contain shadow-2xs"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
