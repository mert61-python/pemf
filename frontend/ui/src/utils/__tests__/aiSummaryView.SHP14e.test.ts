// Author: mertaygn, cglrgrkn
/**
 * SHP-14 e — yüz bulunamayan FGS kaydının özeti GÖSTERİMDE "Kedi yüzü bulunamadı" (etkin dil); öteki özetler AYNEN. Son analiz şeridi
 * (`sonAnalizOzeti` — ev sahibi ekranı + hasta kartı) aynı dönüşümü kullanır.
 */
import i18n from "i18next";
import { aiOzetGosterimi } from "@/utils/aiSummaryView";
import { sonAnalizOzeti } from "@/utils/lastResult";

const T = (k: string) => (i18n.t as unknown as (k: string) => string)(k);

it.each(["FGS null/10 (Kedi yüzü tespit edilemedi)", "FGS undefined/10", "FGS -1/10 (Bilinmiyor)", "Kedi yüzü bulunamadı", "  FGS null/10  "])(
  "KRİTİK: '%s' → 'Kedi yüzü bulunamadı'",
  (ozet) => {
    expect(aiOzetGosterimi(ozet)).toBe(T("ai.sonucOzeti.yuzBulunamadi"));
  },
);

it("KARŞIT: puanlı FGS ve öteki modüllerin özetleri AYNEN; boş özet boş", () => {
  expect(aiOzetGosterimi("FGS 1/10 (Ağrı yok)")).toBe("FGS 1/10 (Ağrı yok)");
  expect(aiOzetGosterimi("Kavga %56")).toBe("Kavga %56");
  expect(aiOzetGosterimi("XFGS null/10")).toBe("XFGS null/10");
  expect(aiOzetGosterimi(null)).toBe("");
  expect(aiOzetGosterimi(undefined)).toBe("");
});

it("son analiz şeridi aynı dönüşümü kullanır (eski kayıt 'null/10' göstermez)", () => {
  const s = sonAnalizOzeti({ created_at: "", result_summary: "FGS null/10 (Kedi yüzü tespit edilemedi)" } as never);
  expect(s).toBe(T("ai.sonucOzeti.yuzBulunamadi"));
  expect(sonAnalizOzeti({ created_at: "", result_summary: "", module_label: "Yüz" } as never)).toBe("Yüz");
});

it("GK6 YENİ-A7: kayıttaki noktalı yüzde (veri) gösterirken dilin ondalığıyla yazılır; sayının öteki kısmı değişmez", async () => {
  expect(aiOzetGosterimi("Kapanma %43.21 · 1200 hücre")).toBe("Kapanma %43,21 · 1200 hücre");
  expect(aiOzetGosterimi("Kronik Böbrek Hastalığı (KBH) var %99.50")).toBe("Kronik Böbrek Hastalığı (KBH) var %99,50");
  expect(aiOzetGosterimi("Kapanma %? · v1.2")).toBe("Kapanma %? · v1.2");
  await i18n.changeLanguage("en");
  try {
    expect(aiOzetGosterimi("Kapanma %43.21")).toBe("Kapanma %43.21");
  } finally {
    await i18n.changeLanguage("tr");
  }
});
