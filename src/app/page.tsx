import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

export default async function Home() {
  // Respaldo del middleware: quien escribe bitacor.ai ve siempre el sitio web,
  // aunque tenga una sesión abierta. La app se abre en /dashboard o /login.
  const h = await headers()
  const hosts = [h.get('x-forwarded-host'), h.get('host')]
    .flatMap((v) => (v || '').split(','))
    .map((v) => v.trim().split(':')[0].toLowerCase())
  if (hosts.includes('bitacor.ai') || hosts.includes('www.bitacor.ai')) {
    redirect('https://www.bitacor.ai/')
  }

  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (user) {
      redirect('/dashboard')
    } else {
      redirect('/login')
    }
  } catch (e: any) {
    if (e?.digest?.startsWith('NEXT_REDIRECT') || e?.message === 'NEXT_REDIRECT') {
      throw e
    }
    redirect('/login')
  }
}
