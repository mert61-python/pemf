// Author: mertaygn, cglrgrkn
/** BG78 / BG87: tek bobin kartının Başlat'ı da olmaz değeri sessizce başka değere çevirmez; DURDUR hiçbir değere bağlanmaz. */
const mockPost = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiPost: (...a: unknown[]) => mockPost(...a) }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { CoilParameterPanel } from "@/components/domain/CoilParameterPanel";
import { anyCoil } from "./coilLabel";

const temel = {
  coilId: 3, connected: true, running: false, objectTemp: 0, frequencyHz: 0, dutyCycle: 0, magneticMt: 0, currentA: 0,
  stm32Driven: true, stmConnected: true, defaultFreq: 100, defaultDuty: 25, defaultPhase: 0, defaultDuration: 20,
};
const SURE_OLMAZ = "Süre en az 1 dakika olmalı ve tam sayı yazılmalı.";
const govdeler = () => mockPost.mock.calls.map((c) => c[1] as Record<string, unknown>);
type U = ReturnType<typeof render>;
const yaz = (u: U, etiket: string, v: string) => act(async () => { fireEvent.changeText(u.getByLabelText(anyCoil(etiket)), v); });
const bas = (u: U, etiket: string) => { laterPress(); return act(async () => { fireEvent.press(u.getByLabelText(anyCoil(etiket))); }); };

beforeEach(() => mockPost.mockReset().mockResolvedValue({ status: "success" }));

it.each(["0,5", "-1", "", "abc"])("süre %p → komut GİTMEZ (süresize / 20 dakikaya dönmez); neden kutunun altında ve düğmenin üstünde", async (deger) => {
  const u = render(<CoilParameterPanel {...temel} />);
  expect(u.queryByText(SURE_OLMAZ)).toBeNull();
  await yaz(u, "Süre (dk)", deger);
  expect(u.getByText(SURE_OLMAZ)).toBeTruthy();
  await bas(u, "Bobini başlat");
  expect(govdeler()).toEqual([]);
  expect(u.getByText(`${SURE_OLMAZ} Bobin başlamadı.`)).toBeTruthy();
});

it("KARŞIT: '0' süresiz sürüştür — eskisi gibi gider ve açıkça uyarır; kutunun altında hata yok", async () => {
  const u = render(<CoilParameterPanel {...temel} />);
  await yaz(u, "Süre (dk)", "0");
  expect(u.queryByText(SURE_OLMAZ)).toBeNull();
  await bas(u, "Bobini başlat");
  expect(govdeler()).toEqual([{ freq: 100, duty: 25, phase: 0, duration: 0, start: true }]);
  expect(u.getByText(/^Süre girilmedi/)).toBeTruthy();
});

// 2.4.5 #5: kutu değeri dilin ayırıcısıyla yazar; uyarı da kutuda GÖRÜNENİ söyler.
it.each([["Frekans (Hz)", "1.2.3", "1,2.3"], ["Duty (%)", "x", "x"], ["Faz (°)", "9o", "9o"]])("%s kutusunda sayı olmayan %p → komut gitmez, alan adıyla söylenir", async (alan, deger, gorunen) => {
  const u = render(<CoilParameterPanel {...temel} />);
  await yaz(u, alan, deger);
  await bas(u, "Bobini başlat");
  expect(govdeler()).toEqual([]);
  expect(u.getByLabelText(anyCoil(alan)).props.value).toBe(gorunen);
  expect(u.getByText(`"${gorunen}" sayı olarak okunamadı. Lütfen ${alan} alanını kontrol edin. Bobin başlamadı.`)).toBeTruthy();
});

it("virgüllü frekans tam okunur; boş alan üst satırın değeriyle gider", async () => {
  const u = render(<CoilParameterPanel {...temel} />);
  await yaz(u, "Frekans (Hz)", "7,83");
  await yaz(u, "Duty (%)", "");
  await bas(u, "Bobini başlat");
  expect(govdeler()[0]).toMatchObject({ freq: 7.83, duty: 25, duration: 1200 });
});

it("kartın süremeyeceği frekans olduğu gibi gider ve söylenir", async () => {
  const u = render(<CoilParameterPanel {...temel} />);
  await yaz(u, "Frekans (Hz)", "99999");
  await bas(u, "Bobini başlat");
  expect(govdeler()[0]).toMatchObject({ freq: 99999 });
  expect(u.getByText("Frekans 1–25000 Hz aralığına çekildi.")).toBeTruthy();
});

it.each(["0", "-1"])("BG87: duran bobinde duty %p → başlamaz, nedeni yazar; 0 Hz (park) komutu yine gider", async (duty) => {
  const u = render(<CoilParameterPanel {...temel} />);
  await yaz(u, "Duty (%)", duty);
  await bas(u, "Bobini başlat");
  expect(govdeler()).toEqual([]);
  expect(u.getByText("Duty %0 yazılı: bobin çalışmaz. Duty değerini yazın. Bobin başlamadı.")).toBeTruthy();
  await yaz(u, "Frekans (Hz)", "0");
  await bas(u, "Bobini başlat");
  expect(govdeler()).toHaveLength(1);
  expect(u.queryByText(/Duty %0 yazılı/)).toBeNull();
});

it("çalışan bobinde Uygula: olmaz sürede 'Değişiklik uygulanmadı'; duty 0 gider ve söylenir", async () => {
  const u = render(<CoilParameterPanel {...temel} running />);
  await yaz(u, "Süre (dk)", "0,5");
  await bas(u, "Bobinin parametrelerini güncelle");
  expect(govdeler()).toEqual([]);
  expect(u.getByText(`${SURE_OLMAZ} Değişiklik uygulanmadı.`)).toBeTruthy();
  await yaz(u, "Süre (dk)", "5");
  await yaz(u, "Duty (%)", "0");
  await bas(u, "Bobinin parametrelerini güncelle");
  expect(govdeler()[0]).toMatchObject({ duty: 0, start: true });
  expect(u.getByText("Duty %0 yazılı: bobin çalışmaz. Duty değerini yazın.")).toBeTruthy();
});

it("Ö.4-Y8 KRITIK: kutularda ne yazarsa yazsın DURDUR komutu GİDER", async () => {
  const u = render(<CoilParameterPanel {...temel} running />);
  for (const alan of ["Frekans (Hz)", "Duty (%)", "Faz (°)", "Süre (dk)"]) await yaz(u, alan, "abc");
  await bas(u, "Bobini durdur");
  expect(govdeler()).toEqual([{ freq: 100, duty: 25, phase: 0, duration: 1200, start: false }]);
});

it("seans yüzünden kilitli kartta olmaz süre satırı çizilmez", async () => {
  const u = render(<CoilParameterPanel {...temel} baslangicAl={() => ({ freq: "1", duty: "1", phase: "0", duration: "0,5" })} disabled />);
  expect(u.queryByText(SURE_OLMAZ)).toBeNull();
});
