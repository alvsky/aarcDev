<template>
  <div class="message-list-wrapper">
    <div ref="listEl" class="message-list q-pa-sm" @scroll.passive="onListScroll">
      <!-- I4: skeleton dok se prvi put puni keš za ovaj thread, ne na svaki refetch. -->
      <div v-if="loading && !messages.length" class="q-pa-sm">
        <div v-for="n in 3" :key="n" class="msg-row q-mb-sm" :class="{ 'msg-own': n === 2 }">
          <q-skeleton type="QAvatar" size="32px" v-if="n !== 2" class="msg-avatar flex-shrink-0" />
          <q-skeleton type="rect" height="36px" :width="n === 2 ? '140px' : '180px'" />
        </div>
      </div>

      <div v-else-if="!messages.length" class="text-center text-grey-5 q-mt-xl">
        {{ $t('chat.noMessages') }}
      </div>

      <template v-for="item in messagesWithSeparators" :key="item.id ?? item.separator">
        <!-- Date separator -->
        <div v-if="item.type === 'separator'" class="date-separator">
          <div class="date-separator-line" />
          <div class="date-separator-label">{{ item.label }}</div>
          <div class="date-separator-line" />
        </div>

        <!-- Poruka — disappearing poruke koje su pročitane se ne prikazuju -->
        <div
          v-else
          :ref="(el) => setMsgRef(item.id, el)"
          class="msg-row q-mb-sm"
          :class="{ 'msg-own': isOwn(item), 'msg-highlight': highlightedId === item.id }"
          v-show="!(item.destroy_after_read && isConsumed(item))"
        >
          <UserAvatar
            v-if="!isOwn(item)"
            :avatar-url="item.profiles?.avatar_url"
            :full-name="item.profiles?.full_name"
            :size="32"
            class="msg-avatar flex-shrink-0"
          />

          <div class="msg-bubble-wrap">
            <div class="msg-meta text-caption text-grey-6">
              {{ item.profiles?.full_name }}
              <span class="q-ml-xs">{{ formatDate.time(item.created_at) }}</span>
              <span
                v-if="item.edited_at"
                class="q-ml-xs"
                style="font-style: italic; font-size: 10px"
              >
                ({{ $t('chat.edited') }})
              </span>
              <q-icon v-if="item.pending" name="schedule" size="12px" class="q-ml-xs">
                <q-tooltip>{{ $t('chat.pendingSend') }}</q-tooltip>
              </q-icon>
              <q-icon
                v-else-if="item.failed"
                name="error_outline"
                color="negative"
                size="12px"
                class="q-ml-xs"
              >
                <q-tooltip>{{ $t('chat.sendFailed') }}</q-tooltip>
              </q-icon>
            </div>

            <div class="row items-end msg-bubble-row">
              <!-- Normal mode -->
              <div
                :key="'view-' + item.id"
                class="msg-bubble"
                :class="{
                  'msg-bubble-own': isOwn(item),
                  'msg-pending': item.pending,
                  'msg-bubble-hidden': isHidden(item),
                }"
                @click="onBubbleClick(item)"
                @contextmenu.prevent="!isInert(item) && openActions(item, $event)"
                @touchstart="startLongPress(item, $event)"
                @touchend="cancelLongPress"
                @touchmove="cancelLongPress"
              >
                <!-- Nestajuća poruka, namjerno neupadljiva: običan mjehurić sa
                     sitnom blijedom vatricom i "•••", bez ikakvog teksta.
                     Primljena (isHidden) se otvara dodirom — sadržaj se ne
                     renderira dok je primatelj ne otkrije u dijalogu, koji nosi
                     i upozorenje "vidiš je samo jednom". Vlastita (isSealed) se
                     nakon slanja više ne otvara. -->
                <div
                  v-if="isHidden(item) || isSealed(item)"
                  class="row items-center no-wrap msg-ephemeral"
                  :title="isHidden(item) ? $t('chat.tapToReveal') : $t('chat.sealedMessage')"
                  :aria-label="isHidden(item) ? $t('chat.tapToReveal') : $t('chat.sealedMessage')"
                >
                  <q-icon
                    v-if="canSeeFire(item)"
                    name="local_fire_department"
                    size="12px"
                    class="q-mr-xs"
                  />
                  <span>•••</span>
                </div>

                <template v-else>
                  <div
                    v-if="item.reply_to_id"
                    class="reply-quote"
                    @click="scrollToMessage(item.reply_to_id)"
                  >
                    <template v-if="replySource(item)">
                      <div class="reply-quote-author">
                        {{ replySource(item).profiles?.full_name }}
                      </div>
                      <div class="reply-quote-body" :class="{ 'text-italic': isMaskedQuote(item) }">
                        {{
                          isMaskedQuote(item)
                            ? '•••'
                            : truncate(replySource(item).body) || $t('chat.imageAlt')
                        }}
                      </div>
                    </template>
                    <div v-else class="reply-quote-body text-italic">
                      {{ $t('chat.originalUnavailable') }}
                    </div>
                  </div>
                  <div v-if="item.body" class="msg-body" v-html="linkifyHtml(item.body)" />

                  <!-- Više slika: svaka zadržava svoj izbornik akcija, pa
                       .stop da dodir ne otvori izbornik prve. -->
                  <div v-if="item.album.length > 1" class="album-grid q-mt-xs">
                    <div
                      v-for="image in item.album"
                      :key="image.id"
                      :ref="(el) => image.id !== item.id && setMsgRef(image.id, el)"
                      :class="{ 'album-highlight': highlightedId === image.id }"
                      @contextmenu.prevent.stop="openActions(image, $event)"
                      @touchstart.stop="startLongPress(image, $event)"
                    >
                      <ChatImage
                        :path="image.attachment_url"
                        :alt="image.attachment_name || $t('chat.imageAlt')"
                        thumb
                      />
                    </div>
                  </div>
                  <ChatImage
                    v-else-if="item.attachment_url"
                    :path="item.attachment_url"
                    :alt="item.attachment_name || $t('chat.imageAlt')"
                    class="q-mt-xs"
                  />
                </template>
              </div>
            </div>
            <!-- Reakcije -->
            <template v-for="image in item.album" :key="image.id">
              <div v-if="image.reactions?.length" class="row q-gutter-xs q-mt-xs">
                <q-chip
                  v-for="(group, emoji) in groupedReactions(image.reactions)"
                  :key="emoji"
                  dense
                  clickable
                  :color="hasMyReaction(image.reactions, emoji) ? 'primary' : 'grey-3'"
                  :text-color="hasMyReaction(image.reactions, emoji) ? 'white' : 'dark'"
                  size="sm"
                  @click="$emit('react', image.id, emoji)"
                >
                  {{ emoji }} {{ group.length }}
                  <q-tooltip>{{ group.map((r) => r.profiles?.full_name).join(', ') }}</q-tooltip>
                </q-chip>
              </div>
            </template>
          </div>
        </div>
      </template>

      <div ref="bottomEl" style="height: 1px" />
    </div>

    <!-- Otkrivanje poruke koja nestaje nakon čitanja. Poruka je u trenutku
         otvaranja već uništena — dijalog je zadnji put da je korisnik vidi, pa
         je persistent (slučajan klik izvan ne smije je zatvoriti). -->
    <!-- Uređivanje u zasebnom prozoru preko cijele širine: u mjehuriću (75 %
         širine, rastao bez granice, Enter je odmah spremao) duga poruka se
         nije dala udobno urediti. Enter = novi red, Ctrl/Cmd+Enter = spremi. -->
    <q-dialog :model-value="!!editingId" @update:model-value="(v) => !v && cancelEdit()">
      <q-card class="edit-card">
        <q-card-section class="text-subtitle2 q-pb-none">{{ $t('common.edit') }}</q-card-section>
        <q-card-section>
          <q-input
            v-model="editBody"
            type="textarea"
            outlined
            autogrow
            autofocus
            class="edit-input"
            @keydown.enter.ctrl.prevent="saveEdit(editingId)"
            @keydown.enter.meta.prevent="saveEdit(editingId)"
          />
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat color="grey-6" :label="$t('common.cancel')" @click="cancelEdit" />
          <q-btn
            unelevated
            color="primary"
            :label="$t('common.save')"
            :disable="!editBody.trim()"
            @click="saveEdit(editingId)"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <!-- Odaberi tekst: običan tekst (bez linkova, da dugi pritisak ne otvori
         pregled linka) koji se označava ugrađenim odabirom sustava. -->
    <q-dialog v-model="selectDialog">
      <q-card style="min-width: 300px; max-width: 90vw">
        <q-card-section class="text-caption text-grey-6 q-pb-none">
          {{ selectMsg?.profiles?.full_name }}
        </q-card-section>
        <q-card-section>
          <div class="msg-body selectable-text">{{ selectMsg?.body }}</div>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat :label="$t('chat.copyAll')" @click="copyText(selectMsg?.body)" />
          <q-btn flat :label="$t('chat.close')" v-close-popup />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <q-dialog v-model="revealDialog" persistent>
      <q-card style="min-width: 300px; max-width: 90vw">
        <q-card-section class="row items-center q-pb-sm">
          <q-icon
            v-if="canSeeFire(revealMsg)"
            name="local_fire_department"
            color="warning"
            size="20px"
            class="q-mr-sm"
          />
          <div class="text-subtitle2">{{ $t('chat.revealTitle') }}</div>
        </q-card-section>

        <q-card-section class="q-pt-none">
          <div class="text-caption text-grey-6 q-mb-xs">
            {{ revealMsg?.profiles?.full_name }}
          </div>
          <!-- iOS ne da spriječiti snimku, ali snimanje videa ekrana da otkriti —
               dok traje, sadržaj se ne prikazuje (usePrivacyScreen). -->
          <div v-if="screenRecording" class="text-caption text-italic text-grey-6">
            {{ $t('chat.hiddenWhileRecording') }}
          </div>
          <template v-else>
            <div
              v-if="revealMsg?.body"
              class="msg-body no-copy"
              v-html="linkifyHtml(revealMsg.body)"
            />
            <ChatImage
              v-if="revealMsg?.attachment_url"
              :path="revealMsg.attachment_url"
              :alt="revealMsg.attachment_name || $t('chat.imageAlt')"
              class="q-mt-sm no-copy"
            />
          </template>
        </q-card-section>

        <q-card-section class="q-pt-none text-caption text-grey-6">
          {{ $t('chat.revealHint') }}
        </q-card-section>

        <q-card-actions align="right">
          <q-btn
            unelevated
            color="primary"
            :label="$t('chat.revealConfirm')"
            @click="closeReveal"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <!-- Emoji picker -->
    <q-dialog v-model="emojiDialog">
      <q-card style="min-width: 280px">
        <q-card-section class="text-subtitle2">Reakcija</q-card-section>
        <q-card-section>
          <div class="row q-gutter-sm">
            <q-btn
              v-for="emoji in commonEmojis"
              :key="emoji"
              flat
              round
              size="lg"
              @click="selectEmoji(emoji)"
            >
              {{ emoji }}
            </q-btn>
          </div>
        </q-card-section>
      </q-card>
    </q-dialog>
    <!-- Akcije popup — sidro je 0x0 i ne prima klikove, da klik "izvan" uvijek radi ispravno -->
    <span class="actions-menu-anchor">
      <q-menu ref="actionsMenuRef" v-model="actionsMenu" touch-position>
        <!-- Pending/failed (outbox) poruke: samo retry i brisanje iz queuea -->
        <q-list
          v-if="activeActionMsg && (activeActionMsg.pending || activeActionMsg.failed)"
          dense
          style="min-width: 160px"
        >
          <q-item
            v-if="activeActionMsg.failed"
            clickable
            @click="(chatStore.retryOutboxItem(activeActionMsg.id), closeActions())"
          >
            <q-item-section side><q-icon name="refresh" /></q-item-section>
            <q-item-section>{{ $t('chat.retry') }}</q-item-section>
          </q-item>
          <q-separator v-if="activeActionMsg.failed" />
          <q-item
            clickable
            @click="(chatStore.removeOutboxItem(activeActionMsg.id), closeActions())"
          >
            <q-item-section side><q-icon name="delete" color="negative" /></q-item-section>
            <q-item-section class="text-negative">{{ $t('common.delete') }}</q-item-section>
          </q-item>
        </q-list>

        <q-list v-else dense style="min-width: 160px">
          <q-item clickable @click="(openEmojiPicker(activeActionMsg), closeActions())">
            <q-item-section side><q-icon name="add_reaction" /></q-item-section>
            <q-item-section>Reakcija</q-item-section>
          </q-item>
          <q-separator />
          <q-item clickable @click="($emit('reply', activeActionMsg), closeActions())">
            <q-item-section side><q-icon name="reply" /></q-item-section>
            <q-item-section>{{ $t('chat.reply') }}</q-item-section>
          </q-item>
          <!-- Kopiranje kao u Telegramu: cijela poruka (ili ono što je već označeno
               mišem), ili "Odaberi tekst" za dio — dugi pritisak na mobitelu je
               zauzet ovim izbornikom, pa se dio teksta označava u zasebnom prozoru. -->
          <template v-if="canCopy(activeActionMsg)">
            <q-separator />
            <q-item
              clickable
              @click="(copyText(selectedText || activeActionMsg.body), closeActions())"
            >
              <q-item-section side><q-icon name="content_copy" /></q-item-section>
              <q-item-section>{{
                selectedText ? $t('chat.copySelection') : $t('chat.copy')
              }}</q-item-section>
            </q-item>
            <q-item clickable @click="(openSelectText(activeActionMsg), closeActions())">
              <q-item-section side><q-icon name="text_fields" /></q-item-section>
              <q-item-section>{{ $t('chat.selectText') }}</q-item-section>
            </q-item>
          </template>
          <template v-if="activeActionMsg && isOwn(activeActionMsg)">
            <q-separator v-if="!isSealed(activeActionMsg)" />
            <q-item
              v-if="!isSealed(activeActionMsg)"
              clickable
              @click="(startEdit(activeActionMsg), closeActions())"
            >
              <q-item-section side><q-icon name="edit" /></q-item-section>
              <q-item-section>{{ $t('common.edit') }}</q-item-section>
            </q-item>
            <q-separator />
            <q-item clickable @click="(confirmDelete(activeActionMsg.id), closeActions())">
              <q-item-section side><q-icon name="delete" color="negative" /></q-item-section>
              <q-item-section class="text-negative">{{ $t('common.delete') }}</q-item-section>
            </q-item>
          </template>
        </q-list>
      </q-menu>
    </span>
  </div>
