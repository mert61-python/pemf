// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) — öğretici karartma geometrisi. KABUL (4) (senaryo §10): ACİL DURDUR karartma altında DEĞİL ve dokunulabilir.
 * Kural: hedef + her ACİL DURDUR DELİK; ACİL DURDUR ölçülemiyorsa karartma HİÇ yok (fail-safe).
 */
import { DELIK_PAYI, balonYeri, karartmaParcalari, kesisir, type Dikdortgen } from "@/ogretici/karartma";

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

  it("sıfır boyutlu delik (ölçüm 0×0) yok sayılır", () => {
    const p = karartmaParcalari(EKRAN, { x: 5000, y: 5000, w: 10, h: 10 }, [])!;
    expect(alan(p)).toBe(EKRAN.w * EKRAN.h);
  });
});

describe("balon yeri", () => {
  it("hedefin altında yer varsa altta", () => {
    expect(balonYeri(EKRAN, HEDEF, 120, false).ust).toBe(HEDEF.y + HEDEF.h + DELIK_PAYI + 8);
  });
  it("altta yer yoksa üstte (geniş ekran)", () => {
    const altta: Dikdortgen = { x: 0, y: 700, w: 100, h: 60 };
    expect(balonYeri(EKRAN, altta, 120, false).ust).toBe(700 - DELIK_PAYI - 8 - 120);
  });
  it("telefonda ne altta ne üstte yer yoksa ekranın altı", () => {
    const dolu: Dikdortgen = { x: 0, y: 100, w: 400, h: 600 };
    expect(balonYeri({ x: 0, y: 0, w: 400, h: 800 }, dolu, 120, true).ust).toBe(800 - 120 - 8);
  });
  it("hedef yoksa ekranın alt bölümü", () => {
    expect(balonYeri(EKRAN, null, 120, true).ust).toBe(800 - 120 - 24);
  });
});
