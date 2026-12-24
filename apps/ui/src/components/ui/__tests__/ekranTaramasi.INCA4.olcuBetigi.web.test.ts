/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * INC-A-4 (Y582 erken inceleme A-G5K-3 + A-PLT-4) — SHP-13 KAPI'nın tarayıcıda koşan ölçü betikleri (`scripts/ekran_taramasi.py` OLC / SON)
 * ölçemediği yeri SESSİZCE "temiz" saymaz.
 * ===========================================================================================================================
 * ÖLÇÜLEN KUSUR (22-12, başsız Edge sondası + taban ilk dolumunun ham ölçüsü):
 * (1) SON sayfa sonundaki yazıyı `e.innerText.trim()` ile okuyordu. SVG `<text>`'te innerText YOK (Edge: `typeof === "undefined"`) →
 *     TypeError → `js()` None → "ACİL DURDUR sayfa sonunu örtüyor mu" ölçüsü düşüyor, kapı 0 veriyordu. Taban dolumunda KPI ekranı 5 boyutta
 *     `son: null` (react-native-chart-kit eksen yazıları web'de SVG `<text>`).
 * (2) "kesik" yalnız YATAY taşmayı sayıyordu. react-native-web `numberOfLines ≥ 2` metni -webkit-line-clamp + `overflow: clip` ile DİKEYDE
 *     kırpar (Edge: scrollHeight 144 > clientHeight 36, scrollWidth = clientWidth) → iki satıra kırpılan metin kapıda görünmüyordu.
 * Betik depodaki .py'den OKUNUR (kopya değil). jsdom yerleşim yapmaz: kutu ölçüleri / kaydırma ölçüleri / hesaplanan stil test verisinden
 * (`data-kutu` sol,üst,gen,yük · `data-olcu` scrollWidth,clientWidth,scrollHeight,clientHeight · `data-stil`) gelir; innerText Chrome'daki
 * gibi YALNIZ HTML öğesinde tanımlı (SVG'de yok).
 */
import * as fs from "fs";
import * as path from "path";

const BETIK_YOLU = "scripts/ekran_taramasi.py";
const KAYNAK = fs.readFileSync(path.resolve(__dirname, "../../../../../..", BETIK_YOLU), "utf8");

function betik(ad: "OLC" | "SON" | "HEKIM"): string {
  const m = new RegExp(`^${ad} = r"""([\\s\\S]*?)"""`, "m").exec(KAYNAK);
  if (!m) throw new Error(`${BETIK_YOLU}: ${ad} betiği bulunamadı`);
  return m[1];
}

/** Ölçü betiğini sayfanın genel kapsamında koşar; istisnada null döner — `tara()` içindeki `js()` gibi (Runtime.evaluate
 * `exceptionDetails` → None: eski kapının "temiz" saydığı değer). */
function kos<T>(ad: "OLC" | "SON" | "HEKIM"): T | null {
  try {
    return (0, eval)(betik(ad)) as T;
  } catch {
    return null;
  }
}

const STIL_VARSAYILAN = {
  visibility: "visible",
  display: "block",
  opacity: "1",
  overflowX: "visible",
  overflowY: "visible",
  webkitLineClamp: "none",
};

function sayilar(e: Element, ad: string, n: number): number[] {
  const v = (e.getAttribute(ad) ?? "").split(",").filter(Boolean).map(Number);
  return v.length === n ? v : new Array(n).fill(0);
}

const asil: { [k: string]: PropertyDescriptor | undefined } = {};
const ORTULEN = ["scrollWidth", "clientWidth", "scrollHeight", "clientHeight"] as const;
let asilKutu: typeof Element.prototype.getBoundingClientRect;
let asilStil: typeof window.getComputedStyle;

beforeAll(() => {
  asilKutu = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const [left, top, width, height] = sayilar(this, "data-kutu", 4);
    return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
  };
  ORTULEN.forEach((ad, i) => {
    asil[ad] = Object.getOwnPropertyDescriptor(Element.prototype, ad);
    Object.defineProperty(Element.prototype, ad, {
      configurable: true,
      get(this: Element) {
        return sayilar(this, "data-olcu", 4)[i];
      },
    });
  });
  asil.innerText = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "innerText");
  Object.defineProperty(HTMLElement.prototype, "innerText", {
    configurable: true,
    get(this: HTMLElement) {
      return this.textContent ?? "";
    },
  });
  asilStil = window.getComputedStyle;
  window.getComputedStyle = ((e: Element) => ({
    ...STIL_VARSAYILAN,
    ...JSON.parse(e.getAttribute("data-stil") ?? "{}"),
  })) as unknown as typeof window.getComputedStyle;
  document.elementFromPoint = () => null;
});

