/** Profile-local working file preferences and cleanup preview. */
import { useCallback, useEffect, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { OpenFolderOutcome } from './controller.ts'
import css from './SkillsSection.module.css'

interface Inventory {
  enabled: boolean
  days: number
  directory: string
  available: boolean
  protected: number
  bytes: number
  archiveBytes: number
  archiveIncomplete: boolean
  eligible: number
  removed: number
  candidates: string[]
  unavailable: string[]
  lanOnly: boolean
}

type Props = PropsRuntime<'settings.section'> & PropsLocale<'north.skills'> & InjectFace<{
  open: (directory: string) => Promise<OpenFolderOutcome>
}>

function storage(bytes: number): string {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte']
  let index = 0
  while (bytes >= 1000 && index < units.length - 1) {
    bytes /= 1000
    index++
  }
  return bytes.toLocaleString(undefined, { style: 'unit', unit: units[index], maximumFractionDigits: 1 })
}

class DamagedPreferences extends /* plain-error: only HTTP 422 offers a preference reset in this view */ Error {}

function requestError(error: unknown) {
  return error instanceof DamagedPreferences ? 'filesDamaged' : 'filesError'
}

async function request(action?: 'settings' | 'cleanup' | 'reset', settings?: Inventory): Promise<Inventory> {
  const response = await fetch('north-workspace-files', action ? {
    method: 'POST',
    headers: {
      'x-north-workspace': action,
      ...settings && { 'x-north-days': String(settings.days), 'x-north-enabled': String(settings.enabled) },
    },
  } : {})
  if (response.status === 422) throw new DamagedPreferences()
  if (!response.ok) throw /* plain-error: non-422 responses use the local retry state */ new Error(String(response.status))
  return await response.json() as Inventory
}

/**
 * Show the host-selected directory and ask for confirmation before cleaning expired entries.
 * @param props - Settings services and localized copy.
 * @returns Workspace preferences and storage actions.
 */
export function WorkspaceFiles({ t, open }: Props) {
  const [data, setData] = useState<Inventory>()
  const [busy, setBusy] = useState(true)
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState<'filesDamaged' | 'filesError' | 'openFailed' | 'openUnavailable'>()
  useEffect(() => {
    let live = true
    request().then((value) => { if (live) setData(value) }, (failure: unknown) => { if (live) setError(requestError(failure)) })
      .finally(() => { if (live) setBusy(false) })
    return () => { live = false }
  }, [])
  const run = useCallback(async (action?: 'settings' | 'cleanup' | 'reset' | { directory: string }, settings?: Inventory) => {
    setBusy(true)
    setError(undefined)
    setConfirm(false)
    try {
      if (typeof action === 'object') {
        const result = await open(action.directory)
        if (result !== 'opened') setError(result === 'unavailable' ? 'openUnavailable' : 'openFailed')
      } else setData(await request(action, settings))
    } catch (failure) {
      setError(requestError(failure))
    } finally {
      setBusy(false)
    }
  }, [open])
  const openDirectory = useCallback(() => void run(data), [data, run])
  const refresh = useCallback(() => void run(), [run])
  const cleanup = useCallback(() => void run('cleanup'), [run])
  const reset = useCallback(() => void run('reset'), [run])
  const ask = useCallback(() => { setConfirm(true) }, [])
  const cancel = useCallback(() => { setConfirm(false) }, [])
  return (
    <section className={css.section} aria-label={t('filesTitle')} aria-busy={busy}>
      <h2 className={css.heading}>{t('filesTitle')}</h2>
      <p className={css.intro}>{t('filesHelp')}</p>
      {data && <>
        {data.lanOnly && <p className={css.intro}>{t('lanOnly')}</p>}
        <div className={css.folder}>
          <div className={css.preferences}>
            <label className={css.actions}>
              <input type="checkbox" checked={data.enabled} disabled={busy}
                onChange={e => void run('settings', { ...data, enabled: e.target.checked })} />
              {t('filesEnabled')}
            </label>
            <label>{t('filesDays')}{' '}
              <select disabled={busy || !data.enabled} value={data.days}
                onChange={e => void run('settings', { ...data, days: Number(e.target.value) })}>
                {Array.from({ length: 90 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
              </select>
            </label>
          </div>
          <dl className={css.metrics}>
            <div><dt>{t('filesBytes')}</dt><dd>{storage(data.bytes)}</dd></div>
            <div><dt>{t('filesArchive')}</dt><dd>{storage(data.archiveBytes)}</dd></div>
            <div><dt>{t('filesEligible')}</dt><dd>{data.eligible}</dd></div>
            <div><dt>{t('filesProtected')}</dt><dd>{data.protected}</dd></div>
          </dl>
          {data.archiveIncomplete && <p role="status">{t('archiveIncomplete')}</p>}
          <code className={css.path}>{data.directory}</code>
          {!data.available && <p className={css.muted}>{t('filesPending')}</p>}
          <div className={css.fileActions}>
            <Button variant="outline" size="sm" disabled={busy || !data.available} onClick={openDirectory}>{t('open')}</Button>
            <Button variant="outline" size="sm" disabled={busy} onClick={refresh}>{t('refresh')}</Button>
            <Button variant="outline" size="sm" disabled={busy || confirm || !data.enabled || !data.eligible}
              onClick={ask}>{t('filesClean')}</Button>
          </div>
          {confirm && <div role="group" aria-label={t('filesConfirm')}>
            <p>{t('filesConfirm')} {t('filesEligible')} {data.eligible}</p>
            <div className={css.fileActions}>
              <Button variant="outline" size="sm" onClick={cancel}>{t('filesCancel')}</Button>
              <Button variant="primary" size="sm" onClick={cleanup}>{t('filesClean')}</Button>
            </div>
          </div>}
          {data.removed > 0 && <span role="status">{t('filesRemoved')} {data.removed}</span>}
        </div>
        {data.unavailable.length > 0 && <details className={css.notice}>
          <summary>{t('unavailable')}</summary>
          {data.unavailable.map(path => <div key={path} className={css.path}>{path}</div>)}
        </details>}
        {data.enabled && data.candidates.length > 0 && <details className={css.notice}>
          <summary>{t('candidates')}</summary>
          {data.candidates.map(path => <div key={path} className={css.path}>{path}</div>)}
        </details>}
      </>}
      {busy && <span role="status">{t('filesBusy')}</span>}
      {error && <p role="alert">{t(error)}</p>}
      {error === 'filesDamaged' && <Button variant="outline" size="sm" disabled={busy} onClick={reset}>{t('filesReset')}</Button>}
      {!data && <div><Button variant="outline" size="sm" disabled={busy} onClick={refresh}>{t('refresh')}</Button></div>}
    </section>
  )
}
