-- Prueba local de 20261216_planes_y_pagos.sql (NO se corre en Supabase).
-- Uso: createdb planes_test && psql -v ON_ERROR_STOP=1 -d planes_test -f supabase/tests/planes_y_pagos.test.sql
-- Crea una base mínima que imita Supabase (auth, storage y las tablas que usa la migración).
\set ON_ERROR_STOP 1
SET client_min_messages = warning;

DROP SCHEMA IF EXISTS auth CASCADE; DROP SCHEMA IF EXISTS storage CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;
DO $$ BEGIN CREATE ROLE authenticated; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id UUID PRIMARY KEY, email TEXT);
CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('test.uid', true), '')::uuid $$;
CREATE SCHEMA storage;
CREATE TABLE storage.objects (id UUID DEFAULT gen_random_uuid(), bucket_id TEXT, name TEXT, owner UUID, owner_id TEXT, metadata JSONB);

CREATE TABLE profiles (id UUID PRIMARY KEY REFERENCES auth.users(id), role TEXT, full_name TEXT, invited_by UUID REFERENCES profiles(id), company_name TEXT);
CREATE TABLE projects (id UUID DEFAULT gen_random_uuid() PRIMARY KEY, name TEXT, created_by UUID REFERENCES profiles(id), status TEXT DEFAULT 'activa');
CREATE TABLE company_invites (id UUID DEFAULT gen_random_uuid() PRIMARY KEY, created_by UUID, code TEXT, role TEXT, company_name TEXT, used_count INT DEFAULT 0);
CREATE FUNCTION public.my_company() RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(invited_by, id) FROM profiles WHERE id = auth.uid(); $$;
CREATE FUNCTION public.is_director() RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'director')); $$;

-- Director d (Gratis) con un residente r; otro director o de otra constructora.
INSERT INTO auth.users (id) VALUES ('00000000-0000-0000-0000-00000000000d'), ('00000000-0000-0000-0000-00000000000a'),
  ('00000000-0000-0000-0000-00000000000b'), ('00000000-0000-0000-0000-00000000000c'), ('00000000-0000-0000-0000-00000000000e');
INSERT INTO profiles (id, role, full_name) VALUES ('00000000-0000-0000-0000-00000000000d', 'admin', 'Dir');
INSERT INTO profiles (id, role, full_name, invited_by) VALUES ('00000000-0000-0000-0000-00000000000a', 'residente', 'Res', '00000000-0000-0000-0000-00000000000d');
INSERT INTO profiles (id, role, full_name) VALUES ('00000000-0000-0000-0000-00000000000e', 'admin', 'Otro');
INSERT INTO company_invites (created_by, code, role) VALUES ('00000000-0000-0000-0000-00000000000d', 'BOGO-1111', 'residente');
INSERT INTO projects (name, created_by, status) VALUES ('A', '00000000-0000-0000-0000-00000000000d', 'activa'),
  ('B', '00000000-0000-0000-0000-00000000000d', 'activa'), ('C', '00000000-0000-0000-0000-00000000000d', NULL),
  ('D', '00000000-0000-0000-0000-00000000000d', 'terminada'), ('E', '00000000-0000-0000-0000-00000000000e', 'activa');
INSERT INTO storage.objects (bucket_id, name, owner, metadata) VALUES
  ('receipts', '0.1.jpg', '00000000-0000-0000-0000-00000000000d', '{"size": 1000}'),
  ('report_photos', 'x/1.jpg', '00000000-0000-0000-0000-00000000000a', '{"size": 500}'),
  ('report_photos', 'y/1.jpg', '00000000-0000-0000-0000-00000000000e', '{"size": 99999}');
INSERT INTO storage.objects (bucket_id, name, owner_id, metadata) VALUES ('project_images', 'z.png', '00000000-0000-0000-0000-00000000000a', '{"size": 25}');

-- Codirector invitado por d (rol director) que crea su propia obra: cuenta para d
INSERT INTO auth.users (id) VALUES ('00000000-0000-0000-0000-0000000000c0');
INSERT INTO profiles (id, role, full_name, invited_by) VALUES ('00000000-0000-0000-0000-0000000000c0', 'director', 'Codir', '00000000-0000-0000-0000-00000000000d');
INSERT INTO projects (name, created_by, status) VALUES ('F', '00000000-0000-0000-0000-0000000000c0', 'activa');

-- La migración se puede correr dos veces.
\i supabase/migrations/20261216_planes_y_pagos.sql
\i supabase/migrations/20261216_planes_y_pagos.sql

