// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) — öğreticinin ÖLÇÜCÜSÜ: vurgulanan öğenin ve her ACİL DURDUR'un ekrandaki yeri, dokunuşu ve açık pencere (RN Modal).
 * Web'de DOM'dan (`data-testid` / ACİL DURDUR etiketleri). Native'de bu ölçücü çalışmaz (`olcer: false`) → karartma çizilmez (ACİL DURDUR
 * örtülmez), balon uygulamayı iterek AKIŞTA durur ve dokunuş adımında [İleri] görünür (INC-A-62 (5)); öğenin halkasını ayrı bir ölçüm çizer
 * (DA-41: `nativeTarget`).
 */
import { kesisim, menununUstu, type Dikdortgen, type Olcum } from "@/tutorial/dimming";
import type { Hedef } from "@/tutorial/engine";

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
  olc(hedef: Hedef): Olcum;
  /** Öğenin görünebildiği alan: içinde kaydığı listeler, telefonda alt menünün üstü (YENİ-B9). */
  gorunurAlan(hedef: Hedef): Dikdortgen;
  acilDurdurlar(): Olcum[];
  /** Açık pencere yoksa `null`. */
  pencere(hedef: Hedef | null): AcikPencere | null;
  dokunusDinle(hedef: Hedef, f: () => void): () => void;
  /** Ekran sınırları içinde ama başka bir öğenin (telefon alt menüsü, AI Pro ana düğmesi, kayan çubuk) ARKASINDA mı (INC-A-67). */
  ortulu(hedef: Hedef): boolean;
  /** Öğe soluk mu (basılamaz) — ör. model paketi kurulu değilken AI Pro kartı. Dokunma adımı onu bekleyemez (DA-43). */
  kapali(hedef: Hedef): boolean;
  /** Öğeyi görünür alana kaydırır. */
  kaydir(hedef: Hedef): void;
  bas(hedef: Hedef): boolean;
  /** Boş metin kutusuna yazar (dolu kutuya dokunmaz). */
  yaz(hedef: Hedef, metin: string): void;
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

/** Adla arama yalnız dokunulabilir ya da etiketli öğelerde (RN-web `Pressable` → `tabindex`) ve metin kutularında. */
const ADLI = '[aria-label], [role="button"], [tabindex="0"], button, input[placeholder]';
/** Erişilebilir ad: etiket, yoksa metin kutusunun yer tutucusu, yoksa yazısı. */
const adi = (el: Element) => el.getAttribute("aria-label") ?? el.getAttribute("placeholder") ?? el.textContent?.trim();
/** Verilen öğelerin hepsini içeren en küçük kutu; biri ekranda yoksa `null`. */
function kapsayici(ogeler: (Element | null)[]): Element | null {
  let k = ogeler[0]?.parentElement ?? null;
  while (k && !ogeler.every((o) => k!.contains(o) && o)) k = k.parentElement;
  return k;
}
/** Hedefin öğesi: testID, erişilebilir ad ya da öğelerin ortak kutusu. Aynı ad birden çoksa ekranda yer kaplayan ilki. */
export function bul(h: Hedef): Element | null {
  if (typeof h === "string") return document.querySelector(`[data-testid="${h}"]`);
  if ("kapsayan" in h) return kapsayici(h.kapsayan.map(bul));
  if ("ilk" in h) return h.ilk.map(bul).find((el) => el) ?? null;
  const kap = h.kap ? document.querySelector(`[data-testid="${h.kap}"]`) : document;
  const ad = h.ad();
  const uyan = Array.from(kap?.querySelectorAll(ADLI) ?? []).filter((el) => adi(el) === ad);
  return uyan.find((el) => dikdortgen(el)) ?? uyan[0] ?? null;
}
/** Telefonun alt menüsü (`AppShell`): kayan ekranın altını örter. */
export const ALT_MENU = "kabuk-alt-menu";
/** RN-web her açık `Modal`'ı `aria-modal="true"` kapsayıcıyla çizer; iç içeyse en son açılan üsttedir. */
const PENCERE = '[aria-modal="true"]';
export const pencereAcikMi = (): boolean => document.querySelector(PENCERE) !== null;

const kayanMi = (el: Element) => /auto|scroll/.test(getComputedStyle(el).overflowY);

/** Örtülme ölçüsünün baktığı noktalar (öğenin eni / boyu oranı): ortası + dört çeyreği. */
const NOKTALAR = [[0.5, 0.5], [0.25, 0.5], [0.75, 0.5], [0.5, 0.25], [0.5, 0.75]];

