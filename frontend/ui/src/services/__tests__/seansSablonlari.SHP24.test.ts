// Author: mertaygn, cglrgrkn
/**
 * SHP-24 (B:G7b) — `seansSablonlari` istemcisi: Manuel girişlerinden ayar toplama (Başlat'ın varsayılan / aralık kuralları, frekans + duty
 * SINIRSIZ) ve ağ hataları (askıda kalan istek 8 sn'de biter, JSON olmayan yanıt, eşleştirilmemiş telefon → rehber).
 */
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://192.168.1.10:8123/api", apiToken: "" } }));
const mockGerekli = jest.fn();
jest.mock("@/services/eslesmeDurumu", () => ({ ...jest.requireActual("@/services/eslesmeDurumu"), eslesmeGerekli: () => mockGerekli() }));

import { ESLESMEMIS_KODU } from "../eslesmeDurumu";
import { ayariTopla, bobinListesi, sablonApi, type ManuelGirdisi } from "../seansSablonlari";

const G = (o: Partial<ManuelGirdisi> = {}): ManuelGirdisi => ({
  freq: "100", duty: "25", phase: "0", duration: "20", secili: [1, 2], kartlar: {}, unipolar: null, ...o,
});
const ayar = (o: Partial<ManuelGirdisi>) => {
  const r = ayariTopla(G(o));
  if (!r.tamam) throw new Error(`ayar bekleniyordu: ${JSON.stringify(r)}`);
  return r.ayar;
};

describe("ayariTopla", () => {
  it("boş alanlar Başlat'ın varsayılanıyla dolar; virgüllü ondalık okunur; BG78: olmaz süre (boş, ondalık) başka değere dönmez, kaydedilmez", () => {
    expect(ayar({ freq: "", duty: " ", phase: "" })).toMatchObject({ frequency: 100, duty: 25, phase: 0, duration_minutes: 20 });
    expect(ayar({ freq: "7,5", duration: "12" })).toMatchObject({ frequency: 7.5, duration_minutes: 12 });
    for (const ham of ["", "0,5", "12.6", "-1"]) expect(ayariTopla(G({ duration: ham }))).toEqual({ tamam: false, neden: "gecersiz", ham, alan: "duration", bobin: null });
  });
  it("KRİTİK: frekans / duty SINIRLANMAZ (sahip kararı); faz ve süre arayüz aralığına çekilir", () => {
    expect(ayar({ freq: "5000", duty: "95", phase: "999", duration: "500" }))
      .toMatchObject({ frequency: 5000, duty: 95, phase: 360, duration_minutes: 120 });
  });
  it("KRİTİK: boş kart alanı üst satırı izler; üst satırla aynı kartlar yazılmaz ('toplu'); tek fark bütün satırları yazdırır ('bobin')", () => {
    const bosKart = { freq: "", duty: " ", phase: "", duration: "" };
    expect(ayar({ freq: "7", duty: "40", phase: "3", duration: "11", kartlar: { 1: bosKart, 2: { ...bosKart, freq: "9" } } }).bobin_parametreleri).toEqual([
      { coil_id: 1, frequency: 7, duty: 40, phase: 3, duration_minutes: 11 },
      { coil_id: 2, frequency: 9, duty: 40, phase: 3, duration_minutes: 11 },
    ]);
    const ayni = { freq: "100", duty: "", phase: "0", duration: "20" };
    expect(ayar({ kartlar: { 1: ayni, 2: ayni, 3: { ...ayni, freq: "9" } } })).toMatchObject({ bobin_parametreleri: [], baslatma_turu: "toplu" });
    for (const [alan, deger, beklenen] of [["freq", "9", { frequency: 9 }], ["duty", "9", { duty: 9 }], ["phase", "9", { phase: 9 }], ["duration", "9", { duration_minutes: 9 }]] as const) {
      const a = ayar({ kartlar: { 2: { ...ayni, [alan]: deger } } });
      expect(a.baslatma_turu).toBe("bobin");
      expect(a.bobin_parametreleri).toEqual([
        { coil_id: 1, frequency: 100, duty: 25, phase: 0, duration_minutes: 20 },
        { coil_id: 2, frequency: 100, duty: 25, phase: 0, duration_minutes: 20, ...beklenen },
      ]);
    }
  });
  it("KRİTİK: sayı olmayan metin / 1 dk'dan kısa süre kaydedilmez, hangi metin olduğu söylenir; bobin yoksa ayrı neden", () => {
    expect(ayariTopla(G({ duty: "x1" }))).toEqual({ tamam: false, neden: "gecersiz", ham: "x1", alan: "duty", bobin: null });
    expect(ayariTopla(G({ duration: "0" }))).toEqual({ tamam: false, neden: "gecersiz", ham: "0", alan: "duration", bobin: null });
    // INC-D-75 (6): hangi ALAN ve hangi BOBİN KARTI (üst satırda null)
    const kart = { freq: "1", duty: "1", phase: "0", duration: "1" };
    expect(ayariTopla(G({ freq: "." }))).toMatchObject({ ham: ".", alan: "freq", bobin: null });
    expect(ayariTopla(G({ kartlar: { 1: { ...kart, phase: "y" } } }))).toEqual({ tamam: false, neden: "gecersiz", ham: "y", alan: "phase", bobin: 1 });
    expect(ayariTopla(G({ kartlar: { 1: kart, 2: { ...kart, duration: "0" } } }))).toMatchObject({ ham: "0", alan: "duration", bobin: 2 });
    expect(ayariTopla(G({ secili: [] }))).toEqual({ tamam: false, neden: "bobinYok" });
  });
});

