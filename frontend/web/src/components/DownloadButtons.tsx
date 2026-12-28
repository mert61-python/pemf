// Author: mertaygn, cglrgrkn
import { useEffect, useState } from 'react'
import { CLIENT } from '../config'
import { Windows, Apple, Linux, Android, Download } from './Icons'
import { detectOS, type OS } from '../lib/os'
import { useDownloadGate, DownloadGateNote } from './DownloadGate'
import type { DownloadTarget } from '../lib/download'
import { useTranslation } from 'react-i18next'

// DENETIM 2026-08-06: `key` string idi ve tıklamada `as DownloadTarget` ile zorlanıyordu.
// config.ts'e kapıda tanımsız bir platform eklenirse (ör. 'ios') `resolveDownload` switch'i
// hiçbir dala girmeyip undefined döner → tıklamada TypeError, düğme sessizce ölür. Anahtarı
// hedef birleşimine bağla ki uyumsuzluğu derleyici yakalasın. `url` alanı da KALDIRILDI:
// adres çözümü yalnız lib/download.ts'in işi (yüzey adresi hiç görmesin).
type Dl = { key: DownloadTarget; label: string; ready: boolean }

/** Windows + macOS + Linux indirme butonları. Kullanıcının OS'u birincil olur; hazır
 *  olmayan platform (ör. macOS imzalı .dmg beklerken) "Yakında" gösterir. */
export default function DownloadButtons({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const { t } = useTranslation()
  const [os, setOs] = useState<OS>('other')
  useEffect(() => setOs(detectOS()), [])
  // İndirme kapısı (kayıt adımı — erişim kontrolü DEĞİL, bkz. lib/download.ts).
  // Hook koşulsuz çağrılmalı → aşağıdaki "Yakında" erken dönüşünden ÖNCE.
  const { loading, gated, download } = useDownloadGate()

  const pad = size === 'lg' ? '!px-6 !py-3.5 text-[15px]' : ''

  if (!CLIENT.ready) {
    return (
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <span className={`btn-primary ${pad} cursor-not-allowed opacity-60`} aria-disabled>
          <Download className="h-5 w-5" />
          {t('indirme.yakindaSurum', { surum: CLIENT.version })}
        </span>
        <span className="text-sm text-muted">
          {t('indirme.haberOnce')}{' '}
          {/* ⚠️ ADRES BURADA STATİK — üstteki kapı kuralı yüzünden. `download-gate-wiring`
              testi bu dosyada dinamik `href={...}` YASAKLAR; `COMPANY.email`i şablona
              koymak o kapıyı gevşetirdi. Adres değişirse `config.ts::COMPANY.email` ile
              BİRLİKTE güncellenir — `frontend/ui/tests/test_destek_adresi_tek_kaynak.py` ikisinin
              ayrışmasını yakalar. */}
          <a href="mailto:ibiatechnology@gmail.com?subject=PEMF%20Vet%20s%C3%BCr%C3%BCm%20bildirimi" className="text-primary hover:underline">
            {t('indirme.haberBaglanti')}
          </a>
          .
        </span>
      </div>
    )
  }

  const iconFor = (key: DownloadTarget) => (key === 'macos' ? Apple : key === 'linux' ? Linux : key === 'android' ? Android : Windows)

  // Kullanıcının OS'u öne; hazır olmayanlar sona.
  const all: Dl[] = [CLIENT.downloads.windows, CLIENT.downloads.macos, CLIENT.downloads.linux, CLIENT.downloads.android]
  const rank = (d: Dl) => (d.key === os ? 0 : 1) + (d.ready ? 0 : 10)
  const sorted = [...all].sort((a, b) => rank(a) - rank(b))

  const btn = (d: Dl, isPrimary: boolean) => {
    const Icon = iconFor(d.key)
    if (!d.ready) {
      return (
        <span key={d.key} className={`btn-ghost ${pad} cursor-not-allowed opacity-60`} aria-disabled>
          <Icon className="h-5 w-5" />
          {t('indirme.platformYakinda', { label: d.label })}
        </span>
      )
    }
    // `<a href>` DEĞİL `<button>`: bağlantıda sağ tık → "Bağlantıyı farklı kaydet" kapıyı atlardı.
    // (Adres paket içinde zaten açık olduğu için bu yalnızca akışı düzgün tutar, koruma sağlamaz.)
    return (
      <button
        key={d.key}
        type="button"
        onClick={() => download(d.key)}
        disabled={loading}
        aria-busy={loading}
        aria-label={gated ? t('indirme.girisYapipIndir', { label: d.label }) : t('indirme.icinIndir', { label: d.label })}
        className={`${isPrimary ? 'btn-primary' : 'btn-ghost'} ${pad} cursor-pointer disabled:cursor-wait disabled:opacity-60`}
      >
        <Icon className="h-5 w-5" />
        {isPrimary ? (gated ? t('indirme.girisYapVeIndir') : t('indirme.icinIndir', { label: d.label })) : d.label}
      </button>
    )
  }

  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {sorted.map((d, i) => btn(d, i === 0))}
      </div>
      {/* Kapının gerekçesini kullanıcıya AÇIKÇA söyle (düğmeye basınca sürpriz modal çıkmasın). */}
      <DownloadGateNote />
    </>
  )
}
