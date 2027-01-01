// Author: mertaygn, cglrgrkn
/** 2.4.5 göz T3-5, T3-13 (P3-8): sonuç sayfası «güven düşük» derken son analiz kartı ve Geçmiş uyarısız «10 organ lokalize», «Derece 3» yazıyordu. */
import i18n from "i18next";
import { recordSummary } from "@/utils/analysisRecord";
import { sonAnalizOzeti } from "@/utils/lastResult";

const organs = (...r: number[]) => ({ organs: r.map((reliability) => ({ name: "mide", reliability })) });
const cells = (erythrocyte: number, punctate: number) => ({ counts: { erythrocyte, "punctate reticulocyte": punctate } });

it.each([
  ["cat_organ", "10 organ lokalize", organs(0.25, 0.9), "10 organ bulundu · güven düşük"],
  ["cat_organ", "10 organ lokalize", organs(0.6, 0.9), "10 organ bulundu"],
  ["cat_organ", "1 organ lokalize", null, "1 organ bulundu"], // eski kayıt: ölçüsü yok
  ["reticulocytes", "Eritrosit 2 / Retikülosit 2", cells(2, 2), "Eritrosit 2 / Retikülosit 2 · güven düşük"],
  ["reticulocytes", "Eritrosit 98 / Retikülosit 2", cells(98, 2), "Eritrosit 98 / Retikülosit 2"],
  ["histopath", "grade3 (%45)", { top_1_class: "grade3", top_1_prob: 0.45 }, "Derece 3 · güven düşük"],
  ["histopath", "grade3 (%70)", { top_1_class: "grade3", top_1_prob: 0.7 }, "Derece 3"],
  ["segmentation", "1 kedi", { top_1_prob: 0.1 }, "1 kedi"],
])("KRİTİK: %s · %s → özet sayfadaki uyarıyı taşır", (module_id, result_summary, result_detail, text) => {
  const record = { module_id, result_summary, result_detail };
  expect(recordSummary(record)).toBe(text);
  expect(sonAnalizOzeti(record)).toBe(text);
});

it("İngilizce", async () => {
  await i18n.changeLanguage("en");
  expect(recordSummary({ module_id: "cat_organ", result_summary: "10 organ lokalize", result_detail: organs(0.25) })).toBe("10 organs found · low confidence");
  await i18n.changeLanguage("tr");
});
