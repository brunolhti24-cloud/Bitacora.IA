// Estado de firmas de una bitácora. Nombra exactamente la firma que falta.
// - Borrador: quien la elabora aún puede editarla; no se ha enviado a aprobación.
// - Responsable: quien elabora firma al registrar (o el residente la acepta).
// - Director: da el visto bueno con su firma.

export type SignatureStage = 'borrador' | 'responsable' | 'director' | 'completa'

export type SignatureFields = {
  status?: string | null
  signature_url?: string | null
  /** NULL = borrador. Ausente (base sin la migración de borradores) = enviada. */
  submitted_at?: string | null
}

export const SIGNATURE_LABELS: Record<SignatureStage, string> = {
  borrador: 'Borrador: falta enviar a aprobación',
  responsable: 'Pendiente de firma del responsable',
  director: 'Pendiente de visto bueno del director',
  completa: 'Firmas completas',
}

export function signatureStage(report: SignatureFields): SignatureStage {
  if (report.status === 'firmada') return 'completa'
  if (report.submitted_at === null) return 'borrador'
  if (report.signature_url || report.status === 'aceptada') return 'director'
  return 'responsable'
}

export function signatureLabel(report: SignatureFields): string {
  return SIGNATURE_LABELS[signatureStage(report)]
}

/** ¿La bitácora sigue en borrador? */
export const isDraft = (report: SignatureFields) => signatureStage(report) === 'borrador'
