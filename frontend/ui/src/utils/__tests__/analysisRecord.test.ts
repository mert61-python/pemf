// Author: mertaygn, cglrgrkn
/** Yapay zekâ kaydının okunuşu: zaman (ISO / epoch / boş), ağrı puanı, hayvan sahibine ve hekime söylenen sonuç, güne göre gruplar. */
import i18n from "i18next";
import {
  clinicianResult, faceUnverified, groupByDay, ownerResult, recordClock, recordDateTime, recordDay, recordModule, recordPain, type AnalysisRecord,
} from "@/utils/analysisRecord";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const record = (extra: Partial<AnalysisRecord> = {}): AnalysisRecord => ({
  id: 1, created_at: "2026-12-21T11:53:00", mode: "pet_owner", module_id: "landmark", module_label: "Yüz Ağrısı", patient_name: "Mia", operator_email: "a@x.com",
  input_type: "image", result_summary: "FGS 2/10", result_detail: { fgs_total: 2 }, confidence: null, ...extra,
});

it("KRİTİK: zaman saniye / milisaniye epoch ya da ISO olabilir; kesirli saniye düşer, dilim korunur; boş zaman boş yazılır", () => {
  const ms = new Date(2026, 11, 21, 11, 53).getTime();
  for (const value of [ms, ms / 1000, String(ms), "2026-12-21T11:53:42.123456", "2026-12-21 11:53:42"]) {
    expect([recordDateTime(value), recordDay(value), recordClock(value)]).toEqual(["21.12.2026 11:53", "21.12.2026", "11:53"]);
  }
  expect(recordDateTime("2026-12-21T08:53:42.5Z")).toBe(recordDateTime(Date.UTC(2026, 11, 21, 8, 53, 42)));
  expect([null, undefined, ""].map(recordDateTime)).toEqual(["", "", ""]);
  expect(recordDay("99999999999999999999")).toBe("99999999999999999999"); // çözülemeyen değer uydurulmaz
});

it("modül adı: etiket, yoksa kimlik, o da yoksa 'AI'", () => {
  expect([record(), record({ module_label: "" }), record({ module_label: "", module_id: "" })].map(recordModule)).toEqual(["Yüz Ağrısı", "landmark", "AI"]);
});

it("KRİTİK: ağrı puanı yalnız sayıysa ve yüz bulunduysa vardır", () => {
  expect(recordPain(record())).toEqual({ score: 2, band: "hafif" });
  for (const result_detail of [null, "ham", {}, { fgs_total: "2" }, { fgs_total: 0, detected: false }]) expect(recordPain(record({ result_detail }))).toBeNull();
});

it("yüz noktaları doğrulanmadı bilgisi yalnız yanıt açıkça öyle diyorsa", () => {
  expect([{ nokta_gorunurlugu_dogrulanmadi: true }, { nokta_gorunurlugu_dogrulanmadi: "true" }, {}, null].map((result_detail) => faceUnverified(record({ result_detail }))))
    .toEqual([true, false, false, false]);
});

it.each([
  [0, "agriYok", "ai.hayvanSahibi.ozet.agriYok"], [2, "hafif", "ai.hayvanSahibi.ozet.hafif"], [5, "orta", "ai.hayvanSahibi.ozet.agri"], [9, "siddetli", "ai.hayvanSahibi.ozet.agri"],
])("puan %p: hekim bandın adını, hayvan sahibi günlük dili okur", (score, band, owner) => {
  const r = record({ result_detail: { fgs_total: score } });
  expect(clinicianResult(r)).toBe(T(`ai.fgs.${band}.baslik`, { s: score }));
  expect(ownerResult(r)).toBe(T(owner));
});

it("puansız kayıtta ikisi de kayıttaki özeti okur; özet yoksa hayvan sahibinde modülün adı yazar", () => {
  const r = record({ result_detail: {}, result_summary: "Mutlu" });
  expect([clinicianResult(r), ownerResult(r)]).toEqual(["Mutlu", "Mutlu"]);
  const empty = record({ result_detail: {}, result_summary: "" });
  expect([clinicianResult(empty), ownerResult(empty)]).toEqual(["", "Yüz Ağrısı"]);
});

it("KRİTİK: hayvan sahibi ses ve belirti sonucunu da Kedim'deki günlük adıyla okur; tanınmayan sonuçta kayıttaki özet kalır", () => {
  const sound = (top_1_class?: unknown) => ownerResult(record({ module_id: "cat_sound", result_summary: "Mutlu %91", result_detail: { top_1_class } }));
  const moods = {
    Happy: "mutlu", Resting: "sakin", MotherCall: "anneCagrisi", Mating: "ciftlesme", HuntingMind: "avOyun",
    Warning: "uyari", Defence: "savunma", Angry: "kizgin", Fighting: "kavga", Paining: "agri",
  };
  for (const [name, key] of Object.entries(moods)) expect(sound(name)).toBe(T(`ai.ses.oneri.${key}.baslik`));
  expect([sound("Yeni"), sound()]).toEqual(["Mutlu %91", "Mutlu %91"]);
  const disease = (results?: unknown) => ownerResult(record({ module_id: "disease", result_summary: "Gastroenterit (%74)", result_detail: { results } }));
  expect(disease([{ disease: "Gastroenteritis", probability: 0.74 }, { disease: "Ringworm", probability: 0.1 }])).toBe(T("ai.hastalik.aciklama.gastroenterit"));
  for (const results of [undefined, [], [{ disease: "Yeni hastalık" }], [{ disease: 5 }]]) expect(disease(results)).toBe("Gastroenterit (%74)");
  // Başka modülün ayrıntısında aynı alan bulunsa da sonuç çevrilmez; hekim kayıttaki özeti okur.
  expect(ownerResult(record({ module_id: "histopath", result_summary: "Özet", result_detail: { top_1_class: "Happy" } }))).toBe("Özet");
  expect(clinicianResult(record({ module_id: "cat_sound", result_summary: "Mutlu %91", result_detail: { top_1_class: "Happy" } }))).toBe("Mutlu %91");
});

it("kayıtlar günlere bölünür; sıra korunur, zamanı boş kayıt '—' altında", () => {
  const list = [record({ id: 3 }), record({ id: 2, created_at: "2026-12-21T09:00:00" }), record({ id: 1, created_at: "2026-12-20T09:00:00" }), record({ id: 0, created_at: "" })];
  expect(groupByDay(list).map((g) => [g.day, g.records.map((r) => r.id)])).toEqual([["21.12.2026", [3, 2]], ["20.12.2026", [1]], ["—", [0]]]);
});
