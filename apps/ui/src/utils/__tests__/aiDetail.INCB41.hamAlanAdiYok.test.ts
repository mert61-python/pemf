// Author: mertaygn, cglrgrkn
/**
 * INC-B-41 (Y702, K-d46) — klinik profilinde AI Geçmişi ayrıntısı ham alan adı gösteriyordu ("fgs_bantlari · 8 alan", "low_evidence: Evet").
 * KURAL: sunucunun analiz yanıtlarındaki alanlar ya katalog etiketiyle görünür ya da (hesap alanıysa) hiç görünmez; kayıttan SİLİNMEZ (PDF okur).
 */
import i18n from "i18next";

import { cleanDetail, detailRows } from "@/utils/aiDetail";

/** ai_router yanıtlarından örnekler (alan adları birebir). */
const YANITLAR: Record<string, Record<string, unknown>> = {
  yuz: { fgs_total: 3, detected: true, fgs_bantlari: { ear_angle: { p5: 0.2, p95: 0.8 }, eye_ratio_avg: { p5: 0.1, p95: 0.5 } } },
  bobrekHastaligi: {
    prediction: "ckd", prob_ckd: 0.91, prob_pct: 91, filled_fields: 9, total_fields: 24, imputed_fields: 15, low_evidence: true,
    xai: { a: 1 }, xai_error: "yok", explain: true,
  },
  ses: { top_1_class: "Angry", top_1_prob: 0.7, guvenilir: false, belirsizlik: 1.2, rms_dbfs: -31.5, xai_method: "x" },
  organ: {
    organ: "mide", mirror_warning: true, anatomic_consistency: { passed: true }, kabin_uyarisi: "kabin farklı", bulunamadi: true,
    bulunamadi_mesaji: "kedi yok", pnp_scale_px_per_cm: 12.1, reliability_components: { a: 1 },
  },
  termal: { prediction: "healthy", girdi_dogrulama: { durum: "uyumlu" }, xai_gosterim: "x", xai_hedef: "y", xai_disagreement_max: 0.1 },
};

it.each(Object.keys(YANITLAR))("KRİTİK: %s yanıtının geçmiş satırlarında ham (alt çizgili / etiketsiz) alan adı YOK", (ad) => {
  const satirlar = detailRows(YANITLAR[ad]);
  expect(satirlar.length).toBeGreaterThan(0); // ARA DOĞRULAMA
  expect(satirlar.map((r) => r.label).filter((l) => l in YANITLAR[ad] || l.includes("_"))).toEqual([]);
});

it("hekime anlamlı alanlar etiketle KALIR (gizlenmez); iç içe nesnede de hesap alanı görünmez", () => {
  const etiketler = (o: Record<string, unknown>) => detailRows(o).map((r) => r.label);
  expect(etiketler(YANITLAR.bobrekHastaligi)).toEqual(expect.arrayContaining(
    ["low_evidence", "filled_fields", "total_fields", "imputed_fields"].map((k) => i18n.t(`ai.etiket.${k}` as never) as string)));
  expect(etiketler(YANITLAR.organ)).toEqual(expect.arrayContaining(
    ["mirror_warning", "kabin_uyarisi", "bulunamadi_mesaji"].map((k) => i18n.t(`ai.etiket.${k}` as never) as string)));
  expect(etiketler(YANITLAR.ses)).toContain(i18n.t("ai.etiket.guvenilir"));
  expect(detailRows({ summary: { fgs_total: 3, belirsizlik: 1.2 } })[0].value).toBe(`${i18n.t("ai.etiket.fgs_total")}: 3`);
});

it("KARŞIT: kayıt yolu (cleanDetail) hesap alanlarını SİLMEZ — PDF / açıklama okur", () => {
  expect(cleanDetail(YANITLAR.yuz)).toHaveProperty("fgs_bantlari");
  expect(cleanDetail(YANITLAR.termal)).toHaveProperty("girdi_dogrulama");
});
