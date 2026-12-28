// Author: mertaygn, cglrgrkn
import { useRef } from 'react'
import { ArrowRight } from './Icons'
import { useTranslation } from 'react-i18next'

/** Uygulama ekran görüntüleri — telefon çerçeveli, yatay kaydırmalı galeri. YH B7: İngilizce sayfada aynı ekranların İngilizce arayüzlü
 *  çekimi (`/screenshots/en/` — aynı adlar, 560×1116 JPEG; yalıtılmış kum havuzunda, yalnız UYDURMA demo verisiyle); Türkçe set DEĞİŞMEDİ. */
const SHOTS = [
  { src: '/screenshots/01-profil.jpg',    baslik: 'ekranlar.ekran.profil.baslik',        aciklama: 'ekranlar.ekran.profil.aciklama' },
  { src: '/screenshots/02-teshis.jpg',    baslik: 'ekranlar.ekran.teshis.baslik',        aciklama: 'ekranlar.ekran.teshis.aciklama' },
  { src: '/screenshots/03-modeller.jpg',  baslik: 'ekranlar.ekran.modeller.baslik',    aciklama: 'ekranlar.ekran.modeller.aciklama' },
  { src: '/screenshots/04-seans.jpg',     baslik: 'ekranlar.ekran.seans.baslik',         aciklama: 'ekranlar.ekran.seans.aciklama' },
  { src: '/screenshots/05-kontrol.jpg',   baslik: 'ekranlar.ekran.kontrol.baslik',       aciklama: 'ekranlar.ekran.kontrol.aciklama' },
  { src: '/screenshots/06-dashboard.jpg', baslik: 'ekranlar.ekran.panel.baslik',      aciklama: 'ekranlar.ekran.panel.aciklama' },
  { src: '/screenshots/07-hastalar.jpg',  baslik: 'ekranlar.ekran.hastalar.baslik',     aciklama: 'ekranlar.ekran.hastalar.aciklama' },
  { src: '/screenshots/08-gecmis.jpg',    baslik: 'ekranlar.ekran.gecmis.baslik',    aciklama: 'ekranlar.ekran.gecmis.aciklama' },
] as const

/** Etkin dile göre görsel adresi: İngilizcede `/screenshots/en/<ad>`, Türkçede değişmeden `/screenshots/<ad>`. */
export function ekranGorseli(src: string, dil: string): string {
  return dil === 'en' ? src.replace('/screenshots/', '/screenshots/en/') : src
}

export default function AppScreenshots() {
  const { t, i18n } = useTranslation()
  const trackRef = useRef<HTMLDivElement>(null)

  const scroll = (dir: -1 | 1) => {
    const el = trackRef.current
    /* istanbul ignore if -- ULASILAMAZ: kaydırma düğmeleri şeritle AYNI çizimde; düğme varken ref hep dolu */
    if (!el) return
    el.scrollBy({ left: dir * Math.min(el.clientWidth * 0.8, 720), behavior: 'smooth' })
  }

  return (
    <section className="bolum">
      <div className="mx-auto max-w-6xl 2xl:max-w-7xl px-5 sm:px-6">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <h2>{t('ekranlar.baslik')}</h2>
            <p className="mt-4 text-muted">
              {t('ekranlar.aciklama')}
            </p>
          </div>
          <div className="hidden shrink-0 gap-3 md:flex">
            <button type="button" onClick={() => scroll(-1)} aria-label={t('ekranlar.onceki')} className="grid h-11 w-11 place-items-center rounded-md border border-border-strong transition-colors hover:border-fg">
              <ArrowRight className="h-5 w-5 rotate-180" />
            </button>
            <button type="button" onClick={() => scroll(1)} aria-label={t('ekranlar.sonraki')} className="grid h-11 w-11 place-items-center rounded-md border border-border-strong transition-colors hover:border-fg">
              <ArrowRight className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Kaydırılan şerit klavyeyle de gezilir: odaklanabilir + adı var (WCAG 2.1.1; axe scrollable-region-focusable). */}
        <div
          ref={trackRef}
          role="region"
          tabIndex={0}
          aria-label={t('ekranlar.seritAdi')}
          className="mt-10 flex snap-x snap-mandatory gap-7 overflow-x-auto pb-4"
        >
          {SHOTS.map((s) => (
            <figure key={s.src} className="w-[200px] shrink-0 snap-start sm:w-[224px]">
              <img
                src={ekranGorseli(s.src, i18n.language)}
                alt={t('ekranlar.altMetin', { title: t(s.baslik) })}
                width={560}
                height={1116}
                loading="lazy"
                className="ekran"
              />
              <figcaption className="mt-4">
                <div className="font-baslik text-xl leading-tight font-bold">{t(s.baslik)}</div>
                <div className="mt-1 text-base leading-snug text-muted">{t(s.aciklama)}</div>
              </figcaption>
            </figure>
          ))}
        </div>

        <p className="mt-2 text-base text-muted md:hidden">{t('ekranlar.kaydirin')}</p>
      </div>
    </section>
  )
}
