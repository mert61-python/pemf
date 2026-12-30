// Author: mertaygn, cglrgrkn
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { MODULES, CLIENT_BASE_MB, FREE_MODE } from '../config'
import { Check } from './Icons'
import { tl } from '../lib/cash'
import { useTranslation } from 'react-i18next'


/** Kullanım profili tahmin aracı. Gerçek seçim CLIENT İÇİNDE yapılır; burada
 *  kullanıcı seçtikçe tahmini indirme boyutu + varsa eklenti ücretini gösterir.
 *  Ev Sahibi & Veteriner seviyeye dahil; Araştırma ücretli eklentidir. */
export default function PackageBuilder() {
  const { t } = useTranslation()
  const [sel, setSel] = useState<Set<string>>(new Set(['home', 'vet']))

  const toggle = (id: string) =>
    setSel((prev) => {
      const n = new Set(prev)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })

  const chosen = MODULES.filter((m) => sel.has(m.id))
  const gb = chosen.reduce((s, m) => s + m.sizeGB, 0) + CLIENT_BASE_MB / 1024
  const addon = chosen.reduce((s, m) => s + m.addonMonthly, 0)

  return (
    <div>
      <div className="grid gap-5 md:grid-cols-3">
        {MODULES.map((m) => {
          const on = sel.has(m.id)
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => toggle(m.id)}
              aria-pressed={on}
              className={`card relative flex min-w-0 flex-col justify-start p-6 text-left transition-colors ${
                on ? 'border-primary' : 'hover:border-border-strong'
              }`}
            >
              {/* YS1h (26-11): `min-w-0` — ızgara öğesi (düğme) varsayılan `min-width: auto` ile içeriğinden dar OLAMIYORDU; Linux yazı
                  tipi ölçüleriyle EN kart 320 px'te 331 px oldu, sayfa yatay taştı (site-ci 0cf83c06; Windows'ta görünmez). */}
              {/* [W adım 8 / site-8] Rozet `absolute right-4 top-4` idi: dar kartta başlığın
                  ÜSTÜNE biniyordu (320 px'te başlık 81-244, rozet 224-283 → 20 px çakışma).
                  Artık başlık satırının AKIŞINDA; başlık min-w-0 ile daralır, rozet shrink-0.
                  WS3 (30-12): ad tek sözcükse (EN "Veterinarian") daralamıyor, 768-820 px'te rozet yine üstüne biniyordu —
                  sığmayınca rozet alt satıra iner (`flex-wrap`; kutu + ad tek öbek, `flex-auto` = öbek adın boyu kadar ister). */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="flex min-w-0 flex-auto items-center gap-3">
                  <span
                    className={`grid h-6 w-6 shrink-0 place-items-center rounded-md border transition-colors ${
                      on ? 'border-primary bg-primary text-primary-fg' : 'border-border-strong text-transparent'
                    }`}
                  >
                    <Check className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1 text-lg font-bold">{m.name}</span>
                </span>
                {m.recommended && (
                  <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-sm font-bold text-primary">
                    {t('indirme.paket.onerilen')}
                  </span>
                )}
              </div>
              <p className="mt-3 text-base text-muted">{m.tagline}</p>

              <div className="mt-4 flex flex-wrap items-center gap-x-2.5 text-base">
                <span className="font-semibold text-fg">≈ {m.sizeGB.toFixed(1)} GB</span>
                <span className="text-muted">·</span>
                {m.included ? (
                  <span className="font-semibold text-success">{t('indirme.paket.planaDahil')}</span>
                ) : (
                  <span className="font-semibold text-primary">{t('indirme.paket.aylikEklentiEk', { tutar: tl(m.addonMonthly) })}</span>
                )}
              </div>

              <ul className="mt-4 space-y-2 border-t border-border pt-4">
                {m.includes.map((f, i) => (
                  <li key={i} className="flex gap-2 text-base leading-snug text-muted">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    {f}
                  </li>
                ))}
              </ul>
            </button>
          )
        })}
      </div>

      {/* Canlı özet */}
      <div className="card mt-6 flex flex-col items-center justify-between gap-4 p-6 sm:flex-row">
        <div className="flex flex-wrap items-center gap-x-10 gap-y-3 text-base">
          <div>
            <div className="text-sm text-muted">{t('indirme.paket.seciliProfil')}</div>
            <div className="text-xl font-bold">{chosen.length || '—'}</div>
          </div>
          <div>
            <div className="text-sm text-muted">{t('indirme.paket.tahminiIndirme')}</div>
            <div className="text-xl font-bold">≈ {gb.toFixed(1)} GB</div>
          </div>
          <div>
            <div className="text-sm text-muted">{t('indirme.paket.aylikEklenti')}</div>
            <div className="text-xl font-bold text-primary">
              {addon === 0 ? t('indirme.paket.yokDahil') : t('indirme.paket.ayArti', { tutar: tl(addon) })}
            </div>
          </div>
        </div>
        <Link to="/download" className="btn-primary shrink-0">
          {t('ortak.indirDugmesi')}
        </Link>
      </div>

      <p className="mt-4 text-base text-muted">
        {t('indirme.paket.boyutAciklama', { gb: (CLIENT_BASE_MB / 1024).toFixed(1) })}{' '}
        {t('indirme.paket.secimOnce')}<span className="font-bold text-fg">{t('indirme.paket.secimVurgu')}</span>{t('indirme.paket.secimSonra')}{' '}
        {FREE_MODE
          ? t('indirme.paket.testUcretsiz')
          : t('indirme.paket.planaDahilNotu')}
      </p>
    </div>
  )
}
