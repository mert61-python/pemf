// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) — öğretici motoru (senaryo §2 ortak adım davranışı + DIL-3). Saf indirgeyici: her eylem kolu.
 */
import { BENIM_YERIME_ESIGI, BOS_MOTOR, etkinAdim, motor, surdurulecekAdim, type Adim, type Bolum, type MotorDurumu } from "@/tutorial/engine";

const BOLUM: Bolum = {
  id: "deneme",
  baslik: () => "ogretici.deneme", ekranlar: [],
  adimlar: [
    { id: "a1", ekran: "dashboard", hedef: "ana-yeni-seans", metin: () => "m1", beklenen: "hedef" },
    { id: "a2", ekran: "control", hedef: null, metin: () => "m2", beklenen: "ileri" },
    { id: "a3", ekran: null, hedef: "acil-durdur-cubugu", metin: () => "m3", beklenen: "anladim" },
  ],
};
const basla = (dilSor = false, adim?: number): MotorDurumu => motor(BOS_MOTOR, { tur: "basla", bolum: BOLUM, dilSor, adim });

describe("SHP-23 (1) öğretici motoru", () => {
  it("DIL-3: ilk açılışta dil sorusu ilk adımdan ÖNCE; dil seçilmeden adım ilerlemez; seçilince 1. adım", () => {
    const d = basla(true);
    expect(d.dilSorusu).toBe(true);
    expect(etkinAdim(d)).toBeNull();
    expect(motor(d, { tur: "ileri" })).toBe(d);
    expect(motor(d, { tur: "hedefDokundu", hedef: "ana-yeni-seans" })).toBe(d);
    const s = motor(d, { tur: "dilSecildi" });
    expect(s.dilSorusu).toBe(false);
    expect(etkinAdim(s)?.id).toBe("a1");
  });

  it("'?' ile yeniden oynatmada (dilSor false) dil SORULMAZ; dilSecildi etkisiz", () => {
    const d = basla(false);
    expect(d.dilSorusu).toBe(false);
    expect(motor(d, { tur: "dilSecildi" })).toBe(d);
  });

  it("dokunuş adımı: yalnız DOĞRU hedef ilerletir; İleri etkisiz; yanlış dokunuş sayılır, ilerleyince sıfırlanır", () => {
    let d = basla();
    expect(motor(d, { tur: "ileri" })).toBe(d);
    expect(motor(d, { tur: "hedefDokundu", hedef: "baska" })).toBe(d);
    for (let i = 0; i < BENIM_YERIME_ESIGI; i++) d = motor(d, { tur: "yanlis" });
    expect(d.yanlis).toBe(BENIM_YERIME_ESIGI);
    d = motor(d, { tur: "hedefDokundu", hedef: "ana-yeni-seans" });
    expect(d.adim).toBe(1);
    expect(d.yanlis).toBe(0);
  });

  it("düğme adımı: İleri ilerletir; hedef dokunuşu ilerletmez; Geri bir adım (ilk adımda etkisiz)", () => {
    let d = motor(basla(), { tur: "hedefDokundu", hedef: "ana-yeni-seans" });
    expect(motor(d, { tur: "hedefDokundu", hedef: "x" })).toBe(d);
    d = motor(d, { tur: "yanlis" });
    const g = motor(d, { tur: "geri" });
    expect(g.adim).toBe(0);
    expect(g.yanlis).toBe(0);
    expect(motor(g, { tur: "geri" })).toBe(g);
    d = motor(d, { tur: "ileri" });
    expect(etkinAdim(d)?.id).toBe("a3");
  });

  it("son adımda İleri → bölüm BİTTİ (son = 'bitti', kaldığı yer 0)", () => {
    const d = motor(basla(false, 2), { tur: "ileri" });
    expect(d.bolum).toBeNull();
    expect(d.son).toBe("bitti");
    expect(d.kaldigiAdim).toBe(0);
    expect(etkinAdim(d)).toBeNull();
  });

  it("Atla bölümü bitirir (görüldü sayılır); Çık kaldığı adımı tutar (kaldığı yerden sürer); dil sorusundayken de çıkılır", () => {
    expect(motor(basla(false, 1), { tur: "atla" })).toMatchObject({ bolum: null, son: "atlandi", kaldigiAdim: 0 });
    expect(motor(basla(false, 1), { tur: "cik" })).toMatchObject({ bolum: null, son: "cikildi", kaldigiAdim: 1 });
    expect(motor(basla(true), { tur: "cik" })).toMatchObject({ bolum: null, son: "cikildi" });
  });

  it("kaldığı yerden başlatma sınırlanır (taşan / eksi adım); bölümsüz eylemler etkisiz; sıfırla", () => {
    expect(basla(false, 99).adim).toBe(2);
    expect(basla(false, -3).adim).toBe(0);
    expect(motor(BOS_MOTOR, { tur: "ileri" })).toBe(BOS_MOTOR);
    expect(motor(basla(), { tur: "sifirla" })).toBe(BOS_MOTOR);
    const bos = motor(BOS_MOTOR, { tur: "basla", bolum: { id: "b", baslik: () => "x", ekranlar: [], adimlar: [] }, dilSor: false });
    expect(bos.adim).toBe(0);
    expect(etkinAdim(bos)).toBeNull();
  });
});

describe("INC-A-69 (4) — kaldığı adımın öğesini başka adım açıyorsa oradan sürdürülür", () => {
  const bolum = (...acanlar: (string | undefined)[]): Bolum => ({
    id: "s", baslik: () => "s", ekranlar: [], adimlar: acanlar.map((acan, i): Adim => ({ id: `s${i}`, ekran: null, hedef: null, metin: () => "m", beklenen: "ileri", acan })),
  });
  it("zincirleme: s3 → s2 → s1; `acan`ı olmayan adım aynen", () => {
    const b = bolum(undefined, undefined, "s1", "s2", undefined);
    expect([0, 1, 2, 3, 4].map((i) => surdurulecekAdim(b, i))).toEqual([0, 1, 1, 1, 4]);
  });
  it("tanınmayan, kendini ya da ileriyi gösteren `acan` ve bölümde olmayan adım: yer DEĞİŞMEZ (döngü yok)", () => {
    const b = bolum(undefined, "yok", "s2", "s4", undefined);
    expect([1, 2, 3, 9].map((i) => surdurulecekAdim(b, i))).toEqual([1, 2, 3, 9]);
  });
});