</template>

<script setup>
import { ref, computed, watch, nextTick, onMounted, onActivated, onBeforeUnmount } from 'vue'
import { useAuthStore } from 'src/stores/auth'
import { useFormatDate } from 'src/composables/useFormatDate'
import { useChatStore } from 'src/stores/chat'
import { useOrgsStore } from 'src/stores/orgs'
import { useProjectsStore } from 'src/stores/projects'
import { useOfflineGuard } from 'src/composables/useOfflineGuard'
import { useConfirmDialog } from 'src/composables/useConfirmDialog'
import { useLinkify } from 'src/composables/useLinkify'
import { useI18n } from 'vue-i18n'
import { useQuasar } from 'quasar'
import { usePrivacyScreen } from 'src/composables/usePrivacyScreen'
import ChatImage from './ChatImage.vue'
import { continuesAlbum } from 'src/utils/albums'
import UserAvatar from 'src/components/shared/UserAvatar.vue'

const props = defineProps({
  messages: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
})
const emit = defineEmits(['delete', 'react', 'scrolled-to-bottom', 'reply'])

const { confirmDestructive } = useConfirmDialog()
const authStore = useAuthStore()
const formatDate = useFormatDate()
const chatStore = useChatStore()
const orgsStore = useOrgsStore()
const projectsStore = useProjectsStore()
const { blockedOffline } = useOfflineGuard()
const { linkifyHtml } = useLinkify()
const { t } = useI18n()
const $q = useQuasar()
const { screenRecording, setProtected, onScreenshotTaken } = usePrivacyScreen()
const listEl = ref(null)
const bottomEl = ref(null)
const initialLoad = ref(true)
const emojiDialog = ref(false)
const revealDialog = ref(false)
const revealMsg = ref(null)
// Android: snimka ekrana i video su crni samo dok je nestajuća poruka otvorena.
watch(revealDialog, (open) => setProtected(open))
// iOS: snimka zaslona dok je nestajuća poruka otvorena — javi autoru.
const stopScreenshotWatch = onScreenshotTaken(() => {
  if (revealDialog.value && revealMsg.value) chatStore.reportScreenshot(revealMsg.value.id)
})
// Odlazak s ekrana dok je poruka otvorena ne smije ostaviti zaštitu upaljenu.
onBeforeUnmount(() => {
  listEl.value?.removeEventListener('load', onMediaLoad, true)
  stopScreenshotWatch()
  if (revealDialog.value) setProtected(false)
})
const pendingPurgeId = ref(null)
const activeMessage = ref(null)
const editingId = ref(null)
const editBody = ref('')

