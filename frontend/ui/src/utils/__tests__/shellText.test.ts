// Author: mertaygn, cglrgrkn
import { clockText } from "@/utils/clockText";
import { withoutLeadingSymbol } from "@/utils/leadingSymbol";

it.each([[0, "00:00"], [59.9, "00:59"], [252, "04:12"], [3930, "65:30"], [7200, "120:00"], [-3, "00:00"]])("clockText: %s sn → %s (saatli yazım yok)", (sn, beklenen) => {
  expect(clockText(sn)).toBe(beklenen);
});

it.each([
  ["⚠️ Süre doldu", "Süre doldu"],
  ["🔴 ⚠️ Kart yanıt vermiyor", "Kart yanıt vermiyor"],
  ["✓ Kaydedildi", "Kaydedildi"],
  ["Süre doldu ⚠️", "Süre doldu ⚠️"],
  ["3 bobin çalışıyor", "3 bobin çalışıyor"],
  ["#12 kayıt", "#12 kayıt"],
])("withoutLeadingSymbol: yalnız baştaki simge kalkar — %s", (metin, beklenen) => {
  expect(withoutLeadingSymbol(metin)).toBe(beklenen);
});
