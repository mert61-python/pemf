// Author: mertaygn, cglrgrkn
/**
 * DA-01 (INC-A-78 · TD-G86-4) — ortak benimseme kuralı (`useSeansBenimseme`), Ana Ekran + Kontrol. SIRA testleri: canlı görüntünün adımları tek
 * tek verilir, hangi adımda benimsendiği sayılır. Kancalarla birleşimi: DashboardScreen.INCA76 · ControlScreen.DA01 · useSessionControl.DA01.
 */
import { renderHook } from "@testing-library/react-native";
import { useSeansBenimseme, type BenimsemeGirdisi } from "@/hooks/useSeansBenimseme";
import { bayatAdSuz, durdurulanSeans } from "@/hooks/useGozlemNotuKenari";
import type { ActiveTreatment } from "@/types/domain";

const ws = (elapsedSec = 0): ActiveTreatment => ({ mode: "Otomatik", frequencyHz: 15, intensityMt: 1, remainingMin: 30, elapsedSec, durationSec: 1800, isActive: true });
type Adim = Partial<Omit<BenimsemeGirdisi, "benimse">>;

/** Adımları sırayla çizer; her adımdan sonraki TOPLAM benimseme sayısını döndürür. */
function kos(ilk: Adim, ...adimlar: Adim[]): number[] {
  const benimse = jest.fn();
  let g: BenimsemeGirdisi = { wsSeans: null, hastaAdi: "", isActive: false, seansNesli: 0, mesgul: false, benimse, ...ilk };
  const h = renderHook((x: BenimsemeGirdisi) => useSeansBenimseme(x), { initialProps: g });
  const sayilar = [benimse.mock.calls.length];
  for (const a of adimlar) {
    g = { ...g, ...a };
    h.rerender(g);
    sayilar.push(benimse.mock.calls.length);
  }
  h.unmount();
  return sayilar;
}

describe("boştaki ekran (Y212 aynen)", () => {
  it("YOK → VAR benimsenir; aynı seansın sonraki tikleri yeniden benimsenmez", () => {
    expect(kos({}, { wsSeans: ws() }, { isActive: true, seansNesli: 1, hastaAdi: "Pamuk" }, { wsSeans: ws(5) }, { wsSeans: ws(9) })).toEqual([0, 1, 1, 1, 1]);
  });
  it("açılışta zaten süren seans geçiş SAYILMAZ", () => {
    expect(kos({ wsSeans: ws(40) }, { wsSeans: ws(41) })).toEqual([0, 0]);
  });
  it("istek uçuştayken gelen geçiş TÜKETİLİR — istek bitince geri gelmez", () => {
    expect(kos({ mesgul: true }, { wsSeans: ws() }, { mesgul: false }, { wsSeans: ws(3) })).toEqual([0, 0, 0, 0]);
  });
});

describe("izlenen seansın yerine BAŞKA seans (isActive hiç düşmez)", () => {
  const izle: Adim = { wsSeans: ws(20), hastaAdi: "Pamuk", isActive: true, seansNesli: 1 };
  it.each<[string, Adim[], number[]]>([
    ["görüntü boşaldı, yeniden doldu", [{ wsSeans: null, hastaAdi: "" }, { wsSeans: ws(20) }], [0, 0, 1]],
    ["hayvanın adı değişti", [{ hastaAdi: "Boncuk" }], [0, 1]],
    ["ad bir an boşaldı, sonra BAŞKA ad", [{ hastaAdi: "" }, { hastaAdi: "Boncuk" }], [0, 0, 1]],
    ["aynı adlı hayvan: sunucunun geçen süresi geri gitti", [{ wsSeans: ws(2) }], [0, 1]],
    ["KARŞIT: ad boşaldı, aynı ad geri geldi", [{ hastaAdi: "" }, { hastaAdi: "Pamuk" }], [0, 0, 0]],
    ["KARŞIT: süre ilerledi / aynı kaldı", [{ wsSeans: ws(20) }, { wsSeans: ws(25) }], [0, 0, 0]],
  ])("%s", (_ad, adimlar, beklenen) => expect(kos(izle, ...adimlar)).toEqual(beklenen));

  it("önceki seans ADSIZDI (AI Pro), ad sonradan geldi → benimsenir", () => {
    expect(kos({ ...izle, hastaAdi: "" }, { hastaAdi: "Boncuk" })).toEqual([0, 1]);
  });
  it("bu ekrandan başlatılan seansın KENDİ adı geç geldi → aynı seans; başka ad → başka seans", () => {
    expect(kos({ ...izle, hastaAdi: "", baslatilanAd: "Pamuk" }, { hastaAdi: "Pamuk" }, { hastaAdi: "Boncuk" })).toEqual([0, 0, 1]);
  });
  it("kendi başlattığı seans canlı görüntüye SONRA düşer (nesil yeni) → yeniden benimsenmez", () => {
    expect(kos({ isActive: true, seansNesli: 1, baslatilanAd: "Pamuk" }, { wsSeans: ws() }, { hastaAdi: "Pamuk" }, { wsSeans: ws(2) })).toEqual([0, 0, 0, 0]);
  });
  it("önceki seans bitti, yenisi bu ekrandan başlatıldı → öncekinin adı / süresi yenisiyle KARŞILAŞTIRILMAZ", () => {
    expect(kos(izle, { isActive: false, wsSeans: null, hastaAdi: "" }, { isActive: true, seansNesli: 2, baslatilanAd: "Boncuk" }, { wsSeans: ws() },
      { hastaAdi: "Boncuk" })).toEqual([0, 0, 0, 0, 0]);
  });
  it("durdurma uçuştayken karar BEKLER: başarısızsa benimsenir, başarılıysa (isActive düştü) düşer", () => {
    expect(kos(izle, { mesgul: true }, { hastaAdi: "Boncuk" }, { mesgul: false })).toEqual([0, 0, 0, 1]);
    expect(kos(izle, { mesgul: true }, { hastaAdi: "Boncuk" }, { mesgul: false, isActive: false }, { isActive: true, seansNesli: 2 })).toEqual([0, 0, 0, 0, 0]);
  });
  it("bekleyen karar yeni nesille düşer (süren seansın üstüne bu ekrandan başlatıldı) ve benimsenen seansta yinelenmez", () => {
    expect(kos(izle, { mesgul: true }, { hastaAdi: "Boncuk" }, { mesgul: false, seansNesli: 2 }, { wsSeans: ws(30) })).toEqual([0, 0, 0, 0, 0]);
    expect(kos(izle, { hastaAdi: "Boncuk" }, { seansNesli: 2 }, { wsSeans: ws(30) })).toEqual([0, 1, 1, 1]);
  });
  it("bekleyen karar görüntü boşken uygulanmaz; seans dönünce uygulanır", () => {
    expect(kos(izle, { mesgul: true, hastaAdi: "Boncuk" }, { mesgul: false, wsSeans: null }, { wsSeans: ws(1) })).toEqual([0, 0, 0, 1]);
  });
});

