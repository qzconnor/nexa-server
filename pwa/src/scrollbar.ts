import { computed, onBeforeUnmount, reactive, watch, type Ref } from 'vue'

const widths = reactive(new Map<symbol, number>())

/**
 * The width of the page's scrollbar: 0 where scrollbars float over the page (phones), about 15 px in a
 * desktop browser. Header and dock float over the page across its whole width, the page's column only
 * across what its scrollbar leaves; they leave the same room on the right (`.px-dock`), or the column
 * sits left of them by half a scrollbar. The scrollers reserve that room even where nothing scrolls
 * (`scrollbar-gutter-stable`), so it doesn't change from a short page to a long one.
 */
export const scrollbarWidth = computed(() => Math.max(0, ...widths.values()))

/**
 * Counts `scroller`'s scrollbar in `scrollbarWidth` while the component lives. `probe` is an empty
 * block at the top of it: as wide as what the scrollbar leaves and never higher, it changes size only
 * when the scrollbar comes or goes (or the window's width changes). The scroller itself would change
 * with its padding too, which ChatView sets from its own observer: two observers in one round, and
 * the browser reports a „ResizeObserver loop“. Each page's scroller has its own entry, so the page that
 * leaves doesn't clear the one that came meanwhile.
 */
export function useScrollbarWidth(scroller: Readonly<Ref<HTMLElement | null>>, probe: Readonly<Ref<HTMLElement | null>>): void {
  const key = Symbol('scroller')
  const measure = () => {
    const at = scroller.value
    if (at) widths.set(key, at.offsetWidth - at.clientWidth)
    else widths.delete(key)
  }
  // In the next frame: the room it gives header and composer changes their size, which the page's
  // observers (ChatView's dock) would otherwise get in this round, too late.
  let frame = 0
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(measure)
  })
  watch(
    probe,
    (now, before) => {
      if (before) observer.unobserve(before)
      if (now) observer.observe(now)
      measure()
    },
    { immediate: true, flush: 'post' },
  )
  onBeforeUnmount(() => {
    cancelAnimationFrame(frame)
    observer.disconnect()
    widths.delete(key)
  })
}
