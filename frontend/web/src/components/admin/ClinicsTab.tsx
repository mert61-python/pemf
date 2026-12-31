// Author: mertaygn, cglrgrkn
/** Klinikler (2.4.5, Y839): kur, ara, adını değiştir, etkinleştir / kapat; satırdan modüllerine ve kullanıcılarına geçilir. */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Clinic } from '../../lib/adminApi'
import { ConfirmButton, Field, For } from './shared'
import { useServerDraft, type Panel } from './usePanel'

/** Aramada büyük / küçük harf ve Türkçe harf ayrımı yok: «YEŞİL», «YESIL» ve «yesil» aynı. */
const fold = (s: string) => s.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i')

function NewClinic({ panel }: { panel: Panel }) {
  const { t } = useTranslation()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const ad = name.trim()
    const eposta = email.trim()
    const created = await panel.run<{ admin: 'added' | 'invited' }>(
      'admin_clinic_create', { p_name: ad, p_admin_email: eposta }, ad,
      (r) => (r.admin === 'added' ? t('admin.klinik.kuruldu', { ad, eposta }) : t('admin.klinik.kurulduCagri', { ad, eposta })),
      { already_member: t('admin.klinik.zatenVar') }, // bugünkü her kullanıcının kişisel kliniği vardır: yenisi kurulmaz, adı değiştirilir
    )
    if (!created) return
    setName('')
    setEmail('')
  }
  return (
    <form onSubmit={submit} className="card max-w-3xl space-y-4 p-5" data-testid="klinik-kur">
      <h2 className="text-2xl">{t('admin.klinik.kur')}</h2>
      <Field label={t('admin.klinik.ad')}>
        {(id) => <input id={id} className="input min-h-11" value={name} maxLength={120} required autoComplete="off" onChange={(e) => setName(e.target.value)} />}
      </Field>
      <Field label={t('admin.klinik.yonetici')} note={t('admin.klinik.yoneticiNotu')}>
        {(id, noteId) => (
          <input
            id={id} aria-describedby={noteId} type="email" className="input min-h-11" value={email} required autoComplete="off"
            onChange={(e) => setEmail(e.target.value)}
          />
        )}
      </Field>
      <button type="submit" disabled={panel.busy} className="btn-primary disabled:opacity-60">{t('admin.klinik.kurDugmesi')}</button>
    </form>
  )
}

function Rename({ panel, clinic, onDone }: { panel: Panel; clinic: Clinic; onDone: () => void }) {
  const { t } = useTranslation()
  const [name, setName] = useServerDraft(clinic.name)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (await panel.run('admin_clinic_rename', { p_clinic: clinic.id, p_name: name.trim() }, name.trim())) onDone()
  }
  return (
    <form onSubmit={submit} className="mt-3 flex max-w-xl flex-wrap items-end gap-3" data-testid="klinik-ad">
      <div className="min-w-0 flex-1 basis-60">
        <Field label={t('admin.klinik.yeniAd')}>
          {(id) => <input id={id} className="input min-h-11" value={name} maxLength={120} required autoComplete="off" onChange={(e) => setName(e.target.value)} />}
        </Field>
      </div>
      <button type="submit" disabled={panel.busy} className="btn-primary dugme-kisa disabled:opacity-60">{t('admin.klinik.adiKaydet')}</button>
      <button type="button" onClick={onDone} className="btn-ghost dugme-kisa">{t('admin.vazgec')}</button>
    </form>
  )
}

function ClinicRow({ panel, clinic }: { panel: Panel; clinic: Clinic }) {
  const { t } = useTranslation()
  const [renaming, setRenaming] = useState(false)
  const openToAll = new Set(panel.overview.catalog.modules.filter((m) => m.open_to_all).map((m) => m.code))
  const setActive = (active: boolean) => void panel.run('admin_clinic_set_active', { p_clinic: clinic.id, p_active: active }, clinic.name)
  return (
    <li className="border-t border-border py-5" data-testid={`klinik-${clinic.id}`}>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h3 className="min-w-0 break-words">{clinic.name}</h3>
        <p className={clinic.active ? 'text-success' : 'text-danger'}>{clinic.active ? t('admin.klinik.etkin') : t('admin.klinik.kapali')}</p>
      </div>
      <p className="mt-1 break-words text-base text-muted">
        {clinic.admins.length ? t('admin.klinik.yoneticiler', { liste: clinic.admins.join(', ') }) : t('admin.klinik.yoneticisiz')}
      </p>
      <p className="mt-1 flex flex-wrap gap-x-5 text-base text-muted">
        <span>{t('admin.klinik.calisan', { sayi: clinic.members })}</span>
        <span>{t('admin.klinik.cagri', { sayi: clinic.invites })}</span>
        <span>{t('admin.klinik.acikModul', { sayi: clinic.modules.filter((m) => m.state === 'open' && !openToAll.has(m.code)).length })}</span>
      </p>
      {renaming ? (
        <Rename panel={panel} clinic={clinic} onDone={() => setRenaming(false)} />
      ) : (
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="button" onClick={() => panel.go({ tab: 'modules', clinicId: clinic.id })} className="btn-ghost dugme-kisa">
            {t('admin.klinik.modulleri')}<For name={clinic.name} />
          </button>
          <button type="button" onClick={() => panel.go({ tab: 'users', clinicId: clinic.id })} className="btn-ghost dugme-kisa">
            {t('admin.klinik.kisileri')}<For name={clinic.name} />
          </button>
          <button type="button" onClick={() => setRenaming(true)} className="btn-ghost dugme-kisa">
            {t('admin.klinik.adiDegistir')}<For name={clinic.name} />
          </button>
          {clinic.active ? (
            <ConfirmButton
              panel={panel} label={t('admin.klinik.kapat')} name={clinic.name} question={t('admin.klinik.kapatSorusu', { ad: clinic.name })}
              onConfirm={() => setActive(false)}
            />
          ) : (
            <button type="button" disabled={panel.busy} onClick={() => setActive(true)} className="btn-primary dugme-kisa disabled:opacity-60">
              {t('admin.klinik.ac')}<For name={clinic.name} />
            </button>
          )}
        </div>
      )}
    </li>
  )
}

export default function ClinicsTab({ panel }: { panel: Panel }) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const { clinics } = panel.overview
  const found = clinics.filter((c) => [c.name, ...c.admins].some((s) => fold(s).includes(fold(query.trim()))))
  return (
    <div className="space-y-8">
      <NewClinic panel={panel} />
      {clinics.length === 0 ? (
        <p className="text-muted">{t('admin.klinik.yok')}</p>
      ) : (
        <section aria-labelledby="klinik-listesi">
          <h2 id="klinik-listesi" className="text-2xl">{t('admin.sekme.klinikler')}</h2>
          <div className="mb-4 mt-4 max-w-xl">
            <Field label={t('admin.klinik.ara')}>
              {(id) => <input id={id} type="search" className="input min-h-11" value={query} onChange={(e) => setQuery(e.target.value)} />}
            </Field>
            <p role="status" className="mt-1.5 text-base text-muted">{t('admin.klinik.sayi', { sayi: found.length, toplam: clinics.length })}</p>
          </div>
          <ul className="border-b border-border">{found.map((c) => <ClinicRow key={c.id} panel={panel} clinic={c} />)}</ul>
        </section>
      )}
    </div>
  )
}
