// Author: mertaygn, cglrgrkn
/**
 * INC-B-41 (Y702, K-d46) — klinik profilinde AI Geçmişi ayrıntısı ham alan adı gösteriyordu ("fgs_bantlari · 8 alan", "low_evidence: Evet").
 * KURAL: sunucunun analiz yanıtlarındaki alanlar ya katalog etiketiyle görünür ya da (hesap alanıysa) hiç görünmez; kayıttan SİLİNMEZ (PDF okur).
 */
import i18n from "i18next";

import { cleanDetail, detailRows, trValue } from "@/utils/aiDetail";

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
  petri: {
    n_wells: 24, method: "sabit_duzlem", coord_frame: "cabin_plane", pemf_source: "sabit_duzlem", kosulsuz: true, paneller: [{ k: "a" }],
    yolo_ayar: { conf: 0.25, iou: 0.5, imgsz: 640, plate_type: 24, aday_imgsz: 640, n_yolo_candidates: 30 }, resize: { max: 1600 },
    plausibility: { conf: 0.4 }, plate: { type: 24 }, classification: { qc: true },
    kalibrasyon: { kip: "sabit_duzlem", gecerli: true, tarih: "2026-12-20", izdusum_hatasi_px: 0.4, lens_farki_mm: 0.1, eski: false, taban_yukseltmesi_mm: 0, engeller: [] },
  },
  fantom: { n_tumor: 2, coord_frame: "phantom", layout: { a: 1 }, ring: { r: 3 }, phantom_frame: { w: 1 }, kosulsuz: false },
  retikulosit: { counts: { erythrocyte: 2, "punctate reticulocyte": 1, "aggregate reticulocyte": 3 } },
  termal: { prediction: "healthy", girdi_dogrulama: { durum: "uyumlu" }, xai_gosterim: "x", xai_hedef: "y", xai_disagreement_max: 0.1 },
};

it.each(Object.keys(YANITLAR))("KRİTİK: %s yanıtının geçmiş satırlarında ham (alt çizgili / etiketsiz) alan adı YOK", (ad) => {
  const satirlar = detailRows(YANITLAR[ad]);
  expect(satirlar.length).toBeGreaterThan(0); // ARA DOĞRULAMA
  expect(satirlar.map((r) => r.label).filter((l) => l in YANITLAR[ad] || l.includes("_"))).toEqual([]);
  expect(satirlar.map((r) => r.value).filter((v) => /[a-z]_[a-z]|erythrocyte|reticulocyte|\b(iou|imgsz|kip|gecerli)\b/.test(v))).toEqual([]);
});

it("KRİTİK (DA-18 / BG22): Petri, Fantom, termal ve hücre kayıtları kullanıcının dilinde; hesap gövdeleri görünmez", async () => {
  const satir = (o: Record<string, unknown>) => Object.fromEntries(detailRows(o).map((r) => [r.label, r.value]));
  expect(satir(YANITLAR.petri)).toEqual({
    "Kuyu sayısı": "24", "Kalibrasyon yöntemi": "Sabit düzlem (kabin kalibrasyonu)", "Koordinat çerçevesi": "Kabin (kalibrasyon düzlemi)",
    "PEMF yerleşim kaynağı": "Sabit düzlem (kabin kalibrasyonu)", "Koşulsuz analiz (denetimler atlandı)": "Evet",
    "Tespit ayarları": "Güven: %25, Kutu örtüşme sınırı (IoU): 0,50", "Kabin kalibrasyonu": "Geçerli: Evet, Tarih: 2026-12-20…",
  });
  expect(satir(YANITLAR.fantom)).toEqual({ "Tümör sayısı": "2", "Koordinat çerçevesi": "Fantom çerçevesi (kabin konumu yok)", "Koşulsuz analiz (denetimler atlandı)": "Hayır" });
  expect(satir(YANITLAR.retikulosit)).toEqual({
    "Hücre sayımı": "Eritrosit (alyuvar): 2, Noktalı retikülosit (genç alyuvar): 1, Kümeli retikülosit (genç alyuvar): 3",
  });
  expect(satir({ prediction: { label: "Sick", confidence: 0.973, probability_sick: 1 } })).toEqual({ Tahmin: "Sonuç: Riskli, Güven: %97, Hastalık olasılığı: %100" });
  expect(trValue("Sick")).toBe("Riskli"); // özet: "Termal: Riskli" (eskiden "Termal: Sick")
});

it("olasılık alanı yüzdeyle söylenir; 0–1 dışı, sayı olmayan değer ve öteki alanlar AYNEN", async () => {
  const deger = (o: Record<string, unknown>) => detailRows(o)[0].value;
  expect(deger({ top_1_prob: 0.704 })).toBe("%70");
  expect(deger({ confidence: 0 })).toBe("%0");
  expect(deger({ confidence: 87.5 })).toBe("87,500");
  expect(deger({ confidence: -1 })).toBe("-1");
  expect(deger({ confidence: "yüksek" })).toBe("yüksek");
  expect(deger({ mm_per_px: 0.5 })).toBe("0,500");
  await i18n.changeLanguage("en");
  expect(deger({ top_1_prob: 0.704 })).toBe("70%");
  await i18n.changeLanguage("tr");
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

it("KRİTİK (YT-28): görüntü hattının iç uyarısı ham yazılmaz; PDF'teki cümle görünür, bilinmeyen kod atlanır, düz metin kalır", () => {
  const uyari = (...warnings: string[]) => detailRows({ n_wells: 24, warnings }).find((r) => r.label === i18n.t("ai.etiket.warnings"))?.value;
  const azAday = "Kuyular görüntüden yeterince doğrulanamadı; iyi ışıkta, dik ve yakından yeniden çekin.";
  expect(uyari("few_candidates: 0 aday dogrulandi - konum agirlikli Hough")).toBe(azAday);
  expect(uyari("few_candidates: 0 aday", "few_candidates: 1 aday", "Işık zayıf.")).toBe(`${azAday} Işık zayıf.`);
  expect(uyari("ring_unavailable: ring_partial: halkanin %40'i")).toBe("Yeşil bobin halkasının büyük kısmı görüntüde yok; halkayı kadraja alıp yeniden çekin.");
  expect(uyari("yolo_candidates_failed: YOLO aday cagrisi dustu (x)", "no_such")).toBeUndefined();
});
