// Author: mertaygn, cglrgrkn
/**
 * Biten seansın özeti (tasarım s. 92): onaylanan hedef ve doz, son ölçülen güven ile konum, süre ve istenince bobinler. Süren seansın görüntü
 * durumu ve hazırlıktan önceki küçük model düğmesi de burada: üçü aynı akışın art arda gelen hâlleridir.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockStatus: Record<string, unknown> = {};
let mockVision: Record<string, unknown> | undefined;
let mockClock: { elapsedSec: number; remainingSec: number } | null = null;
let mockCabinCamera = true;
const mockPost = jest.fn(async (path: string): Promise<unknown> =>
  path === "/ai/pro/propose"
    ? {
        proposalId: "p-1", meta: {}, expiresAt: 0,
        specs: { organ_id: 11, duration_minutes: 20, coil_ids: [1, 2, 3, 4, 5, 6, 7], D: [0.2, 0, 0, 0, 0, 0, 0], P: [0, 0, 0, 0, 0, 0, 0], e_field: 0, model: "petri", target_label: "Kuyu C6",
          odak: { kip: "KUYUCUK", doz_mT: 0.6, beklenen_mT: 0.6, tavan_mT: 1.2, pay_yuzde: 5, kuyular: [] } },
      }
    : { status: "success" });
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (path: string) => (path === "/ai/hazirlik" ? { moduller: ["em_fantom", "em_petri", "petri_yolo"].map((modul) => ({ modul, hazir: true })) } : mockStatus)),
  apiPost: (path: string) => mockPost(path),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:9/api" }, getClientInstanceId: jest.fn(async () => "web-id") }));
let mockSnapshot: Record<string, unknown> | null = null;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: mockSnapshot, wsConnected: true, aiVisionData: mockVision, aiVisionFresh: !!mockVision }) }));
jest.mock("@/hooks/useSessionClock", () => ({ useSessionClock: () => mockClock }));
jest.mock("@/components/domain/RunCondition", () => ({ ...jest.requireActual("@/components/domain/RunCondition"), kabinKamerasiKullanilir: () => mockCabinCamera }));
jest.mock("@/components/domain/CabinCameraCard", () => {
  const { Text } = require("react-native");
  return { CabinCameraCard: () => <Text testID="kamera">kamera</Text> };
});
jest.mock("@/components/domain/CabinCalibrationCard", () => {
  const { Text } = require("react-native");
  return { CabinCalibrationCard: () => <Text testID="kalibrasyon">kalibrasyon</Text> };
});
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const R = require("react");
  return { CameraView: R.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import React from "react";

import { textOf } from "@/components/ui/__tests__/textOf";

import { AiProPanel } from "../AiProPanel";

const IDLE = { active: false, localized: false, model: "petri" };
const COILS = [{ id: 1, freq: 100, duty: 20, phase: 0 }, { id: 2, freq: 100, duty: 0, phase: 0 }];
const SEEN = { imageBase64: "QUJD", detected: true, reliability: 0.93, target: { x: 1.24, y: -2, z: 61.5 }, perCoil: COILS };
let pencere: jest.SpyInstance;
beforeEach(() => {
  jest.useFakeTimers();
  pencere = jest.spyOn(require("react-native"), "useWindowDimensions").mockReturnValue({ width: 1440, height: 900, scale: 1, fontScale: 1 });
  [mockStatus, mockVision, mockClock, mockCabinCamera, mockSnapshot] = [{ ...IDLE }, undefined, null, true, null];
});
afterEach(() => {
  pencere.mockRestore();
  jest.useRealTimers();
});
const panel = (bobinSuresiSn?: number | null) => <AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" bobinSuresiSn={bobinSuresiSn} />;
const seconds = async (n: number) => { for (let i = 0; i < n; i++) await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); }); };
const press = (id: string) => act(async () => { fireEvent.press(screen.getByTestId(id)); });
const open = async () => { render(panel()); await act(async () => {}); };
const choosePetri = () => act(async () => { fireEvent.press(screen.getByLabelText(/Petri Kuyu/)); });
const finish = async () => {
  [mockStatus, mockVision, mockClock] = [{ ...IDLE }, undefined, null];
  await seconds(4);
};
const summary = () => textOf(screen.getByTestId("ai-pro-son-seans"));

it("KRİTİK: onaylanan seans bitince özet onaylanan hedefi ve dozu, son güveni, konumu ve süreyi yazar; bobinler istenince açılır", async () => {
  await open();
  await choosePetri();
  await act(async () => { fireEvent.press(screen.getByLabelText("AI Pro otonom deneyi başlat")); });
  mockStatus = { ...IDLE, localized: true, hazirlikActive: true };
  await seconds(4);
  await press("ai-onay-onayla");
  [mockStatus, mockVision, mockClock] = [{ ...IDLE, active: true, localized: true, targetLabel: "Kuyu A1" }, SEEN, { elapsedSec: 65, remainingSec: 1135 }];
  await seconds(4);
  expect(screen.queryByTestId("ai-pro-son-seans")).toBeNull();
  await finish();
  for (const metin of ["Örnek Örnek-1", "Kuyu C6", "%93", "0,60", "1,2", "-2", "61,5", "01:05"]) expect(summary()).toContain(metin);
  expect(summary()).not.toContain("Kuyu A1");
  expect(screen.queryByTestId("ai-pro-bobin-satirlari")).toBeNull();
  await press("ai-pro-bobin-ayrintisi-ac");
  expect(textOf(screen.getByTestId("ai-pro-bobin-satirlari"))).toContain("Bobin 1 %20");
  await seconds(1); // düğme aynı basışın 400 ms içindeki tekrarını yutar
  await press("ai-pro-bobin-ayrintisi-ac");
  expect(screen.queryByTestId("ai-pro-bobin-satirlari")).toBeNull();
  await seconds(1);
  await press("aipro-ayarlara-don");
  expect(screen.queryByTestId("ai-pro-son-seans")).toBeNull();
});

it.each([["ekranın saati 16 sn", { elapsedSec: 16, remainingSec: 1184 }, "00:16"], ["ekranın saati yok", null, null]] as const)(
  "KRİTİK GEÇ GELEN VERİ (B2) %s: sunucunun bobin süresi sonradan gelince kart onu yazar; yeni seansta silinirse saatine döner", async (_ad, saat, once) => {
    await open();
    await choosePetri();
    [mockStatus, mockVision, mockClock] = [{ ...IDLE, active: true, localized: true, targetLabel: "Kuyu C6" }, SEEN, saat];
    await seconds(4);
    await finish();
    const sure = () => /(\d\d:\d\d) · bobinlerin çalıştığı süre/.exec(summary())?.[1] ?? null;
    expect(sure()).toBe(once);
    await act(async () => { screen.rerender(panel(14.3)); });
    expect(sure()).toBe("00:14");
    await act(async () => { screen.rerender(panel(null)); });
    expect(sure()).toBe(once);
  });

it("KRİTİK GEÇ GELEN VERİ (2.4.5 #17): özet seansın hastasını ve türünü yazar; ad sonradan gelir, seans bitince silinse de kalır, burada seçili olana dönmez", async () => {
  await open();
  await choosePetri();
  mockStatus = { ...IDLE, active: true, targetLabel: "Kuyu C6" };
  await seconds(4);
  mockSnapshot = { activeTreatment: { isActive: true }, patient: { name: "Pamuk", species: "cat" } };
  await seconds(4);
  mockSnapshot = { activeTreatment: { isActive: false }, patient: { name: "Başka", species: "dog" } };
  await act(async () => { screen.rerender(panel()); }); // canlı kayıt, seansın bittiği öğrenilmeden önce boşalır
  await finish();
  expect(summary()).toContain("Örnek Pamuk · Kedi");
  expect(summary()).not.toMatch(/Başka|Örnek-1/);
});

it("KRİTİK (2.4.5): özet seansın kendi hastasını yazar; bu ekranda seçili hastanın türü ona yakıştırılmaz", async () => {
  await open();
  await choosePetri();
  mockStatus = { ...IDLE, active: true, targetLabel: "Kuyu C6" };
  mockSnapshot = { activeTreatment: { isActive: true, hastaAdi: "Pamuk" }, patient: { name: "Başka", species: "dog" } };
  await seconds(4);
  mockSnapshot = { activeTreatment: { isActive: false, hastaAdi: null }, patient: { name: "Başka", species: "dog" } };
  await finish();
  expect(summary()).toContain("Örnek Pamuk");
  expect(summary()).not.toMatch(/Başka|Köpek/);
});

it("kedi seansının özetinde satırın adı «Hasta»dır (2.4.5 #17)", async () => {
  render(<AiProPanel patientName="Pamuk" secilebilirModeller={["kedi"]} kullaniciKipi="veterinarian" />);
  await act(async () => {});
  mockStatus = { active: true, localized: true, model: "kedi", targetLabel: "Böbrek" };
  mockSnapshot = { activeTreatment: { isActive: true }, patient: { name: "Pamuk", species: "cat" } };
  await seconds(4);
  mockStatus = { active: false, localized: false, model: "kedi" };
  await seconds(4);
  expect(summary()).toContain("Hasta Pamuk · Kedi");
});

it("adı boş kayıtlı hastayla (2.4.5 #17): özet hasta satırı çizmez, seansın öteki bilgileri kalır", async () => {
  const nav = require("@/context/AppNavContext");
  const real = nav.useAppNav;
  const spy = jest.spyOn(nav, "useAppNav").mockImplementation(() => ({ ...real(), selectedPatient: { id: "7", name: "", species: "cat" } }));
  try {
    await open();
    await choosePetri();
    await act(async () => { fireEvent.press(screen.getByLabelText("AI Pro otonom deneyi başlat")); });
    mockStatus = { ...IDLE, localized: true, hazirlikActive: true };
    await seconds(4);
    await press("ai-onay-onayla");
    mockStatus = { ...IDLE, active: true, localized: true, targetLabel: "Kuyu A1" };
    await seconds(4);
    await finish();
    expect(summary()).toContain("Kuyu C6");
    expect(summary()).not.toMatch(/Örnek|Hasta|Kedi/);
  } finally {
    spy.mockRestore();
  }
});

it("başka cihazın başlattığı seans hiç ölçü vermeden biterse boş satır çizilmez; bozuk süre kutusu orada da söylenir", async () => {
  await open();
  await choosePetri();
  await act(async () => { fireEvent.changeText(screen.getByTestId("aipro-duration"), "0"); });
  mockStatus = { ...IDLE, active: true };
  await seconds(4);
  await finish();
  const kart = screen.getByTestId("ai-pro-son-seans");
  expect(summary()).not.toMatch(/Güven|Doz|Konum|Örnek|Süre\b(?! en az)/);
  expect(within(kart).queryByTestId("ai-pro-bobin-ayrintisi-ac")).toBeNull();
  expect(within(kart).queryAllByText("Süre en az 1 dakika olmalı ve tam sayı yazılmalı.")).toHaveLength(1);
});

it("süren seans: kamera kopunca görüntü durumu susar (uyarı kutusu konuşur); ızgara doğrulanmadıysa 'görünüyor' denmez; koşulsuz rozeti durur", async () => {
  await open();
  await choosePetri();
  [mockStatus, mockVision] = [{ ...IDLE, active: true, localized: true, targetLabel: "Kuyu B5", izgaraDogrulanmadi: true, kosulsuz: true }, SEEN];
  await seconds(4);
  expect(textOf(screen.getByTestId("aipro-goruntu-durumu"))).toBe("Kuyu B5 konumu doğrulanmadı");
  expect(screen.queryAllByTestId("ai-pro-kosulsuz-rozeti")).toHaveLength(1);
  mockStatus = { ...mockStatus, kameraKoptu: true };
  await seconds(4);
  expect(screen.queryByTestId("aipro-goruntu-durumu")).toBeNull();
  expect(screen.queryAllByTestId("aipro-kamera-koptu")).toHaveLength(1);
});

it("geniş ekran: seçilen model küçük düğmeye iner, düğmeye basınca bütün modeller geri gelir", async () => {
  await open();
  await choosePetri();
  expect(screen.queryByLabelText(/Fantom Tümör/)).toBeNull();
  await press("aipro-model-secili");
  expect(screen.queryAllByLabelText(/Fantom Tümör/)).toHaveLength(1);
});

it("kabin kamerası kullanılmıyorsa ortak kabin çerçevesinde yalnız kalibrasyon satırı durur", async () => {
  mockCabinCamera = false;
  await open();
  const kabin = within(screen.getByTestId("ai-pro-kabin"));
  expect([kabin.queryAllByTestId("kamera").length, kabin.queryAllByTestId("kalibrasyon").length]).toEqual([0, 1]);
});