const commonEmojis = [
  '👍',
  '👎',
  '❤️',
  '😂',
  '😮',
  '🤔',
  '😢',
  '🥳',
  '😎',
  '😱',
  '🫣',
  '🤭',
  '🫠',
  '🍻',
  '👀',
  '🎉',
  '🔥',
  '✅',
  '❌',
]

const actionsMenuRef = ref(null)
const actionsMenu = ref(false)
const activeActionMsg = ref(null)
const selectedText = ref('')
const selectDialog = ref(false)
const selectMsg = ref(null)
let longPressTimer = null
let longPressEvt = null

const msgRefs = {}
const highlightedId = ref(null)

const isOwn = (msg) => msg.author_id === authStore.user?.id

// Date separator logika — hrvatski format
const messagesWithSeparators = computed(() => {
  const result = []
  let lastDate = null
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)

  const isSameDay = (d1, d2) =>
    d1.getDate() === d2.getDate() &&
    d1.getMonth() === d2.getMonth() &&
    d1.getFullYear() === d2.getFullYear()

  const formatCroatianDate = (d) => {
    const day = String(d.getDate()).padStart(2, '0')
    const month = String(d.getMonth() + 1).padStart(2, '0')
    const year = d.getFullYear()
    return `${day}.${month}.${year}.`
  }

  for (const msg of props.messages) {
    const msgDate = new Date(msg.created_at)
    const msgDateKey = formatCroatianDate(msgDate)
    // Slika iz istog slanja ide u prethodni mjehurić, ne u novi redak.
    const last = result.at(-1)
    if (msgDateKey === lastDate && continuesAlbum(last?.album?.at(-1), msg)) {
      last.album.push(msg)
      continue
    }

    // Potrošena disappearing poruka ostaje u listi (v-show), ali ne otvara
    // separator — inače dan s njom kao jedinom porukom ostavi prazan datum.
    const visible = !(msg.destroy_after_read && isConsumed(msg))

    if (visible && msgDateKey !== lastDate) {
      let label = msgDateKey
      if (isSameDay(msgDate, today)) {
        label = `Danas, ${msgDateKey}`
      } else if (isSameDay(msgDate, yesterday)) {
        label = `Jučer, ${msgDateKey}`
      }
      result.push({ type: 'separator', separator: msgDateKey, label })
      lastDate = msgDateKey
    }

    result.push({ ...msg, type: 'message', album: [msg] })
  }

  return result
})

