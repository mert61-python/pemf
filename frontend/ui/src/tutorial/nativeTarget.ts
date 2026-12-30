// Author: mertaygn, cglrgrkn
/**
 * DA-41 (INC-A-59 / K-G81-8 · INC-E-42 PLT-1) — telefon / tablet UYGULAMASINDA dersin gösterdiği öğenin yeri. Uygulamada DOM yok: öğe React'in
 * çizim ağacında testID'siyle ya da okunan adıyla bulunur, yeri React Native'in ölçü modülünden okunur (`getBoundingClientRect`in kaynağı).
 * İkisi de belgelenmiş arayüz değildir → bulunamaz / değişirse sonuç `null`dır, HATA FIRLATILMAZ: ders eskisi gibi vurgusuz sürer.
 *
 * Karartma YOK, yalnız dokunuşu geçiren halka: ACİL DURDUR hiçbir koşulda karartılmaz; halka ona değecekse çizilmez (dersin konusu o değilse).
 * RN penceresi (`Modal`) açıkken de çizilmez (halka pencerenin altında kalır).
 */
import { TurboModuleRegistry, type TurboModule } from "react-native";

import { halkaKutusu, kesisim, kesisir, menununUstu, type Dikdortgen } from "@/tutorial/dimming";
import type { Hedef } from "@/tutorial/engine";
import { acilDurdurEtiketiMi, ALT_MENU } from "@/tutorial/gauge";

interface Fiber {
  type: unknown;
  child: Fiber | null;
  sibling: Fiber | null;
  return: Fiber | null;
  alternate: Fiber | null;
  memoizedProps: Record<string, unknown> | string | null;
  stateNode: { node?: unknown; current?: Fiber; scrollTo?: (o: { x: number; y: number; animated: boolean }) => void } | null;
}
interface NativeDom extends TurboModule {
  getBoundingClientRect(node: unknown, includeTransform: boolean): readonly number[];
  getScrollPosition(node: unknown): readonly number[];
}
export interface NativeTarget {
  /** Halka katmanına göre yeri; ekranda görünmüyorsa ya da halka ACİL DURDUR'a değecekse `null`. */
  rect: Dikdortgen | null;
  /** Okunan adı — halka çizilemiyorsa balon düğmeyi adıyla söyler. */
  name: string | null;
  /** Kayan listenin dışında kaldıysa görünür yere kaydırır. */
  reveal: (() => void) | null;
}

export const RING_MARGIN = 4;
const LESSON_BAND = "ogretici-ust-bant";

const prop = (f: Fiber, ad: string): unknown => (typeof f.memoizedProps === "object" ? f.memoizedProps?.[ad] : undefined);
const hostMu = (f: Fiber) => typeof f.type === "string";
/** Ağacın iki kopyası vardır; `return` bağı ötekini gösterebilir. */
const ayni = (a: Fiber, b: Fiber) => a === b || a.alternate === b;

/** Çizilmiş öğeler (ağaç sırasında); dersin kendi balonu sayılmaz. */
function hostlar(kok: Fiber): Fiber[] {
  const sonuc: Fiber[] = [];
  const yigin: (Fiber | null)[] = [kok];
  while (yigin.length > 0) {
    const f = yigin.pop();
    if (!f) continue;
    yigin.push(f.sibling);
    if (prop(f, "testID") === LESSON_BAND) continue;
    if (hostMu(f)) sonuc.push(f);
    yigin.push(f.child);
  }
  return sonuc;
}
function ustOge(f: Fiber): Fiber | null {
  let u = f.return;
  while (u && !hostMu(u)) u = u.return;
  return u;
}
function icinde(kap: Fiber, f: Fiber): boolean {
  for (let u: Fiber | null = f; u; u = u.return) if (ayni(u, kap)) return true;
  return false;
}
function yazi(f: Fiber): string {
  if (typeof f.memoizedProps === "string") return f.memoizedProps;
  let s = "";
  for (let c = f.child; c; c = c.sibling) s += yazi(c);
  return s;
}
const metin = (v: unknown) => (typeof v === "string" ? v : null);
/** Web ölçücüsüyle (`olcucu.adi`) aynı sıra: etiket, yer tutucu, yazı. */
const adi = (f: Fiber): string => metin(prop(f, "accessibilityLabel")) ?? metin(prop(f, "placeholder")) ?? yazi(f).trim();
const adli = (f: Fiber) => prop(f, "accessible") === true || ["accessibilityLabel", "placeholder", "accessibilityRole", "role"].some((k) => metin(prop(f, k)) !== null);

class Olcu {
  constructor(private readonly dom: NativeDom, readonly ogeler: Fiber[]) {}

  yer(f: Fiber): Dikdortgen | null {
    const [x, y, w, h] = this.dom.getBoundingClientRect(f.stateNode?.node, true);
    return w > 0 && h > 0 ? { x, y, w, h } : null;
  }

