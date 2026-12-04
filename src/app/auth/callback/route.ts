import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { finishPendingSignup } from '@/app/login/actions'

// Enlace del correo de confirmación: abre la sesión, termina el registro
// (nombre y código de invitación guardados al crear la cuenta) y entra a la app.
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code')
  const dashboard = new URL('/dashboard', request.url)
  const login = new URL('/login', request.url)

  if (!code) return NextResponse.redirect(login)

  const supabase = await createClient()
  const { error } = await supabase.auth.exchangeCodeForSession(code)
  if (error) {
    login.searchParams.set('aviso', 'El enlace ya no es válido. Inicia sesión con tu correo y contraseña.')
    return NextResponse.redirect(login)
  }

  await finishPendingSignup()
  return NextResponse.redirect(dashboard)
}
