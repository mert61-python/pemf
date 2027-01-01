// Author: mertaygn, cglrgrkn
/**
 * YT-26 — telefon yan çevrilince (ekran genişleyince / daralınca) kabin ölçüsü kartı başka yere taşınıyor, baştan kurulunca kaydedilmemiş
 * sayılar siliniyordu. SÖZLEŞME: yazılan, silinen ve açılan bölüm yer değişince aynen durur; kaydedince sunucudaki değer görünür.
 * GERÇEK: AiProPanel, CabinCalibrationCard. Sahte: ağ sınırı, pencere eni, kamera satırı.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
const mockDurum = {
  var: true, gecerli: true, kaynak: "isaret", tarih: "2026-12-15T15:00:00+0300",
  isaret: { gecerli: true, neden: null, eylem: null, gorunen: 9, toplam: 9, rmsPx: 5.4, zaman: "2026-12-15T16:28:11", sonOynama: null },
  olculenLensTabanCm: 38.8, olculenLensCm: { sol: 26, on: 11.5, taban: 38.8 }, tabanYukseltmesiCm: 0,
  fantom: { kalinlikCm: 3, tumorDerinligiCm: 1.5, boyCm: [9.9, 8.6] },
};
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) =>
    yol === "/ai/hazirlik" ? { moduller: [{ modul: "em_fantom", hazir: true }, { modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] }
      : yol === "/ai/pro/kalibrasyon" ? mockDurum : { active: false, localized: false }),
  apiPost: jest.fn(async () => ({ durum: mockDurum })),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
  KAMERA_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
  getClientInstanceId: jest.fn(async () => "web-id"),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: undefined, aiVisionFresh: false }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("@/components/domain/CabinCameraCard", () => ({ CabinCameraCard: () => null }));

import React from "react";
import { Dimensions } from "react-native";
import { act, fireEvent, render, type RenderResult } from "@testing-library/react-native";
import { AiProPanel } from "@/components/domain/AiProPanel";

const NARROW = 390;
const WIDE = 1600;
let u: RenderResult;
const before = Dimensions.get("window");
const width = (w: number) => { const d = { ...before, width: w, height: 900 }; Dimensions.set({ window: d, screen: d }); };
const settle = () => act(async () => { jest.advanceTimersByTime(3000); await Promise.resolve(); });
const box = (name: string) => u.getByTestId(`kabin-kalibrasyonu-${name}`);
const type = (name: string, text: string) => act(async () => { fireEvent.changeText(box(name), text); });
const turn = async (w: number) => { await act(async () => width(w)); await settle(); };

beforeEach(async () => {
  jest.useFakeTimers();
  width(NARROW);
  u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom"]} kullaniciKipi="researcher" />);
  await settle();
  await act(async () => { fireEvent.press(box("numune-ac")); });
});
afterEach(() => { u.unmount(); jest.useRealTimers(); Dimensions.set({ window: before, screen: before }); });

it("KRİTİK: yazılan ve silinen değer, açılan bölüm ekran genişleyince ve daralınca durur; yoklama onları geri getirmez", async () => {
  expect(box("fantom-kalinlik").props.value).toBe("3");
  await type("fantom-kalinlik", "2,4");
  await type("fantom-derinlik", "");
  await type("taban-uzaklik", "41");
  const card = box("numune");
  for (const w of [WIDE, NARROW]) {
    await turn(w);
    expect(box("numune")).not.toBe(card); // ön doğrulama: kart gerçekten baştan kuruldu
    expect(["fantom-kalinlik", "fantom-derinlik", "taban-uzaklik"].map((n) => box(n).props.value)).toEqual(["2,4", "", "41"]);
  }
});

it("yer değiştikten sonra kaydedilince kutu sunucudaki değeri gösterir", async () => {
  await type("fantom-kalinlik", "2,4");
  await turn(WIDE);
  await act(async () => { fireEvent.press(box("fantom-kaydet")); });
  await settle();
  expect(box("fantom-kalinlik").props.value).toBe("3"); // sahte sunucunun kayıtlı değeri
});
