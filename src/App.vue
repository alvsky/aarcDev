<template>
  <router-view />
</template>

<script setup>
import { onMounted, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { Capacitor } from '@capacitor/core'
import { useAuthStore } from './stores/auth'
import { useNotificationsStore } from 'src/stores/notifications'
import { useChatStore } from 'src/stores/chat'
import { useFeatureFlagsStore } from 'src/stores/featureFlags'
import { useBadge } from 'src/composables/useBadge'
import { usePush } from 'src/composables/usePush'
import { useNetwork } from 'src/composables/useNetwork'
import { usePrivacyScreen } from 'src/composables/usePrivacyScreen'
import { useRouter } from 'vue-router'
import { useDiagnosticsStore } from 'src/stores/diagnostics'

const { clearBadge, requestPermission, setBadge } = useBadge()
const { init, registerPendingToken } = usePush()
const { onReconnect } = useNetwork()
const { watchScreenRecording } = usePrivacyScreen()
const authStore = useAuthStore()
const notifStore = useNotificationsStore()
const chatStore = useChatStore()
const featureFlagsStore = useFeatureFlagsStore()
const $q = useQuasar()
const { t } = useI18n()
const router = useRouter()
const diagnostics = useDiagnosticsStore()

// --- Dijagnostika pokretanja (bijeli ekran na iOS-u, 2026-12-01) -----------
// Sve ide u client_logs; vidi se samo u dashboardu. Mjeri se od trenutka kad
// je index.html počeo (window.__aarcBootStart).
const sinceBoot = () => Date.now() - (window.__aarcBootStart ?? Date.now())
// 'reload' = web prikaz je ponovno učitan (npr. iOS ga je ugasio u pozadini pa
// ga je Capacitor podigao), 'navigate' = obično pokretanje.
const navType = performance.getEntriesByType?.('navigation')?.[0]?.type ?? 'unknown'
diagnostics.log('boot', { navType, userAgent: navigator.userAgent })
diagnostics.flushQueue()

window.addEventListener('error', (e) =>
  diagnostics.log('js_error', { message: String(e.message), source: e.filename, line: e.lineno }),
)
window.addEventListener('unhandledrejection', (e) =>
  diagnostics.log('unhandled_rejection', { message: String(e.reason?.message ?? e.reason) }),
)

// Ekran za učitavanje iz index.html nestaje tek kad router završi prvu
// navigaciju — upravo to je korak koji je visio kad je ekran ostajao bijel.
router.isReady().then(() => {
  clearTimeout(window.__aarcSplashTimer)
  document.getElementById('boot-splash')?.remove()
  diagnostics.log('router_ready', { ms: sinceBoot() })
})

// Netko je snimio zaslon moje nestajuće poruke — obavijest dok je app otvoren
// (push stiže i kad nije, preko push-on-message).
let stopScreenshotReports = null

// Token koji je stigao prije prijave registriraj čim se korisnik prijavi;
// usput pošalji poruke koje čekaju u outboxu
watch(
  () => authStore.user?.id,
  async (userId) => {
    stopScreenshotReports?.()
    stopScreenshotReports = null
    if (userId) {
      stopScreenshotReports = chatStore.subscribeScreenshotReports(userId, ({ takerName }) =>
        $q.notify({
          icon: 'photo_camera',
          message: t('chat.screenshotReported', { name: takerName }),
          timeout: 5000,
        }),
      )
      await registerPendingToken()
      await chatStore.flushOutbox()
      await notifStore.fetchUnread()
      await featureFlagsStore.fetchFlags()
    }
  },
)

// Povratak mreže: pošalji poruke iz outboxa i osvježi unread
onReconnect(async () => {
  if (authStore.user) {
    await chatStore.flushOutbox()
    await notifStore.fetchUnread()
  }
})

onMounted(async () => {
  await authStore.init()
  await clearBadge()
  await requestPermission()
  await init()
  // Namjerno NAKON push init() i bez await: kad je stajalo ispred, greška
  // dodatka na iOS-u prekinula je cijeli onMounted — push init se nije
  // izvršio pa klik na obavijest više nije otvarao thread (2026-10-16).
  watchScreenRecording()

  if (Capacitor.isNativePlatform()) {
    const { App: CapApp } = await import('@capacitor/app')
    CapApp.addListener('appStateChange', async ({ isActive }) => {
      diagnostics.log(isActive ? 'resume' : 'background', {
        visibility: document.visibilityState,
      })
      if (isActive) {
        await clearBadge()
        if (authStore.user) {
          await chatStore.flushOutbox()
          await notifStore.fetchUnread()
          const total = Object.values(notifStore.unread).reduce((sum, p) => sum + (p.total ?? 0), 0)
          if (total > 0) {
            await setBadge(total)
          }
        }
      }
    })
  }
})
</script>