const groupedReactions = (reactions) => {
  const groups = {}
  for (const r of reactions ?? []) {
    if (!groups[r.emoji]) groups[r.emoji] = []
    groups[r.emoji].push(r)
  }
  return groups
}

const hasMyReaction = (reactions, emoji) =>
  reactions?.some((r) => r.emoji === emoji && r.user_id === authStore.user?.id)

function replySource(item) {
  return props.messages.find((m) => m.id === item.reply_to_id) ?? null
}

function truncate(text, max = 80) {
  if (!text) return ''
  return text.length > max ? text.slice(0, max) + '…' : text
}

function setMsgRef(id, el) {
  if (el) msgRefs[id] = el
  else delete msgRefs[id]
}

function scrollToMessage(id) {
  const el = msgRefs[id]
  if (!el) return
  el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  highlightedId.value = id
  setTimeout(() => {
    if (highlightedId.value === id) highlightedId.value = null
  }, 1200)
}

function openEmojiPicker(msg) {
  activeMessage.value = msg
  emojiDialog.value = true
}

function selectEmoji(emoji) {
  emojiDialog.value = false
  if (activeMessage.value) {
    emit('react', activeMessage.value.id, emoji)
    activeMessage.value = null
  }
}

function openActions(msg, evt) {
  if (editingId.value) return
  selectedText.value = selectionInside(msgRefs[msg.id])
  activeActionMsg.value = msg
  actionsMenuRef.value?.show(evt)
}

