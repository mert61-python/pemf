// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) — öğreticinin ÖLÇÜCÜSÜ: vurgulanan öğenin ve her ACİL DURDUR'un ekrandaki yeri, dokunuşu ve açık pencere (RN Modal).
 * Web'de DOM'dan (`data-testid` / ACİL DURDUR etiketleri). Native'de konum ve dokunuş ölçülemez (`olcer: false`) → karartma çizilmez
 * (ACİL DURDUR örtülmez), balon uygulamayı iterek AKIŞTA durur ve dokunuş adımında [İleri] görünür (INC-A-62 (5)).
 */
import type { Dikdortgen, Olcum } from "@/ogretici/karartma";

export interface AcikPencere {
  /** Vurgulanan öğe açık pencerenin içinde mi. */
  hedefIcinde: boolean;
  /** Pencerenin dokunulabilir öğeleri — balon bunların üstüne binmemeye çalışır. */
  dugmeler: Dikdortgen[];
}

/** Hedef / ACİL DURDUR ölçücüsü (testte sahte verilir). */
export interface HedefOlcucu {
  olcer: boolean;
  ekran(): Dikdortgen;
  olc(testID: string): Olcum;
  acilDurdurlar(): Olcum[];
  /** Açık pencere yoksa `null`. */
  pencere(testID: string | null): AcikPencere | null;
  dokunusDinle(testID: string, f: () => void): () => void;
  /** Öğeyi görünür alana kaydırır. */
  kaydir(testID: string): void;
  bas(testID: string): boolean;
}

/** ACİL DURDUR öğesi mi (etiket TR / EN — kritik metinler iki dilde de bu sözcükleri taşır). */
export function acilDurdurEtiketiMi(etiket: string): boolean {
  const k = etiket.toLocaleLowerCase("tr");
  return k.includes("acil durdur") || etiket.toLowerCase().includes("emergency stop");
}

function dikdortgen(el: Element): Olcum {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
}

const bul = (id: string) => document.querySelector(`[data-testid="${id}"]`);
/** RN-web her açık `Modal`'ı `aria-modal="true"` kapsayıcıyla çizer; iç içeyse en son açılan üsttedir. */
const PENCERE = '[aria-modal="true"]';
export const pencereAcikMi = (): boolean => document.querySelector(PENCERE) !== null;

/** Web ölçücüsü — RN-web `testID` → `data-testid`, `accessibilityLabel` → `aria-label`. */
export const webOlcucu: HedefOlcucu = {
  olcer: true,
  ekran: () => ({ x: 0, y: 0, w: window.innerWidth, h: window.innerHeight }),
  olc: (id) => {
    const el = bul(id);
    return el ? dikdortgen(el) : undefined;
  },
  acilDurdurlar: () =>
    Array.from(document.querySelectorAll("[data-testid], [aria-label]"))
      .filter((el) => (el.getAttribute("data-testid") ?? "").includes("acil-durdur") || acilDurdurEtiketiMi(el.getAttribute("aria-label") ?? ""))
      .map(dikdortgen),
  pencere: (id) => {
    const acik = Array.from(document.querySelectorAll(PENCERE)).pop();
    if (!acik) return null;
    const dugmeler = Array.from(acik.querySelectorAll('[role="button"], button, input, textarea')).map(dikdortgen);
    return { hedefIcinde: !!id && !!acik.querySelector(`[data-testid="${id}"]`), dugmeler: dugmeler.filter((d): d is Dikdortgen => !!d) };
  },
  dokunusDinle: (id, f) => {
    const dinle = (e: Event) => {
      if ((e.target as Element | null)?.closest?.(`[data-testid="${id}"]`)) setTimeout(f, 0); // öğe önce KENDİ işini yapar
    };
    document.addEventListener("click", dinle, true);
    return () => document.removeEventListener("click", dinle, true);
  },
  kaydir: (id) => bul(id)?.scrollIntoView({ block: "center" }),
  bas: (id) => {
    const el = bul(id) as HTMLElement | null;
    el?.click();
    return !!el;
  },
};

/** Native: konum ölçülemez → karartma YOK (fail-safe), dokunuş / bas yok. */
export const olcucusuz: HedefOlcucu = {
  olcer: false,
  ekran: () => ({ x: 0, y: 0, w: 0, h: 0 }),
  olc: () => null,
  acilDurdurlar: () => [],
  pencere: () => null,
  dokunusDinle: () => () => undefined,
  kaydir: () => undefined,
  bas: () => false,
};
