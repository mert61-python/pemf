// Author: mertaygn, cglrgrkn
/** Kayıt (2.4.5, Y839): son değişiklikler ve reddedilen denemeler, önce → sonra. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { adminCall, refusalText, type LogItem } from '../../lib/adminApi'
import { logActor, logChange, logTarget, logTitle, timeText } from '../../lib/adminText'
import type { Panel } from './usePanel'

export default function LogTab({ panel }: { panel: Panel }) {
  const { t } = useTranslation()
  const { reads, overview: { catalog } } = panel
  const [items, setItems] = useState<LogItem[]>([])
  /** Sıradaki sayfanın başı; null = daha eskisi yok, undefined = henüz okunmadı. */
  const [next, setNext] = useState<number | null>()
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  /** Yeniden okununca, o sırada beklenen daha eski sayfa atılır. */
  const latest = useRef(0)

  const read = useCallback(async (before: number | null) => {
    const mine = ++latest.current
    setReading(true)
    const r = await adminCall<{ items: LogItem[]; next: number | null }>('admin_log', { p_limit: 50, p_before: before })
    if (mine !== latest.current) return
    setReading(false)
    setError(r.ok ? '' : r.error)
    if (!r.ok) return
    setItems((old) => (before === null ? r.data.items : [...old, ...r.data.items]))
    setNext(r.data.next)
  }, [])
  useEffect(() => {
    void read(null)
  }, [read, reads])

  return (
    <div>
      <p className="max-w-3xl text-base text-muted">{t('admin.kayit.aciklama')}</p>
      {items.length > 0 && (
        <table className="mt-6 w-full table-fixed border-collapse text-left text-base max-md:block">
          <thead className="max-md:sr-only">
            <tr>
              <th scope="col" className="w-[14%] py-3 pr-4">{t('admin.kayit.zaman')}</th>
              <th scope="col" className="w-[20%] py-3 pr-4">{t('admin.kayit.kim')}</th>
              <th scope="col" className="w-[24%] py-3 pr-4">{t('admin.kayit.islem')}</th>
              <th scope="col" className="w-[20%] py-3 pr-4">{t('admin.kayit.kimde')}</th>
              <th scope="col" className="py-3">{t('admin.kayit.degisiklik')}</th>
            </tr>
          </thead>
          <tbody className="border-b border-border max-md:block">
            {items.map((i) => (
              <tr key={i.id} className="border-t border-border align-top max-md:block max-md:py-3">
                <td className="py-2 pr-4 text-muted max-md:block max-md:py-0">{timeText(i.at)}</td>
                <td className="py-2 pr-4 [overflow-wrap:anywhere] max-md:block max-md:py-0">{logActor(i)}</td>
                <td className="py-2 pr-4 font-bold max-md:block max-md:py-0">
                  {logTitle(i, catalog)}
                  {!i.ok && <span className="block font-normal text-danger">{t('admin.kayit.reddedildi', { neden: refusalText(i.code) })}</span>}
                </td>
                <td className="py-2 pr-4 [overflow-wrap:anywhere] max-md:block max-md:py-0">{logTarget(i)}</td>
                <td className="py-2 max-md:block max-md:py-0">{logChange(i, catalog)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {next !== undefined && items.length === 0 && <p className="mt-6 text-muted">{t('admin.kayit.yok')}</p>}
      {error && <p role="alert" className="mt-6 text-danger">{error}</p>}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        {!!next && (
          <button type="button" disabled={reading} onClick={() => void read(next)} className="btn-ghost dugme-kisa disabled:opacity-60">{t('admin.kayit.dahaEski')}</button>
        )}
        {reading && <p role="status" className="text-muted">{t('admin.okunuyor')}</p>}
      </div>
    </div>
  )
}
