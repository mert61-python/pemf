/**
 * INC-D-2 (K-d2, Y585 · Y306) + INC-D-12 (D-G5M-2 / DG5M-3) — yoğunluk gösteriminin TEK KAYNAĞI (`utils/yogunlukGosterimi`) dile göre ondalık
 * yazar: reçete (kayıt) ve ölçülen alan "1,5 mT" (TR) / "1.5 mT" (EN). Eskiden `kayitYogunlugu` / `olculenAlanOrt` ve `canliYogunluk`un
 * reçete dalı NOKTALIYDI; ekranlar `utils/mtMetni.ts` sarmalayıcısıyla düzeltiyordu — o sarmalayıcı reçeteyi 3 haneye YUVARLIYORDU
 * (1,23456 → "1,235 mT"; 0 < mt < 0,0005 → "0 mT": reçeteli kayıt "0 mT" görünüyordu, D1.89'un önlediği okuma). Artık reçete YUVARLANMAZ.
 */
import { act } from "@testing-library/react-native";
import { dilSec } from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { canliYogunluk, kayitYogunlugu, olculenAlanOrt } from "@/utils/yogunlukGosterimi";
import { kayitMtMetni, olculenMtMetni } from "@/utils/mtMetni";

const depo = { setItem: async () => undefined };
afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});

it("KRITIK INC-D-2: TR reçete / ölçülen / canlı reçete dalı ondalık VİRGÜL", () => {
  expect(kayitYogunlugu(1.5)).toBe("1,5 mT");
  expect(olculenAlanOrt(0.8)).toBe("0,80 mT");
  expect(canliYogunluk({ intensityMt: 1.5 }).deger).toBe("1,5 mT");
  expect(canliYogunluk({ measuredIntensityMt: 1.324 }).deger).toBe("1,32 mT");
});

it("KRITIK INC-D-12: reçete YUVARLANMAZ — 1,23456 → '1,23456 mT'; çok küçük reçete '0 mT' DEĞİL", () => {
  expect(kayitYogunlugu(1.23456)).toBe("1,23456 mT");
  expect(kayitYogunlugu(0.0003)).toBe("0,0003 mT");
  expect(kayitYogunlugu(0.0003)).not.toBe("0 mT");
  expect(canliYogunluk({ intensityMt: 1.23456 }).deger).toBe("1,23456 mT");
  // ekranların eski sarmalayıcısı (kaldırılana dek) tek kaynağın AYNISI
  expect(kayitMtMetni(1.23456)).toBe(kayitYogunlugu(1.23456));
  expect(olculenMtMetni(0.8)).toBe(olculenAlanOrt(0.8));
});

it("KARŞIT: reçetesiz / 0 / ölçülmemiş → '—' (D1.89, sayı uydurulmaz); binlik ayırıcı YOK", () => {
  expect(kayitYogunlugu(0)).toBe("—");
  expect(kayitYogunlugu(null)).toBe("—");
  expect(olculenAlanOrt(undefined)).toBe("—");
  expect(kayitYogunlugu(1234.5)).toBe("1234,5 mT");
});

it("EN: nokta", async () => {
  __bayrakTestiAyarla(true);
  await act(async () => {
    await dilSec("en", depo);
  });
  expect(kayitYogunlugu(1.5)).toBe("1.5 mT");
  expect(olculenAlanOrt(0.8)).toBe("0.80 mT");
  expect(canliYogunluk({ intensityMt: 1.23456 }).deger).toBe("1.23456 mT");
});
