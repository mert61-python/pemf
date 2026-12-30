// Author: mertaygn, cglrgrkn
/** 62 (Y806, sahip 30-12): hayvanın yaşı Türkçede «2 yaş» okunur; «yıl» yalnız süre anlatan yerde (saklama süresi). İngilizcesi "2 years". */
import enAi from "@/i18n/en/ai.json";
import enPatient from "@/i18n/en/patient.json";
import trAi from "@/i18n/tr/ai.json";
import trPatient from "@/i18n/tr/patient.json";

const { form, kart } = trPatient;

it("KRİTİK: yaş yazan her Türkçe metin «yaş» der, «yıl» demez (hasta kartı · form birimi · form uyarısı · hastalık formu)", () => {
  expect([kart.yasYil_one, kart.yasYil_other, form.yasBirimYil, trAi.hastalik.form.yil]).toEqual(["{{n}} yaş", "{{n}} yaş", "yaş", "yaş"]);
  expect(form.yasAraligi).toMatch(/en çok 50 yaş\.$/);
  const ages = Object.entries({ ...form, ...kart }).filter(([key]) => key.startsWith("yas")).map(([, text]) => String(text));
  expect(ages.length).toBeGreaterThanOrEqual(9);
  expect(ages.filter((text) => /yıl/i.test(text))).toEqual([]);
});

it("KARŞIT: İngilizcesi doğal kalır", () => {
  expect([enPatient.kart.yasYil_one, enPatient.kart.yasYil_other, enPatient.form.yasBirimYil, enAi.hastalik.form.yil]).toEqual(["{{n}} year", "{{n}} years", "years", "years"]);
});