afterAll(() => {
  Element.prototype.getBoundingClientRect = asilKutu;
  window.getComputedStyle = asilStil;
  for (const ad of [...ORTULEN]) {
    if (asil[ad]) Object.defineProperty(Element.prototype, ad, asil[ad]!);
    else delete (Element.prototype as unknown as Record<string, unknown>)[ad];
  }
  if (asil.innerText) Object.defineProperty(HTMLElement.prototype, "innerText", asil.innerText);
  else delete (HTMLElement.prototype as unknown as Record<string, unknown>).innerText;
});

describe("INC-A-4 · SON — sayfa sonundaki yazı SVG <text> olsa da ölçülür (sessiz None yok)", () => {
  const sayfa = (svgAlt: number) => `
    <div id="kap" data-stil='{"overflowY":"auto"}' data-olcu="400,400,2000,600" data-kutu="0,0,400,600">
      <div data-kutu="0,100,300,20">Performans Raporu</div>
      <svg data-kutu="0,400,300,${svgAlt - 400}"><text data-kutu="0,${svgAlt - 12},40,12">Pzt 12</text></svg>
      <div data-kutu="0,540,300,20">Son kart yazısı</div>
    </div>
    <div role="button" data-kutu="0,580,400,60">🚨 ACİL DURDUR (7 bobin)</div>`;

  it("en alttaki yazı SVG <text> ve ACİL DURDUR'un ALTINDA → örtüyor (ölçü düşmez)", () => {
    document.body.innerHTML = sayfa(600);
    expect(document.querySelector("text")!.namespaceURI).toBe("http://www.w3.org/2000/svg");
    expect((document.querySelector("text") as unknown as { innerText?: string }).innerText).toBeUndefined(); // Chrome'daki gibi
    expect(kos<unknown>("SON")).toEqual({ kaydir: true, sonYazi: "Pzt 12", orten: true });
  });

  it("KARŞIT: en alttaki SVG yazısı çubuğun üstünde → örtmüyor; HTML yazısı en altta → onun metni", () => {
    document.body.innerHTML = sayfa(560);
    expect(kos<unknown>("SON")).toEqual({ kaydir: true, sonYazi: "Pzt 12", orten: false });
    document.body.innerHTML = sayfa(530);
    expect(kos<unknown>("SON")).toEqual({ kaydir: true, sonYazi: "Son kart yazısı", orten: false });
  });
});

// INC-C-25 A kolu (R4a2-TD-2): SON en büyük kaydırılan kabı seçer (kısa içerikte sol RAY menüsü) ve yalnız DİKEY karşılaştırıyordu → rayın sağında
// duran ACİL DURDUR çubuğu ray'ın son satırını "örtüyor" sayılıyordu (yatay telefonda yanlış pozitif; tabana metinsiz anahtarla girip o hücrenin
// örtme denetimini susturuyordu). Örtme artık YATAY kesişim de ister.
describe("INC-C-25 · SON — örtme yatay kesişim de ister (rayın sağındaki çubuk rayı örtmez)", () => {
  const sayfa = (cubukSol: number) => `
    <div id="ray" data-stil='{"overflowY":"auto"}' data-olcu="80,80,900,360" data-kutu="0,0,80,360">
      <div data-kutu="0,330,80,20">Çıkış Yap</div>
    </div>
    <div role="button" data-kutu="${cubukSol},300,${400 - cubukSol},60">🚨 ACİL DURDUR (7 bobin)</div>`;

  it("KRİTİK: çubuk rayın SAĞINDA (yatayda kesişmez) → örtmüyor", () => {
    document.body.innerHTML = sayfa(100);
    expect(kos<unknown>("SON")).toEqual({ kaydir: true, sonYazi: "Çıkış Yap", orten: false });
  });

  it("KARŞIT: çubuk rayın ÜSTÜNE taşıyor (yatayda kesişir) → örtüyor", () => {
    document.body.innerHTML = sayfa(40);
    expect(kos<unknown>("SON")).toEqual({ kaydir: true, sonYazi: "Çıkış Yap", orten: true });
  });

  // G5b1b-7 (INC-A-39 (3), erken inceleme A-G5b-1b): yatay kesişimin `sol < usag - 2` yarısı sınanmıyordu — çubuk son satırın tamamen SOLUNDA.
  const sayfaSol = (cubukGenislik: number) => `
    <div id="ray" data-stil='{"overflowY":"auto"}' data-olcu="80,80,900,360" data-kutu="200,0,80,360">
      <div data-kutu="200,330,80,20">Çıkış Yap</div>
    </div>
    <div role="button" data-kutu="0,300,${cubukGenislik},60">🚨 ACİL DURDUR (7 bobin)</div>`;
  it("KRİTİK: çubuk son satırın tamamen SOLUNDA → örtmüyor; sınır ±2 px (sağ kenar 202 örtmez, 203 örter)", () => {
    document.body.innerHTML = sayfaSol(150);
    expect(kos<unknown>("SON")).toEqual({ kaydir: true, sonYazi: "Çıkış Yap", orten: false });
    document.body.innerHTML = sayfaSol(202);
    expect(kos<unknown>("SON")).toEqual({ kaydir: true, sonYazi: "Çıkış Yap", orten: false });
    document.body.innerHTML = sayfaSol(203);
    expect(kos<unknown>("SON")).toEqual({ kaydir: true, sonYazi: "Çıkış Yap", orten: true });
  });
});

