import { useState, useSyncExternalStore, type CSSProperties } from 'react';
import { t } from './i18n';

/**
 * Simülasyon sayfası (onaylı tasarım s. 62, 150): solda çizim, sağda ayarlar; uygulamayla aynı renkler. TANITIM / EĞİTİM aracıdır (A-37):
 * cihaza bağlanmaz, ölçüm göstermez; çizim ayarlara göre yalnız fikir verir, fiziksel hesap değildir.
 */

const FREQUENCY = { min: 1, max: 150, step: 1, start: 50 };
const INTENSITY = { min: 0, max: 5, step: 0.1, start: 2 };

/** Çizimin ölçüleri: geniş ekran ve telefon ayrı yerleşir, yazılar ikisinde de okunur boyda kalır. */
interface Layout {
  width: number;
  height: number;
  center: number;
  coilY: number;
  radii: number[];
  /** Derinin, yağın, kasın başı ve kasın sonu. */
  layers: [number, number, number, number];
  left: number;
  right: number;
  labelX: number;
  /** Orta çizginin iki yanındaki alan çizgisi sayısı ve bobindeki aralıkları. */
  lines: number;
  gap: number;
  /** Alan çizgisinin eğrisi: [ortadan uzaklaşma, y]; ilki bobindeki yerinden uzaklaşır. */
  up: [number, number][];
  down: [number, number][];
}

const WIDE: Layout = {
  width: 920, height: 560, center: 460, coilY: 250, radii: [150, 136, 122], layers: [290, 324, 380, 530], left: 180, right: 740, labelX: 196,
  lines: 5, gap: 26, up: [[6, 160], [78, 120], [92, 30]], down: [[4, 330], [46, 390], [58, 540]],
};
const PHONE: Layout = {
  width: 326, height: 292, center: 163, coilY: 118, radii: [86, 77, 68], layers: [140, 168, 206, 292], left: 0, right: 326, labelX: 10,
  lines: 4, gap: 15, up: [[5, 80], [30, 50], [36, 8]], down: [[3, 170], [22, 210], [28, 292]],
};

function linePath(o: Layout, i: number, curve: [number, number][]): string {
  const x = o.center + i * o.gap;
  const [near, far, end] = curve;
  return `M${x} ${o.coilY}C${x + i * near[0]} ${near[1]} ${o.center + i * far[0]} ${far[1]} ${o.center + i * end[0]} ${end[1]}`;
}

function Drawing({ layout: o, frequency, intensity, animated }: { layout: Layout; frequency: number; intensity: number; animated: boolean }) {
  const [skin, fat, muscle, bottom] = o.layers;
  const reach = intensity / INTENSITY.max;
  // Etki derinliği yoğunlukla büyür ama doğrusal değil: ilk artışlar daha çok derinleştirir.
  const depth = skin + (bottom - skin) * reach ** 0.3;
  const sides = Array.from({ length: o.lines * 2 }, (_, k) => (k < o.lines ? k - o.lines : k - o.lines + 1));
  const paths = sides.flatMap((i) => [{ d: linePath(o, i, o.up), opacity: 0.75 }, { d: linePath(o, i, o.down), opacity: 0.5 }]);
  const layer = (y: number, end: number, className: string) => <rect x={o.left} y={y} width={o.right - o.left} height={end - y} className={className} />;
  return (
    <svg viewBox={`0 0 ${o.width} ${o.height}`} className="drawing" role="img" aria-label={t('cizim.baslik')}>
      <defs>
        <radialGradient id="glow" cx=".5" cy="0" r=".9">
          <stop offset="0" className="glow" stopOpacity={reach === 0 ? 0 : 0.25 + 0.65 * reach} />
          <stop offset="1" className="glow" stopOpacity="0" />
        </radialGradient>
      </defs>
      {layer(skin, fat, 'skin')}
      {layer(fat, muscle, 'fat')}
      {layer(muscle, bottom, 'muscle')}
      <rect x={o.left} y={skin} width={o.right - o.left} height={bottom - skin} fill="url(#glow)" />
      {/* 2 mT ve üstünde çizgiler tam belirgin; alan yokken çizilmez. */}
      <g opacity={Math.min(1, intensity / 2)} className="field">
        {paths.map(({ d, opacity }) => <path key={d} d={d} opacity={opacity} />)}
        {animated ? (
          <g className="pulses" style={{ animationDuration: `${(6 - (5 * frequency) / FREQUENCY.max).toFixed(2)}s` }}>
            {paths.map(({ d }) => <path key={d} d={d} pathLength={100} />)}
          </g>
        ) : null}
      </g>
      {o.radii.map((r) => <ellipse key={r} cx={o.center} cy={o.coilY} rx={r} ry={r * 0.2} className="coil" />)}
      <text x={o.labelX} y={(skin + fat) / 2} className="on-light">{t('doku.deri')}</text>
      <text x={o.labelX} y={(fat + muscle) / 2} className="on-light">{t('doku.yag')}</text>
      <text x={o.labelX} y={muscle + 26} className="on-dark">{t('doku.kas')}</text>
      {o === WIDE && reach > 0 ? (
        <g className="depth">
          <path d={`M${o.right + 30} ${skin}V${depth}M${o.right + 22} ${skin}h16M${o.right + 22} ${depth}h16`} />
          <text x={o.right + 46} y={(skin + depth) / 2}>{t('cizim.derinlik')}</text>
        </g>
      ) : null}
    </svg>
  );
}

