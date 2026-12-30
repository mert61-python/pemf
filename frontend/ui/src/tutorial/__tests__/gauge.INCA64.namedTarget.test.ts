/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * INC-A-64 — testID'si olmayan öğe ERİŞİLEBİLİR ADIYLA bulunur (ürünle aynı katalog anahtarı). Kural: `aria-label` varsa ad odur, yoksa yazısı;
 * `kap` aramayı bir kaba sınırlar; aynı addan birden çok varsa ekranda yer kaplayan ilki; düz yazı (dokunulamaz) hedef DEĞİL.
 */
import { bul, olcucusuz, webOlcucu } from "@/tutorial/gauge";

function oge(html: string, gorunur = true, ust: Element = document.body): Element {
  const s = document.createElement("div");
  s.innerHTML = html;
  const el = s.firstElementChild!;
  const [w, h] = gorunur ? [100, 40] : [0, 0];
  el.getBoundingClientRect = () => ({ left: 10, top: 20, width: w, height: h }) as DOMRect;
  ust.appendChild(el);
  return el;
}
const ad = (metin: string, kap?: string) => ({ ad: () => metin, kap });

beforeEach(() => {
  document.body.innerHTML = "";
});

it("etiket, yoksa yazı; düz yazı ve başka etiketli öğe SAYILMAZ", () => {
  oge("<div>Hasta Seç</div>");
  oge('<div role="button" aria-label="Başka">Hasta Seç</div>');
  const etiketli = oge('<div aria-label="Hasta Ekle">+</div>');
  const yazili = oge('<div tabindex="0"><span> Hasta Seç </span></div>');
  expect(bul(ad("Hasta Ekle"))).toBe(etiketli);
  expect(bul(ad("Hasta Seç"))).toBe(yazili);
  expect(bul(ad("Hasta"))).toBeNull(); // parça eşleşmez
});

it("aynı ad: görünür olan; hiçbiri görünmüyorsa ilki (gizli → konum null, yok → undefined)", () => {
  const gizli = oge('<button aria-label="Kapat">x</button>', false);
  expect(bul(ad("Kapat"))).toBe(gizli);
  expect(webOlcucu.olc(ad("Kapat"))).toBeNull();
  const gorunen = oge('<button aria-label="Kapat">x</button>');
  expect(bul(ad("Kapat"))).toBe(gorunen);
  expect(webOlcucu.olc(ad("Kapat"))).toEqual({ x: 10, y: 20, w: 100, h: 40 });
  expect(webOlcucu.olc(ad("Yok"))).toBeUndefined();
});

it("`kap`: yalnız o kabın içinde; kap yoksa bulunmaz", () => {
  oge('<button aria-label="Seansı durdur">x</button>');
  const kart = oge('<div data-testid="kontrol-seans-karti"></div>');
  const icteki = oge('<button aria-label="Seansı durdur">x</button>', true, kart);
  expect(bul(ad("Seansı durdur", "kontrol-seans-karti"))).toBe(icteki);
  expect(bul(ad("Seansı durdur", "ana-seans-karti"))).toBeNull();
});

it("INC-A-69 (3) — metin kutusu etiketsizse yer tutucusuyla bulunur; etiketi varsa ad etikettir", () => {
  const kutu = oge('<input placeholder="Hasta ara">');
  oge('<input placeholder="Hasta seç" aria-label="Hasta">');
  expect(bul(ad("Hasta ara"))).toBe(kutu);
  expect(bul(ad("Hasta seç"))).toBeNull();
});

describe("Y806 — `ilk`: ekranda olan İLK öğe (Geçmiş menüde görünmüyorsa onu açan Daha Fazla)", () => {
  it("KRİTİK: sıradaki ilk var olan öğe; hiçbiri yoksa null; öğe sonradan gelince o seçilir", () => {
    document.body.innerHTML = '<div data-testid="menu-daha-fazla"></div>';
    const h = { ilk: ["menu-gecmis", "menu-daha-fazla"] };
    expect(bul(h)?.getAttribute("data-testid")).toBe("menu-daha-fazla");
    document.body.insertAdjacentHTML("beforeend", '<div data-testid="menu-gecmis"></div>');
    expect(bul(h)?.getAttribute("data-testid")).toBe("menu-gecmis");
    expect(bul({ ilk: ["yok", "o-da-yok"] })).toBeNull();
  });
});

