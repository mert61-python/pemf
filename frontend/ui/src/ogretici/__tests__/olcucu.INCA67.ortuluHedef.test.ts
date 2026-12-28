/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * INC-A-67 (1) — vurgulanan öğe sabit bir çubuğun (telefon alt menüsü, AI Pro ana düğmesi) ARKASINDAYSA ekranda "görünür" sayılmaz: kaydırılır.
 * jsdom yerleşim hesaplamaz → `elementsFromPoint`, öğelerin kutularından (sonra çizilen üstte) kurulur. Telefon boyu: 390 × 844.
 */
import { gorunurMu } from "@/ogretici/karartma";
import { olcucusuz, webOlcucu } from "@/ogretici/olcucu";

const EKRAN = { x: 0, y: 0, w: 390, h: 844 };
type Kutu = () => { left: number; top: number; width: number; height: number };
const kutular = new Map<Element, Kutu>();

function oge(testId: string, kutu: Kutu, ust: Element = document.body, stil = ""): HTMLElement {
  const el = document.createElement("div");
  el.setAttribute("data-testid", testId);
  el.style.cssText = stil;
  el.getBoundingClientRect = () => kutu() as DOMRect;
  kutular.set(el, kutu);
  ust.appendChild(el);
  return el;
}
/** Kayan ekran + içindeki düğme (`ustBosluk` px aşağıda; kaydırınca yukarı gelir) + telefonun alt menüsü (sabit, 64 px, üstte). */
function telefonEkrani(ustBosluk: number) {
  const kap = oge("ekran", () => ({ left: 0, top: 100, width: 390, height: 744 }), document.body, "overflow-y: auto");
  const dugme = oge("dugme", () => ({ left: 20, top: ustBosluk - kap.scrollTop, width: 350, height: 48 }), kap);
  oge("menu-alt", () => ({ left: 0, top: 780, width: 390, height: 64 }));
  return { kap, dugme };
}

beforeEach(() => {
  document.body.innerHTML = "";
  kutular.clear();
  document.elementsFromPoint = (x, y) =>
    [...kutular].reverse().filter(([el, k]) => {
      const r = k();
      return el.isConnected && x >= r.left && x < r.left + r.width && y >= r.top && y < r.top + r.height;
    }).map(([el]) => el);
});
afterEach(() => {
  delete (document as Partial<Document>).elementsFromPoint;
});

it("DA-43: soluk (basılamayan) öğe `kapali`; etkin ve ekranda olmayan öğe değil", () => {
  const { dugme } = telefonEkrani(300);
  expect(webOlcucu.kapali("dugme")).toBe(false);
  dugme.setAttribute("aria-disabled", "true"); // RN-web: `disabled` → aria-disabled="true"
  expect([webOlcucu.kapali("dugme"), webOlcucu.kapali("yok"), olcucusuz.kapali("dugme")]).toEqual([true, false, false]);
});

it("KRİTİK (telefon): alt menünün arkasındaki düğme ekran sınırları içinde olsa da ÖRTÜLÜ; kaydırınca örtü kalkar", () => {
  telefonEkrani(788);
  expect(gorunurMu(EKRAN, webOlcucu.olc("dugme")!)).toBe(true); // yalnız konuma bakmak yetmiyordu
  expect(webOlcucu.ortulu("dugme")).toBe(true);
  webOlcucu.kaydir("dugme");
  expect(webOlcucu.ortulu("dugme")).toBe(false);
});

it("yarısı arkada kalan düğme de örtülü; menüye yalnız kenarı değen düğme değil", () => {
  telefonEkrani(752); // 752–800: ortası (776) açık, alt çeyreği (788) menünün arkasında
  expect(webOlcucu.ortulu("dugme")).toBe(false);
  document.body.innerHTML = "";
  kutular.clear();
  telefonEkrani(757); // ortası 781 → arkada
  expect(webOlcucu.ortulu("dugme")).toBe(true);
});

it("KRİTİK: öğreticinin kendi katmanı (karartma, balon) ve öğenin kendi içi / dışındaki kap örtü SAYILMAZ", () => {
  const tam: Kutu = () => ({ left: 0, top: 0, width: 390, height: 844 });
  const { dugme } = telefonEkrani(300);
  oge("yazi", () => ({ left: 40, top: 300, width: 300, height: 48 }), dugme);
  oge("ogretici-karartma", tam, oge("ogretici-katmani", tam));
  expect(webOlcucu.ortulu("dugme")).toBe(false);
  document.body.innerHTML = "";
  kutular.clear();
  telefonEkrani(788);
  oge("ogretici-karartma", tam, oge("ogretici-katmani", tam)); // katmanın ALTINDAKİ menü yine sayılır
  expect(webOlcucu.ortulu("dugme")).toBe(true);
});

it("noktada öğenin yalnız kendi kabı varsa (dokunuşu geçiren / kırpılan öğe) örtülü denmez", () => {
  const { dugme } = telefonEkrani(300);
  kutular.delete(dugme);
  expect(webOlcucu.ortulu("dugme")).toBe(false);
});

it("öğe yoksa, tarayıcı noktayı söyleyemiyorsa ya da telefon uygulamasında (konum ölçülemez) örtülü denmez", () => {
  const sor = (id: string) => {
    let s: boolean | "patladı" = "patladı";
    expect(() => (s = webOlcucu.ortulu(id))).not.toThrow();
    return s;
  };
  telefonEkrani(788);
  expect(sor("yok")).toBe(false);
  delete (document as Partial<Document>).elementsFromPoint;
  expect(sor("dugme")).toBe(false);
  expect(olcucusuz.ortulu("dugme")).toBe(false);
});
