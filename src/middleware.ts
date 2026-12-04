import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { getSupabaseConfig } from './lib/supabase/config'

export async function middleware(request: NextRequest) {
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

    // Dominios: bitacor.ai (y www) es el sitio web; la app vive en NEXT_PUBLIC_APP_URL
    // (p. ej. https://app.bitacor.ai). Quien escribe bitacor.ai siempre ve el sitio web,
    // tenga o no sesión abierta.
    const host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '').split(':')[0].toLowerCase()
    if (host === 'bitacor.ai') {
      const path = request.nextUrl.pathname
      const appUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '')
      const isAppPath = /^\/(dashboard|login|auth|api)(\/|$)/.test(path)
      if (isAppPath && appUrl) {
        // Enlaces viejos (bitacor.ai/dashboard, invitaciones, correos) siguen funcionando
        return NextResponse.redirect(`${appUrl}${path}${request.nextUrl.search}`)
      }
      if (!isAppPath) return NextResponse.redirect('https://www.bitacor.ai/')
    }

    if (
      !user &&
      !request.nextUrl.pathname.startsWith('/login') &&
      !request.nextUrl.pathname.startsWith('/auth')
    ) {
      const url = request.nextUrl.clone()
      url.pathname = '/login'
      return NextResponse.redirect(url)
    }

    // /login siempre muestra la pantalla de acceso, aun con sesión abierta: ahí se
    // ofrece continuar con esa sesión o cerrarla para entrar con otra cuenta.

    return supabaseResponse
  } catch (error) {
    console.error('Middleware execution error:', error)
    return NextResponse.next()
  }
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
