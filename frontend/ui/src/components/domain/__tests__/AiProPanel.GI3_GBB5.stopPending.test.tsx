// Author: mertaygn, cglrgrkn
/**
 * GI3 GB-B5 (DÜŞÜK · Y47 kapsamı) — AI Pro "Durdur" düğmesi kendi `/ai/pro/stop` isteği askıdayken (≤ 8 sn) de BASILABİLİR.
 * ==================================================================================================================================
 * ÖLÇÜLEN KUSUR (uç 3e4ae26d): ana düğme `disabled={busy || baslatKapali}` — `stop()` `setBusy(true)` yapıp yanıtı beklerken (ağ / backend
 * yavaş) ikinci Durdur basışı YUTULUYORDU (ikinci `/ai/pro/stop` 0). Y47 (sahip, D1.82) bu sınıfı seans / bobin / Kontrol Durdur'unda
 * kaldırmıştı; AI Pro Durdur'u kapsam dışında kalmıştı. Düzeltme: kilit YALNIZ başlatma yönünde (`!running && (busy || baslatKapali)`);
 * çalışırken `busy` yalnız görünüm. Başlatmanın çift dokunma kilidi AYNEN (karşıt kol).
 * SAHTE (en alt kat): apiClient (askıda tutulabilen `/ai/pro/stop`), config, bağlamlar, expo-camera. GERÇEK: AiProPanel.
 */
let mockDurum: Record<string, unknown> = { active: false };
const mockStopCozuculer: ((v: unknown) => void)[] = [];
let mockStopAskida = true;
const mockIzin: { durum: { granted: boolean }; iste: jest.Mock } = { durum: { granted: true }, iste: jest.fn() };

jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => mockDurum),
  apiPost: jest.fn((yol: string) => {
    if (yol === "/ai/pro/stop" && mockStopAskida) return new Promise((coz) => mockStopCozuculer.push(coz));
    return Promise.resolve({ status: "success" });
  }),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api" },
  getClientInstanceId: jest.fn(async () => "benim-id"),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: null, aiVisionFresh: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return {
    CameraView: React2.forwardRef((_p: unknown, ref: unknown) => {
      React2.useImperativeHandle(ref, () => ({ takePictureAsync: async () => ({ base64: "AAAA" }) }));
      return null;
    }),
    useCameraPermissions: () => [mockIzin.durum, mockIzin.iste],
  };
});

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { apiPost, platformAlert } from "@/services/apiClient";

import { AiProPanel } from "../AiProPanel";

const DURDUR = "AI Pro otonom seansı durdur";
const BASLAT = "AI Pro otonom seansı başlat";
const stopSayisi = () => (apiPost as jest.Mock).mock.calls.filter((c) => c[0] === "/ai/pro/stop").length;

beforeEach(() => {
  (apiPost as jest.Mock).mockClear();
  (platformAlert as jest.Mock).mockClear();
  mockStopCozuculer.length = 0;
  mockStopAskida = true;
  mockIzin.durum = { granted: true };
  mockIzin.iste = jest.fn();
});

async function calisanPanel() {
  mockDurum = { active: true, ownerClientId: "benim-id" };
  const u = render(<AiProPanel patientName="Tekir" />);
  await act(async () => {});
  expect(u.getByLabelText(DURDUR)).toBeTruthy(); // ön-doğrulama: panel running=true'yu benimsedi
  return u;
}

it("KIRMIZI (GB-B5): ilk /ai/pro/stop askıdayken Durdur KİLİTLENMEZ — ikinci basış ikinci isteği gönderir", async () => {
  const u = await calisanPanel();
  await act(async () => {
    fireEvent.press(u.getByLabelText(DURDUR));
  });
  expect(stopSayisi()).toBe(1);
  await act(async () => {
    fireEvent.press(u.getByLabelText(DURDUR)); // istek askıda: düğme hâlâ Durdur
  });
  expect(stopSayisi()).toBe(2);
  // ekran okuyucuya da "pasif" DENMEZ (meşgul bilgisi kalır)
  expect(u.getByLabelText(DURDUR).props.accessibilityState).toEqual(expect.objectContaining({ busy: true, disabled: false }));
  // yanıtlar gelince panel durur (davranış AYNI: başarılı yanıt → running=false)
  await act(async () => {
    mockStopCozuculer.forEach((coz) => coz({ status: "stopped" }));
  });
  expect(u.queryByLabelText(DURDUR)).toBeNull();
  expect(u.getByLabelText(BASLAT)).toBeTruthy();
  expect(platformAlert).not.toHaveBeenCalled();
});

it("karşıt: yanıtsız (null) durdurma → panel 'durdu' DEMEZ, uyarı verir; Durdur yeniden basılabilir", async () => {
  mockStopAskida = false;
  (apiPost as jest.Mock).mockImplementationOnce(async () => null);
  const u = await calisanPanel();
  await act(async () => {
    fireEvent.press(u.getByLabelText(DURDUR));
  });
  expect(platformAlert).toHaveBeenCalledTimes(1);
  expect(u.getByLabelText(DURDUR).props.accessibilityState).toEqual(expect.objectContaining({ busy: false, disabled: false }));
  await act(async () => {
    fireEvent.press(u.getByLabelText(DURDUR));
  });
  expect(stopSayisi()).toBe(2);
  expect(u.queryByLabelText(DURDUR)).toBeNull();
});

it("karşıt: BAŞLATMA yönünde çift dokunma kilidi AYNEN — başlatma askıdayken (kamera izni bekleniyor) düğme pasif", async () => {
  mockDurum = { active: false };
  mockIzin.durum = { granted: false };
  mockIzin.iste = jest.fn(() => new Promise(() => undefined)); // izin penceresi açık kalır → busy sürer
  const u = render(<AiProPanel patientName="Tekir" />);
  await act(async () => {});
  expect(u.getByLabelText(BASLAT).props.accessibilityState).toEqual(expect.objectContaining({ busy: false, disabled: false }));
  await act(async () => {
    fireEvent.press(u.getByLabelText(BASLAT));
  });
  expect(mockIzin.iste).toHaveBeenCalledTimes(1);
  expect(u.getByLabelText(BASLAT).props.accessibilityState).toEqual(expect.objectContaining({ busy: true, disabled: true }));
  await act(async () => {
    fireEvent.press(u.getByLabelText(BASLAT));
  });
  expect(mockIzin.iste).toHaveBeenCalledTimes(1); // ikinci başlatma basışı yutuldu (kilit korunur)
  expect(stopSayisi()).toBe(0);
});
