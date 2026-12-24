<template>
  <!-- Dijalog ostaje `maximized`: uski dijalog uz rub bio je izvor prelijevanja i
       vodoravnog skrolanja, pa thread koristi isti raspored kao glavni chat.
       Širinu ograničava sama kartica (vidi .thread-card), ne dijalog. -->
  <q-dialog
    v-model="open"
    maximized
    transition-show="slide-up"
    transition-hide="slide-down"
    @hide="onHide"
  >
    <q-card class="column no-wrap thread-card">
      <div class="thread-header row items-center no-wrap q-px-sm col-auto">
        <q-btn flat round dense icon="arrow_back" color="white" @click="open = false" />
        <div class="col q-ml-sm text-subtitle2 text-white ellipsis">{{ title }}</div>
      </div>

      <q-separator />

      <ChatPanel ref="panelRef" class="col" :project-id="projectId" :item-id="itemId" />
    </q-card>
  </q-dialog>
</template>

<script setup>
import { ref, computed, onUnmounted } from 'vue'
import ChatPanel from './ChatPanel.vue'
import { useChatStore } from 'src/stores/chat'
import { useNetwork } from 'src/composables/useNetwork'
import { useAppResume } from 'src/composables/useAppResume'

const props = defineProps({
  modelValue: { type: Boolean, required: true },
  title: { type: String, default: '' },
  projectId: { type: String, required: true },
  itemId: { type: String, default: null },
})

const emit = defineEmits(['update:modelValue', 'close'])

const panelRef = ref(null)

const open = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
})

// Isto što ChatPage radi za kanale: realtime veza zna pasti dok je app u
// pozadini ili mreža nakratko nestane, a jedini put kojim poruka ulazi u
// thread je realtime INSERT (invarijanta 2). Bez ovoga otvoreni thread ne bi
// pokazao ništa što je stiglo u međuvremenu, dok se ne zatvori i otvori.
const chatStore = useChatStore()
const { onReconnect } = useNetwork()
const { onResume } = useAppResume()

async function refreshOpenThread() {
  if (!props.modelValue || !props.itemId) return
  await chatStore.fetchMessages({ projectId: props.projectId, itemId: props.itemId })
  panelRef.value?.scrollToBottom()
}

const offReconnect = onReconnect(refreshOpenThread)
const offResume = onResume(refreshOpenThread)
onUnmounted(() => {
  offReconnect()
  offResume()
})

function onHide() {
  // Odgovor pripada threadu iz kojeg je pokrenut i ne smije preživjeti zatvaranje.
  panelRef.value?.clearReply()
  emit('close')
}
</script>

<style scoped>
/* Isto ograničenje kao .q-page u app.scss: na tabletu/desktopu se sadržaj
   centrira umjesto da se razvuče od ruba do ruba. Kartica to mora nositi sama —
   `maximized` dijalog nije q-page, pa ga globalno pravilo ne hvata. Ispod te
   širine je max-width no-op, mobitel ostaje netaknut.
   Nadjačava Quasarov `.q-dialog__inner--maximized > div { max-width: 100% }`
   jer scoped selektor (klasa + atribut) ima veću specifičnost. */
.thread-card {
  height: 100%;
  width: 100%;
  max-width: var(--aarc-content-max);
  margin-inline: auto;
  background: var(--aarc-surface);
}

.thread-header {
  background: var(--aarc-header);
  /* Maksimirani dijalog ide ispod statusne trake, pa header nosi safe-area sam. */
  padding-top: max(env(safe-area-inset-top), 8px);
  padding-bottom: 8px;
}
</style>
