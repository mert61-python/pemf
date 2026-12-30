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

type EkranOlcusu = { ad: string; en: number; boy: number; kucuk?: number; sizes: string; alt: string; className?: string }

/** Programın KENDİ ekranı, etkin dilde (`public/app-screens/<dil>/<ad>.webp`). Ölçü verilir → görüntü inerken sayfa kaymaz.
 *  İki genişlik durur (`<ad>-<kucuk>.webp` + tam boy); tarayıcı `sizes`'a (görüntünün o sayfadaki eni) bakıp ekranına yeteni indirir (WS3).
 *  `sizes` ile `loading` adresten ÖNCE yazılır: React öznitelikleri sırayla koyar, sonradan gelirse tam boy inmeye başlamış olur.
 *  ⚠️ Alan haritası gösteren görüntü KONMAZ (sahip kararı Y767). */
export function EkranGorseli({ ad, en, boy, kucuk = 800, sizes, alt, className = '' }: EkranOlcusu) {
  const { i18n } = useTranslation()
  const yol = `/app-screens/${i18n.language}/${ad}`
  return (
    <img
      loading="lazy"
      sizes={sizes}
      srcSet={`${yol}-${kucuk}.webp ${kucuk}w, ${yol}.webp ${en}w`}
      src={`${yol}.webp`}
      width={en}
      height={boy}
      alt={alt}
      className={`ekran ${className}`}
    />
  )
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
