-- Bitácoras en borrador: quien la elabora puede revisarla y editarla antes de
-- enviarla a aprobación. Mientras no se envía, no cuenta como pendiente del director.
-- Idempotente: se puede ejecutar más de una vez. Requiere 20261109_seguridad_por_constructora.sql.

-- NULL = borrador (aún no enviada). Las bitácoras que ya existían cuentan como enviadas.
ALTER TABLE daily_reports ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;
UPDATE daily_reports SET submitted_at = COALESCE(created_at, NOW()) WHERE submitted_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'daily_reports' AND policyname = 'Bitácoras: editar borrador');

-- Quien elaboró la bitácora puede editarla o enviarla mientras sea borrador
DROP POLICY IF EXISTS "Bitácoras: editar borrador" ON daily_reports;
CREATE POLICY "Bitácoras: editar borrador" ON daily_reports FOR UPDATE
  USING (created_by = auth.uid() AND submitted_at IS NULL AND public.can_access_project(project_id))
  WITH CHECK (created_by = auth.uid() AND public.can_access_project(project_id));

-- Fotos: quitar las de un borrador propio (o el director)
DROP POLICY IF EXISTS "Fotos: quitar de un borrador" ON report_photos;
CREATE POLICY "Fotos: quitar de un borrador" ON report_photos FOR DELETE USING (
  EXISTS (
    SELECT 1 FROM daily_reports dr
    WHERE dr.id = report_photos.daily_report_id
      AND dr.submitted_at IS NULL
      AND public.can_access_project(dr.project_id)
      AND (dr.created_by = auth.uid() OR public.is_director())
  )
);
