import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { getSupabaseConfig } from './lib/supabase/config'

export async function middleware(request: NextRequest) {
  // Avisos de Stripe: llegan sin sesión, firmados; la ruta los verifica ella misma
  if (request.nextUrl.pathname === '/api/stripe/webhook') return NextResponse.next()

  // Dominios: bitacor.ai (y www) es el sitio web; la app vive en NEXT_PUBLIC_APP_URL
  // (p. ej. https://app.bitacor.ai). Quien escribe bitacor.ai siempre ve el sitio web,
  // tenga o no sesión abierta. Va antes de Supabase para que un error de sesión no lo salte.
  const domainRedirect = redirectWebsiteDomain(request)
  if (domainRedirect) return domainRedirect

  try {
    const { url: supabaseUrl, anonKey: supabaseAnonKey } = getSupabaseConfig()

    let supabaseResponse = NextResponse.next({
      request,
    })

    const supabase = createServerClient(
      supabaseUrl,
      supabaseAnonKey,
      {
        cookies: {
          getAll() {
            return request.cookies.getAll()
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) => request.cookies.set(name, value))
            supabaseResponse = NextResponse.next({
              request,
            })
            cookiesToSet.forEach(({ name, value, options }) =>
              supabaseResponse.cookies.set(name, value, options)
            )
          },
        },
      }
    )

    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (
      !user &&
      !request.nextUrl.pathname.startsWith('/login') &&
      !request.nextUrl.pathname.startsWith('/auth')
    ) {
      const url = request.nextUrl.clone()
      url.pathname = '/login'
      return NextResponse.redirect(url)
    }

    // Plan elegido en el sitio web antes de entrar: se usa una vez para abrir su pago.
    // La página del plan regresa al tablero a quien no es director.
    const wantedPlan = request.cookies.get('plan_deseado')?.value
    if (user && wantedPlan && request.nextUrl.pathname === '/dashboard') {
      const url = request.nextUrl.clone()
      url.pathname = '/dashboard/plan'
      url.search = ''
      if (wantedPlan === 'profesional' || wantedPlan === 'empresarial') url.searchParams.set('contratar', wantedPlan)
      const response = NextResponse.redirect(url)
      supabaseResponse.cookies.getAll().forEach((c) => response.cookies.set(c))
      response.cookies.delete('plan_deseado')
      return response
    }

    // /login siempre muestra la pantalla de acceso, aun con sesión abierta: ahí se
    // ofrece continuar con esa sesión o cerrarla para entrar con otra cuenta.

    return supabaseResponse
  } catch (error) {
    console.error('Middleware execution error:', error)
    return NextResponse.next()
  }
}

// bitacor.ai/ (y cualquier página que no sea de la app) va al sitio web www.bitacor.ai.
// Las rutas de la app (/dashboard, /login, /auth, /api) se quedan, o van a
// NEXT_PUBLIC_APP_URL si está configurada.
function redirectWebsiteDomain(request: NextRequest): NextResponse | null {
  const hosts = [
    request.headers.get('x-forwarded-host'),
    request.headers.get('host'),
    request.nextUrl.hostname,
  ]
    .flatMap((h) => (h || '').split(','))
    .map((h) => h.trim().split(':')[0].toLowerCase())
  if (!hosts.includes('bitacor.ai')) return null

  const path = request.nextUrl.pathname
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '')
  const isAppPath = /^\/(dashboard|login|auth|api)(\/|$)/.test(path)
  if (isAppPath) {
    // Enlaces viejos (bitacor.ai/dashboard, invitaciones, correos) siguen funcionando
    return appUrl ? NextResponse.redirect(`${appUrl}${path}${request.nextUrl.search}`) : null
  }
  return NextResponse.redirect('https://www.bitacor.ai/')
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * Feel free to modify this pattern to include more paths.
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ttf)$).*)',
  ],
}
