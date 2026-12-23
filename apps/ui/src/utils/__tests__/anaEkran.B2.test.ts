// Author: mertaygn, cglrgrkn
/**
 * G5b-1b (B2) — Ana Ekran saf kuralları: tek cihaz özeti (UX-008 / UX-007).
 * Özet güvenlik sırası: eşleşme → bağlantı → kart (uyumsuz / doğrulanıyor / bekleniyor) → bobin verisi → hazır.
 */
import i18n from "i18next";
import { cihazOzeti } from "@/utils/anaEkran";

const t = i18n.t.bind(i18n);
const HAZIR = { wsConnected: true, eslesmemis: false, donanim: "online" as const, bagli: 7, toplam: 7 };

describe("cihazOzeti — tek satır, güvenlik sırası", () => {
  it("hazır: 'Cihaz hazır · 7/7 bobin bağlı' (iyi)", () => {
    expect(cihazOzeti(t, HAZIR)).toEqual({ ton: "iyi", metin: "Cihaz hazır · 7/7 bobin bağlı" });
  });
  it("eksik bobin: aynı metin, UYARI tonu", () => {
    expect(cihazOzeti(t, { ...HAZIR, bagli: 5 })).toEqual({ ton: "uyari", metin: "Cihaz hazır · 5/7 bobin bağlı" });
  });
  it("bobin verisi yok: 'bekleniyor' (hazır DEMEZ)", () => {
    expect(cihazOzeti(t, { ...HAZIR, bagli: 0, toplam: 0 })).toEqual({ ton: "uyari", metin: t("ana.bobinVerisiBekleniyor") });
  });
  it("kart yazılımı uyumsuz → TEHLİKE (yeşil 'hazır' YALAN olurdu — TD1)", () => {
    expect(cihazOzeti(t, { ...HAZIR, donanim: "error" })).toEqual({
      ton: "tehlike",
      metin: `${t("ana.donanim")} · ${t("ayarlar.sistemBilgi.stmUyumsuz")}`,
    });
  });
  it("kart uyumu doğrulanıyor → uyarı 'Bilinmiyor'", () => {
    expect(cihazOzeti(t, { ...HAZIR, donanim: "warning" }).metin).toBe(`${t("ana.donanim")} · ${t("ayarlar.sistemBilgi.stmBilinmiyor")}`);
  });
  it.each(["offline", "devre_disi"] as const)("kart yok (%s) → uyarı 'Bekleniyor'", (d) => {
    expect(cihazOzeti(t, { ...HAZIR, donanim: d })).toEqual({
      ton: "uyari",
      metin: `${t("ana.donanim")} · ${t("ayarlar.sistemBilgi.stmBekleniyor")}`,
    });
  });
  it("UX-101: bağlantı yok → 'Cihaza bağlı değil' (kart / bobin bayat değeri hazır DEMEZ)", () => {
    expect(cihazOzeti(t, { ...HAZIR, wsConnected: false })).toEqual({ ton: "uyari", metin: "Cihaza bağlı değil" });
  });
  it("SHP-6: eşleşmemiş + soket kapalı → TEHLİKE + eylem 'Önce cihaza bağlanın.'", () => {
    expect(cihazOzeti(t, { ...HAZIR, wsConnected: false, eslesmemis: true })).toEqual({ ton: "tehlike", metin: "Önce cihaza bağlanın." });
  });
  it("KARŞIT: eşleşmemiş bayrağı varken soket AÇIKSA (başka cihazın 401'i) özet normal", () => {
    expect(cihazOzeti(t, { ...HAZIR, eslesmemis: true }).ton).toBe("iyi");
  });
});
