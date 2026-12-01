import { defineStore, acceptHMRUpdate } from 'pinia'
import { Capacitor } from '@capacitor/core'
import { supabase } from 'src/boot/supabase'

// Udaljena dijagnostika u client_logs (20261201100000) — za uređaje do čijih
// logova nemamo pristup (bijeli ekran na iOS-u, 2026-12-01). Samo upis, nikad
// ne baca i ne čeka se. Što ne uspije poslati (offline, ili zapisao ga je
// index.html prije pokretanja Vuea) ide u lokalni red i šalje se kasnije.

const QUEUE_KEY = 'aarc:diagQueue'
// Povezuje sve događaje jednog pokretanja aplikacije.
const SESSION_ID = Math.random().toString(36).slice(2, 10)

function readQueue() {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]')
  } catch {
    return []
  }
}

function writeQueue(q) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-50)))
  } catch {
    // pun ili nedostupan localStorage — dijagnostika nije bitna za rad
  }
}

export const useDiagnosticsStore = defineStore('diagnostics', {
  actions: {
    log(event, details = null) {
      const row = {
        session_id: SESSION_ID,
        platform: Capacitor.getPlatform(),
        event,
        route: window.location.pathname,
        details,
      }
      supabase
        .from('client_logs')
        .insert(row)
        .then(({ error }) => {
          if (error) writeQueue([...readQueue(), row])
        })
    },

    // Red iz prošlih pokretanja (uključujući splash_timeout iz index.html).
    async flushQueue() {
      const queued = readQueue()
      if (!queued.length) return
      writeQueue([])
      const rows = queued.map((r) => ({
        session_id: r.session_id ?? null,
        platform: r.platform ?? Capacitor.getPlatform(),
        event: r.event,
        route: r.route ?? null,
        details: { ...(r.details ?? {}), queued: true },
      }))
      const { error } = await supabase.from('client_logs').insert(rows)
      if (error) writeQueue([...readQueue(), ...queued])
    },
  },
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useDiagnosticsStore, import.meta.hot))
}
