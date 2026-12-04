import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Bitácoras que esperan alguna firma: enviadas a aprobación y sin firmas completas.
 * Los borradores (submitted_at vacío) no cuentan. Si la base aún no tiene la
 * migración de borradores, se cuentan todas las no firmadas como antes.
 */
export async function countUnsignedReports(supabase: SupabaseClient, projectIds: string[]): Promise<number> {
  if (!projectIds.length) return 0
  const base = () => supabase.from('daily_reports').select('id', { count: 'exact', head: true }).in('project_id', projectIds).neq('status', 'firmada')
  const { count, error } = await base().not('submitted_at', 'is', null)
  if (!error) return count ?? 0
  return (await base()).count ?? 0
}