// Tekst koji je korisnik već označio unutar ove poruke (miš na računalu) —
// tada "Kopiraj" kopira samo njega, kao u Telegramu.
function selectionInside(el) {
  const sel = window.getSelection?.()
  if (!el || !sel || sel.isCollapsed || !el.contains(sel.anchorNode)) return ''
  return sel.toString()
}

// Nestajuće se ne kopiraju — ni primljene, ni vlastite zapečaćene.
function canCopy(msg) {
  return !!msg?.body && !msg.destroy_after_read
}

async function copyText(text) {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    $q.notify({ message: t('chat.copied'), timeout: 1200 })
  } catch {
    $q.notify({ type: 'negative', message: t('chat.copyFailed') })
  }
}

function openSelectText(msg) {
  selectMsg.value = msg
  selectDialog.value = true
}

function closeActions() {
  actionsMenuRef.value?.hide()
}

// Potrošena: sadržaj je nepovratno maknut. readByMe = ja sam je otvorio;
// deleted_at = pročitali su je svi članovi projekta, pa je i autor vidi takvu.
function isConsumed(msg) {
  return !!msg?.deleted_at || !!msg?.readByMe
}

// Skrivena je samo tuđa poruka koja je stvarno poslana i još nepročitana —
// pending/failed još nema retka u bazi. Vlastitu pokriva isSealed.
function isHidden(msg) {
  return !!msg?.destroy_after_read && !isOwn(msg) && !isConsumed(msg) && !msg.pending && !msg.failed
}