describe("INC-A-4 · OLC — kesik ölçütü dikey kırpılmayı (line-clamp) da sayar", () => {
  const kesik = () => kos<{ kesik: string[] }>("OLC")?.kesik;

  it("numberOfLines ≥ 2 (line-clamp + overflow clip) metni dikeyde kırpılınca KESİK", () => {
    document.body.innerHTML = `
      <div data-kutu="10,10,80,36" data-olcu="80,80,144,36"
           data-stil='{"display":"-webkit-box","webkitLineClamp":"2","overflowX":"clip","overflowY":"clip"}'>Hazır ayar (literatür) — hedefe göre doz</div>`;
    expect(kesik()).toEqual(["Hazır ayar (literatür) — hedefe göre doz (36/144)"]);
  });

  it("KARŞIT: sığan satır sınırlı metin, satır sınırsız taşma, görünür taşma KESİK DEĞİL; yatay kesik AYNEN", () => {
    document.body.innerHTML = `
      <div data-kutu="10,10,300,18" data-olcu="300,300,18,18" data-stil='{"webkitLineClamp":"2","overflowY":"clip"}'>Sığan metin</div>
      <div data-kutu="10,40,300,18" data-olcu="300,300,19,18" data-stil='{"webkitLineClamp":"2","overflowY":"clip"}'>Bir piksel pay</div>
      <div data-kutu="10,70,300,40" data-olcu="300,300,90,40" data-stil='{"overflowY":"hidden"}'>Satır sınırsız</div>
      <div data-kutu="10,120,300,40" data-olcu="300,300,90,40" data-stil='{"webkitLineClamp":"2"}'>Görünür taşma</div>
      <div data-kutu="10,170,100,18" data-olcu="160,100,18,18" data-stil='{"overflowX":"hidden"}'>Yatay kesik</div>`;
    expect(kesik()).toEqual(["Yatay kesik (100/160)"]);
  });
});

describe("Y578 · HEKIM — geniş ekranda hekim / e-posta çipi BAŞLIKTA mı (1 dokunuş)", () => {
  const sayfa = (cip: string) => `<div data-testid="kabuk-baslik" data-kutu="0,0,1024,64">${cip}</div>
    <div data-testid="profil-menu-kart" data-kutu="600,60,300,200"><div data-testid="operator-cipi" data-kutu="700,80,200,40">x@y.com</div></div>`;

  it("çip başlıkta ve görünür → cip: true; başlıkta değil (yalnız profil menüsünde) → cip: false", () => {
    document.body.innerHTML = sayfa(`<div data-testid="operator-cipi" data-kutu="700,12,200,40">x@y.com</div>`);
    expect(kos<unknown>("HEKIM")).toEqual({ baslik: true, cip: true });
    document.body.innerHTML = sayfa("");
    expect(kos<unknown>("HEKIM")).toEqual({ baslik: true, cip: false });
  });

  it("KARŞIT: gizli / sıfır boyutlu / ekran dışındaki çip başlıkta SAYILMAZ; başlık yoksa ölçü geçersiz", () => {
    for (const cip of [
      `<div data-testid="operator-cipi" data-kutu="700,12,200,40" data-stil='{"display":"none"}'>x</div>`,
      `<div data-testid="operator-cipi" data-kutu="700,12,200,40" data-stil='{"visibility":"hidden"}'>x</div>`,
      `<div data-testid="operator-cipi" data-kutu="700,12,200,40" data-stil='{"opacity":"0"}'>x</div>`,
      `<div data-testid="operator-cipi" data-kutu="700,12,0,40">x</div>`,
      `<div data-testid="operator-cipi" data-kutu="700,12,200,1">x</div>`,
      `<div data-testid="operator-cipi" data-kutu="${innerWidth - 100},12,200,40">x</div>`,
      `<div data-testid="operator-cipi" data-kutu="-50,12,200,40">x</div>`,
    ]) {
      document.body.innerHTML = sayfa(cip);
      expect(kos<unknown>("HEKIM")).toEqual({ baslik: true, cip: false });
    }
    document.body.innerHTML = `<div data-testid="operator-cipi" data-kutu="10,10,200,40">x</div>`;
    expect(kos<unknown>("HEKIM")).toEqual({ baslik: false, cip: false });
  });
});
