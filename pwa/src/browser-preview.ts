import { ref, watch } from 'vue'

const STORAGE_KEY = 'nexa.browser.paused'

/**
 * The live picture of the browser cards is paused on this device, to spare a phone's mobile data. A
 * choice per device, kept until it is changed: the card says it is paused, so it is easy to find.
 */
export const livePaused = ref(read())

watch(livePaused, (paused) => {
  try {
    if (paused) localStorage.setItem(STORAGE_KEY, '1')
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Private mode may refuse storage; the choice then lasts until the page closes.
  }
})

function read(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}
