// Author: mertaygn, cglrgrkn
/**
 * Yönetim sayfasının durumu (2.4.5, Y839). Kurallar:
 *  - ekranda yalnız sunucudan OKUNAN değer durur; değişiklikten sonra yeniden okunur, sonuç yazısı da sunucunun yanıtındandır,
 *  - aynı anda tek değişiklik gider,
 *  - geç gelen eski yanıt (klinik değişti, yeniden okundu) yenisinin üstüne yazılmaz.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { adminCall, type Clinic, type Overview, type Team } from '../../lib/adminApi'

export type Tab = 'clinics' | 'modules' | 'parts' | 'users' | 'roles' | 'log'
export type Notice = { ok: boolean; text: string }
type View = { tab: Tab; clinicId: string }

/** Sunucudan okunan tek değer: en son istenen yanıt kalır. `load` okunabildi mi döner. */
export function useServerValue<T>() {
  const [value, setValue] = useState<T | null>(null)
  const [error, setError] = useState('')
  const latest = useRef(0)
  const load = useCallback(async (fn: string, args?: Record<string, unknown>): Promise<boolean> => {
    const mine = ++latest.current
    const r = await adminCall<T>(fn, args)
    if (mine === latest.current) {
      if (r.ok) setValue(r.data)
      setError(r.ok ? '' : r.error)
    }
    return r.ok
  }, [])
  const clear = useCallback(() => {
    latest.current++
    setValue(null)
    setError('')
  }, [])
  return { value, error, load, clear }
}

/** Kutuların kaydedilmemiş hâli: sunucudaki değer (ya da `key`) değişince ona döner. */
export function useServerDraft<T>(server: T, key = JSON.stringify(server)): [T, (v: T) => void] {
  const [seen, setSeen] = useState(key)
  const [draft, setDraft] = useState(server)
  if (seen !== key) {
    setSeen(key)
    setDraft(server)
  }
  return [draft, setDraft]
}

export function usePanel() {
  const { t } = useTranslation()
  const { value: overview, error: overviewError, load: loadOverview } = useServerValue<Overview>()
  const { value: team, error: teamError, load: loadTeam, clear: clearTeam } = useServerValue<Team>()
  const [view, setView] = useState<View>({ tab: 'clinics', clinicId: '' })
  /** Yanıt beklerken bölüm ya da klinik değişebilir; yeniden okuma o anki görünümü okur. */
  const now = useRef(view)
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  /** Kaç kez yeniden okundu: kendi verisini okuyan bölüm (kayıt) bununla tazelenir. */
  const [reads, setReads] = useState(0)

  useEffect(() => {
    void loadOverview('admin_overview')
  }, [loadOverview])

  const readTeam = () => (now.current.tab === 'users' && now.current.clinicId ? loadTeam('admin_team_get', { p_clinic: now.current.clinicId }) : true)
  async function reload(): Promise<boolean> {
    const read = await Promise.all([loadOverview('admin_overview'), readTeam()])
    setReads((n) => n + 1)
    return read.every(Boolean)
  }

  function go(next: Partial<View>) {
    now.current = { ...now.current, ...next }
    setView(now.current)
    setNotice(null)
    clearTeam()
    void readTeam()
  }

  /**
   * Değişikliği gönderir, sonra yeniden okur. `what`: iletide neyin değiştiği; `done`: olağan «Kaydedildi» yerine yazılacak cümle;
   * `refused`: bu düğmede ne yapılacağı başka olan ret kodlarının cümlesi (ötekiler olağan cümleyle).
   */
  async function run<T>(
    fn: string, args: Record<string, unknown>, what: string, done?: (data: T) => string, refused?: Record<string, string>,
  ): Promise<boolean> {
    if (sending.current) return false
    sending.current = true
    setBusy(true)
    setNotice(null)
    const r = await adminCall<T & { changed?: boolean }>(fn, args)
    const read = await reload()
    let text: string
    if (r.ok) {
      text = done ? done(r.data) : r.data.changed ? t('admin.sonuc.kaydedildi', { ne: what }) : t('admin.sonuc.degismedi', { ne: what })
      if (!read) text += `. ${t('admin.hata.okunamadi')}`
    } else {
      const neden = !r.noReply ? (refused?.[r.code ?? ''] ?? r.error) : read ? t('admin.hata.yanitYok') : t('admin.hata.belirsiz')
      text = t('admin.sonuc.olmadi', { ne: what, neden })
    }
    setNotice({ ok: r.ok, text })
    sending.current = false
    setBusy(false)
    return r.ok
  }

  const clinic: Clinic | undefined = overview?.clinics.find((c) => c.id === view.clinicId)
  return { overview, overviewError, team, teamError, ...view, clinic, busy, notice, setNotice, reads, go, reload, run }
}

/** Bölümlerin aldığı: genel durum okunmuştur. */
export type Panel = Omit<ReturnType<typeof usePanel>, 'overview'> & { overview: Overview }