it("bobinListesi: ardışık üç ve üstü aralık, ötekiler tek tek; sırasız girdi sıralanır", () => {
  expect(bobinListesi([3, 1, 2])).toBe("1–3");
  expect(bobinListesi([2, 1])).toBe("1, 2");
  expect(bobinListesi([5, 1, 3])).toBe("1, 3, 5");
  expect(bobinListesi([4])).toBe("4");
});

describe("ağ", () => {
  afterEach(() => { jest.useRealTimers(); });
  const yanitla = (durum: number, json: () => Promise<unknown>) => {
    global.fetch = jest.fn(async () => ({ ok: durum < 400, status: durum, json })) as unknown as typeof fetch;
  };
  it("KRİTİK: askıda kalan istek 8 sn'de iptal edilir → 'baglanti' (düğmeler kilitli kalmaz)", async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn((_u: unknown, i: { signal: AbortSignal }) => new Promise((_c, r) => {
      i.signal.addEventListener("abort", () => r(new Error("iptal")));
    })) as unknown as typeof fetch;
    let sonuc: unknown = "bekliyor";
    void sablonApi.listele().then((r) => { sonuc = r; });
    await jest.advanceTimersByTimeAsync(7_900);
    expect(sonuc).toBe("bekliyor");
    await jest.advanceTimersByTimeAsync(200);
    expect(sonuc).toEqual({ tamam: false, hata: "baglanti" });
  });
  it("JSON olmayan başarılı yanıt başarı SAYILMAZ", async () => {
    yanitla(200, async () => { throw new SyntaxError("html"); });
    expect(await sablonApi.listele()).toEqual({ tamam: false, hata: "genel" });
  });
  it("KRİTİK: beklenen alanı taşımayan başarılı yanıt (tanıtım geçidinin genel «tamam»ı, eski sunucu) başarı SAYILMAZ — ekran çökmez", async () => {
    yanitla(200, async () => ({ status: "success", tanitim: true }));
    for (const is of [sablonApi.listele(), sablonApi.kaydet("a", ayar({})), sablonApi.adDegistir("k", "b"), sablonApi.sil("k"), sablonApi.yukle("k")])
      expect(await is).toEqual({ tamam: false, hata: "genel" });
    yanitla(200, async () => ({ silindi: "k" }));
    expect(await sablonApi.sil("k")).toEqual({ tamam: true, veri: { silindi: "k" } });
    yanitla(200, async () => "tamam");
    expect(await sablonApi.listele()).toEqual({ tamam: false, hata: "genel" });
  });
  it("KRİTİK (BG94): bozuk kayıt taşıyan başarılı yanıt başarı SAYILMAZ (ekran 'kimlik' okurken çökmesin); sağlam kayıt geçer", async () => {
    const good = { kimlik: "a", ad: "Diz", ayar: ayar({}) };
    const broken = [null, "x", { ad: "Diz", ayar: ayar({}) }, { kimlik: "a", ad: "Diz" }, { kimlik: "a", ayar: { coil_ids: [1] } }, { kimlik: "a", ayar: { bobin_parametreleri: [] } }];
    for (const item of broken) {
      yanitla(200, async () => ({ sablonlar: [good, item], azami: 50, sablon: item }));
      for (const is of [sablonApi.listele(), sablonApi.kaydet("a", ayar({})), sablonApi.adDegistir("k", "b"), sablonApi.ayarDegistir("k", ayar({})), sablonApi.yukle("k")])
        expect(await is).toEqual({ tamam: false, hata: "genel" });
    }
    yanitla(200, async () => ({ sablonlar: null, azami: 50 }));
    expect(await sablonApi.listele()).toEqual({ tamam: false, hata: "genel" });
    yanitla(200, async () => ({ sablonlar: [good], azami: 50, sablon: good }));
    expect(await sablonApi.listele()).toEqual({ tamam: true, veri: { sablonlar: [good], azami: 50, sablon: good } });
    expect((await sablonApi.yukle("k")).tamam).toBe(true);
  });
  it("KRİTİK: eşleştirilmemiş telefon reddi → eşleştirme rehberi; başka 401 → rehber YOK", async () => {
    yanitla(401, async () => ({ kod: ESLESMEMIS_KODU, detail: "x" }));
    expect(await sablonApi.listele()).toEqual({ tamam: false, hata: "genel" });
    expect(mockGerekli).toHaveBeenCalledTimes(1);
    yanitla(401, async () => ({ detail: "x" }));
    await sablonApi.listele();
    expect(mockGerekli).toHaveBeenCalledTimes(1);
  });
});