describe("durdurma uçuştayken notun seansı (`durdurulanSeans`)", () => {
  const pamuk = { patientName: "Pamuk", dbSessionId: 41 };
  it.each<[string, Parameters<typeof durdurulanSeans>, ReturnType<typeof durdurulanSeans>]>([
    ["durdurma yok → canlı değer", [pamuk, { patientName: "Boncuk", dbSessionId: 42 }, false], { patientName: "Boncuk", dbSessionId: 42 }],
    ["izlenen seans yok → canlı değer", [null, { patientName: "Boncuk", dbSessionId: 42 }, true], { patientName: "Boncuk", dbSessionId: 42 }],
    ["başka seansın adı + no'su karışmaz", [pamuk, { patientName: "Boncuk", dbSessionId: 42 }, true], pamuk],
    ["no bilinmiyordu, canlı ad boşaldı → no alınır", [{ patientName: "Pamuk", dbSessionId: null }, { patientName: "", dbSessionId: 41 }, true], pamuk],
    ["no bilinmiyordu, ad aynı → no alınır", [{ patientName: "Pamuk", dbSessionId: null }, pamuk, true], pamuk],
    ["no bilinmiyordu, başka hayvan → no ALINMAZ", [{ patientName: "Pamuk", dbSessionId: null }, { patientName: "Boncuk", dbSessionId: 42 }, true], { patientName: "Pamuk", dbSessionId: null }],
  ])("%s", (_ad, girdi, beklenen) => expect(durdurulanSeans(...girdi)).toEqual(beklenen));
});

describe("bağlantı yokken canlı görüntünün adı haber sayılmaz (`bayatAdSuz`, DA-05)", () => {
  const pamuk = { patientName: "Pamuk", dbSessionId: 41 };
  it.each<[string, Parameters<typeof bayatAdSuz>, ReturnType<typeof bayatAdSuz>]>([
    ["bağlıyken canlı değer aynen", [pamuk, { patientName: "Boncuk", dbSessionId: 42 }, true, "Mia"], { patientName: "Boncuk", dbSessionId: 42 }],
    ["izlenen seans yok → bu ekrandan başlatılanın adı", [null, { patientName: "Pamuk", dbSessionId: 42 }, false, "Mia"], { patientName: "Mia", dbSessionId: 42 }],
    ["izlenen seans yok, başlatılan da yok → ad boş", [null, { patientName: "Pamuk", dbSessionId: 42 }, false], { patientName: "", dbSessionId: 42 }],
    ["aynı seans → bilinen ad durur", [pamuk, { patientName: "", dbSessionId: 41 }, false, "Mia"], pamuk],
    ["başka seansa geçildi → ad boş", [pamuk, { patientName: "Pamuk", dbSessionId: 42 }, false, "Mia"], { patientName: "", dbSessionId: 42 }],
  ])("%s", (_ad, girdi, beklenen) => expect(bayatAdSuz(...girdi)).toEqual(beklenen));
});