SET test.uid = '00000000-0000-0000-0000-00000000000d';
DO $$
DECLARE u RECORD; d UUID := '00000000-0000-0000-0000-00000000000d';
BEGIN
  ASSERT public.company_plan(d) = 'gratis', 'sin suscripción = gratis';
  SELECT * INTO u FROM public.company_usage(d);
  ASSERT u.obras = 4, format('obras activas (incluye status NULL y las del codirector) = 4, fue %s', u.obras);
  ASSERT u.usuarios = 3, format('usuarios = 3, fue %s', u.usuarios);
  ASSERT u.bytes = 1525, format('bytes = 1525, fue %s', u.bytes);
  ASSERT u.ia = 0, 'ia = 0';
  ASSERT (SELECT obras FROM public.plan_limits('gratis')) = 1;
  ASSERT (SELECT bytes FROM public.plan_limits('empresarial')) = 30::bigint * 1024 * 1024 * 1024;
  ASSERT (SELECT ia FROM public.plan_limits('profesional')) = 200;

  INSERT INTO company_subscriptions (company_id, plan, status) VALUES (d, 'profesional', 'past_due');
  ASSERT public.company_plan(d) = 'profesional', 'past_due conserva el plan';
  UPDATE company_subscriptions SET status = 'canceled' WHERE company_id = d;
  ASSERT public.company_plan(d) = 'gratis', 'canceled = gratis';
  UPDATE company_subscriptions SET plan = 'otro', status = 'active' WHERE company_id = d;
  ASSERT public.company_plan(d) = 'gratis', 'plan desconocido = gratis';
  DELETE FROM company_subscriptions;

  -- IA: tope 10 en Gratis
  INSERT INTO ai_usage (company_id, month, count) VALUES (d, public.current_ai_month(), 9);
  ASSERT public.use_ai_action() = true, 'con 9 usadas pasa';
  ASSERT (SELECT count FROM ai_usage WHERE company_id = d) = 10;
  ASSERT public.use_ai_action() = false, 'con 10 usadas ya no';
  ASSERT (SELECT count FROM ai_usage WHERE company_id = d) = 10, 'no suma al rechazar';
  ASSERT (SELECT ia FROM public.company_usage(d)) = 10;
END $$;

-- El residente usa IA de la misma constructora (cuenta para el director)
SET test.uid = '00000000-0000-0000-0000-00000000000a';
DO $$ BEGIN
  ASSERT public.use_ai_action() = false, 'el residente comparte el tope';
  ASSERT (SELECT obras FROM public.company_usage('00000000-0000-0000-0000-00000000000d')) = 4, 'el equipo puede ver el uso';
END $$;

-- Otra constructora no puede leer el uso de d
SET test.uid = '00000000-0000-0000-0000-00000000000e';
DO $$ BEGIN
  BEGIN
    PERFORM public.company_usage('00000000-0000-0000-0000-00000000000d');
    RAISE EXCEPTION 'debió fallar';
  EXCEPTION WHEN OTHERS THEN
    ASSERT SQLERRM <> 'debió fallar', 'otra constructora no ve el uso';
  END;
END $$;

-- Tope de usuarios al registrarse con invitación (Gratis: 2, ya hay 2)
SET test.uid = '00000000-0000-0000-0000-00000000000b';
DO $$ BEGIN
  BEGIN
    PERFORM public.complete_signup('Tercero', 'bogo-1111');
    RAISE EXCEPTION 'debió fallar';
  EXCEPTION WHEN OTHERS THEN
    ASSERT SQLERRM LIKE '%límite de usuarios%', 'mensaje: ' || SQLERRM;
  END;
  ASSERT NOT EXISTS (SELECT 1 FROM profiles WHERE id = '00000000-0000-0000-0000-00000000000b');
  -- Con plan Profesional sí entra
  INSERT INTO company_subscriptions (company_id, plan, status) VALUES ('00000000-0000-0000-0000-00000000000d', 'profesional', 'active');
  ASSERT public.complete_signup('Tercero', 'bogo-1111') = 'residente';
  ASSERT (SELECT invited_by FROM profiles WHERE id = '00000000-0000-0000-0000-00000000000b') = '00000000-0000-0000-0000-00000000000d';
END $$;

-- Cuenta nueva sin invitación sigue creando su propia constructora
SET test.uid = '00000000-0000-0000-0000-00000000000c';
DO $$ BEGIN
  ASSERT public.complete_signup('Nuevo') = 'admin';
  -- Ya miembro que vuelve a completar su registro no cuenta como nuevo usuario
END $$;

-- Nadie consulta el plan de otra constructora directamente
DO $$ BEGIN
  ASSERT NOT has_function_privilege('authenticated', 'public.company_plan(uuid)', 'EXECUTE'), 'company_plan no es pública';
END $$;

SELECT 'OK: planes_y_pagos' AS resultado;