describe("INC-A-69 (3) — `kapsayan`: öğeleri içeren EN KÜÇÜK kutu", () => {
  const kur = () => {
    const kart = oge('<div id="kart"><div id="satir"><b data-testid="kod"></b><i data-testid="not"></i></div><button aria-label="Kapat">x</button></div>');
    return { kart, satir: kart.querySelector("#satir") };
  };
  it("tek öğe → hemen üstündeki kutu; iki öğe → ikisini birden içeren en yakın kutu (testID ve ad karışık)", () => {
    const { kart, satir } = kur();
    expect(bul({ kapsayan: ["kod"] })).toBe(satir);
    expect(bul({ kapsayan: ["kod", "not"] })).toBe(satir);
    expect(bul({ kapsayan: ["kod", ad("Kapat")] })).toBe(kart);
    expect(webOlcucu.olc({ kapsayan: ["kod", ad("Kapat")] })).toEqual({ x: 10, y: 20, w: 100, h: 40 });
  });
  it("FAIL-SAFE: öğelerden biri ekranda yoksa hedef de YOK (yanlış kutu gösterilmez)", () => {
    kur();
    expect(bul({ kapsayan: ["yok"] })).toBeNull();
    expect(bul({ kapsayan: ["kod", "yok"] })).toBeNull();
    expect(webOlcucu.olc({ kapsayan: ["yok", "kod"] })).toBeUndefined();
  });
});

it("dokunuş, basma, kaydırma ve açık pencere adlı hedefle de çalışır", () => {
  jest.useFakeTimers();
  try {
    const pencere = oge('<div aria-modal="true"></div>');
    const el = oge('<button aria-label="Kaydet"><span>K</span></button>', true, pencere);
    oge('<button aria-label="Dışarıda">x</button>');
    expect(webOlcucu.pencere(ad("Kaydet"))!.hedefIcinde).toBe(true);
    expect(webOlcucu.pencere(ad("Dışarıda"))!.hedefIcinde).toBe(false);
    expect(webOlcucu.pencere(ad("Yok"))!.hedefIcinde).toBe(false);
    const f = jest.fn();
    const birak = webOlcucu.dokunusDinle(ad("Kaydet"), f);
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    jest.runOnlyPendingTimers();
    expect(f).not.toHaveBeenCalled();
    expect(webOlcucu.bas(ad("Kaydet"))).toBe(true);
    el.firstElementChild!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    jest.runOnlyPendingTimers();
    expect(f).toHaveBeenCalledTimes(2);
    birak();
    expect(webOlcucu.bas(ad("Yok"))).toBe(false);
    const kap = el.parentElement!;
    kap.style.overflowY = "auto";
    kap.getBoundingClientRect = () => ({ top: 0, height: 0 }) as DOMRect;
    webOlcucu.kaydir(ad("Kaydet"));
    expect(kap.scrollTop).toBe(40); // öğenin ortası (20 + 40 / 2) kapsayıcının ortasına (0)
  } finally {
    jest.useRealTimers();
  }
});

it("ölçülemeyen kaydırıcı öğenin görünür alanını daraltmaz; telefon uygulamasında alan bildirilmez", () => {
  const kap = oge('<div data-testid="liste" style="overflow-y: auto"></div>', false);
  oge('<div data-testid="ic">x</div>', true, kap);
  expect(webOlcucu.gorunurAlan("ic")).toEqual(webOlcucu.ekran());
  kap.getBoundingClientRect = () => ({ left: 0, top: 100, width: 300, height: 200 }) as DOMRect;
  expect(webOlcucu.gorunurAlan("ic")).toEqual({ x: 0, y: 100, w: 300, h: 200 });
  expect(olcucusuz.gorunurAlan("ic")).toEqual({ x: 0, y: 0, w: 0, h: 0 });
});
