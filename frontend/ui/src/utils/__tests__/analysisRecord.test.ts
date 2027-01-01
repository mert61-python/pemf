// Author: mertaygn, cglrgrkn
/** Yapay zekâ kaydının okunuşu: zaman (ISO / epoch / boş), ağrı puanı, hayvan sahibine ve hekime söylenen sonuç, güne göre gruplar. */
import i18n from "i18next";
import {
  clinicianResult, faceUnverified, groupByDay, ownerExpertName, ownerResult, recordClock, recordDateTime, recordDay, recordModule, recordPain, recordSummary, type AnalysisRecord,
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

it("modül adı: etiket, yoksa kimlik, o da yoksa 'AI'; hayvan sahibinde günlük adı, bilinmeyen modülde kayıttaki ad", () => {
  const rows = [record(), record({ module_label: "" }), record({ module_label: "", module_id: "" })];
  expect(rows.map((r) => recordModule(r, false))).toEqual(["Yüz Ağrısı", "landmark", "AI"]);
  expect(rows.map((r) => recordModule(r, true))).toEqual(["Ağrı puanı", "Ağrı puanı", "AI"]);
  expect(["cat_sound", "disease", "yeni"].map((module_id) => recordModule(record({ module_id }), true))).toEqual(["Kedi Sesi", "Belirti değerlendirmesi", "Yüz Ağrısı"]);
});

it("KRİTİK: ağrı puanı yalnız sayıysa ve yüz bulunduysa vardır", () => {
  expect(recordPain(record())).toEqual({ score: 2, band: "hafif" });
  for (const result_detail of [null, "ham", {}, { fgs_total: "2" }]) expect(recordPain(record({ result_detail, result_summary: "" }))).toBeNull();
  expect(recordPain(record({ result_detail: { fgs_total: 0, detected: false }, result_summary: "FGS 0/10" }))).toBeNull();
});

it("KRİTİK: ayrıntısı yazılmamış eski kayıtta puan özetten okunur (ondalığıyla); kayıttaki puan özetten önce gelir; başka özet puan sayılmaz", () => {
  const read = (result_summary: string, result_detail: unknown = null) => recordPain(record({ result_summary, result_detail }));
  expect([read("FGS 1/10 (Ağrı yok)"), read("FGS 3,5/10"), read("FGS 6.5/10")])
    .toEqual([{ score: 1, band: "agriYok" }, { score: 3.5, band: "orta" }, { score: 6.5, band: "siddetli" }]);
  expect(read("FGS 1/10 (Ağrı yok)", { fgs_total: 8 })).toEqual({ score: 8, band: "siddetli" });
  for (const text of ["FGS null/10 (Ağrı yok)", "FGS -1/10", "Önce FGS 1/10", "12 kuyu", ""]) expect(read(text)).toBeNull();
});

it("yüz noktaları doğrulanmadı bilgisi yalnız yanıt açıkça öyle diyorsa", () => {
  expect([{ nokta_gorunurlugu_dogrulanmadi: true }, { nokta_gorunurlugu_dogrulanmadi: "true" }, {}, null].map((result_detail) => faceUnverified(record({ result_detail }))))
    .toEqual([true, false, false, false]);
});

it.each([
  [0, "agriYok", "ai.hayvanSahibi.ozet.agriYok"], [2, "hafif", "ai.hayvanSahibi.ozet.hafif"], [5, "orta", "ai.hayvanSahibi.ozet.agri"], [9, "siddetli", "ai.hayvanSahibi.ozet.agri"],
])("puan %p, yüz doğrulandı: hekim bandın adını, hayvan sahibi günlük dili okur", (score, band, owner) => {
  const r = record({ result_detail: { fgs_total: score, nokta_gorunurlugu_dogrulanmadi: false } });
  expect(clinicianResult(r)).toBe(T(`ai.fgs.${band}.baslik`, { s: score }));
  expect(ownerResult(r)).toBe(T(owner));
});

it("KRİTİK (H4-D.3): yüz doğrulanmadıysa ya da kayıtta yazmıyorsa kimseye kesin 'ağrı yok' denmez; ağrı bulunan sonucun sözü değişmez", () => {
  const unsaid = T("ai.fgs.agriYokDogrulanmadi");
  for (const flag of [true, undefined, "false"]) {
    const r = record({ result_summary: "FGS 1/10 (Ağrı yok)", result_detail: { fgs_total: 1, nokta_gorunurlugu_dogrulanmadi: flag } });
    expect([ownerResult(r), clinicianResult(r), recordSummary(r)]).toEqual([unsaid, unsaid, T("ai.sonucOzeti.agriYokDogrulanmadi", { s: "1" })]);
  }
  const bare = record({ result_summary: "FGS 0,5/10 (Ağrı yok)", result_detail: null }); // ayrıntısı hiç yazılmamış
  expect([ownerResult(bare), clinicianResult(bare), recordSummary(bare)]).toEqual([unsaid, unsaid, T("ai.sonucOzeti.agriYokDogrulanmadi", { s: "0,5" })]);
  const seen = record({ result_summary: "FGS 1/10 (Ağrı yok)", result_detail: { fgs_total: 1, nokta_gorunurlugu_dogrulanmadi: false } });
  expect(recordSummary(seen)).toBe("FGS 1/10 (Ağrı yok)");
  const pain = record({ result_summary: "FGS 5/10 (Orta)", result_detail: { fgs_total: 5, nokta_gorunurlugu_dogrulanmadi: true } });
  expect([ownerResult(pain), clinicianResult(pain), recordSummary(pain)]).toEqual([T("ai.hayvanSahibi.ozet.agri"), T("ai.fgs.orta.baslik"), "FGS 5/10 (Orta)"]);
});

it("puansız kayıtta ikisi de kayıttaki özeti okur; özet yoksa hayvan sahibinde modülün adı yazar", () => {
  const r = record({ result_detail: {}, result_summary: "Mutlu" });
  expect([clinicianResult(r), ownerResult(r)]).toEqual(["Mutlu", "Mutlu"]);
  const empty = record({ result_detail: {}, result_summary: "" });
  expect([clinicianResult(empty), ownerResult(empty)]).toEqual(["", "Ağrı puanı"]);
});

it("KRİTİK: hayvan sahibi ses ve belirti sonucunu da Kedim'deki günlük adıyla okur; tanınmayan sonuçta kayıttaki özet kalır", () => {
  const sound = (top_1_class?: unknown) => ownerResult(record({ module_id: "cat_sound", result_summary: "Mutlu %91", result_detail: { top_1_class } }));
  const moods = {
    Happy: "mutlu", Resting: "sakin", MotherCall: "anneCagrisi", Mating: "ciftlesme", HuntingMind: "avOyun",
    Warning: "uyari", Defence: "savunma", Angry: "kizgin", Fighting: "kavga", Paining: "agri",
  };
  for (const [name, key] of Object.entries(moods)) expect(sound(name)).toBe(T(`ai.ses.oneri.${key}.baslik`));
  expect([sound("Yeni"), sound()]).toEqual(["Mutlu", "Mutlu"]); // BG47: kayıttaki özet yüzdesiz yazar
  const disease = (results?: unknown) => ownerResult(record({ module_id: "disease", result_summary: "Gastroenterit (%74)", result_detail: { results } }));
  // H4-D.1: hastalık adı tek başına tanı gibi okunur; sonuç kartındaki gibi olasılığının sözüyle yazar. Olasılık yoksa ad tek başına yazılmaz.
  const name = T("ai.hastalik.aciklama.gastroenterit");
  for (const [probability, word] of [[0.95, "cokOlasi"], [0.74, "olasi"], [0.4, "dusuk"]] as const) {
    expect(disease([{ disease: "Gastroenteritis", probability }, { disease: "Ringworm", probability: 0.1 }])).toBe(`${name} · ${T(`ai.hastalik.olasilik.${word}`)}`);
  }
  for (const results of [undefined, [], [{ disease: "Yeni hastalık", probability: 0.9 }], [{ disease: 5 }], [{ disease: "Gastroenteritis" }]]) expect(disease(results)).toBe("Gastroenterit");
  // Başka modülün ayrıntısında aynı alan bulunsa da sonuç çevrilmez; hekim kayıttaki özeti okur.
  expect(ownerResult(record({ module_id: "histopath", result_summary: "Özet", result_detail: { top_1_class: "Happy" } }))).toBe("Özet");
  expect(clinicianResult(record({ module_id: "cat_sound", result_summary: "Mutlu %91", result_detail: { top_1_class: "Happy" } }))).toBe("Mutlu %91");
});

it("KRİTİK (BG42 · BG47): kayıttaki özet hayvan sahibine yüzdesiz ve kısaltmasız yazar; hekimde aynen", () => {
  const read = (result_summary: string, extra: Partial<AnalysisRecord> = {}) => {
    const r = record({ result_summary, result_detail: {}, module_id: "yeni", ...extra });
    return [ownerResult(r), clinicianResult(r)];
  };
  for (const [summary, owner] of [
    ["Gastroenterit (%99,5)", "Gastroenterit"], ["Gastroenteritis (74%)", "Gastroenteritis"], ["Mutlu · %91", "Mutlu"], ["Mutlu % 91", "Mutlu"],
    ["Kedi 2 yaşında", "Kedi 2 yaşında"], ["6 kuyu (1 kanser)", "6 kuyu (1 kanser)"],
  ]) expect(read(summary)).toEqual([owner, summary]);
  // Puanı okunamayan yüz kaydı (yüz bulunamadı): "FGS 0/10" yazılmaz
  expect(read("FGS 0/10", { module_id: "landmark", result_detail: { fgs_total: 0, detected: false } })).toEqual([T("ai.sonucOzeti.yuzBulunamadi"), "FGS 0/10"]);
});

it("hastalığın uzman adı yalnız günlük adı yazılan belirti kaydında verilir", () => {
  const sick = (results: unknown, module_id = "disease") => ownerExpertName(record({ module_id, result_detail: { results } }));
  expect(sick([{ disease: "Gastroenteritis", probability: 0.74 }])).toBe("Gastroenterit");
  expect([sick([{ disease: "Yeni", probability: 0.9 }]), sick([{ disease: "Gastroenteritis" }]), sick([{ disease: "Gastroenteritis", probability: 0.74 }], "landmark")]).toEqual(["", "", ""]);
});

it("kayıtlar günlere bölünür; sıra korunur, zamanı boş kayıt '—' altında", () => {
  const list = [record({ id: 3 }), record({ id: 2, created_at: "2026-12-21T09:00:00" }), record({ id: 1, created_at: "2026-12-20T09:00:00" }), record({ id: 0, created_at: "" })];
  expect(groupByDay(list).map((g) => [g.day, g.records.map((r) => r.id)])).toEqual([["21.12.2026", [3, 2]], ["20.12.2026", [1]], ["—", [0]]]);
});

describe("GK6 YENİ-B8 — araştırma kaydı sonuç ekranının başlığıyla okunur", () => {
  const ozet = (module_id: string, result_detail: unknown) => {
    const r = record({ module_id, result_summary: "ham özet", result_detail });
    expect(clinicianResult(r)).toBe(recordSummary(r)); // Geçmiş'in satırı ve ayrıntısı aynı sözü yazar
    return recordSummary(r);
  };
  const tespit = (class_name: string, conf?: number) => ({ class_name, conf });
  const ct = (class_counts: object, detections?: object[]) => ozet("kidney_ct", { class_counts, detections });

  it("patoloji: beş derecenin adı; bilinmeyen sınıf ham", () => {
    expect(["grade0", "grade1", "grade2", "grade3", "grade4", "grade9"].map((top_1_class) => ozet("histopath", { top_1_class })))
      .toEqual(["Derece 0 (en hafif)", "Derece 1", "Derece 2", "Derece 3", "Derece 4 (en ileri)", "grade9"]);
  });

  it("KRİTİK böbrek CT: hepsi %50'nin altındaysa 'Olası'; doku görülmediyse 'bulgu yok' denmez", () => {
    expect(ct({ "Kidney Stone": 2, "Kidney Cyst": 1 }, [tespit("Kidney Stone", 0.4), tespit("Kidney Cyst", 0.5)])).toBe("2 böbrek taşı + böbrek kisti bulgusu");
    expect(ct({ "Kidney Cyst": 1 }, [tespit("Kidney Cyst", 0.494), tespit("Kidney", 0.9)])).toBe("Olası böbrek kisti");
    expect(ct({ "Kidney Stone": 1 }, [tespit("Kidney Stone")])).toBe("Böbrek taşı bulgusu"); // güveni bilinmeyen tespit düşük sayılmaz
    expect(ct({ Kidney: 2 }, [tespit("Kidney", 0.3)])).toBe("Taş veya kist bulgusu yok");
    expect(ct({})).toBe("Böbrek dokusu bulunamadı");
  });

  it("KRİTİK petri: doğrulanmamış eşik ve yanlış çıkan kontrol kuyusu kartta da söylenir; sayı gelmezse listeden sayılır", () => {
    const petri = (nc: number, pemf_kapisi?: object) => ozet("em_petri", { n_wells: 6, n_cancer: nc, n_healthy: 6 - nc, pemf_kapisi });
    const esik = { varsayimlar: [{ kod: "kanser_esikleri", metin: "" }] };
    expect([petri(1), petri(0), petri(1, esik), petri(0, esik)]).toEqual([
      "6 kuyu · 1 kanser, 5 sağlıklı", "6 kuyu, hepsi sağlıklı", "6 kuyu · 1 olası kanser, 5 sağlıklı (kontrol kuyucuğu olmadan — doğrulanmamış)",
      "6 kuyu · kanser bulgusu yok (kontrol kuyucuğu olmadan — doğrulanmamış)",
    ]);
    for (const neden of ["control_cancer_missed", "control_healthy_flagged"]) {
      expect(petri(1, { nedenler: [neden] })).toBe("6 kuyu · kontrol kuyucuğu yanlış çıktı, bu sonucu kullanmayın");
    }
    expect(petri(0, { nedenler: ["baska"], varsayimlar: [null] })).toBe("6 kuyu, hepsi sağlıklı");
    expect(ozet("em_petri", { n_wells: 3, wells: [{ label: "cancer" }, { organ_id: 1 }, { label: "healthy" }] })).toBe("3 kuyu · 2 kanser, 1 sağlıklı");
  });

  it("RNA, fantom, yara: hiçbiri bulunmadığında da ekranın cümlesi", () => {
    expect(ozet("kidney_rna", { predictions: [{ prediction: "Normal" }] })).toBe("KIRC işareti bulunamadı");
    expect(ozet("kidney_rna", { predictions: [{ prediction: "KIRC" }] })).toBe("1/1 örnekte KIRC işareti");
    expect([ozet("em_fantom", { n_tumor: 0 }), ozet("em_fantom", { n_tumor: 3 })]).toEqual(["Tümör odağı bulunamadı", "3 tümör odağı"]);
    // B7 (Y789): fantom kalınlığı girilmemiş kayıtta Geçmiş ve "son analiz" kartı da ekran gibi "olası" der.
    expect(ozet("em_fantom", { n_tumor: 3, pemf_kapisi: { nedenler: ["fantom_ayari_yok"] } })).toBe("3 olası odak");
    expect(ozet("cell_scratch", { closure: { closure_pct: 29.3 } })).toBe("Kapanma %29,3");
  });

  it("başlığın dayandığı alan yoksa (eski kayıt) ve öteki modüllerde kayıttaki özet kalır", () => {
    for (const modul of ["kidney_disease", "histopath", "kidney_ct", "kidney_rna", "em_petri", "em_fantom", "cell_scratch", "thermal", "disease", "constructor"]) {
      for (const ayrinti of [null, undefined, {}, [1, 2], "metin", { closure: null }]) expect([modul, ozet(modul, ayrinti)]).toEqual([modul, "ham özet"]);
    }
  });

  it("İngilizce arayüzde İngilizce, ondalık noktalı", async () => {
    await i18n.changeLanguage("en");
    try {
      expect(ozet("kidney_disease", { label: "ckd", prob_pct: 100 })).toBe("Chronic kidney disease likely");
      expect(ozet("cell_scratch", { closure: { closure_pct: 29.3 } })).toBe(T("ai.scratch.kapanma", { yuzde: "29.3%" }));
    } finally {
      await i18n.changeLanguage("tr");
    }
  });
});
