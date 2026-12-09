<script setup lang="ts">
import { ChevronRight, Globe, LoaderCircle, MousePointerClick, Pause, Play } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { livePaused } from '../../browser-preview'
import { duration } from '../../format'
import { browsers } from '../../host'
import { browserAction, browserStep } from '../../lib/tools'
import { BLANK_PAGE } from '../../shared/browser'
import type { ToolItem } from '../../shared/chat'
import { pageVisible } from '../../visibility'
import ToolRow from './ToolRow.vue'

/**
 * What an agent did in the chat's browser on the computer, as the app's BrowserCard: a picture of the
 * page and the steps below. Only to watch: the page is the computer's to use. The newest card is live
 * (`live`) and asks for pictures while the agent works in the page, on screen, in front and not paused
 * here; older cards keep the last picture they got, while this page is open.
 */
const props = defineProps<{ tools: ToolItem[]; blockId: string; sessionId: string; live: boolean }>()

const showSteps = ref(false)

// The computer's tabs, once per computer; the host store may name it only after the card is there.
watch(
  () => browsers.instance.value,
  (id) => {
    if (id) void browsers.load()
  },
  { immediate: true },
)

const tabId = computed(() => browsers.agentTab(props.sessionId))
/** The tab the live card follows; older cards were about a page of before, not the one now. */
const tab = computed(() => (props.live ? browsers.tab(tabId.value) : null))
// Agents close their tabs when they are done: the card keeps naming the page it showed.
watch(
  tab,
  (now) => {
    if (now) browsers.keepPlace(props.blockId, now)
  },
  { immediate: true },
)
const page = computed(() => tab.value ?? browsers.places.get(props.blockId) ?? null)
const control = computed(() => (tabId.value ? browsers.controls.get(tabId.value) : undefined))
const running = computed(() => props.tools.some((t) => t.status === 'running' || t.status === 'pending'))
const acting = computed(() => props.live && (running.value || control.value?.busy === true))
/** The user uses the page at the computer (a login): no pictures of it meanwhile. */
const takenOver = computed(() => props.live && control.value?.takenOver === true)
const failed = computed(() => props.tools.filter((t) => t.status === 'error').length)
/** What the agent does right now, in words of the browser's log. */
const activity = computed(() => (acting.value && tabId.value ? browsers.activity(tabId.value) : null))
/** The computer gives pictures of its pages (an older one doesn't), and it is the live card that may ask. */
const pictures = computed(() => browsers.state.pictures)

/** On screen (or close to it): a card scrolled away needs no pictures. */
const card = useTemplateRef<HTMLElement>('card')
const onScreen = ref(false)
let observer: IntersectionObserver | null = null
onMounted(() => {
  if (!card.value) return
  observer = new IntersectionObserver(([entry]) => (onScreen.value = !!entry?.isIntersecting), { rootMargin: '200px 0px' })
  observer.observe(card.value)
})
onBeforeUnmount(() => observer?.disconnect())

const liveFrame = computed(() => (props.live && tabId.value ? browsers.frames.get(tabId.value) : undefined))
watch(
  liveFrame,
  (frame) => {
    if (frame) browsers.keepStill(props.blockId, frame)
  },
  { immediate: true },
)
const frame = computed(() => liveFrame.value ?? browsers.stills.get(props.blockId))

/**
 * A few seconds after the agent's last step (the page still loads or moves in) and after the user hands
 * the page back at the computer: then the picture is taken again and stays.
 */
const SETTLE_MS = 3000
const settling = ref(false)
let settleTimer: ReturnType<typeof setTimeout> | undefined
function settle(): void {
  clearTimeout(settleTimer)
  settling.value = true
  settleTimer = setTimeout(() => (settling.value = false), SETTLE_MS)
}
watch([acting, takenOver], ([nowActing, nowTaken], [wasActing, wasTaken]) => {
  if ((wasActing && !nowActing) || (wasTaken && !nowTaken)) settle()
})
onBeforeUnmount(() => clearTimeout(settleTimer))

