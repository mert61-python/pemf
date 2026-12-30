// Author: mertaygn, cglrgrkn
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BRAND, CLIENT, FREE_MODE, LAUNCHER_STEPS, PLANS } from '../config'
import { planKisaFiyat } from '../lib/planPrice'
import DownloadButtons from '../components/DownloadButtons'
import CabinDrawing from '../components/CabinDrawing'
import { EkranGorseli, KabinNotu, Levha, type LevhaSatiri } from '../components/PageParts'
import { useTranslation } from 'react-i18next'

/** "Kabininiz var mı?" sorusunun altındaki bir ziyaretçi türü: ne yapabileceği + programın o ekranı. */
function Kisi({ baslik, metin, children }: { baslik: string; metin: string; children: ReactNode }) {
  return (
    <div>
      <h4 className="font-baslik text-2xl leading-tight font-bold">{baslik}</h4>
      <p className="mt-2 mb-5 max-w-xl text-muted">{metin}</p>
      {children}
    </div>
  )
}

/** Seans ekranının altındaki üç madde (katalog anahtarları). */
const SEANS_MADDELERI = [
  { baslik: 'ana.seans.kalan.baslik', metin: 'ana.seans.kalan.metin' },
  { baslik: 'ana.seans.dur.baslik', metin: 'ana.seans.dur.metin' },
  { baslik: 'ana.seans.bobin.baslik', metin: 'ana.seans.bobin.metin' },
] as const

/** "Kabininiz var mı?" altındaki görüntülerin eni: iki sütun, telefonda tam en. */
const KISI_SIZES = '(min-width: 1536px) 568px, (min-width: 1024px) 544px, calc(100vw - 40px)'

