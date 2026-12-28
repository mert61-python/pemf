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

/** İndirme düğmeleri. Kullanıcının işletim sistemi birincil olur; hazır olmayan platformlar (macOS, Linux) düğme DEĞİL,
 *  tek satır "Yakında: …" metnidir. Düğmenin görünen yazısı = okunan adı (WCAG 2.5.3) → ayrı `aria-label` yok. */
export default function DownloadButtons() {
  const { t } = useTranslation()
  const [os, setOs] = useState<OS>('other')
  useEffect(() => setOs(detectOS()), [])
  // İndirme kapısı (kayıt adımı — erişim kontrolü DEĞİL, bkz. lib/download.ts).
  // Hook koşulsuz çağrılmalı → aşağıdaki "Yakında" erken dönüşünden ÖNCE.
  const { loading, gated, download } = useDownloadGate()

  if (!CLIENT.ready) {
    return (
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <span className="btn-primary cursor-not-allowed opacity-60" aria-disabled>
          <Download className="h-5 w-5" />
          {t('indirme.yakindaSurum', { surum: CLIENT.version })}
        </span>
        <span className="text-muted">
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

  // Kullanıcının OS'u öne; hazır olmayanlar düğme değil.
  const all: Dl[] = [CLIENT.downloads.windows, CLIENT.downloads.macos, CLIENT.downloads.linux, CLIENT.downloads.android]
  const rank = (d: Dl) => (d.key === os ? 0 : 1)
  const hazir = all.filter((d) => d.ready).sort((a, b) => rank(a) - rank(b))
  const yakinda = all.filter((d) => !d.ready).map((d) => d.label)

  const btn = (d: Dl, isPrimary: boolean) => {
    const Icon = iconFor(d.key)
    // `<a href>` DEĞİL `<button>`: bağlantıda sağ tık → "Bağlantıyı farklı kaydet" kapıyı atlardı.
    // (Adres paket içinde zaten açık olduğu için bu yalnızca akışı düzgün tutar, koruma sağlamaz.)
    return (
      <button
        key={d.key}
        type="button"
        onClick={() => download(d.key)}
        disabled={loading}
        aria-busy={loading}
        className={`${isPrimary ? 'btn-primary' : 'btn-ghost'} disabled:cursor-wait disabled:opacity-60`}
      >
        <Icon className="h-5 w-5" />
        {gated ? t('indirme.girisYapipIndir', { label: d.label }) : t('indirme.icinIndir', { label: d.label })}
      </button>
    )
  }

  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {hazir.map((d, i) => btn(d, i === 0))}
      </div>
      {yakinda.length > 0 && <p className="mt-4 text-muted">{t('indirme.yakindaListe', { adlar: yakinda.join(', ') })}</p>}
      {/* Kapının gerekçesini kullanıcıya AÇIKÇA söyle (düğmeye basınca sürpriz modal çıkmasın). */}
      <DownloadGateNote />
    </>
  )
}