function Slider({ label, value, unit, range, onChange }: {
  label: string; value: number; unit: string; range: { min: number; max: number; step: number }; onChange: (v: number) => void;
}) {
  const percent = ((value - range.min) / (range.max - range.min)) * 100;
  const text = (v: number) => `${v.toLocaleString(document.documentElement.lang)} ${unit}`;
  return (
    <label className="slider">
      <span className="row"><b>{label}</b><b className="value">{text(value)}</b></span>
      <input
        type="range" min={range.min} max={range.max} step={range.step} value={value} aria-valuetext={text(value)}
        onChange={(e) => onChange(Number(e.target.value))} style={{ '--fill': `${percent}%` } as CSSProperties}
      />
      <span className="row ends" aria-hidden="true"><span>{text(range.min)}</span><span>{text(range.max)}</span></span>
    </label>
  );
}

/** Dar çerçevede geniş çizimin yazıları okunmaz olur; telefon çizimi kullanılır (index.css'teki yazı boylarıyla birlikte). */
const narrow = window.matchMedia('(max-width: 1099px)');
const watchNarrow = (changed: () => void) => {
  narrow.addEventListener('change', changed);
  return () => narrow.removeEventListener('change', changed);
};

export default function App() {
  const [frequency, setFrequency] = useState(FREQUENCY.start);
  const [intensity, setIntensity] = useState(INTENSITY.start);
  const [animated, setAnimated] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const phone = useSyncExternalStore(watchNarrow, () => narrow.matches);
  return (
    <main>
      <section className="panel">
        <header>
          <h1>{t('cizim.baslik')}</h1>
          <button type="button" className="icon" aria-label={t('yenile')} title={t('yenile')} onClick={() => window.location.reload()}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M8 16H3v5" /></svg>
          </button>
        </header>
        <div className="body"><Drawing layout={phone ? PHONE : WIDE} frequency={frequency} intensity={intensity} animated={animated} /></div>
      </section>
      <section className="panel settings">
        <header><h2>{t('parametre.baslik')}</h2></header>
        <div className="body">
          <Slider label={t('parametre.frekans')} value={frequency} unit="Hz" range={FREQUENCY} onChange={setFrequency} />
          <Slider label={t('parametre.yogunluk')} value={intensity} unit="mT" range={INTENSITY} onChange={setIntensity} />
          <button type="button" role="switch" aria-checked={animated} className="toggle" onClick={() => setAnimated(!animated)}>
            <b>{t('parametre.animasyon')}</b><i aria-hidden="true" />
          </button>
        </div>
        <footer>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
          <p>{t('alt.uyari')}</p>
        </footer>
      </section>
    </main>
  );
}