// Zapečaćena: vlastita nestajuća poruka, od trenutka slanja (i dok čeka u
// outboxu). Autor je ne može ponovno pogledati — ni otkrivanjem ni urediti.
function isSealed(msg) {
  return !!msg?.destroy_after_read && isOwn(msg) && !isConsumed(msg)
}

// Vatrica kao oznaka nestajuće poruke samo za vlasnika/admina organizacije
// projekta — jedini koji ih smiju slati. Članovi i gosti vide samo "•••".
function canSeeFire(msg) {
  return orgsStore.isAdminOf(projectsStore.getById(msg?.project_id)?.org_id)
}

// Bez sadržaja za prikaz: citat odgovora ne smije otkriti poruku koju korisnik
// još nije otvorio, ni pasti na "Screenshot" kad je tijelo već ispražnjeno.
function isMaskedQuote(item) {
  const source = replySource(item)
  return isHidden(source) || isSealed(source) || isConsumed(source)
}

// Prazan ili još nepročitan mjehurić nema što ponuditi u izborniku akcija.
function isInert(msg) {
  return isHidden(msg) || isConsumed(msg)
}

async function onBubbleClick(item) {
  if (!isHidden(item)) return
  // Uništavanje mora proći kroz server; offline bi se poruka vratila na
  // sljedeći fetch, nakon što smo korisniku već rekli da je nema.
  if (blockedOffline('chat.offlineNoDelete')) return

  // Otvaranje JEST čitanje — poruka se uništava odmah, prije prikaza, pa je
  // korisnik ne može zadržati zatvaranjem dijaloga ili gašenjem aplikacije.
  // Vlastita kopija (ne referenca na redak u storeu) preživi to uklanjanje i
  // ostane u dijalogu dok je ne zatvori.
  const snapshot = { ...item }
  const { ok, fullyRead } = await chatStore.markMessageAsRead(item.id, { purge: false })
  if (!ok) return

  revealMsg.value = snapshot
  pendingPurgeId.value = fullyRead ? item.id : null
  revealDialog.value = true
}

