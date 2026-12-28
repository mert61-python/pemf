// Author: mertaygn, cglrgrkn
/**
 * SAYFALARIN ORTAK PARÇALARI (WS1, "kabin önde") — sayfa başı, açık levha, program görüntüsü, kabin notu.
 * Metinler ÇEVRİLMİŞ gelir; burada sabit ekran metni yoktur.
 */
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { COMPANY } from '../config'
import { baglantiliMetin } from '../lib/text'

/** Alt sayfaların başı: sayfa başına TEK h1 + kısa giriş. */
export function SayfaBasi({ baslik, giris, children }: { baslik: string; giris?: ReactNode; children?: ReactNode }) {
  return (
    <section className="bolum-derin border-b border-border">
      <div className="mx-auto max-w-6xl 2xl:max-w-7xl px-5 py-12 sm:px-6 sm:py-16">
        <h1>{baslik}</h1>
        {giris && <p className="mt-5 max-w-2xl text-lg text-muted">{giris}</p>}
        {children}
      </div>
    </section>
  )
}

export type LevhaSatiri = { ad: string; deger: ReactNode }

/** Açık levha: karar vermeden önce okunacak bilgiler (ad — değer satırları). */
export function Levha({ baslik, satirlar }: { baslik: string; satirlar: readonly LevhaSatiri[] }) {
  return (
    <div className="levha">
      <h2 className="levha-baslik">{baslik}</h2>
      <dl>
        {satirlar.map((s) => (
          <div key={s.ad} className="levha-satir">
            <dt>{s.ad}</dt>
            <dd className="min-w-0">{s.deger}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** Programın KENDİ ekranı, etkin dilde (`public/app-screens/<dil>/<ad>.webp`). Ölçü verilir → görüntü inerken sayfa kaymaz.
 *  ⚠️ Alan haritası gösteren görüntü KONMAZ (sahip kararı Y767). */
export function EkranGorseli({ ad, en, boy, alt, className = '' }: { ad: string; en: number; boy: number; alt: string; className?: string }) {
  const { i18n } = useTranslation()
  return <img src={`/app-screens/${i18n.language}/${ad}.webp`} width={en} height={boy} alt={alt} loading="lazy" className={`ekran ${className}`} />
}

/** "Seans için kabin gerekir … bize yazın": kabini soran ziyaretçi, sitede zaten olan adrese yazar (yeni form / fiyat / satış sözü YOK). */
export function KabinNotu({ className = '' }: { className?: string }) {
  const { t } = useTranslation()
  return (
    <p className={className}>
      {baglantiliMetin(t('ortak.kabinGerekir', { skipInterpolation: true }), {
        baglanti: (
          <a className="underline underline-offset-4" href={`mailto:${COMPANY.email}?subject=${encodeURIComponent(t('ortak.kabinKonu'))}`}>
            {t('indirme.haberBaglanti')}
          </a>
        ),
      })}
    </p>
  )
}
