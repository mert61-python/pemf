// Author: mertaygn, cglrgrkn
/** 2.4.5 #3 — alttaki ileti ekranın kendi durdurma düğmelerinin üstüne çıkar: her düğme için boşluk bırakılır, üst sınır aşılmaz. */
import { dropBelowRows, liftOverStops, ownStopTargets, registerOwnStop } from "@/components/ui/ownStops";

const TOAST = { top: 600, height: 60 };
it.each([
  ["düğme yok", [], 0],
  ["düğme iletinin altında, uzakta", [{ top: 700, height: 62 }], 0],
  ["düğme iletinin üstünde, uzakta", [{ top: 400, height: 62 }], 0],
  ["düğme iletinin arkasında", [{ top: 610, height: 62 }], 62],
  ["düğmenin yalnız üst kenarı değiyor", [{ top: 655, height: 62 }], 17],
  ["araya boşluk da sığmalı", [{ top: 665, height: 62 }], 7],
  ["kaçarken ikinci düğmenin üstüne inmez", [{ top: 520, height: 62 }, { top: 610, height: 62 }], 152],
  ["henüz yerleşmemiş düğme sayılmaz", [{ top: 610, height: 0 }], 0],
])("%s", (_name, stops, expected) => {
  expect(liftOverStops(TOAST, stops, 12, 40)).toBe(expected);
});

it.each([
  ["satır yok", [], 0],
  ["satırın altına iner, onun altındaki ikinci satırı da geçer (hangi sırayla ölçülürse)", [{ top: 72, height: 40 }, { top: 0, height: 60 }], 110],
  ["henüz yerleşmemiş satır sayılmaz", [{ top: 0, height: 0 }], 0],
  ["iletinin altında, uzaktaki satır kaydırmaz", [{ top: 200, height: 40 }], 0],
  ["iletiden önce biten satır kaydırmaz", [{ top: -60, height: 40 }], 0],
  ["ekranın yarısını geçecekse yerinde kalır", [{ top: 0, height: 380 }], 0],
])("üstte duran ileti: %s", (_name, rows, expected) => {
  expect(dropBelowRows({ top: 10, height: 60 }, rows, 8, 800)).toBe(expected);
});

it("ileti ekranın dışına itilmez: yer yoksa yerinde kalır (dokunuşu zaten geçirir)", () => {
  expect(liftOverStops({ top: 120, height: 60 }, [{ top: 100, height: 62 }], 12, 40)).toBe(0);
});

it("kayıtlı düğmeler verilir; sökülen ya da ölçülemeyen verilmez", () => {
  const node = { measureInWindow: jest.fn() };
  const removals = [registerOwnStop({ current: node }), registerOwnStop({ current: null }), registerOwnStop({ current: {} })];
  expect(ownStopTargets()).toEqual([node]);
  removals.forEach((remove) => remove());
  expect(ownStopTargets()).toEqual([]);
});