// The live card asks for pictures while the agent works in the page, a moment after, and until it has
// one; then the last stays. Not for a page no agent drove (the computer sends none of it), nor while
// the user has it at the computer, the card is away or the page in the background.
watch(
  () => {
    const c = control.value
    if (!props.live || !onScreen.value || !pageVisible.value || livePaused.value || !pictures.value || !c || c.takenOver) return null
    return acting.value || settling.value || !frame.value ? tabId.value : null
  },
  (id, _before, onCleanup) => {
    if (id) onCleanup(browsers.watchFrames(id))
  },
  { immediate: true },
)

/** An older card without a picture has none to wait for: it shows its steps only. */
const showsPicture = computed(() => pictures.value && (!!frame.value || props.live))
/** The page's own proportions: a phone's stay upright, a desktop's wide. */
const ratio = computed(() => (frame.value && frame.value.height > 0 ? frame.value.width / frame.value.height : 16 / 10))
/**
 * As wide as the page's proportions allow at the picture's highest, between a width the caption still
 * fits in and the chat's column. A phone's page fits whole; a narrower one shows its top.
 */
const PICTURE_MAX_HEIGHT = 'min(34rem, 70dvh)'
const cardWidth = computed(() => (frame.value ? `min(100%, max(15rem, calc(${PICTURE_MAX_HEIGHT} * ${ratio.value.toFixed(4)})))` : '100%'))

const placeholder = computed(() => {
  if (!browsers.state.loaded) return 'Lädt …'
  // The agent opens its tab with its first step in the page: until then there is none.
  if (!tab.value) return acting.value ? 'Die Seite lädt …' : page.value ? 'Der Tab ist geschlossen.' : 'Keine Seite offen.'
  if (livePaused.value) return 'Livebild pausiert'
  if (!control.value) return 'Kein Bild der Seite.'
  if (acting.value || settling.value) return 'Die Seite lädt …'
  // The computer draws a page no agent works in only while its panel shows it: there may be none.
  return 'Noch kein Bild der Seite.'
})

const address = computed(() => {
  const url = page.value?.url
  if (!url || url === BLANK_PAGE) return ''
  try {
    const parsed = new URL(url)
    return parsed.host + (parsed.pathname === '/' ? '' : parsed.pathname)
  } catch {
    return url
  }
})

const now = ref(Date.now())
let ticker: ReturnType<typeof setInterval> | null = null
watch(
  running,
  (on) => {
    if (on && !ticker) ticker = setInterval(() => (now.value = Date.now()), 1000)
    if (!on && ticker) {
      clearInterval(ticker)
      ticker = null
    }
  },
  { immediate: true },
)
onBeforeUnmount(() => ticker && clearInterval(ticker))
const took = computed(() => {
  const first = props.tools[0]
  if (!first) return ''
  const end = running.value ? now.value : Math.max(...props.tools.map((t) => t.endedAt ?? t.startedAt))
  return duration(end - first.startedAt)
})
const stepsLabel = computed(() => `${props.tools.length} ${props.tools.length === 1 ? 'Schritt' : 'Schritte'}`)
const runningStep = computed(() => {
  const tool = props.tools.findLast((t) => t.status === 'running' || t.status === 'pending')
  return tool && browserAction(tool) ? browserStep(tool).title : null
})
</script>

