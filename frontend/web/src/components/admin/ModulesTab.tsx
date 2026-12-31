// Author: mertaygn, cglrgrkn
/** Klinik modülleri (2.4.5, Y839): modülü son günüyle ya da süresiz aç, son gününü değiştir, kapat. */
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { Clinic, ClinicModule } from '../../lib/adminApi'
import { moduleStateText, nameOf, today } from '../../lib/adminText'
import { ClinicPicker, ConfirmButton, Field, For } from './shared'
import { useServerDraft, type Panel } from './usePanel'

function ModuleRow({ panel, clinic, module }: { panel: Panel; clinic: Clinic; module: ClinicModule }) {
  const { t } = useTranslation()
  const { modules } = panel.overview.catalog
  const name = nameOf(modules, module.code)
  const openToAll = modules.some((m) => m.code === module.code && m.open_to_all)
  const open = module.state === 'open'
  // Süresi bitmiş ya da kapatılmış modülde eski gün önerilmez: sunucu geçmiş günü reddeder.
  const saved = open ? (module.until ?? '') : ''
  const [until, setUntil] = useServerDraft(saved, `${module.state} ${saved}`)
  const box = useRef<HTMLInputElement>(null)
  const what = `${clinic.name}, ${name}`
  const save = (p_open: boolean) =>
    void panel.run('admin_set_clinic_module', { p_clinic: clinic.id, p_module: module.code, p_open, p_until: (p_open && until) || null }, what)
  function openIt() {
    // Yarım yazılan tarihte kutu boş görünür; «süresiz» sanılıp açılmasın.
    if (box.current?.validity?.badInput) panel.setNotice({ ok: false, text: t('admin.sonuc.olmadi', { ne: what, neden: t('admin.modul.tarihEksik') }) })
    else save(true)
  }
  const label = open
    ? until ? t('admin.modul.gunuKaydet') : t('admin.modul.suresizYap')
    : until ? t('admin.modul.tariheKadarAc') : t('admin.modul.suresizAc')
  return (
    <li className="grid gap-x-8 gap-y-3 border-t border-border py-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]" data-testid={`modul-${module.code}`}>
      <div>
        <h3>{name}</h3>
        <p className={`mt-1 text-base ${open ? 'text-success' : module.state === 'none' ? 'text-muted' : 'text-danger'}`}>
          {moduleStateText(module, openToAll)}
        </p>
      </div>
      {!openToAll && (
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('admin.modul.bitis')}>
            {(id) => (
              <input ref={box} id={id} type="date" min={today()} className="input min-h-11" value={until} onChange={(e) => setUntil(e.target.value)} />
            )}
          </Field>
          <button type="button" disabled={panel.busy || (open && until === saved)} onClick={openIt} className="btn-primary dugme-kisa disabled:opacity-60">
            {label}<For name={name} />
          </button>
          {open && (
            <ConfirmButton
              panel={panel} label={t('admin.modul.kapat')} name={name} question={t('admin.modul.kapatSorusu', { klinik: clinic.name, modul: name })}
              onConfirm={() => save(false)}
            />
          )}
        </div>
      )}
    </li>
  )
}

export default function ModulesTab({ panel }: { panel: Panel }) {
  const { clinic } = panel
  return (
    <div className="space-y-8">
      <ClinicPicker panel={panel} />
      {clinic && (
        <ul key={clinic.id} className="border-b border-border">
          {clinic.modules.map((m) => <ModuleRow key={m.code} panel={panel} clinic={clinic} module={m} />)}
        </ul>
      )}
    </div>
  )
}
