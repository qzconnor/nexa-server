import type { FileSearchList } from './shared/files'
import { FilesInvoke } from './shared/files-ipc'

/** Asks a computer (`instance`) through Remote Control; the computer checks the level and the path itself. */
export type FilesCall = (instance: string, ch: string, args: unknown[]) => Promise<unknown>

/** Asked again after a while: the agent adds and removes files as it works (as `filesOf` in the app). */
export const FILES_MAX_AGE_MS = 20_000

/** The paths of an answer, those that are text: the computer is a member, but a broken one mustn't break the page. */
function pathsOf(answer: unknown): readonly string[] {
  const paths = (answer as Partial<FileSearchList> | null)?.paths
  return Object.freeze(Array.isArray(paths) ? paths.filter((p): p is string => typeof p === 'string') : [])
}

/**
 * The files of a folder of a computer for `@` in the composer: relative to the folder, `/`-separated,
 * without what git ignores (`files:search-list`, which the app's file panel and composer ask too). A
 * refused or failed answer leaves the list there was, or none.
 */
export function createProjectFiles(call: FilesCall, now: () => number = Date.now) {
  const lists = new Map<string, { at: number; list: Promise<readonly string[]> }>()

  return function filesOf(instance: string, root: string): Promise<readonly string[]> {
    const key = `${instance}\0${root}`
    const cached = lists.get(key)
    if (cached && now() - cached.at < FILES_MAX_AGE_MS) return cached.list
    const list = call(instance, FilesInvoke.searchList, [root])
      .then(pathsOf)
      .catch(() => cached?.list ?? Object.freeze([] as string[]))
    lists.set(key, { at: now(), list })
    return list
  }
}
