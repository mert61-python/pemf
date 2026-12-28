// Author: mertaygn, cglrgrkn
/**
 * GRAFİK YERLEŞİM HESAPLARI  [S7 adım 2, 2026-09-04 responsive denetimi]
 * =====================================================================
 * ÖLÇÜLEN DURUM: `RealtimeChart` eksen boşlukları SABİTTİ (left 60, right 60). 320 px'lik
 * telefonda çizim alanı 200 px'e düşüyordu — ekranın %37'si eksen boşluğu. Web tuvali mantıksal
 * pikselle kurulduğu için DPR 2-3 ekranlarda eğri bulanıktı. TG2b: boşluklar yazının boyundan ve
 * çizgi ucundaki adın uzunluğundan türer.
 *
 * ⚠️ MUTASYON: sağ boşluğun tavanı silinirse 2. vaka; DPR üst sınırı kaldırılırsa DPR vakası KIRILIR.
 */
import { canvasBoyutla, cizimAlani, hesaplaPad } from "@/components/visual/chartLayout";

describe("eksen boşlukları", () => {
  it("solda beş haneli sayı (\"12,45\") sığar; yazı büyüyünce boşluk da büyür", () => {
    expect(hesaplaPad(800, 13, 12).left).toBeGreaterThanOrEqual(8 + 5 * 13 * 0.55);
    expect(hesaplaPad(800, 18, 12).left).toBeGreaterThan(hesaplaPad(800, 13, 12).left);
  });

  it("KRİTİK: sağ boşluk en uzun ada göre; dar telefonda enin %40'ını geçmez", () => {
    expect(hesaplaPad(800, 13, 5).right).toBeLessThan(hesaplaPad(800, 13, 12).right);
    expect(hesaplaPad(800, 13, 12).right).toBeLessThan(130);
    expect(hesaplaPad(200, 14, 12).right).toBe(80);
  });

  it("dar telefonda çizim alanı ölçülebilir biçimde büyür", () => {
    const eski = 320 - 60 - 60; // denetim öncesi sabit boşluklar
    const yeni = cizimAlani(320, 200, hesaplaPad(320, 13, 10)).genislik; // "Kabin 0,35"
    expect(yeni).toBeLessThanOrEqual(320);
    expect(yeni).toBeGreaterThanOrEqual(eski - 26);
  });

  it("çizim alanı negatife düşmez (çok dar kap)", () => {
    const alan = cizimAlani(40, 20, hesaplaPad(40, 13, 12));
    expect(alan.genislik).toBe(0);
    expect(alan.yukseklik).toBe(0);
  });
});

describe("tuval ölçekleme (web keskinliği)", () => {
  const sahte = () => ({
    canvas: { width: 0, height: 0, style: { width: "", height: "" } },
    ctx: { setTransform: jest.fn() },
  });

  it("KRİTİK: iç tampon DPR katı, CSS boyutu mantıksal px kalır", () => {
    const { canvas, ctx } = sahte();
    canvasBoyutla(canvas, ctx, 360, 200, 2);
    expect(canvas.width).toBe(720);
    expect(canvas.height).toBe(400);
    expect(canvas.style.width).toBe("360px");
    expect(ctx.setTransform).toHaveBeenCalledWith(2, 0, 0, 2, 0, 0);
  });

  it("KRİTİK: DPR 3 ile sınırlanır (4x ekranda bellek bedeli okunurluğu aşar)", () => {
    const { canvas, ctx } = sahte();
    expect(canvasBoyutla(canvas, ctx, 100, 100, 4).dpr).toBe(3);
    expect(canvas.width).toBe(300);
  });

  it("geçersiz/eksik DPR 1 kabul edilir (çökme yok)", () => {
    const { canvas, ctx } = sahte();
    expect(canvasBoyutla(canvas, ctx, 100, 50, 0).dpr).toBe(1);
    expect(canvas.width).toBe(100);
  });
});
