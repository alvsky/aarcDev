import { createClient } from '@supabase/supabase-js'
import { boot } from 'quasar/wrappers'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY

// fetch bez gornje granice može visjeti zauvijek (iOS: zahtjev zaglavljen pri
// povratku iz pozadine ili na slaboj vezi). Kad se to dogodi u getSession pri
// pokretanju, router nikad ne završi prvu navigaciju → bijeli ekran do gašenja
// aplikacije (2026-11-29). Ovo prekine svaki Supabase HTTP zahtjev nakon
// FETCH_TIMEOUT_MS; dovoljno dugo i za upload komprimirane slike na sporoj vezi.
// Realtime ide preko WebSocketa i ovo ga ne dira.
const FETCH_TIMEOUT_MS = 45000

function fetchWithTimeout(input, init = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  // Signal koji je supabase-js sam proslijedio i dalje vrijedi.
  const outer = init.signal
  if (outer) {
    if (outer.aborted) controller.abort()
    else outer.addEventListener('abort', () => controller.abort(), { once: true })
  }
  return fetch(input, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer))
}

// Isti ključ koji supabase-js sam izvodi (sb-<project ref>-auth-token) — NE
// prosljeđuje se kao opcija (promjena ključa bi odjavila sve), samo se čita.
const SESSION_STORAGE_KEY = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`

// Korisnik iz sesije spremljene na uređaju, bez mreže. Rezerva kad provjera
// sesije pri pokretanju kasni (router/index.js) — server potvrdi kasnije.
export function cachedSessionUser() {
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY)
    return raw ? (JSON.parse(raw)?.user ?? null) : null
  } catch {
    return null
  }
}

export const supabase = createClient(supabaseUrl, supabaseKey, {
  global: { fetch: fetchWithTimeout },
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storage: window.localStorage,
    // G1: implicit tok stavlja token u #access_token=... — isti # koji
    // koristi naš hash router. Vue Router normalizira/dira taj fragment
    // prije nego ga Supabase stigne pročitati (utrka), pa se recovery
    // sesija nikad ne uspostavi (vidi 2026-08-12, prazna stranica +
    // #/access_token=... umjesto stvarne prijave). PKCE stavlja token u
    // ?code=... — pravi query string, PRIJE #, router ga uopće ne dira.
    flowType: 'pkce',
  },
})

// Samo u razvoju: klijent u konzoli, da se RLS politike mogu provjeriti onako
// kako ih napadač i vidi — izravnim pozivom, mimo sučelja. U produkcijskom
// buildu ovoga nema (import.meta.env.DEV je tada false).
if (import.meta.env.DEV) {
  window.supabase = supabase
}

export default boot(({ app }) => {
  app.config.globalProperties.$supabase = supabase
})
