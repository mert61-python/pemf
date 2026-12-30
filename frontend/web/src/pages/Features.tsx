// Author: mertaygn, cglrgrkn
import { Link } from 'react-router-dom'
import type { ParseKeys } from 'i18next'
import { FEATURES, PATCH } from '../config'
import { ICONS } from '../components/Icons'
import AppScreenshots from '../components/AppScreenshots'
import LauncherMock from '../components/LauncherMock'
import { EkranGorseli, KabinNotu, SayfaBasi } from '../components/PageParts'
import { useTranslation } from 'react-i18next'

/** "Ekran ekran" bölümleri: her biri programın kendi ekranı (2.4.4, örnek kayıtlarla). Metin alanları katalog ANAHTARIDIR. */
const BOLUMLER = [
  { ad: 'manual', baslik: 'ozellikler.bolum.seans.baslik', metin: 'ozellikler.bolum.seans.metin', alt: 'ozellikler.bolum.seans.gorsel' },
  { ad: 'saved', baslik: 'ozellikler.bolum.kayitli.baslik', metin: 'ozellikler.bolum.kayitli.metin', alt: 'ozellikler.bolum.kayitli.gorsel' },
  { ad: 'demo', baslik: 'ozellikler.bolum.ogretici.baslik', metin: 'ozellikler.bolum.ogretici.metin', alt: 'ana.kisi.gosterim.gorsel' },
  { ad: 'history', baslik: 'ozellikler.bolum.hasta.baslik', metin: 'ozellikler.bolum.hasta.metin', alt: 'ozellikler.bolum.hasta.gorsel' },
  { ad: 'cat', baslik: 'ozellikler.bolum.kedi.baslik', metin: 'ozellikler.bolum.kedi.metin', alt: 'ana.kisi.sahip.gorsel' },
  { ad: 'aipro', baslik: 'ozellikler.bolum.aiPro.baslik', metin: 'ozellikler.bolum.aiPro.metin', alt: 'ozellikler.bolum.aiPro.gorsel' },
  { ad: 'experiment', baslik: 'ozellikler.bolum.deney.baslik', metin: 'ozellikler.bolum.deney.metin', alt: 'ana.kisi.arastirmaci.gorsel' },
] as const satisfies readonly { ad: string; baslik: ParseKeys; metin: ParseKeys; alt: ParseKeys }[]

/** Bölüm görüntüsünün eni: 12 sütunun 8'i, telefonda tam en. */
const BOLUM_SIZES = '(min-width: 1536px) 789px, (min-width: 1024px) 757px, calc(100vw - 40px)'

export default function Features() {
  const { t } = useTranslation()
  return (
    <>
      <SayfaBasi baslik={t('ozellikler.baslik')} giris={t('ozellikler.aciklama')} />

      <section className="bolum">
        <div className="mx-auto max-w-6xl 2xl:max-w-7xl px-5 sm:px-6">
          <h2>{t('ozellikler.kisaca')}</h2>
          <div className="mt-9 grid gap-x-12 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => {
              const Icon = ICONS[f.icon as keyof typeof ICONS]
              return (
                <div key={f.n}>
                  <h3 className="flex items-start gap-3">
                    <Icon className="h-6 w-6 shrink-0 text-primary" />
                    {f.title}
                  </h3>
                  <p className="mt-2 text-muted">{f.desc}</p>
                </div>
              )
            })}
          </div>
          <KabinNotu className="mt-10 max-w-3xl border-t border-border pt-6" />
        </div>
      </section>

      <section className="bolum bolum-derin">
        <div className="mx-auto max-w-6xl 2xl:max-w-7xl px-5 sm:px-6">
          <h2>{t('ozellikler.ekranEkran')}</h2>
          <div className="mt-10 space-y-14 lg:space-y-20">
            {BOLUMLER.map((b) => (
              <div key={b.ad} className="grid items-start gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
                <div>
                  <h3 className="text-3xl">{t(b.baslik)}</h3>
                  <p className="mt-3 max-w-xl text-muted">{t(b.metin)}</p>
                </div>
                <EkranGorseli ad={b.ad} en={1100} boy={616} sizes={BOLUM_SIZES} alt={t(b.alt)} />
              </div>
            ))}
          </div>
        </div>
      </section>

      <AppScreenshots />

      {/* Başlatıcı önizlemesi + yama notları */}
      <section className="bolum bolum-derin">
        <div className="mx-auto grid max-w-6xl 2xl:max-w-7xl items-center gap-12 px-5 sm:px-6 lg:grid-cols-2">
          <div>
            <h2>{t('ozellikler.masaustu.baslik')}</h2>
            <p className="mt-4 text-muted">
              {t('ozellikler.masaustu.aciklama')}
            </p>
            <div className="mt-8 border-t-2 border-border-strong pt-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-6">
                <h3>{t('ozellikler.masaustu.sonGuncelleme', { surum: PATCH.version })}</h3>
                <span className="text-base text-muted">{PATCH.date}</span>
              </div>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-muted marker:text-primary">
                {PATCH.notes.map((n) => <li key={n}>{n}</li>)}
              </ul>
            </div>
          </div>
          {/* [W adım 1 / ampirik-1] `min-w-0`: ızgara öğesinin OTOMATİK minimum genişliği (min-content)
              320 px telefonda parçayı 391 px'e şişirip SAYFAYI yatay kaydırılabilir yapıyordu. */}
          <div className="min-w-0 lg:pl-6">
            <LauncherMock />
          </div>
        </div>
      </section>

      <section className="bolum">
        <div className="mx-auto flex max-w-6xl 2xl:max-w-7xl flex-col items-start gap-8 px-5 sm:px-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2>{t('ozellikler.hazir.baslik')}</h2>
            <p className="mt-4 max-w-2xl text-muted">{t('ozellikler.hazir.aciklama')}</p>
          </div>
          <Link to="/download" className="btn-primary shrink-0 text-lg">{t('ortak.indirDugmesi')}</Link>
        </div>
      </section>
    </>
  )
}
