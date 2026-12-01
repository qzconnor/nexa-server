import { describe, expect, it, vi } from 'vitest'
import { createProjectFiles, FILES_MAX_AGE_MS } from './project-files'
import { FilesInvoke } from './shared/files-ipc'

describe('createProjectFiles', () => {
  it('asks the computer for the folder and keeps the answer a while', async () => {
    let time = 0
    const call = vi.fn(async () => ({ paths: ['src/a.ts', 42, 'README.md'], truncated: false }))
    const filesOf = createProjectFiles(call, () => time)
    expect(await filesOf('pc', 'C:/repo')).toEqual(['src/a.ts', 'README.md'])
    expect(call).toHaveBeenCalledWith('pc', FilesInvoke.searchList, ['C:/repo'])
    await filesOf('pc', 'C:/repo')
    expect(call).toHaveBeenCalledTimes(1)
    // Another computer, or later: asked anew.
    await filesOf('laptop', 'C:/repo')
    time = FILES_MAX_AGE_MS
    await filesOf('pc', 'C:/repo')
    expect(call).toHaveBeenCalledTimes(3)
  })

  it('keeps the list there was when the computer refuses', async () => {
    let time = 0
    const call = vi.fn().mockResolvedValueOnce({ paths: ['a.md'] }).mockRejectedValueOnce(new Error('offline'))
    const filesOf = createProjectFiles(call, () => time)
    await filesOf('pc', '/repo')
    time = FILES_MAX_AGE_MS
    expect(await filesOf('pc', '/repo')).toEqual(['a.md'])
    expect(await createProjectFiles(vi.fn().mockResolvedValue(null))('pc', '/x')).toEqual([])
  })
})