/** Web ölçücüsü — RN-web `testID` → `data-testid`, `accessibilityLabel` → `aria-label`. */
export const webOlcucu: HedefOlcucu = {
  olcer: true,
  ekran: () => ({ x: 0, y: 0, w: window.innerWidth, h: window.innerHeight }),
  olc: (id) => {
    const el = bul(id);
    return el ? dikdortgen(el) : undefined;
  },
  gorunurAlan: (id) => {
    let alan = webOlcucu.ekran();
    const el = bul(id);
    for (let k = el?.parentElement; k; k = k.parentElement) if (kayanMi(k)) alan = kesisim(alan, dikdortgen(k) ?? alan);
    const menu = document.querySelector(`[data-testid="${ALT_MENU}"]`);
    // Açık pencere menünün üstündedir; menünün kendi düğmesi menüye göre kesilmez.
    if (!el || !menu || menu.contains(el) || el.closest(PENCERE)) return alan;
    return menununUstu(alan, dikdortgen(menu));
  },
  acilDurdurlar: () =>
    Array.from(document.querySelectorAll("[data-testid], [aria-label]"))
      .filter((el) => (el.getAttribute("data-testid") ?? "").includes("acil-durdur") || acilDurdurEtiketiMi(el.getAttribute("aria-label") ?? ""))
      .map(dikdortgen),
  pencere: (id) => {
    const acik = Array.from(document.querySelectorAll(PENCERE)).pop();
    if (!acik) return null;
    const dugmeler = Array.from(acik.querySelectorAll('[role="button"], button, input, textarea')).map(dikdortgen);
    return { hedefIcinde: !!id && acik.contains(bul(id)), dugmeler: dugmeler.filter((d): d is Dikdortgen => !!d) };
  },
  dokunusDinle: (id, f) => {
    const dinle = (e: Event) => {
      if (bul(id)?.contains(e.target as Node | null)) setTimeout(f, 0); // öğe önce KENDİ işini yapar
    };
    document.addEventListener("click", dinle, true);
    return () => document.removeEventListener("click", dinle, true);
  },
  ortulu: (id) => {
    const el = bul(id);
    if (!el || !document.elementsFromPoint) return false;
    const r = el.getBoundingClientRect();
    const arkada = NOKTALAR.filter(([a, b]) => {
      const ustte = document.elementsFromPoint(r.left + r.width * a, r.top + r.height * b).find((e) => !e.closest('[data-testid="ogretici-katmani"]'));
      return !!ustte && !el.contains(ustte) && !ustte.contains(el);
    });
    return arkada.length >= 2; // tek nokta (yalnız kenarı değen çubuk) yetmez
  },
  kapali: (id) => bul(id)?.getAttribute("aria-disabled") === "true",
  // Yalnız KENDİ kayan kapsayıcısı: `scrollIntoView` kesen (`overflow: hidden`) uygulama kabuğunu da iter → başlık şeridin altında kalır, altta
  // boş bant açılır ve tanıtım kapanınca da düzelmez.
  kaydir: (id) => {
    const el = bul(id);
    for (let k = el?.parentElement; k; k = k.parentElement) {
      if (!kayanMi(k)) continue;
      const [h, kap] = [el!.getBoundingClientRect(), k.getBoundingClientRect()];
      k.scrollTop += h.top + h.height / 2 - (kap.top + kap.height / 2);
    }
  },
  bas: (id) => {
    const el = bul(id) as HTMLElement | null;
    el?.click();
    return !!el;
  },
  yaz: (id, metin) => {
    const el = bul(id);
    if (!(el instanceof HTMLInputElement) || el.value.trim()) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, metin); // React'in denetimli kutusu değişimi böyle görür
    el.dispatchEvent(new Event("input", { bubbles: true }));
  },
};

/** Native: karartma YOK (fail-safe), dokunuş / bas yok. */
export const olcucusuz: HedefOlcucu = {
  olcer: false,
  ekran: () => ({ x: 0, y: 0, w: 0, h: 0 }),
  olc: () => null,
  gorunurAlan: () => ({ x: 0, y: 0, w: 0, h: 0 }),
  acilDurdurlar: () => [],
  pencere: () => null,
  dokunusDinle: () => () => undefined,
  ortulu: () => false,
  kapali: () => false,
  kaydir: () => undefined,
  bas: () => false,
  yaz: () => undefined,
};