  bul(h: Hedef): Fiber | null {
    if (typeof h === "string") return this.ogeler.find((f) => prop(f, "testID") === h) ?? null;
    if ("kapsayan" in h) return this.kapsayici(h.kapsayan.map((k) => this.bul(k)));
    if ("ilk" in h) return h.ilk.map((k) => this.bul(k)).find((f) => f) ?? null;
    const kap = h.kap ? this.bul(h.kap) : null;
    const ad = h.ad();
    const uyan = this.ogeler.filter((f) => adli(f) && adi(f) === ad && (!h.kap || (!!kap && icinde(kap, f))));
    return uyan.find((f) => this.yer(f)) ?? uyan[0] ?? null;
  }

  private kapsayici(ogeler: (Fiber | null)[]): Fiber | null {
    let k = ogeler[0] ? ustOge(ogeler[0]) : null;
    while (k && !ogeler.every((o) => !!o && icinde(k!, o))) k = ustOge(k);
    return k;
  }

  /** Öğenin ortası, içinde kaydığı bir listenin görünen bölümünün dışındaysa oraya kaydıran işlev; görünüyorsa `null`. */
  kaydirici(f: Fiber, yer: Dikdortgen): (() => void) | null {
    const [ox, oy] = [yer.x + yer.w / 2, yer.y + yer.h / 2];
    for (let u = ustOge(f); u; u = ustOge(u)) {
      if (!/ScrollView$/.test(u.type as string)) continue;
      const kap = this.yer(u);
      if (!kap || (ox >= kap.x && ox <= kap.x + kap.w && oy >= kap.y && oy <= kap.y + kap.h)) continue;
      const [sol, ust] = this.dom.getScrollPosition(u.stateNode?.node);
      let bilesen: Fiber | null = u;
      while (bilesen && typeof bilesen.stateNode?.scrollTo !== "function") bilesen = bilesen.return;
      const hedef = { x: Math.max(0, sol + ox - (kap.x + kap.w / 2)), y: Math.max(0, ust + oy - (kap.y + kap.h / 2)), animated: true };
      return () => bilesen?.stateNode?.scrollTo?.(hedef);
    }
    return null;
  }

  /** Öğenin görünebildiği alan: `ekran`, içinde kaydığı listeler ve alt menünün üstü (menünün kendi düğmesi hariç). */
  gorunurAlan(f: Fiber, ekran: Dikdortgen): Dikdortgen {
    let alan = ekran;
    for (let u = ustOge(f); u; u = ustOge(u)) if (/ScrollView$/.test(u.type as string)) alan = kesisim(alan, this.yer(u) ?? alan);
    const menu = this.bul(ALT_MENU);
    return menu && !icinde(menu, f) ? menununUstu(alan, this.yer(menu)) : alan;
  }

  /** Halka, dersin konusu olmayan bir ACİL DURDUR'a değer mi. */
  acileDeger(f: Fiber, halka: Dikdortgen): boolean {
    return this.ogeler.some((a) => {
      if (!String(prop(a, "testID") ?? "").includes("acil-durdur") && !acilDurdurEtiketiMi(metin(prop(a, "accessibilityLabel")) ?? "")) return false;
      const yer = this.yer(a);
      return !!yer && !icinde(a, f) && !icinde(f, a) && kesisir(yer, halka);
    });
  }
}

/** `layer`: halkanın çizileceği katmanın `ref`i. Öğe bulunamadı / ölçülemedi / pencere açık → `null`. */
export function findNativeTarget(layer: unknown, hedef: Hedef): NativeTarget | null {
  try {
    const katman = (layer as { __internalInstanceHandle?: Fiber } | null)?.__internalInstanceHandle;
    const dom = TurboModuleRegistry.get<NativeDom>("NativeDOMCxx");
    let kok = katman;
    while (kok?.return) kok = kok.return;
    if (!katman || !dom || !kok?.stateNode?.current) return null;
    const o = new Olcu(dom, hostlar(kok.stateNode.current));
    if (o.ogeler.some((f) => /ModalHostView/.test(f.type as string))) return null;
    const f = o.bul(hedef);
    if (!f) return null;
    const name = adi(f) || null;
    const [yer, taban] = [o.yer(f), o.yer(katman)];
    if (!yer || !taban) return { rect: null, name, reveal: null };
    const reveal = o.kaydirici(f, yer);
    const halka = halkaKutusu(yer, o.gorunurAlan(f, taban), RING_MARGIN);
    return { rect: halka && !reveal && !o.acileDeger(f, halka) ? { ...halka, x: halka.x - taban.x, y: halka.y - taban.y } : null, name, reveal };
  } catch {
    return null; // belgelenmemiş arayüz değişmiş: ders vurgusuz sürer
  }
}
