// Author: mertaygn, cglrgrkn
/**
 * INC-B-23 web kolu (erken inceleme B:G5b-3b GUV-1 · PUI-1, Y660 — YÜKSEK). ÖLÇÜLEN: telefon / ray kabuğunda Kontrol'ün yapışkan
 * "ACİL DURDUR (tüm bobinler)" düğmesi görünür alanda sayıldığı için kabuk kayan ACİL DURDUR'u GİZLİYOR (`gizle=kendiDurdurmasiVar`); açık
 * Kabin servisi / Kurulum sihirbazı (RN-web Modal, body z 9999) o yapışkan düğmeyi perdenin ALTINDA bırakıyordu → pencere açıkken
 * basılabilir ACİL DURDUR yoktu.
 * SÖZLEŞME (web): pencere açıkken sürüş başlarsa pencere AÇIK kalır (sihirbaz ilerlemesi kaybolmaz) ve kabuğun çubuğu gelir
 * (`GlobalEmergencyStop` web'de body portalı, her Modal'ın üstünde — D1.E05; GK6 YENİ-A10) → basınca STOP gider. Sürüş sürerken
 * Servis'teki "Kurulum sihirbazını aç" PASİF (yeni pencere açılmaz).
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
import { act, fireEvent, render, within } from "@testing-library/react-native";
import React from "react";

jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: jest.fn(async () => null),
  platformAlert: jest.fn(),
  KAMERA_TIMEOUT_MS: 120000,
  AI_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
let mockSnap: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: mockSnap }) }));
jest.mock("@/services/modules", () => ({ useModulSuruyor: () => false }));
const mockStop = jest.fn(async () => ({ confirmed: true }));
jest.mock("@/services/emergencyStop", () => ({ performEmergencyStop: () => mockStop() }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/components/domain/RunCondition", () => ({
  ...jest.requireActual("@/components/domain/RunCondition"),
  kabinKamerasiKullanilir: () => false,
}));

import { View } from "react-native";
import { CabinCalibrationCard } from "@/components/domain/CabinCalibrationCard";
import { ShellStop } from "../../ui/__tests__/shellStopRig";

const ISARET = { gecerli: true, neden: null, eylem: null, gorunen: 9, toplam: 9, rmsPx: 5.1, zaman: "2026-12-23T18:00:00", sonOynama: null, kalite: null };
const HAZIR = { var: true, gecerli: true, kaynak: "isaret", tarih: "2026-12-23T18:00:00+0300", isaret: ISARET, olculenLensTabanCm: 38.8, tabanYukseltmesiCm: 0 };
const YOK = { var: false, gecerli: false, kaynak: null, hataMetni: "Kalibrasyon yok", isaret: null };
const BOSTA = { stm: "online", coils: [{ id: 1, running: false }], activeTreatment: { isActive: false } };
const MANUEL = { stm: "online", coils: [{ id: 1, running: true }], activeTreatment: { isActive: false } };

beforeEach(() => {
  mockSnap = BOSTA;
  mockStop.mockClear();
  mockGet.mockReset().mockResolvedValue(HAZIR);
});

async function kart() {
  const e = render(<View><CabinCalibrationCard model="petri" /><ShellStop /></View>);
  await act(async () => {});
  return e;
}
const yeniden = async (e: ReturnType<typeof render>) => {
  e.rerender(<View><CabinCalibrationCard model="petri" /><ShellStop /></View>);
  await act(async () => {});
};

it("KRİTİK INC-B-23 (sıra, web): Servis AÇIKKEN Manuel sürüş başlarsa pencere açık kalır ve basılabilir ACİL DURDUR VAR → STOP gider", async () => {
  const e = await kart();
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  expect(e.queryByTestId("acil-durdur-cubugu")).toBeNull();
  mockSnap = MANUEL;
  await yeniden(e);
  expect(e.queryByTestId("kabin-servisi")).not.toBeNull();
  // kritik varlık assert ile (mutant motoru getByTestId fırlatmasını ölçmez)
  expect(e.queryByTestId("acil-durdur-cubugu")).not.toBeNull();
  await act(async () => {
    fireEvent.press(e.getByTestId("acil-durdur-cubugu"));
  });
  expect(mockStop).toHaveBeenCalledTimes(1);
  // sürüş sürerken Servis'ten sihirbaz açılmaz (yeni pencere yok)
  const ac = within(e.getByTestId("kabin-servisi")).getByTestId("kabin-kurulum-yeniden");
  expect(ac.props.accessibilityState?.disabled).toBe(true);
  fireEvent.press(ac);
  expect(e.queryByTestId("kabin-kurulum")).toBeNull();
  expect(e.getByTestId("kabin-servisi")).toBeTruthy();
});

it("KRİTİK INC-B-23 (sıra, web): kurulum sihirbazı AÇIKKEN sürüş başlarsa sihirbaz kalır ve ACİL DURDUR basılabilir", async () => {
  mockGet.mockResolvedValue(YOK);
  const e = await kart();
  fireEvent.press(e.getByTestId("kabin-kurulum-ac"));
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  mockSnap = MANUEL;
  await yeniden(e);
  expect(e.queryByTestId("kabin-kurulum-adim-isaret")).not.toBeNull(); // ilerleme kaybolmadı
  // kritik varlık assert ile (mutant motoru getByTestId fırlatmasını ölçmez)
  expect(e.queryByTestId("acil-durdur-cubugu")).not.toBeNull();
  await act(async () => {
    fireEvent.press(e.getByTestId("acil-durdur-cubugu"));
  });
  expect(mockStop).toHaveBeenCalledTimes(1);
});

it("KRİTİK INC-B-23 (web): sürüş sürerken 'Servis' PASİF — pencere açılamaz", async () => {
  mockSnap = MANUEL;
  const e = await kart();
  expect(e.getByTestId("kabin-kalibrasyonu-gelismis-ac").props.accessibilityState?.disabled).toBe(true);
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  expect(e.queryByTestId("kabin-servisi")).toBeNull();
});