// Redak i prilog se brišu tek na zatvaranje dijaloga — dok je otvoren, potpisani
// URL priloga mora ostati valjan.
function closeReveal() {
  revealDialog.value = false
  revealMsg.value = null
  if (pendingPurgeId.value) {
    chatStore.purgeMessage(pendingPurgeId.value)
    pendingPurgeId.value = null
  }
}

function startLongPress(msg, evt) {
  if (editingId.value || isInert(msg)) return
  longPressEvt = evt
  longPressTimer = setTimeout(() => {
    openActions(msg, longPressEvt)
  }, 500)
}

function cancelLongPress() {
  if (longPressTimer) {
    clearTimeout(longPressTimer)
    longPressTimer = null
  }
  longPressEvt = null
}

function startEdit(msg) {
  editingId.value = msg.id
  editBody.value = msg.body
}

function cancelEdit() {
  editingId.value = null
  editBody.value = ''
}

async function confirmDelete(id) {
  // Offline brisanje ne prolazi na serveru (poruka se vrati) — spriječi ga
  if (blockedOffline('chat.offlineNoDelete')) return
  const ok = await confirmDestructive({
    title: t('common.delete'),
    message: t('chat.deleteConfirm'),
  })
  if (!ok) return
  emit('delete', id)
}

async function saveEdit(id) {
  if (!editBody.value.trim()) return
  await chatStore.editMessage(id, editBody.value.trim())
  for (const key of Object.keys(chatStore.threads)) {
    const msg = chatStore.threads[key]?.find((m) => m.id === id)
    if (msg) {
      msg.body = editBody.value.trim()
      msg.edited_at = new Date().toISOString()
    }
  }
  cancelEdit()
}

// "Zalijepljeno za dno": dok je korisnik na dnu, lista tamo i ostaje — i kad
// se slike učitaju naknadno (ChatImage: skeleton 140px → slika do 200px, tek
// nakon što stigne potpisani URL). Bez ovoga je skrol na dno pogađao visinu
// PRIJE slika, pa je chat ostajao iznad zadnje poruke (2026-12-24). Čim
// korisnik sam skrola gore, lijepljenje se gasi.
const stickToBottom = ref(true)
const STICK_THRESHOLD_PX = 80

function onListScroll() {
  const el = listEl.value
  if (!el) return
  stickToBottom.value = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_THRESHOLD_PX
}

// 'load' slika ne bubbla, ali se hvata u capture fazi na cijeloj listi.
function onMediaLoad() {
  const el = listEl.value
  if (el && stickToBottom.value) el.scrollTop = el.scrollHeight
}

const scrollToBottom = async (behavior = 'instant') => {
  await nextTick()
  stickToBottom.value = true
  if (bottomEl.value) {
    bottomEl.value.scrollIntoView({ behavior })
    emit('scrolled-to-bottom')
  }
}

defineExpose({ scrollToBottom })

watch(
  () => props.messages.length,
  async (newLen, oldLen) => {
    if (initialLoad.value && newLen > 0) {
      initialLoad.value = false
      await scrollToBottom('instant')
    } else if (!initialLoad.value && newLen > oldLen) {
      await scrollToBottom('smooth')
    }
  },
)

// Thread koji je već u storeu (prije otvaran, ili iz keša na uređaju) ima
// poruke od prvog trenutka — watch na broj poruka se tada nikad ne okine, pa
// lista ostane na vrhu. Kanale je to dosad pokrivao ChatPage (sam zove
// scrollToBottom), threadove nitko (2026-12-24).
onMounted(async () => {
  listEl.value?.addEventListener('load', onMediaLoad, true)
  initialLoad.value = true
  await nextTick()
  if (props.messages.length > 0) {
    initialLoad.value = false
    await scrollToBottom('instant')
  }
})

onActivated(async () => {
  initialLoad.value = true
  await nextTick()
  if (props.messages.length > 0) {
    initialLoad.value = false
    await scrollToBottom('instant')
  }
})
</script>

