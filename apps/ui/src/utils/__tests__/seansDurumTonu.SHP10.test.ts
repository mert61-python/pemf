// Author: mertaygn, cglrgrkn
/** R243 D:G5b-4b SHP-10 (Y550) — Seans Geçmişi durum rengi tek kaynak (`utils/seansDurumTonu`). */
import { seansDurumTonu } from "@/utils/seansDurumTonu";

describe("SHP-10 — seansDurumTonu", () => {
  it("KRİTİK: tamamlandı yeşil · durduruldu sarı · iptal gri · acil durdurma / hata / donanım reddi / güç / süre bilinmiyor kırmızı · sürüyor mavi", () => {
    const beklenen: Record<string, string> = {
      completed: "iyi", success: "iyi",
      stopped: "dikkat", interrupted: "dikkat", aborted_recovered: "dikkat",
      cancelled: "gri", canceled: "gri", pending: "gri",
      emergency_stopped: "kotu", error: "kotu", failed: "kotu", hardware_rejected: "kotu", aborted_due_to_power: "kotu", aborted_duration_unknown: "kotu",
      active: "suruyor", running: "suruyor", in_progress: "suruyor",
    };
    for (const [d, ton] of Object.entries(beklenen)) expect([d, seansDurumTonu(d)]).toEqual([d, ton]);
  });
  it("KARŞIT: büyük harf / boşluklu kod aynı ton; bilinmeyen / boş / null GRİ (iyi ya da kötü uydurulmaz)", () => {
    expect(seansDurumTonu(" Emergency_Stopped ")).toBe("kotu");
    expect(seansDurumTonu("beklemede_x")).toBe("gri");
    expect(seansDurumTonu("")).toBe("gri");
    expect(seansDurumTonu(null)).toBe("gri");
    expect(seansDurumTonu(undefined)).toBe("gri");
  });
});
