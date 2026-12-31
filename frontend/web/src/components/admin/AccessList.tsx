// Author: mertaygn, cglrgrkn
/**
 * Modül ya da analiz listesi (2.4.5, Y839). Üç kayıt biçimi vardır ve karışmaz: null = tamamı (sonradan eklenenler de) · [] = hiçbiri ·
 * dolu = yalnız yazılanlar. «Tamamı» ile «hiçbiri» iki ayrı düğmedir; boş seçim hiçbir zaman «tamamı» sayılmaz.
 */
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { For } from './shared'
import { useServerDraft } from './usePanel'

export type AccessItem = { code: string; name: string; available: boolean; group?: string }
export type AccessTexts = { all: string; none: string; stateAll: string; stateNone: string; on: string; off: string; missing: string }

export default function AccessList({ title, owner, items, saved, texts, busy, onSave }: {
  title: string
  owner: string
  items: AccessItem[]
  saved: string[] | null
  texts: AccessTexts
  busy: boolean
  onSave: (list: string[] | null) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const open = items.filter((i) => i.available)
  const given = saved ?? open.map((i) => i.code)
  const [draft, setDraft] = useServerDraft(given)
  const changed = (code: string) => draft.includes(code) !== given.includes(code)
  const state =
    saved === null
      ? texts.stateAll
      : saved.length === 0
        ? texts.stateNone
        : t('admin.liste.sayi', { sayi: open.filter((i) => saved.includes(i.code)).length, toplam: open.length })
  return (
    <div role="group" aria-labelledby={id}>
      <h4 id={id} className="font-baslik text-xl font-bold">{title}<For name={owner} /></h4>
      <p className="text-base text-muted">{state}</p>
      <ul className="mt-2 border-t border-border">
        {items.map((i, n) => (
          <li key={i.code} className="border-b border-border">
            {i.group && i.group !== items[n - 1]?.group && <p className="pt-3 text-base font-bold">{i.group}</p>}
            <label className={`flex min-h-11 items-center gap-x-3 py-1.5 text-base ${i.available ? 'cursor-pointer' : 'text-muted'}`}>
              <input
                type="checkbox" className="size-5 shrink-0 accent-primary" checked={i.available && draft.includes(i.code)} disabled={busy || !i.available}
                onChange={(e) => setDraft(e.target.checked ? [...draft, i.code] : draft.filter((c) => c !== i.code))}
              />
              {/* Dar ekranda işaret adın altına iner, üstüne binmez. */}
              <span className="flex min-w-0 flex-1 flex-wrap justify-between gap-x-3">
                <span>{i.name}</span>
                {!i.available ? (
                  <span><span aria-hidden="true">– </span>{texts.missing}</span>
                ) : changed(i.code) ? (
                  <span className="text-warning">{t('admin.liste.kaydedilmedi')}</span>
                ) : given.includes(i.code) ? (
                  <span className="text-success"><span aria-hidden="true">✓ </span>{texts.on}</span>
                ) : (
                  <span className="text-danger"><span aria-hidden="true">✕ </span>{texts.off}</span>
                )}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button" disabled={busy || !items.some((i) => changed(i.code))} className="btn-primary dugme-kisa disabled:opacity-60"
          onClick={() => onSave(items.filter((i) => draft.includes(i.code)).map((i) => i.code))}
        >
          {t('admin.liste.kaydet')}<For name={`${owner}, ${title}`} />
        </button>
        <button type="button" disabled={busy || saved === null} onClick={() => onSave(null)} className="btn-ghost dugme-kisa disabled:opacity-60">
          {texts.all}<For name={`${owner}, ${title}`} />
        </button>
        <button type="button" disabled={busy || saved?.length === 0} onClick={() => onSave([])} className="btn-ghost dugme-kisa disabled:opacity-60">
          {texts.none}<For name={`${owner}, ${title}`} />
        </button>
      </div>
    </div>
  )
}