<style scoped>
.message-list-wrapper {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.message-list {
  overflow-y: auto;
  overflow-x: hidden;
  flex: 1;
  min-height: 0;
  box-sizing: border-box;
}

.msg-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 8px;
}

.msg-own {
  flex-direction: row-reverse;
}

.msg-own .msg-meta {
  text-align: right;
}

/* min-width: 0 kroz cijeli lanac (wrap → mjehurić): zadani min-width flex itema je
   auto, tj. širina najužeg mogućeg sadržaja. Citat odgovora je nowrap, pa bi bez ovoga
   njegov tekst bio donja granica širine i pobijedio max-width — mjehurić se razvuče i
   lista se počne skrolati vodoravno. Uže kad je lista uža (thread), pa se tamo i vidjelo. */
.msg-bubble-wrap {
  max-width: 75%;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

/* .msg-own .msg-bubble-wrap {
  align-items: flex-end;
} */
.msg-own .msg-bubble-wrap {
  align-items: flex-end;
  flex: 1;
}
/* Vlastite poruke su poravnate desno, pa im višak širine bježi ulijevo i ne stvara
   scrollWidth — samo se odreže. Zato lanac mora imati min-width: 0 i ovdje. */
.msg-bubble-row {
  min-width: 0;
  max-width: 100%;
}

.msg-meta {
  margin-bottom: 2px;
}

.msg-bubble {
  display: inline-block;
  background: #f1f2f6;
  border-radius: 0 12px 12px 12px;
  padding: 8px 12px;
  max-width: 100%;
  min-width: 0;
  word-break: break-word;
}

.msg-bubble-own {
  background: #d4f6ff;
  color: #011c3a;
  border-radius: 12px 0 12px 12px;
}

/* Nestajuća poruka u dijalogu za otkrivanje: bez označavanja i kopiranja
   (i bez iOS izbornika "Kopiraj/Spremi sliku" na dugi pritisak). */
.no-copy {
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}

.selectable-text {
  user-select: text;
  -webkit-user-select: text;
  max-height: 60vh;
  overflow-y: auto;
}

.edit-card {
  width: 600px;
  max-width: 94vw;
}

/* Dugi tekst se pomiče unutar polja umjesto da raste preko ekrana. */
.edit-input :deep(textarea) {
  max-height: 55vh;
  overflow-y: auto !important;
}

.msg-bubble-hidden {
  cursor: pointer;
}

/* Boja i oblik od običnog mjehurića — samo prigušen sadržaj. */
.msg-ephemeral {
  font-size: 14px;
  letter-spacing: 2px;
  opacity: 0.5;
}

.msg-body {
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 14px;
}

.msg-body :deep(.msg-link) {
  color: var(--q-primary, #1976d2);
  text-decoration: underline;
  word-break: break-all;
}

.msg-bubble-own .msg-body :deep(.msg-link) {
  color: #011c3a;
}

.msg-actions {
  opacity: 0;
  transition: opacity 0.15s;
}

.msg-row:hover .msg-actions {
  opacity: 1;
}

.reply-quote {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 1px;
  padding: 4px 8px;
  margin-bottom: 4px;
  border-left: 3px solid var(--q-primary, #1976d2);
  background: rgba(0, 0, 0, 0.04);
  border-radius: 4px;
  cursor: pointer;
}

.reply-quote-author {
  font-size: 11px;
  font-weight: 600;
  color: var(--q-primary, #1976d2);
}

.reply-quote-body {
  font-size: 12px;
  color: #555;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

.msg-bubble-own .reply-quote {
  background: rgba(255, 255, 255, 0.35);
}

@keyframes msg-highlight-flash {
  0% {
    background-color: rgba(255, 213, 79, 0.6);
  }
  100% {
    background-color: transparent;
  }
}

.msg-highlight .msg-bubble {
  animation: msg-highlight-flash 1.2s ease;
}

.msg-pending {
  opacity: 0.55;
}

.album-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  max-width: 338px;
}

.album-highlight {
  animation: msg-highlight-flash 1.2s ease;
}

.actions-menu-anchor {
  position: fixed;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  pointer-events: none;
}
</style>
