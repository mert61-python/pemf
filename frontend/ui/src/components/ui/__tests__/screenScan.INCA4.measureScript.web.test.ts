/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * INC-A-4 (Y582 erken inceleme A-G5K-3 + A-PLT-4) — SHP-13 KAPI'nın tarayıcıda koşan ölçü betikleri (`tools/ci/screen_scan.py` OLC / SON)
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

const BETIK_YOLU = "tools/ci/screen_scan.py";
const KAYNAK = fs.readFileSync(path.resolve(__dirname, "../../../../../..", BETIK_YOLU), "utf8");

type Betik = "OLC" | "SON" | "HEKIM" | "KARTLAR";
function betik(ad: Betik): string {
  const m = new RegExp(`^${ad} = r"""([\\s\\S]*?)"""`, "m").exec(KAYNAK);
  if (!m) throw new Error(`${BETIK_YOLU}: ${ad} betiği bulunamadı`);
  return m[1];
}

/** Ölçü betiğini sayfanın genel kapsamında koşar; istisnada null döner — `tara()` içindeki `js()` gibi (Runtime.evaluate
 * `exceptionDetails` → None: eski kapının "temiz" saydığı değer). */
function kos<T>(ad: Betik): T | null {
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
    <div role="button" data-kutu="0,580,400,60">ACİL DURDUR (7 bobin)</div>`;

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
    <div role="button" data-kutu="${cubukSol},300,${400 - cubukSol},60">ACİL DURDUR (7 bobin)</div>`;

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
    <div role="button" data-kutu="0,300,${cubukGenislik},60">ACİL DURDUR (7 bobin)</div>`;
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

// 2.4.5 #Z10: opak alt menünün / çubuğun / açılan pencerenin ARKASINDA kalan yazı görünmez; taban bunlarla (hasta adı, tarih) doluyordu.
describe("Z10 · OLC — üst üste binen yazı: görünmeyen ve ulaşılabilen yazı bulgu değil, karışan ya da çıkamayan yazı bulgu", () => {
  const OPAK = '{"backgroundColor":"rgb(13, 36, 38)"}';
  type Secenek = { zemin?: string; kap?: string; tepe?: string; cubukUst?: number; pencere?: boolean; dis?: string };
  /** 360 × 800 telefon: kayan kap (0–`kapAlt`), içinde 740–760'ta "Karabaş"; üstünde `cubukUst`ten başlayan çubukta "Ana Ekran". */
  const binen = ({ zemin = OPAK, kap = "360,360,1200,800", tepe = "cubuk-yazi", cubukUst = 730, pencere = false, dis = "0,0,360,800" }: Secenek = {}) => {
    document.body.innerHTML = `
      <div id="kap" data-stil='{"overflowY":"auto"}' data-olcu="${kap}" data-kutu="${dis}"><div id="icerik"><span id="yazi" data-kutu="10,740,100,20">Karabaş</span></div></div>
      <div id="dis"${pencere ? ' aria-modal="true"' : ""}><div id="cubuk" data-stil='${zemin}' data-kutu="0,${cubukUst},360,${800 - cubukUst}"><span id="cubuk-yazi" data-kutu="20,742,80,16">Ana Ekran</span></div></div>`;
    document.elementFromPoint = () => document.getElementById(tepe);
    const sonuc = kos<{ binen: string[] }>("OLC")?.binen;
    document.elementFromPoint = () => null;
    return sonuc;
  };
  const BULGU = ["Karabaş ⨯ Ana Ekran"];

  it("opak alt menünün arkasındaki yazı kaydırınca çıkıyor → bulgu değil (menünün yazısı da zemini de en üstte olabilir)", () => {
    expect(binen()).toEqual([]);
    expect(binen({ tepe: "cubuk" })).toEqual([]);
    expect(binen({ zemin: '{"backgroundColor":"rgba(13, 36, 38, 1)"}' })).toEqual([]);
    expect(binen({ kap: "360,360,830,800" })).toEqual([]); // tam 30 px kayar: yazının altı menünün üstüne gelir
  });

  it("KRİTİK: kaydırma payı yetmiyorsa ya da kap kaymıyorsa yazı hiç okunamaz → BULGU", () => {
    expect(binen({ kap: "360,360,829,800" })).toEqual(BULGU);
    expect(binen({ kap: "360,360,800,800" })).toEqual(BULGU);
    // Örten kutu kabın neredeyse tamamını kaplıyor: üstünde yazının 20 px'lik satırına yer yoksa kaydırmak yetmez.
    expect(binen({ cubukUst: 19, kap: "360,360,3000,800" })).toEqual(BULGU);
    expect(binen({ cubukUst: 20, kap: "360,360,3000,800" })).toEqual([]);
  });

  it("KRİTİK: zemin saydam / yarı saydam ya da kutu yazıyı tam örtmüyorsa iki yazı karışır → BULGU", () => {
    expect(binen({ zemin: "{}" })).toEqual(BULGU);
    expect(binen({ zemin: '{"backgroundColor":"rgba(0, 0, 0, 0.6)"}' })).toEqual(BULGU);
    expect(binen({ zemin: '{"backgroundColor":"rgb(13, 36, 38)","opacity":"0.5"}' })).toEqual(BULGU);
    expect(binen({ cubukUst: 750 })).toEqual(BULGU);
    expect(binen({ tepe: "icerik", zemin: "{}" })).toEqual(BULGU);
  });

  it("açılan pencerenin opak kartı arkasını örter → bulgu değil; saydam kart → BULGU", () => {
    expect(binen({ pencere: true, kap: "360,360,800,800" })).toEqual([]);
    expect(binen({ pencere: true, kap: "360,360,800,800", zemin: "{}" })).toEqual(BULGU);
  });

  it("kendi kabının görünen alanı dışında kırpılan yazı çizilmez → bulgu değil; kabın içindeyse BULGU", () => {
    expect(binen({ zemin: "{}", dis: "0,0,360,741" })).toEqual([]);
    expect(binen({ zemin: "{}", dis: "0,760,360,40" })).toEqual([]);
    expect(binen({ zemin: "{}", dis: "0,0,360,760" })).toEqual(BULGU);
  });

  it("aynı kabın içindeki iki yazı, ortak zeminde ve hiçbiri en üstte değilken ölçü aynen", () => {
    document.body.innerHTML = `<div id="kap" data-stil='{"overflowY":"auto"}' data-olcu="360,360,1200,800" data-kutu="0,0,360,800">
      <span id="a" data-kutu="10,740,100,20">Bir</span><span id="b" data-kutu="20,742,80,16" data-stil='${OPAK}'>İki</span></div><div id="perde"></div>`;
    for (const [tepe, beklenen] of [["b", ["Bir ⨯ İki"]], ["kap", ["Bir ⨯ İki"]], ["perde", []]] as const) {
      document.elementFromPoint = () => document.getElementById(tepe);
      expect(kos<{ binen: string[] }>("OLC")?.binen).toEqual(beklenen);
    }
    // Hangisinin üstte olduğu anlaşılmıyorsa (nokta ikisini de saran öğede) örtülü sayılmaz.
    document.body.innerHTML = `<div data-stil='${OPAK}' data-kutu="0,730,360,70"><span data-kutu="20,742,80,16">Üç</span></div>
      <div data-stil='{"overflowY":"auto"}' data-olcu="360,360,3000,800" data-kutu="0,0,360,800"><span data-kutu="10,740,100,20">Dört</span></div>`;
    document.elementFromPoint = () => document.body;
    expect(kos<{ binen: string[] }>("OLC")?.binen).toEqual(["Üç ⨯ Dört"]);
    document.elementFromPoint = () => null;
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

describe("INC-A-79 · KARTLAR — Ana Ekran'da \"Ayrıntı\" açıkken iki kart kutusu kesişiyor mu", () => {
  const KART = '{"borderTopWidth":"1px","borderTopLeftRadius":"16px"}';
  /** `is` alt kenarı 440; ölçü kartı `ust`ten başlar (hata: 332 → 108 px biniyor). */
  const sayfa = (ust: number, { is = true, olcu = true, dis = "" } = {}) => `<div data-testid="ana-ekran">
    <div data-testid="ana-cihaz-durumu" data-kutu="16,60,328,44"><span data-kutu="16,68,90,24" data-stil='{"borderTopWidth":"1px","borderTopLeftRadius":"12px"}'>CANLI</span></div>
    ${is ? `<div data-kutu="16,120,328,320"><div data-kutu="16,120,328,120" data-stil='${KART}'>Yeni seans<div role="button" data-testid="ana-yeni-seans" data-kutu="32,170,296,52" data-stil='${KART}'>Yeni seans</div></div>
      <div data-kutu="16,256,328,184" data-stil='${KART}'>Son hastalar</div></div>` : ""}
    ${olcu ? `<div data-testid="ana-ayrinti-icerik" data-kutu="16,${ust},328,112"><div data-kutu="16,${ust},328,112" data-stil='${KART}'>Aktif Frekans<div data-testid="coil-table" data-kutu="24,${ust + 40},312,64"></div></div></div>` : ""}
    </div>${dis}`;

  it("KRİTİK: ölçü kartı iş kartının üstüne biniyor → çift adıyla; kartın İÇİNDEKİ düğme ve rozet kart sayılmaz", () => {
    document.body.innerHTML = sayfa(332);
    expect(kos<unknown>("KARTLAR")).toEqual({ is: 1, olcu: 1, binen: ["Son hastalar ⨯ Aktif Frekans"] });
  });

  it("KARŞIT: arada boşluk ya da en çok 2 px ortak kenar → kesişim yok (3 px → var); içeriğin dışındaki sabit çubuk sayılmaz", () => {
    const cubuk = `<div data-kutu="0,300,360,60" data-stil='${KART}'>ACİL DURDUR</div>`;
    for (const ust of [456, 440, 438]) {
      document.body.innerHTML = sayfa(ust, { dis: cubuk });
      expect(kos<unknown>("KARTLAR")).toEqual({ is: 1, olcu: 1, binen: [] });
    }
    document.body.innerHTML = sayfa(437);
    expect(kos<{ binen: string[] }>("KARTLAR")?.binen).toHaveLength(1);
  });

  it("KARŞIT: karta değen rozet (geniş ama alçak: 160 × 39) ve dar kutu (119 × 60) kart SAYILMAZ; 120 × 40 sayılır", () => {
    const kutu = (en: number, boy: number) => {
      document.body.innerHTML = sayfa(456);
      const e = document.createElement("div");
      e.setAttribute("data-kutu", `16,110,${en},${boy}`);
      e.setAttribute("data-stil", KART);
      e.textContent = "Rozet";
      document.querySelector('[data-testid="ana-cihaz-durumu"]')!.appendChild(e);
      return kos<{ binen: string[] }>("KARTLAR")?.binen;
    };
    expect(kutu(160, 39)).toEqual([]);
    expect(kutu(119, 60)).toEqual([]);
    expect(kutu(120, 40)).toEqual(["Rozet ⨯ Yeni seansYeni seans"]);
  });

  it("ÖLÇÜLEMEDİ işareti: seans sürerken `is` 0, Ayrıntı kapalıyken `olcu` 0, Ana Ekran yokken ikisi 0 (kapı çıkış 2 verir)", () => {
    document.body.innerHTML = sayfa(456, { is: false });
    expect(kos<unknown>("KARTLAR")).toEqual({ is: 0, olcu: 1, binen: [] });
    document.body.innerHTML = sayfa(456, { olcu: false });
    expect(kos<unknown>("KARTLAR")).toEqual({ is: 1, olcu: 0, binen: [] });
    document.body.innerHTML = "<div>başka ekran</div>";
    expect(kos<unknown>("KARTLAR")).toEqual({ is: 0, olcu: 0, binen: [] });
  });
});
