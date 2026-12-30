// Author: mertaygn, cglrgrkn
import { useTranslation } from 'react-i18next'

/**
 * KABİN ÇİZİMİ — ana sayfanın ilk ekranı (WS1, Y767 "kabin önde").
 *
 * ⚠️ YALNIZ EKRAN KOORDİNATI: bu depo herkese açık. Sayılar SVG tuvalindeki yerlerdir, oranlar YAKLAŞIKTIR; kabinin ölçüsü, bobin
 * konum tablosu ya da alan modeli verisi buraya YAZILMAZ. Kapı: `src/components/__tests__/cabinDrawing.WS1.test.tsx`.
 * ⚠️ RENKLİ ALAN HARİTASI YOK (sahip kararı): çizim yalnız kabini, yedi numaralı bobini ve içerideki hayvanı gösterir.
 */
type Bobin = { no: number; x: number; y: number; rx: number; ry: number; aci: number; rozet: readonly [number, number] }

/** Kabinin arkasında ve altında kalan bobinler ÖNCE, öndekiler SONRA çizilir. */
const ARKA: readonly Bobin[] = [
  { no: 3, x: 493, y: 253, rx: 100, ry: 85, aci: 52, rozet: [493, 253] },
  { no: 2, x: 279, y: 562, rx: 100, ry: 35, aci: 0, rozet: [196, 612] },
  { no: 1, x: 521, y: 600, rx: 100, ry: 35, aci: 0, rozet: [436, 657] },
  { no: 6, x: 681, y: 371, rx: 100, ry: 38, aci: -81, rozet: [681, 371] },
]
const ON: readonly Bobin[] = [
  { no: 7, x: 119, y: 282, rx: 100, ry: 38, aci: -81, rozet: [119, 282] },
  { no: 4, x: 279, y: 90, rx: 100, ry: 35, aci: 0, rozet: [166, 62] },
  { no: 5, x: 521, y: 128, rx: 100, ry: 35, aci: 0, rozet: [636, 96] },
]
const SARGI = [1, 0.92, 0.84, 0.76]

function BobinCizimi({ b, sade }: { b: Bobin; sade: boolean }) {
  const [gx, gy] = b.rozet
  return (
    <g className="kabin-bobin" style={{ animationDelay: `${b.no * 90}ms` }}>
      <g transform={`rotate(${b.aci} ${b.x} ${b.y})`}>
        {SARGI.map((o) => (
          <ellipse key={o} cx={b.x} cy={b.y} rx={Math.round(b.rx * o)} ry={Math.round(b.ry * o)} />
        ))}
      </g>
      {!sade && (
        <>
          <circle className="kabin-rozet" cx={gx} cy={gy} r={17} />
          <text x={gx} y={gy + 7}>{b.no}</text>
        </>
      )}
    </g>
  )
}

/** `sade`: başlatıcı maketindeki süs çizimi — numarasız, tek renk, ekran okuyucuya kapalı (anlatılan çizim ana sayfadakidir). */
export default function CabinDrawing({ sade = false }: { sade?: boolean }) {
  const { t } = useTranslation()
  const ad = sade ? { 'aria-hidden': true } : { role: 'img', 'aria-label': t('ana.kabin.cizimAciklamasi') }
  return (
    <svg viewBox="30 18 742 672" {...ad} className={sade ? 'kabin kabin-sade block h-auto w-full' : 'kabin block h-auto w-full'}>
      {ARKA.map((b) => <BobinCizimi key={b.no} b={b} sade={sade} />)}
      {/* taban camı + arka çerçeve */}
      <path className="kabin-cam" d="M63 575 226 446 737 527 574 655Z" />
      <path className="kabin-cerceve" d="M226 446V35M737 527V115M574 655V244M63 575 226 446 737 527 574 655Z" />
      {/* içeride oturan kedi (kendi çizimimiz) */}
      <path className="kabin-hayvan" d={KEDI} transform="translate(290 338) scale(1.12)" />
      {/* ön kenar + tavan camı */}
      <path className="kabin-cam" d="M63 163 226 35 737 115 574 244Z" />
      <path className="kabin-cerceve" d="M63 575V163M63 163 226 35 737 115 574 244Z" />
      {ON.map((b) => <BobinCizimi key={b.no} b={b} sade={sade} />)}
    </svg>
  )
}

/** Oturan kedi silueti, sağa bakar; zemin y = 200. */
const KEDI =
  'M152 200C154 186 150 166 150 150C152 132 160 122 160 108C168 106 178 100 183 92C187 86 185 80 180 74C178 62 172 54 166 50L166 26L150 42C146 41 142 41 138 42L124 28L122 56C120 68 116 78 106 86C84 102 66 126 60 156C58 166 57 176 58 184C46 186 34 184 24 176C18 171 10 174 10 181C14 194 34 201 58 200Z'
