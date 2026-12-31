// Author: mertaygn, cglrgrkn
/**
 * /admin — yönetim sayfası (2.4.5, Y839). Yalnız sistem yöneticisi görür; öteki herkes, girişsiz kişi ve veri tabanı işlevleri canlıda yokken
 * herkes olağan «sayfa bulunamadı»yı görür. Menüde ve site haritasında yoktur. Yetkiyi her çağrıda sunucu ayrıca denetler.
 */
import { useEffect, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import ClinicsTab from '../components/admin/ClinicsTab'
import LogTab from '../components/admin/LogTab'
import ModulesTab from '../components/admin/ModulesTab'
import PartsTab from '../components/admin/PartsTab'
import RolesTab from '../components/admin/RolesTab'
import UsersTab from '../components/admin/UsersTab'
import { usePanel, type Panel, type Tab } from '../components/admin/usePanel'
import { useAuth } from '../context/AuthContext'
import { isPlatformAdmin } from '../lib/adminApi'
import NotFound from './NotFound'

/** Yanıt gelmediyse bu kadar sonra yeniden sorulur. */
export const RETRY_MS = 10_000

const TABS = [
  { id: 'clinics', label: 'admin.sekme.klinikler', Body: ClinicsTab },
  { id: 'modules', label: 'admin.sekme.moduller', Body: ModulesTab },
  { id: 'parts', label: 'admin.sekme.analizler', Body: PartsTab },
  { id: 'users', label: 'admin.sekme.kullanicilar', Body: UsersTab },
  { id: 'roles', label: 'admin.sekme.roller', Body: RolesTab },
  { id: 'log', label: 'admin.sekme.kayit', Body: LogTab },
] as const satisfies readonly { id: Tab; label: string; Body: (p: { panel: Panel }) => unknown }[]

function AdminPanel() {
  const { t } = useTranslation()
  const panel = usePanel()
  const { overview, overviewError, tab, notice } = panel

  /** Ok tuşları bölümler arasında gezer (WAI-ARIA sekme düzeni). */
  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    const at = TABS.findIndex((x) => x.id === tab)
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: TABS.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    const { id } = TABS[(to + TABS.length) % TABS.length]
    panel.go({ tab: id })
    document.getElementById(`bolum-${id}`)?.focus()
  }

  const { Body } = TABS.find((x) => x.id === tab)!
  return (
    <section className="mx-auto max-w-6xl px-5 py-12 scheme-dark sm:px-6 [&_:is(button,input,select,summary)]:scroll-mb-28">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1>{t('admin.baslik')}</h1>
        <button type="button" onClick={() => void panel.reload()} className="btn-ghost dugme-kisa">{t('admin.yenile')}</button>
      </div>
      {overviewError && <p role="alert" className="mt-4 text-danger">{overviewError}</p>}
      {!overview && !overviewError && <p role="status" className="mt-4 text-muted">{t('admin.okunuyor')}</p>}
      {overview && (
        <>
          <p className="mt-4 max-w-3xl text-muted">{overview.lock ? t('admin.kilitAcik', { gun: overview.grace_days }) : t('admin.kilitKapali')}</p>
          <div role="tablist" aria-label={t('admin.bolumler')} className="mt-8 flex flex-wrap gap-x-1 border-b border-border">
            {TABS.map(({ id, label }) => (
              <button
                key={id} id={`bolum-${id}`} type="button" role="tab" aria-selected={tab === id} aria-controls="bolum" tabIndex={tab === id ? 0 : -1}
                onClick={() => panel.go({ tab: id })} onKeyDown={onKeyDown}
                className={`-mb-px min-h-11 border-b-2 px-3 text-base ${tab === id ? 'border-primary' : 'border-transparent text-muted hover:text-fg'}`}
              >
                {t(label)}
              </button>
            ))}
          </div>
          <div id="bolum" role="tabpanel" aria-labelledby={`bolum-${tab}`} className="pt-8">
            <Body panel={{ ...panel, overview }} />
          </div>
        </>
      )}
      {/* Sonuç yazısı, basılan düğme nerede olursa olsun ekranda kalır; kapatılana ya da yeni işe dek durur. */}
      <div aria-live="polite" className="sticky bottom-4 z-20 mt-8">
        {panel.busy && <p className="card px-5 py-4">{t('admin.bekleyin')}</p>}
        {notice && (
          <div className={`card flex items-start justify-between gap-4 px-5 py-3 ${notice.ok ? 'text-success' : 'text-danger'}`}>
            <p className="min-w-0 self-center break-words">{notice.text}</p>
            <button type="button" onClick={() => panel.setNotice(null)} className="bag shrink-0 text-base text-fg">{t('admin.iletiyiKapat')}</button>
          </div>
        )}
      </div>
    </section>
  )
}

export default function Admin() {
  const { t } = useTranslation()
  const { session, loading } = useAuth()
  const user = session?.user?.id
  /** Kimin için ne yanıt geldi: hesap değişince eski yanıt sayılmaz. */
  const [answer, setAnswer] = useState<{ user: string; admin: boolean } | null>(null)
  useEffect(() => {
    if (!user) return
    let current = true
    let retry: ReturnType<typeof setTimeout> | undefined
    const ask = async () => {
      const admin = await isPlatformAdmin()
      if (!current) return
      setAnswer({ user, admin: admin === true })
      if (admin === null) retry = setTimeout(() => void ask(), RETRY_MS)
    }
    void ask()
    return () => {
      current = false
      clearTimeout(retry)
    }
  }, [user])

  const known = !!user && answer?.user === user
  const admin = known && answer.admin
  useEffect(() => {
    // Bilinmeyen yolun başlığı «Sayfa bulunamadı»dır (`lib/pageMeta.ts`); gerçek adı yalnız yönetici görür, çıkınca geri gelir.
    if (!admin) return
    document.title = t('ortak.sayfa.alt', { sayfa: t('admin.baslik') })
    return () => {
      document.title = t('ortak.sayfa.alt', { sayfa: t('bulunamadi.baslik') })
    }
  }, [admin, t])

  if (admin) return <AdminPanel key={user} />
  if (loading || (user && !known)) return <div className="min-h-[60vh]" />
  return <NotFound />
}
