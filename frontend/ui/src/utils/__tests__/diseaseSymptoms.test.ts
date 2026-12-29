// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-A8 — belirti düğmesi ↔ modelin girdi adı eşlemesi modelle birebir; etken listesinde yalnız girilen değer kalır.
 * Modele belirti eklenir, bir ad ya da sıra değişirse eşlik testi kırmızı verir (ad tutmazsa etken satırı sessizce boşalır).
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import i18n from "i18next";
import { belirtiDugmeleri, girilenEtkenler, OLCUM_OZELLIGI } from "@/utils/diseaseSymptoms";

const MODEL = readFileSync(resolve(__dirname, "../../../../../backend/ai/src/pemf_ai/cat_disease/inference_cat_disease.py"), "utf-8").replace(/\r\n/g, "\n");
const blok = (bas: string, son: string): string => {
  const i = MODEL.indexOf(bas);
  if (i < 0) throw new Error(`modelde "${bas}" yok`);
  return MODEL.slice(i + bas.length, MODEL.indexOf(son, i));
};
const adlar = (metin: string): string[] => [...metin.replace(/#.*/g, "").matchAll(/"([^"]+)"/g)].map((m) => m[1]);
const OZELLIKLER = adlar(blok("FEATURE_NAMES = [", "\n]"));
const BELIRTILER = adlar(blok("SYMPTOM_LIST = [", "\n]"));
/** Belirti numarası (1–14) → girdinin sırası. */
const SIRA = new Map([...blok("symptom_map = {", "\n        }").replace(/#.*/g, "").matchAll(/(\d+):\s*(\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]));

const hepsi = () => ({ disease: "Gastroenteritis", top_features: OZELLIKLER.map((feature, i) => ({ feature, attribution: i % 2 ? 0.5 : -0.5 })) });

it("KRİTİK: düğmelerin adı ve sırası modelin belirti numarasıyla birebir; ölçümler kalan girdilerdir", () => {
  expect(BELIRTILER).toHaveLength(14);
  expect([...SIRA.keys()]).toEqual(BELIRTILER.map((_, i) => i + 1));
  expect(belirtiDugmeleri(false).map((b) => b.ozellik)).toEqual([...SIRA.values()].map((i) => OZELLIKLER[i]));
  expect(Object.values(OLCUM_OZELLIGI)).toEqual(OZELLIKLER.filter((_, i) => ![...SIRA.values()].includes(i)));
  // Modelin kendi belirti adı da aynı şeyi söyler: "Weight Loss" ↔ has_Weight_Loss.
  expect(belirtiDugmeleri(false).map((b) => b.ozellik.replace(/^has_|_bin$/g, "").replace(/_/g, " "))).toEqual(BELIRTILER);
});

it.each(belirtiDugmeleri(false).map((b, i) => [i + 1, b.ozellik]))("KRİTİK: yalnız %s. belirti (%s) seçiliyken listede yalnız o kalır", (_no, ozellik) => {
  expect(girilenEtkenler(hepsi(), [ozellik])!.top_features!.map((oz) => oz.feature)).toEqual([ozellik]);
});

it("etkinin sırası, yönü ve açıklamanın öteki alanları korunur; hiçbiri girilmediyse liste boş; açıklama gelmediyse null", () => {
  const kaynak = hepsi();
  expect(girilenEtkenler(kaynak, ["Vomiting_bin", "Age"])).toEqual({ disease: "Gastroenteritis", top_features: [{ feature: "Age", attribution: -0.5 }, { feature: "Vomiting_bin", attribution: -0.5 }] });
  expect(kaynak.top_features).toHaveLength(19); // yanıtın kendisi değişmez
  expect(girilenEtkenler(kaynak, [])!.top_features).toEqual([]);
  expect(girilenEtkenler({}, ["Age"])).toEqual({ top_features: [] });
  expect([girilenEtkenler(null, ["Age"]), girilenEtkenler(undefined, ["Age"])]).toEqual([null, null]);
});

it("BG47: ev sahibinde yalnız iki uzman terimi günlük dildedir; özellik adları iki profilde aynı", () => {
  const [hekim, sahip] = [belirtiDugmeleri(false), belirtiDugmeleri(true)];
  expect(sahip.map((b) => b.ozellik)).toEqual(hekim.map((b) => b.ozellik));
  expect(sahip.filter((b, i) => b.ad !== hekim[i].ad).map((b) => [b.ozellik, b.ad])).toEqual([
    ["Skin_Lesions_bin", i18n.t("ai.hastalik.semptom.sahip.deriLezyonlari")], ["has_Dehydration", i18n.t("ai.hastalik.semptom.sahip.dehidrasyon")],
  ]);
  expect(new Set(hekim.map((b) => b.ad)).size).toBe(14);
});
