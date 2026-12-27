// Author: mertaygn, cglrgrkn
/** BG37 — "Veteriner iletişim telefonu" serbest metindir: içinden aranabilir numara ayıklanır, ad / not / kısa sayı ARANMAZ. */
import { aranacakNumara } from "@/utils/telefonNumarasi";

it.each([
  ["0232 555 00 11", "0232 555 00 11", "tel:02325550011"],
  ["Dr. Ayşe 0232 555 00 11, dahili 4", "0232 555 00 11", "tel:02325550011"],
  ["+90 (232) 555-00-11", "+90 (232) 555-00-11", "tel:+902325550011"],
  ["(0232) 555 00 11 / Pati Klinik", "(0232) 555 00 11", "tel:02325550011"],
  ["4440444", "4440444", "tel:4440444"],
])("%s → %s", (metin, yazi, adres) => {
  expect(aranacakNumara(metin)).toEqual({ yazi, adres });
});

it.each([[undefined], [null], [""], ["Ayşe Hanım"], ["dahili 12"], ["1 2 3 4 5"], ["12-34-56"]])("numara değil: %s", (metin) => {
  expect(aranacakNumara(metin)).toBeNull();
});
