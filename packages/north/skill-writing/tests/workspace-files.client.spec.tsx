// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { WorkspaceFiles } from '../src/client/WorkspaceFiles.tsx'
import { zh } from '../src/client/locales.ts'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function show(outcome: 'opened' | 'failed' | 'unavailable' = 'opened') {
  const props = { t: (key: keyof typeof zh) => zh[key], open: async () => outcome } as Parameters<typeof WorkspaceFiles>[0]
  render(<WorkspaceFiles {...props} />)
}

it('waits for explicit cleanup confirmation and disables cleanup after the last expired folder', async () => {
  const state = { candidates: [], unavailable: [], lanOnly: false, protected: 2, available: true, directory: '/profile/cache', eligible: 1, archiveBytes: 0, bytes: 42, enabled: true, days: 7 }
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(state))
    .mockResolvedValueOnce(Response.json({ ...state, eligible: 0, removed: 1 }))
  vi.stubGlobal('fetch', fetch)
  show()
  const clean = await screen.findByText(zh.filesClean)
  fireEvent.click(clean)
  fireEvent.click(screen.getByText(zh.filesCancel))
  expect(fetch).toHaveBeenCalledTimes(1)
  fireEvent.click(clean)
  fireEvent.click(within(screen.getByRole('group')).getByText(zh.filesClean))
  expect(await screen.findByText(zh.filesRemoved + ' 1')).toBeTruthy()
  expect(fetch).toHaveBeenLastCalledWith('north-workspace-files', {
    method: 'POST', headers: { 'x-north-workspace': 'cleanup' },
  })
  expect(clean.closest('button')?.disabled).toBe(true)
})

it('reports a failed inventory and allows a retry', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ candidates: [], unavailable: [], lanOnly: false, protected: 2, available: false, directory: '/profile/cache', eligible: 0, archiveBytes: 0, bytes: 0, enabled: false, days: 7 })))
  show()
  expect(await screen.findByRole('alert')).toBeTruthy()
  fireEvent.click(screen.getByText(zh.refresh))
  expect(await screen.findByText('/profile/cache')).toBeTruthy()
  expect(screen.getByText(zh.filesPending)).toBeTruthy()
  expect(screen.getByText(zh.open).closest('button')?.disabled).toBe(true)
  expect(screen.queryByRole('alert')).toBeNull()
})

it('shows owner notices, opens the folder, and reports a failed preference update', async () => {
  const state = { protected: 2, available: true, directory: '/profile/cache', eligible: 0, archiveBytes: 0, bytes: 0, enabled: true, days: 7,
    archiveIncomplete: true, candidates: ['/project/analysis.py'], unavailable: ['/missing'], lanOnly: true }
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(state))
    .mockResolvedValueOnce(Response.json({ ...state, days: 14 }))
    .mockRejectedValueOnce(new Error('offline'))
  vi.stubGlobal('fetch', fetch)
  show()
  expect(await screen.findByText(zh.lanOnly)).toBeTruthy()
  expect(screen.getByText(zh.archiveIncomplete)).toBeTruthy()
  fireEvent.click(screen.getByText(zh.candidates))
  expect(screen.getByText('/project/analysis.py').closest('details')?.open).toBe(true)
  expect(screen.getByText('/missing')).toBeTruthy()
  fireEvent.click(screen.getByText(zh.open))
  await vi.waitFor(() => { expect(screen.getByRole('combobox').hasAttribute('disabled')).toBe(false) })
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '14' } })
  await vi.waitFor(() => { expect(screen.getByRole('checkbox').hasAttribute('disabled')).toBe(false) })
  fireEvent.click(screen.getByRole('checkbox'))
  expect(await screen.findByRole('alert')).toBeTruthy()
})

it.each([200, 403])('ignores the initial response after unmount (%i)', async (status) => {
  const pending = Promise.withResolvers<Response>()
  vi.stubGlobal('fetch', () => pending.promise)
  show()
  cleanup()
  pending.resolve(Response.json({}, { status }))
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(screen.queryByRole('alert')).toBeNull()
})

it.each(['failed', 'unavailable'] as const)('reports the file manager outcome %s', async (outcome) => {
  const state = { protected: 3, available: true, directory: '/profile/cache', eligible: 0, archiveBytes: 0, bytes: 1500000,
    enabled: true, days: 43, candidates: [], unavailable: [], lanOnly: false }
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(state)))
  show(outcome)
  expect(await screen.findByText(zh.filesProtected)).toBeTruthy()
  expect(screen.getByRole('combobox').querySelector('option:checked')?.textContent).toBe('43')
  expect(screen.getByText(zh.filesBytes).nextElementSibling?.textContent).toBe(
    (1.5).toLocaleString(undefined, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 }))
  fireEvent.click(screen.getByText(zh.open))
  expect((await screen.findByRole('alert')).textContent).toBe(outcome === 'failed' ? zh.openFailed : zh.openUnavailable)
})

it('offers a reset only for malformed preferences and shows archive usage after recovery', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 422 }))
    .mockResolvedValueOnce(Response.json({ candidates: [], unavailable: [], lanOnly: false, protected: 0, available: true,
      directory: '/profile/cache', eligible: 0, archiveBytes: 2400, bytes: 0, enabled: true, days: 7 }))
  vi.stubGlobal('fetch', fetch)
  show()
  fireEvent.click(await screen.findByText(zh.filesReset))
  expect((await screen.findByText(zh.filesArchive)).nextElementSibling?.textContent).toBe(
    (2.4).toLocaleString(undefined, { style: 'unit', unit: 'kilobyte', maximumFractionDigits: 1 }))
  expect(fetch).toHaveBeenLastCalledWith('north-workspace-files', { method: 'POST', headers: { 'x-north-workspace': 'reset' } })
  expect(screen.queryByRole('alert')).toBeNull()
})
