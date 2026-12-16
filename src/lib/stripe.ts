import Stripe from 'stripe'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { getSupabaseConfig } from '@/lib/supabase/config'

// Stripe solo vive en el servidor. Sin STRIPE_SECRET_KEY los pagos quedan apagados.
export function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY
  return key ? new Stripe(key) : null
}

// Cliente de Supabase con la llave de servicio (salta RLS). Solo para escribir la
// suscripción después de verificar la firma de Stripe o al director en el servidor.
export function createServiceClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) return null
  const { url } = getSupabaseConfig()
  return createSupabaseClient(url, key, { auth: { persistSession: false } })
}