<template>
  <div ref="card">
    <!--
      No picture to show (an older card whose run ended before the first came, a computer without
      pictures): one line like the other tool groups, not an empty frame.
    -->
    <div v-if="!showsPicture">
      <button
        type="button"
        class="flex w-full min-w-0 items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm text-muted-foreground hover:bg-accent"
        :aria-expanded="showSteps"
        @click="showSteps = !showSteps"
      >
        <Globe class="size-4 shrink-0" />
        <span class="min-w-0 truncate">{{ page?.title || 'Browser' }}</span>
        <span v-if="address" class="min-w-0 truncate font-mono text-xs" :title="page?.url">{{ address }}</span>
        <span class="shrink-0 text-xs">· {{ stepsLabel }}</span>
        <span v-if="failed" class="shrink-0 text-xs text-destructive">· {{ failed }} fehlgeschlagen</span>
        <span class="ml-auto flex shrink-0 items-center gap-1 text-xs tabular-nums">
          {{ took }}
          <LoaderCircle v-if="running" class="size-3.5 animate-spin" aria-label="Läuft" />
          <ChevronRight class="size-3.5 transition-transform" :class="{ 'rotate-90': showSteps }" />
        </span>
      </button>
      <div v-if="showSteps" class="ml-3 border-l border-border pl-2">
        <ToolRow v-for="tool in tools" :key="tool.id" :tool="tool" :browser="!!browserAction(tool)" />
      </div>
    </div>

    <!-- Only as wide as the page's picture, flush with the chat's right edge, as in the app. -->
    <figure v-else class="ml-auto overflow-hidden rounded-xl border border-border bg-card text-sm" :style="{ width: cardWidth }">
      <figcaption class="flex h-10 items-center gap-2 border-b border-border pr-1.5 pl-3">
        <Globe class="size-4 shrink-0 text-muted-foreground" />
        <span class="min-w-0 truncate font-medium">{{ page?.title || 'Browser' }}</span>
        <span v-if="address" class="min-w-0 truncate font-mono text-xs text-muted-foreground" :title="page?.url">{{ address }}</span>
        <button
          v-if="live && pictures && tab"
          type="button"
          class="ml-auto flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          :aria-label="livePaused ? 'Livebild fortsetzen' : 'Livebild pausieren'"
          :title="livePaused ? 'Livebild fortsetzen' : 'Livebild pausieren (spart mobile Daten)'"
          @click="livePaused = !livePaused"
        >
          <Play v-if="livePaused" class="size-4" />
          <Pause v-else class="size-4" />
        </button>
      </figcaption>

      <div
        class="relative w-full overflow-hidden bg-background/40"
        :class="!frame && 'h-32'"
        :style="frame ? { aspectRatio: ratio, maxHeight: PICTURE_MAX_HEIGHT } : undefined"
      >
        <img
          v-if="frame"
          :src="frame.url"
          alt=""
          draggable="false"
          class="size-full object-cover object-top transition select-none"
          :class="takenOver && 'opacity-35 blur-[2px] grayscale'"
        />
        <span v-else-if="!takenOver" class="flex size-full flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
          <Globe class="size-6 opacity-60" />
          {{ placeholder }}
        </span>

        <!-- The user has the page at the computer: what they type there (a login) stays there. -->
        <div v-if="takenOver" class="absolute inset-0 flex items-center justify-center p-3">
          <div class="glass flex flex-col items-center gap-1 rounded-xl border border-border px-4 py-3 text-center text-balance shadow-lg">
            <span class="flex items-center gap-2 font-medium">
              <MousePointerClick class="size-4 text-primary" />
              Am Rechner übernommen
            </span>
            <span class="text-xs text-muted-foreground">Die Vorschau ist pausiert, bis der Browser zurückgegeben wird.</span>
          </div>
        </div>
        <!-- What the agent does, over the page while it acts. -->
        <span
          v-else-if="acting && frame"
          class="glass pointer-events-none absolute top-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs shadow-sm"
        >
          <span class="size-1.5 shrink-0 rounded-full" :class="livePaused ? 'bg-muted-foreground' : 'animate-pulse bg-primary'" />
          <span class="shrink-0 font-medium">{{ livePaused ? 'Pausiert' : 'Live' }}</span>
          <span v-if="activity" class="min-w-0 truncate text-muted-foreground">{{ activity }}</span>
        </span>
      </div>

      <button
        type="button"
        class="flex h-9 w-full items-center gap-2 border-t border-border px-3 text-left text-xs text-muted-foreground hover:bg-accent"
        :aria-expanded="showSteps"
        @click="showSteps = !showSteps"
      >
        <ChevronRight class="size-3.5 shrink-0 transition-transform" :class="{ 'rotate-90': showSteps }" />
        <span class="shrink-0">{{ stepsLabel }}</span>
        <span v-if="failed" class="shrink-0 text-destructive">· {{ failed }} fehlgeschlagen</span>
        <span v-if="!showSteps && runningStep" class="min-w-0 truncate">· {{ runningStep }}</span>
        <span class="ml-auto flex shrink-0 items-center gap-1.5 tabular-nums">
          {{ took }}
          <LoaderCircle v-if="running" class="size-3.5 animate-spin" aria-label="Läuft" />
        </span>
      </button>
      <div v-if="showSteps" class="border-t border-border px-1 py-1">
        <ToolRow v-for="tool in tools" :key="tool.id" :tool="tool" :browser="!!browserAction(tool)" />
      </div>
    </figure>
  </div>
</template>
