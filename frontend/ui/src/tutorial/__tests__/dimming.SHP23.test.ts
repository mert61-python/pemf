// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) — öğretici karartma geometrisi. KABUL (4) (senaryo §10): ACİL DURDUR karartma altında DEĞİL ve dokunulabilir.
 * Kural: hedef + her ACİL DURDUR DELİK; ACİL DURDUR ölçülemiyorsa karartma HİÇ yok (fail-safe).
 */
import { BALON_BOSLUGU, DELIK_PAYI, balonYerlestir, gorunurMu, karartmaParcalari, kesisir, menununUstu, type Dikdortgen } from "@/tutorial/dimming";

const EKRAN: Dikdortgen = { x: 0, y: 0, w: 1000, h: 800 };
const HEDEF: Dikdortgen = { x: 400, y: 300, w: 200, h: 60 };
const KENAR_ACIL: Dikdortgen = { x: 10, y: 700, w: 220, h: 70 }; // sol menü ACİL DURDUR
const YUZEN_ACIL: Dikdortgen = { x: 700, y: 720, w: 280, h: 60 }; // kayan çubuk

const alan = (p: Dikdortgen[]) => p.reduce((t, d) => t + d.w * d.h, 0);
const genis = (d: Dikdortgen): Dikdortgen => ({ x: d.x - DELIK_PAYI, y: d.y - DELIK_PAYI, w: d.w + 2 * DELIK_PAYI, h: d.h + 2 * DELIK_PAYI });

describe("SHP-23 (1) karartma — ACİL DURDUR her zaman DELİK", () => {
  it("KRİTİK: hiçbir karartma parçası hedefe ya da herhangi bir ACİL DURDUR'a (payıyla) değmez", () => {
    const p = karartmaParcalari(EKRAN, HEDEF, [KENAR_ACIL, YUZEN_ACIL])!;
    expect(p.length).toBeGreaterThan(0);
    for (const d of p) {
      expect(kesisir(d, genis(HEDEF))).toBe(false);
      expect(kesisir(d, genis(KENAR_ACIL))).toBe(false);
      expect(kesisir(d, genis(YUZEN_ACIL))).toBe(false);
    }
  });

  it("KRİTİK: parçalar delikler DIŞINDAKİ alanı TAM kaplar (boşluk ya da üst üste binme yok)", () => {
    const p = karartmaParcalari(EKRAN, HEDEF, [KENAR_ACIL, YUZEN_ACIL])!;
    const delik = [HEDEF, KENAR_ACIL, YUZEN_ACIL].map(genis).reduce((t, d) => t + d.w * d.h, 0);
    expect(alan(p)).toBe(EKRAN.w * EKRAN.h - delik);
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) expect(kesisir(p[i], p[j])).toBe(false);
  });

  it("KRİTİK FAIL-SAFE: bir ACİL DURDUR ekranda var ama ÖLÇÜLEMEDİ (null) → karartma YOK", () => {
    expect(karartmaParcalari(EKRAN, HEDEF, [KENAR_ACIL, null])).toBeNull();
  });

  it("INC-A-69 (3): `goster` öğeleri de DELİK; ölçülemeyen ya da ekranda olmayanı delik açmaz, karartmayı da kaldırmaz", () => {
    const degerler: Dikdortgen = { x: 400, y: 100, w: 300, h: 80 };
    const p = karartmaParcalari(EKRAN, HEDEF, [KENAR_ACIL], [degerler, null, undefined])!;
    for (const d of p) expect(kesisir(d, genis(degerler))).toBe(false);
    expect(alan(p)).toBe(EKRAN.w * EKRAN.h - [HEDEF, KENAR_ACIL, degerler].map(genis).reduce((t, d) => t + d.w * d.h, 0));
    expect(karartmaParcalari(EKRAN, HEDEF, [KENAR_ACIL, null], [degerler])).toBeNull(); // ACİL DURDUR kuralı aynen
  });

  it("hedef ölçülemedi / yok → karartma yok (balon yine çizilir)", () => {
    expect(karartmaParcalari(EKRAN, null, [KENAR_ACIL])).toBeNull();
    expect(karartmaParcalari(EKRAN, undefined, [])).toBeNull();
  });

  it("ekranda olmayan ACİL DURDUR (undefined) delik açmaz, karartmayı da engellemez", () => {
    const p = karartmaParcalari(EKRAN, HEDEF, [undefined])!;
    expect(alan(p)).toBe(EKRAN.w * EKRAN.h - genis(HEDEF).w * genis(HEDEF).h);
  });

  it("çakışan delikler (hedef ACİL DURDUR'un yanında) ve ekran kenarına taşan delik doğru kırpılır", () => {
    const yanyana: Dikdortgen = { x: 200, y: 690, w: 100, h: 90 };
    const kenarda: Dikdortgen = { x: -20, y: -20, w: 60, h: 60 };
    const p = karartmaParcalari(EKRAN, yanyana, [KENAR_ACIL, kenarda])!;
    for (const d of p) {
      expect(kesisir(d, genis(KENAR_ACIL))).toBe(false);
      expect(d.x).toBeGreaterThanOrEqual(0);
      expect(d.y).toBeGreaterThanOrEqual(0);
    }
    expect(p.some((d) => d.x === 0 && d.y === 0)).toBe(false); // sol üst köşe delikte
  });

  it("sağ kenara dayanan delik (yüzen ACİL DURDUR ekranın sağında) — şeridin sağında parça kalmaz", () => {
    const sagda: Dikdortgen = { x: 900, y: 0, w: 100, h: 800 };
    const p = karartmaParcalari(EKRAN, HEDEF, [sagda])!;
    for (const d of p) expect(d.x + d.w).toBeLessThanOrEqual(900 - DELIK_PAYI);
  });

  it("sıfır boyutlu ACİL DURDUR deliği (ekranın dışında) yok sayılır", () => {
    const p = karartmaParcalari(EKRAN, HEDEF, [{ x: 5000, y: 5000, w: 10, h: 10 }])!;
    expect(alan(p)).toBe(EKRAN.w * EKRAN.h - genis(HEDEF).w * genis(HEDEF).h);
  });

  it.each([
    ["ekranın altında", { x: 400, y: 1000, w: 200, h: 60 }],
    ["yukarı kaymış", { x: 400, y: -200, w: 200, h: 60 }],
    ["yalnız kenarı görünüyor", { x: 400, y: 790, w: 200, h: 60 }],
  ])("KRİTİK (INC-A-62 (6) PLT-4): hedef görünür alanda değil (%s) → karartma YOK (kullanıcı kaydırabilsin)", (_ad, hedef) => {
    expect(gorunurMu(EKRAN, hedef)).toBe(false);
    expect(karartmaParcalari(EKRAN, hedef, [KENAR_ACIL])).toBeNull();
  });

  it("ekrandan büyük hedef görünür sayılır", () => {
    expect(gorunurMu(EKRAN, { x: 0, y: -900, w: 1000, h: 3000 })).toBe(true);
  });
});

