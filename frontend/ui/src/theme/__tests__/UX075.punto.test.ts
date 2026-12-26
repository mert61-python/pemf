// Author: mertaygn, cglrgrkn
/**
 * UX-075 (Y562) — en küçük yazı 12 px: `typography.small` / `caption` tabanı ölçekle AŞAĞI inmez (320 px telefonda rf(11) = 10 idi).
 * Seçili zemin kontrastı + ekranlar: `UX075.kontrastVePunto.test.tsx`. ⚠️ MUTASYON: taban kalkarsa 320 / 375 px KIRMIZI.
 */
import { tokenlariYukle } from "./olcek";

describe("UX-075 — en küçük yazı 12 px", () => {
  it.each([
    ["320 px telefon", { width: 320, height: 640 }],
    ["375 px telefon", { width: 375, height: 812 }],
    ["430 px telefon (ölçek 1,15)", { width: 430, height: 932 }],
    ["PC penceresi", { width: 1366, height: 768, os: "web" as const }],
  ])("KRİTİK: %s", (_ad, cihaz) => {
    const tk = tokenlariYukle(cihaz);
    expect(tk.typography.small).toBeGreaterThanOrEqual(12);
    expect(tk.typography.caption).toBeGreaterThanOrEqual(12);
    // Taban yalnız ALTI keser: punto sırası bozulmaz, büyük ekranda büyüme sürer.
    expect(tk.typography.caption).toBeGreaterThanOrEqual(tk.typography.small);
    expect(tk.typography.body).toBeGreaterThanOrEqual(tk.typography.caption);
    expect(tk.typography.caption).toBe(Math.max(12, tk.rf(12)));
    expect(tk.typography.small).toBe(Math.max(12, tk.rf(11)));
  });
});
