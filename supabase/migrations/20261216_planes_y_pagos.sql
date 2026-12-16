-- Planes y pagos (Stripe).
-- 1. company_subscriptions: la suscripción de cada constructora. Solo la escribe el
--    servidor (webhook de Stripe con la llave de servicio); el equipo solo la lee.
-- 2. ai_usage: acciones de IA por constructora y mes.
-- 3. Funciones para saber el plan, el uso y los topes, y para gastar una acción de IA.
-- 4. complete_signup revisa el tope de usuarios del plan al unirse a un equipo.
-- Idempotente: se puede ejecutar más de una vez. Requiere 20261109_seguridad_por_constructora.

-- ============================================================
-- 1. Tablas
-- ============================================================
CREATE TABLE IF NOT EXISTS company_subscriptions (
  company_id UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  stripe_customer_id TEXT UNIQUE,
  stripe_subscription_id TEXT UNIQUE,
  plan TEXT NOT NULL DEFAULT 'gratis',
  billing_interval TEXT,
  status TEXT,
  current_period_end TIMESTAMPTZ,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_usage (
  company_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  month DATE NOT NULL,
  count INT NOT NULL DEFAULT 0,
  PRIMARY KEY (company_id, month)
);

ALTER TABLE company_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_usage ENABLE ROW LEVEL SECURITY;

-- Solo lectura para la propia constructora; sin políticas de escritura (nadie escribe
-- desde el navegador: el webhook usa la llave de servicio, que salta RLS).
DROP POLICY IF EXISTS "Suscripcion: ver la de mi constructora" ON company_subscriptions;
CREATE POLICY "Suscripcion: ver la de mi constructora" ON company_subscriptions
FOR SELECT USING (company_id = public.my_company());

DROP POLICY IF EXISTS "Uso de IA: ver el de mi constructora" ON ai_usage;
CREATE POLICY "Uso de IA: ver el de mi constructora" ON ai_usage
FOR SELECT USING (company_id = public.my_company());

-- ============================================================
-- 2. Topes por plan (los mismos números que src/lib/plans.ts y el sitio web)
-- ============================================================
CREATE OR REPLACE FUNCTION public.plan_limits(p_plan TEXT)
RETURNS TABLE (obras INT, usuarios INT, bytes BIGINT, ia INT)
LANGUAGE sql IMMUTABLE AS $$
  SELECT t.obras, t.usuarios, t.bytes, t.ia FROM (VALUES
    ('gratis',       1,  2,  1::bigint * 1024 * 1024 * 1024,  10),
    ('profesional',  3, 10, 10::bigint * 1024 * 1024 * 1024, 200),
    ('empresarial', 10, 25, 30::bigint * 1024 * 1024 * 1024, 600)
  ) AS t(plan, obras, usuarios, bytes, ia)
  WHERE t.plan = CASE WHEN p_plan IN ('profesional', 'empresarial') THEN p_plan ELSE 'gratis' END;
$$;

-- Plan vigente: con pago atrasado (past_due) Stripe sigue reintentando y se conserva.
CREATE OR REPLACE FUNCTION public.company_plan(p_company UUID)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((
    SELECT plan FROM company_subscriptions
    WHERE company_id = p_company
      AND status IN ('active', 'trialing', 'past_due')
      AND plan IN ('profesional', 'empresarial')
  ), 'gratis');
$$;

-- Mes de IA: mes calendario en la zona de las obras.
CREATE OR REPLACE FUNCTION public.current_ai_month()
RETURNS DATE
LANGUAGE sql STABLE AS $$
  SELECT date_trunc('month', NOW() AT TIME ZONE 'America/Mexico_City')::date;
$$;

-- ============================================================
-- 3. Uso de la constructora (solo la propia)
-- ============================================================
CREATE OR REPLACE FUNCTION public.company_usage(p_company UUID)
RETURNS TABLE (obras INT, usuarios INT, bytes BIGINT, ia INT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_company IS NULL OR p_company IS DISTINCT FROM public.my_company() THEN
    RAISE EXCEPTION 'No puedes consultar el uso de otra constructora.';
  END IF;
  RETURN QUERY
  WITH equipo AS (
    SELECT id FROM profiles WHERE id = p_company OR invited_by = p_company
  )
  SELECT
    -- Obras activas de la constructora, también las que crearon codirectores invitados
    (SELECT COUNT(*)::int FROM projects p
      WHERE p.created_by IN (SELECT id FROM equipo) AND COALESCE(p.status, 'activa') = 'activa'),
    (SELECT COUNT(*)::int FROM equipo),
    -- Archivos que subieron el director y su equipo, en cualquier bucket
    (SELECT COALESCE(SUM((o.metadata->>'size')::bigint), 0)::bigint FROM storage.objects o
      WHERE COALESCE(o.owner_id, o.owner::text) IN (SELECT id::text FROM equipo)),
    COALESCE((SELECT u.count FROM ai_usage u
      WHERE u.company_id = p_company AND u.month = public.current_ai_month()), 0);
END $$;

-- Gasta una acción de IA de mi constructora si aún hay; true si se pudo.
-- Atómico: dos llamadas al mismo tiempo en el tope no pasan las dos.
CREATE OR REPLACE FUNCTION public.use_ai_action()
RETURNS BOOLEAN
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  company UUID := public.my_company();
  tope INT;
  done INT;
BEGIN
  IF company IS NULL THEN RAISE EXCEPTION 'No hay sesión activa.'; END IF;
  SELECT ia INTO tope FROM public.plan_limits(public.company_plan(company));
  IF tope < 1 THEN RETURN false; END IF;
  INSERT INTO ai_usage AS u (company_id, month, count)
  VALUES (company, public.current_ai_month(), 1)
  ON CONFLICT (company_id, month) DO UPDATE SET count = u.count + 1
    WHERE u.count < tope
  RETURNING u.count INTO done;
  RETURN done IS NOT NULL;
END $$;

-- ============================================================
-- 4. Registro con invitación: respeta el tope de usuarios del plan
--    (igual a la versión de 20261109 más la revisión del tope)
-- ============================================================
CREATE OR REPLACE FUNCTION public.complete_signup(p_full_name TEXT, p_code TEXT DEFAULT NULL)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid UUID := auth.uid();
  existing profiles%ROWTYPE;
  inv company_invites%ROWTYPE;
  new_role TEXT;
  members INT;
  tope INT;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'No hay sesión activa.'; END IF;
  IF COALESCE(TRIM(p_full_name), '') = '' THEN RAISE EXCEPTION 'El nombre es obligatorio.'; END IF;
  PERFORM set_config('bitacora.trusted', 'on', true);

  SELECT * INTO existing FROM profiles WHERE id = uid;

  IF COALESCE(TRIM(p_code), '') <> '' THEN
    SELECT * INTO inv FROM company_invites WHERE code = UPPER(TRIM(p_code));
    IF NOT FOUND THEN RAISE EXCEPTION 'El código de invitación no es válido.'; END IF;

    -- Solo se une a un equipo quien aún no pertenece a otro (o ya es de este mismo)
    IF existing.id IS NULL OR existing.invited_by IS NULL OR existing.invited_by = inv.created_by THEN
      -- Quien entra por primera vez a este equipo ocupa un lugar del plan
      IF existing.invited_by IS DISTINCT FROM inv.created_by THEN
        SELECT COUNT(*) INTO members FROM profiles
          WHERE id = inv.created_by OR invited_by = inv.created_by;
        SELECT usuarios INTO tope FROM public.plan_limits(public.company_plan(inv.created_by));
        IF members >= tope THEN
          RAISE EXCEPTION 'El equipo llegó al límite de usuarios de su plan. Pídele a tu director que lo mejore.';
        END IF;
      END IF;

      new_role := CASE WHEN inv.role IN ('admin') THEN 'residente' ELSE inv.role END;
      INSERT INTO profiles (id, full_name, role, invited_by, company_name)
      VALUES (uid, TRIM(p_full_name), new_role, inv.created_by, inv.company_name)
      ON CONFLICT (id) DO UPDATE
        SET full_name = EXCLUDED.full_name, role = EXCLUDED.role,
            invited_by = EXCLUDED.invited_by, company_name = EXCLUDED.company_name;
      IF existing.id IS NULL OR existing.invited_by IS NULL THEN
        UPDATE company_invites SET used_count = COALESCE(used_count, 0) + 1 WHERE id = inv.id;
      END IF;
      RETURN new_role;
    END IF;
  END IF;

  IF existing.id IS NULL THEN
    -- Cuenta nueva sin invitación: director de su propia constructora
    INSERT INTO profiles (id, full_name, role) VALUES (uid, TRIM(p_full_name), 'admin');
    RETURN 'admin';
  END IF;

  -- Perfil existente: conserva su rol y equipo
  UPDATE profiles SET full_name = TRIM(p_full_name) WHERE id = uid;
  RETURN existing.role;
END $$;

-- ============================================================
-- 5. Permisos
-- ============================================================
REVOKE ALL ON FUNCTION public.company_usage(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.company_plan(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.use_ai_action() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complete_signup(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.company_usage(UUID) TO authenticated;
-- company_plan solo la usan otras funciones del servidor: nadie consulta el plan de otra constructora
REVOKE EXECUTE ON FUNCTION public.company_plan(UUID) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.use_ai_action() TO authenticated;
GRANT EXECUTE ON FUNCTION public.plan_limits(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_ai_month() TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_signup(TEXT, TEXT) TO authenticated;
