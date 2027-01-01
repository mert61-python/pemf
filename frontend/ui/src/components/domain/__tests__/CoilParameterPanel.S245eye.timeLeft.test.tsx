// Author: mertaygn, cglrgrkn
/** 2.4.5 göz R1-11: seans dışında tek bobin sürülürken ne kadar kaldığı yazmıyordu. Sunucu kalan saniyeyi bildirir, arada ekranda sayılır. */
jest.mock("@/services/apiClient", () => ({ apiPost: jest.fn(async () => ({ status: "success" })) }));
jest.mock("@/services/therapyLimits", () => ({ clampTherapyParams: (p: unknown) => p }));

import { act, render } from "@testing-library/react-native";
import { CoilParameterPanel } from "@/components/domain/CoilParameterPanel";

const temel = {
  coilId: 1, connected: true, running: true, objectTemp: 0, frequencyHz: 50, dutyCycle: 20, magneticMt: 0, currentA: 0, stm32Driven: true, stmConnected: true,
  measuredFields: [] as string[],
};
const panel = (ek: object) => <CoilParameterPanel {...temel} {...ek} />;
const gec = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it("KRİTİK: kalan süre yazar, yayın gelmese de her saniye azalır, sıfırın altına inmez; yeni yayın düzeltir", async () => {
  const u = render(panel({ remainingSec: 1182 }));
  expect(u.getByText("19:42")).toBeTruthy();
  expect(u.getByText("kalan")).toBeTruthy();
  await gec(3000);
  expect(u.getByText("19:39")).toBeTruthy();
  u.rerender(panel({ remainingSec: 2 })); // süre değiştirildi
  expect(u.getByText("00:02")).toBeTruthy();
  await gec(5000);
  expect(u.getByText("00:00")).toBeTruthy();
});

it.each([["eski sunucu (alan yok)", {}], ["süresiz", { remainingSec: null }], ["duran bobin", { running: false, remainingSec: 60 }], ["bağlantı yok", { connected: false, remainingSec: 60 }]])(
  "KARŞIT: %s → satır bugünkü gibi", (_ad, ek) => {
    expect(render(panel(ek)).queryByText("kalan")).toBeNull();
  },
);