export default function Home() {
  const { t } = useTranslation()
  const yakinda = [CLIENT.downloads.macos, CLIENT.downloads.linux].filter((d) => !d.ready).map((d) => d.label)

  /* FİYAT TEK KAYNAK + FREE_MODE (metin denetimi 2026-08-20): tutar burada YAZILMAZ; ücretsiz dönemde durum, satış açılınca
     `config.PLANS`ten gelen kısa fiyat gösterilir — iki sayfa birbirini yalanlamasın. */
  const satirlar: LevhaSatiri[] = [
    { ad: t('ana.bilin.kabin'), deger: <KabinNotu /> },
    {
      ad: t('ana.bilin.ucret'),
      deger: FREE_MODE
        ? t('ana.bilin.ucretTest')
        : PLANS.filter((p) => p.paid).map((p) => <span key={p.tier} className="block">{p.name}: {planKisaFiyat(p)}</span>),
    },
    {
      ad: t('ana.bilin.bilgisayar'),
      deger: [CLIENT.downloads.windows.os, t('indirme.gereksinim.ram'), t('indirme.gereksinim.disk')].map((s) => <span key={s} className="block">{s}</span>),
    },
    { ad: t('ana.bilin.telefon'), deger: CLIENT.downloads.android.os },
    // Hazır olmayan platformlar yalnız "Yakında" der (tarih / sürüm sözü yok); hepsi hazırsa satır çizilmez.
    ...[yakinda.join(', ')].filter(Boolean).map((ad) => ({ ad, deger: t('indirme.yakinda') })),
    { ad: t('ana.bilin.internet'), deger: t('ana.bilin.internetMetni') },
    { ad: t('ana.bilin.kayitlar'), deger: t('ana.bilin.kayitlarMetni') },
  ]

  return (
    <>
      {/* ── İLK EKRAN: ne olduğu + kabinin çizimi ─────────── */}
      <section>
        <div className="mx-auto grid max-w-6xl 2xl:max-w-7xl items-center gap-8 px-5 pt-8 pb-14 sm:px-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:pt-10 lg:pb-20">
          <div>
            <h1 className="sm:text-6xl lg:text-7xl">{t(BRAND.sloganAnahtari)}</h1>
            <p className="mt-6 max-w-xl text-lg text-muted">{t('ana.giris')}</p>
            <div className="mt-8 flex flex-col gap-x-7 gap-y-3 sm:flex-row sm:flex-wrap sm:items-center">
              <Link to="/download" className="btn-primary text-lg">{t('ortak.indirDugmesi')}</Link>
              <a href="#kabin-sorusu" className="bag self-start sm:self-auto">{t('ana.kabinimYok')}</a>
            </div>
            <p className="mt-5 text-base text-muted">
              {FREE_MODE && `${t('ana.testNotu')} `}
              {t('ana.platformlar')}
            </p>
          </div>

          {/* [W adım 1 / ampirik-1] `min-w-0`: ızgara öğesinin OTOMATİK minimum genişliği (min-content)
              320 px telefonda parçayı şişirip SAYFAYI yatay kaydırılabilir yapıyordu. */}
          <div className="min-w-0 lg:pl-6">
            <CabinDrawing />
          </div>
        </div>
      </section>

      {/* ── KABİNİNİZ VAR MI? ─────────────────────────────── */}
      <section id="kabin-sorusu" className="bolum bolum-derin">
        <div className="mx-auto max-w-6xl 2xl:max-w-7xl px-5 sm:px-6">
          <h2>{t('ana.soru.baslik')}</h2>
          <div className="mt-10 grid gap-14 lg:grid-cols-2 lg:gap-0">
            <div className="min-w-0 space-y-12 lg:pr-12">
              <h3 className="text-primary">{t('ana.soru.var')}</h3>
              <Kisi baslik={t('ana.kisi.veteriner.baslik')} metin={t('ana.kisi.veteriner.metin')}>
                <EkranGorseli ad="cards" en={1100} boy={616} sizes={KISI_SIZES} alt={t('ana.kisi.veteriner.gorsel')} />
              </Kisi>
              <Kisi baslik={t('ana.kisi.arastirmaci.baslik')} metin={t('ana.kisi.arastirmaci.metin')}>
                <EkranGorseli ad="experiment" en={1100} boy={616} sizes={KISI_SIZES} alt={t('ana.kisi.arastirmaci.gorsel')} />
              </Kisi>
            </div>
            <div className="min-w-0 space-y-12 border-t border-border pt-12 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-12">
              <h3 className="text-primary">{t('ana.soru.yok')}</h3>
              <Kisi baslik={t('ana.kisi.sahip.baslik')} metin={t('ana.kisi.sahip.metin')}>
                <EkranGorseli ad="cat" en={1100} boy={616} sizes={KISI_SIZES} alt={t('ana.kisi.sahip.gorsel')} />
              </Kisi>
              <Kisi baslik={t('ana.kisi.gosterim.baslik')} metin={t('ana.kisi.gosterim.metin')}>
                <EkranGorseli ad="demo" en={1100} boy={616} sizes={KISI_SIZES} alt={t('ana.kisi.gosterim.gorsel')} />
              </Kisi>
            </div>
          </div>
        </div>
      </section>

      {/* ── SEANS EKRANI: bilgisayar + telefon ─────────────── */}
      <section className="bolum">
        <div className="mx-auto max-w-6xl 2xl:max-w-7xl px-5 sm:px-6">
          <div className="grid gap-x-12 gap-y-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
            <h2>{t('ana.seans.baslik')}</h2>
            <p className="text-muted">{t('ana.seans.aciklama')}</p>
          </div>
          {/* Telefonda yalnız telefon ekranı: 350 px'e inen bilgisayar görüntüsü okunmuyor (gizliyken indirilmez de). */}
          <div className="mt-10 grid items-end gap-6 sm:grid-cols-[minmax(0,1fr)_21.5%]">
            <EkranGorseli
              ad="session" en={1600} boy={1032} kucuk={960} sizes="(min-width: 1536px) 943px, (min-width: 1232px) 905px, calc(78.5vw - 62px)"
              alt={t('ana.seans.gorselBilgisayar')} className="max-sm:hidden"
            />
            <EkranGorseli
              ad="session-phone" en={585} boy={1266} kucuk={300} sizes="(min-width: 1232px) 265px, (min-width: 640px) 21.5vw, 288px"
              alt={t('ana.seans.gorselTelefon')} className="mx-auto max-w-72"
            />
          </div>
          <dl className="mt-12 grid gap-8 md:grid-cols-3 md:gap-10">
            {SEANS_MADDELERI.map((m) => (
              <div key={m.baslik}>
                <dt className="font-baslik text-2xl leading-tight font-bold">{t(m.baslik)}</dt>
                <dd className="mt-2 text-muted">{t(m.metin)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* ── KURULUM + KURMADAN ÖNCE BİLİN ──────────────────── */}
      <section className="bolum bolum-derin">
        <div className="mx-auto grid max-w-6xl 2xl:max-w-7xl items-start gap-12 px-5 sm:px-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
          <div>
            <h2>{t('ana.kurulum.baslik')}</h2>
            <ol className="mt-7 mb-8 border-b border-border">
              {LAUNCHER_STEPS.map((s) => (
                <li key={s.step} className="border-t border-border py-4">
                  <h3>{s.title}</h3>
                  <p className="mt-1 text-muted">{s.desc}</p>
                </li>
              ))}
            </ol>
            <DownloadButtons />
          </div>
          <Levha baslik={t('ana.bilin.baslik')} satirlar={satirlar} />
        </div>
      </section>
    </>
  )
}
