// Author: mertaygn, cglrgrkn
/** Yönetim bölümlerinin ortak parçaları (2.4.5, Y839): klinik seçici, onaylı düğme, etiketli kutu. */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Panel } from './usePanel'

export function Field({ label, note, children }: { label: string; note?: string; children: (id: string, noteId?: string) => ReactNode }) {
  const id = useId()
  const noteId = note ? `${id}-not` : undefined
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-base font-bold">{label}</label>
      {children(id, noteId)}
      {note && <p id={noteId} className="mt-1.5 text-base text-muted">{note}</p>}
    </div>
  )
}

export function ClinicPicker({ panel }: { panel: Panel }) {
  const { t } = useTranslation()
  return (
    <div className="max-w-xl">
      <Field label={t('admin.secici.klinik')}>
        {(id) => (
          <select id={id} className="input min-h-11" value={panel.clinicId} onChange={(e) => panel.go({ clinicId: e.target.value })}>
            <option value="">{t('admin.secici.secin')}</option>
            {panel.overview.clinics.map((c) => (
              <option key={c.id} value={c.id}>{c.active ? c.name : t('admin.secici.kapali', { ad: c.name })}</option>
            ))}
          </select>
        )}
      </Field>
      {!panel.clinic && <p className="mt-4 text-muted">{t('admin.secici.once')}</p>}
    </div>
  )
}

/** Düğmenin görünen yazısı kısa kalır, ekran okuyucu neye ait olduğunu da okur. */
export const For = ({ name }: { name: string }) => <span className="sr-only">: {name}</span>

/** İlk basış yalnız sorar; odak soruyla birlikte «Vazgeç»e geçer, vazgeçince düğmeye döner. Önceki ileti kalkar: sorunun üstünü örtmesin. */
export function ConfirmButton({ panel, label, name, question, onConfirm }: {
  panel: Panel
  label: string
  name: string
  question: string
  onConfirm: () => void
}) {
  const { t } = useTranslation()
  const { busy, setNotice } = panel
  const [asking, setAsking] = useState(false)
  const cancel = useRef<HTMLButtonElement>(null)
  const start = useRef<HTMLButtonElement>(null)
  const asked = useRef(false)
  useEffect(() => {
    if (asking) cancel.current?.focus()
    else if (asked.current) start.current?.focus()
    asked.current = asking
  }, [asking])
  if (!asking) {
    return (
      <button ref={start} type="button" disabled={busy} onClick={() => { setNotice(null); setAsking(true) }} className="btn-ghost dugme-kisa disabled:opacity-60">
        {label}<For name={name} />
      </button>
    )
  }
  return (
    <div role="group" aria-label={question} className="card w-full p-4">
      <p className="text-base">{question}</p>
      <div className="mt-3 flex flex-wrap gap-3">
        <button ref={cancel} type="button" onClick={() => setAsking(false)} className="btn-ghost dugme-kisa">{t('admin.vazgec')}</button>
        <button type="button" disabled={busy} onClick={() => { setAsking(false); onConfirm() }} className="btn-danger dugme-kisa disabled:opacity-60">{label}</button>
      </div>
    </div>
  )
}