describe("INC-A-62 (4) balon yeri — ACİL DURDUR'un üstü YASAK, her aday yeniden denetlenir", () => {
  const B = { w: 300, h: 180 };
  const UZAK = DELIK_PAYI + BALON_BOSLUGU;
  const kutu = (y: { x: number; y: number } | null) => ({ x: y!.x, y: y!.y, w: B.w, h: B.h });

  it("bilgisayarda hedefin sağı; sağda yer yoksa solu; dar ekranda altı, altta yer yoksa üstü (ok aşağı)", () => {
    expect(balonYerlestir(EKRAN, HEDEF, [], [], B, false)).toEqual({ x: 600 + UZAK, y: 240, yon: "sol" });
    const sagda: Dikdortgen = { x: 750, y: 300, w: 200, h: 60 };
    expect(balonYerlestir(EKRAN, sagda, [], [], B, false)).toMatchObject({ x: 750 - UZAK - B.w, yon: "sag" });
    expect(balonYerlestir(EKRAN, HEDEF, [], [], B, true)).toEqual({ x: 350, y: 360 + UZAK, yon: "yukari" });
    const altta: Dikdortgen = { x: 400, y: 700, w: 200, h: 60 };
    expect(balonYerlestir(EKRAN, altta, [], [], B, true)).toEqual({ x: 350, y: 700 - UZAK - B.h, yon: "asagi" });
  });

  it("telefonda ana ekranın seans kartı hedefken (360 × 800, üç ACİL DURDUR) balon kartın altına iner; açık pencere hedefi gizlerken üstte bekler", () => {
    const ekran: Dikdortgen = { x: 0, y: 49, w: 360, h: 751 };
    const kart: Dikdortgen = { x: 13, y: 54, w: 335, h: 314 };
    const acil: Dikdortgen[] = [{ x: 169, y: 301, w: 166, h: 54 }, { x: 13, y: 387, w: 335, h: 41 }, { x: 12, y: 667, w: 337, h: 49 }];
    const balon = { w: 336, h: 142 };
    const yer = { ...balonYerlestir(ekran, kart, acil, [], balon, true)!, ...balon };
    for (const d of [kart, ...acil]) expect(kesisir(yer, d)).toBe(false);
    expect(yer.y).toBeGreaterThan(kart.y + kart.h);
    expect(balonYerlestir(ekran, null, acil, [], balon, true)).toMatchObject({ y: 49 + BALON_BOSLUGU });
  });

  it("hedef yoksa ekranın altı; orada ACİL DURDUR varsa hemen üstü değil, boş ilk aday (ekranın üstü)", () => {
    expect(balonYerlestir(EKRAN, null, [], [], B, true)).toEqual({ x: 350, y: 800 - 8 - 180, yon: "yukari" });
    // Dil sorusu ekranın ortasında (tasarım s. 76, 125); ACİL DURDUR oradaysa yine ondan kaçar.
    expect(balonYerlestir(EKRAN, null, [], [], B, false, true)).toMatchObject({ x: 350, y: 310 });
    expect(balonYerlestir(EKRAN, null, [{ x: 300, y: 380, w: 400, h: 60 }], [], B, false, true)).toMatchObject({ x: 350, y: 800 - 8 - 180 });
    expect(balonYerlestir(EKRAN, undefined, [{ x: 0, y: 720, w: 1000, h: 60 }], [], B, true)!.y).toBe(8);
  });

  it("KRİTİK: iki ACİL DURDUR (altta çubuk + şeridin altında yapışkan kart düğmesi) → balon ikisine de binmez", () => {
    const tel: Dikdortgen = { x: 0, y: 52, w: 400, h: 748 };
    const ust: Dikdortgen = { x: 16, y: 60, w: 368, h: 56 };
    const alt: Dikdortgen = { x: 16, y: 730, w: 368, h: 56 };
    const hedef: Dikdortgen = { x: 16, y: 520, w: 368, h: 60 };
    const y = balonYerlestir(tel, hedef, [ust, alt], [], { w: 368, h: 180 }, true)!;
    const k = { x: y.x, y: y.y, w: 368, h: 180 };
    for (const a of [ust, alt, hedef]) expect(kesisir(k, a)).toBe(false);
  });

  it("KRİTİK: hiçbir düzende ACİL DURDUR ile kesişen ya da ekrandan taşan yer dönmez (ızgara taraması)", () => {
    let bulunan = 0;
    for (let ay = 0; ay <= 740; ay += 37)
      for (let by = 0; by <= 740; by += 61)
        for (let hy = 0; hy <= 740; hy += 74) {
          const acil = [{ x: 0, y: ay, w: 1000, h: 60 }, { x: 300, y: by, w: 400, h: 60 }];
          const y = balonYerlestir(EKRAN, { x: 100, y: hy, w: 200, h: 60 }, acil, [], B, hy % 2 === 0);
          if (!y) continue;
          bulunan += 1;
          const k = kutu(y);
          if (acil.some((a) => kesisir(k, genis(a))) || k.x < 0 || k.y < 0 || k.x + k.w > 1000 || k.y + k.h > 800) throw new Error(JSON.stringify({ ay, by, hy, y }));
        }
    expect(bulunan).toBeGreaterThan(1000);
  });

  it("KRİTİK: ACİL DURDUR'dan boş yer yoksa ya da balon sığmıyorsa null (balon çizilmez, şerit + çıkış kalır)", () => {
    expect(balonYerlestir(EKRAN, HEDEF, [{ x: 0, y: 150, w: 1000, h: 60 }, { x: 0, y: 380, w: 1000, h: 60 }, { x: 0, y: 610, w: 1000, h: 60 }], [], B, false)).toBeNull();
    expect(balonYerlestir({ x: 0, y: 0, w: 1000, h: 190 }, null, [], [], B, false)).toBeNull();
    expect(balonYerlestir({ x: 0, y: 0, w: 310, h: 800 }, null, [], [], B, true)).toBeNull();
  });

  it("açık pencerenin düğmesinin üstünden kaçınır; kaçacak yer yoksa yine çizilir", () => {
    const dugme: Dikdortgen = { x: 400, y: 700, w: 200, h: 48 }; // varsayılan yer: ekranın altı
    expect(kesisir(kutu(balonYerlestir(EKRAN, null, [], [dugme], B, true)), dugme)).toBe(false);
    expect(balonYerlestir(EKRAN, null, [], [EKRAN], B, true)).not.toBeNull();
  });

  it("ACİL DURDUR ölçümü null / undefined olanlar yer aramayı engellemez", () => {
    expect(balonYerlestir(EKRAN, HEDEF, [null, undefined], [], B, false)).not.toBeNull();
  });
});

it("GK6 YENİ-B9: alt menü ölçülemiyorsa görünür alan daralmaz; ölçülüyorsa menünün üstünde biter", () => {
  expect([menununUstu(EKRAN, null), menununUstu(EKRAN, undefined)]).toEqual([EKRAN, EKRAN]);
  expect(menununUstu(EKRAN, { x: 0, y: 740, w: 1000, h: 60 })).toEqual({ ...EKRAN, h: 740 });
});
