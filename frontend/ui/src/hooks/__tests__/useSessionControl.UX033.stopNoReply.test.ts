// Author: mertaygn, cglrgrkn
/**
 * UX-033 (R243 D:G5-S) — "Durdur"dan sonra cihaz bazı bobinlerin durduğunu bildirmediğinde uyarı İÇ TERİM kullanmasın.
 * Eskiden: "Bobin(ler) 1, 2, 3, 4, 5, 6, 7 için donanım STOP'u DOĞRULANAMADI — …". Artık: "Cihaz şu bobinlerin durduğunu bildirmedi: 6, 7 —
 * HÂLÂ ÇALIŞIYOR olabilirler …"; yedi bobinin HEPSİ teyitsizse uzun liste yerine "(tüm bobinler)". Güvenlik cümlesi (HÂLÂ ÇALIŞIYOR olabilir +
 * ACİL DURDUR / güç düğmesi) AYNEN — anlam yumuşatılmadı (K-5).
 */
jest.mock("@/services/apiClient", () => ({
  apiPost: jest.fn(),
  apiGet: jest.fn(),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({ "X-API-Key": "test-token" })),
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("@/services/config", () => ({ serviceConfig: { bridgeBaseUrl: "http://device.local/api" } }));

import { renderHook, act } from "@testing-library/react-native";
import { apiPost, apiGet, platformAlert } from "@/services/apiClient";
import { useSessionControl, type SessionStartParams } from "@/hooks/useSessionControl";
import { kritikMetin } from "@/i18n/critical";
import * as stop from "@/services/emergencyStop";

const mockApiPost = apiPost as jest.Mock;
const mockAlert = platformAlert as jest.Mock;
const START: SessionStartParams = { mode: "Manuel", frequency: 50, duty: 25, intensity: 2, durationMinutes: 20 };

beforeEach(() => {
  jest.useFakeTimers();
  mockApiPost.mockReset();
  (apiGet as jest.Mock).mockReset().mockResolvedValue({});
  mockAlert.mockReset();
});
afterEach(() => jest.useRealTimers());

async function durdur(teyitsiz: number[]): Promise<string> {
  mockApiPost.mockResolvedValueOnce({ status: "success", session: {} });
  mockApiPost.mockResolvedValueOnce({ status: "success", hardware_stop_unconfirmed: teyitsiz });
  const { result } = renderHook(() => useSessionControl());
  await act(async () => {
    await result.current.startSession(START);
  });
  await act(async () => {
    await result.current.stopSession();
  });
  expect(mockAlert).toHaveBeenCalledTimes(1);
  return String(mockAlert.mock.calls[0][1]);
}

it("KRITIK UX-033: bazı bobinler → 'Cihaz şu bobinlerin durduğunu bildirmedi: 6, 7' — iç terim YOK, güvenlik cümlesi AYNEN", async () => {
  const govde = await durdur([6, 7]);
  expect(govde).toBe(
    "Cihaz şu bobinlerin durduğunu bildirmedi: 6, 7 — HÂLÂ ÇALIŞIYOR olabilirler. ACİL DURDUR'a basın ya da cihazın fiziksel güç düğmesini kullanın.",
  );
  expect(govde).not.toMatch(/STOP'u|DOĞRULANAMADI|Bobin\(ler\)/);
});

it("KRITIK UX-033: yedi bobinin HEPSİ teyitsiz → uzun liste değil '(tüm bobinler)'", async () => {
  const govde = await durdur([1, 2, 3, 4, 5, 6, 7]);
  expect(govde).toBe(
    "Cihaz hiçbir bobinin durduğunu bildirmedi (tüm bobinler) — HÂLÂ ÇALIŞIYOR olabilirler. ACİL DURDUR'a basın ya da cihazın fiziksel güç düğmesini kullanın.",
  );
  expect(govde).not.toContain("1, 2, 3");
});

it("KARŞIT UX-033: altı bobin (biri eksik) yine LİSTE ile söylenir — 'tüm' DENMEZ", async () => {
  const govde = await durdur([1, 2, 3, 4, 5, 6]);
  expect(govde).toContain("bildirmedi: 1, 2, 3, 4, 5, 6 —");
  expect(govde).not.toContain("tüm bobinler");
});

it.each([[true, "kartRed"], [false, "teyitsiz"]])("KRİTİK: ACİL DURDUR doğrulanamadı, kart reddetti = %s → pencere o nedenin eylemini söyler (soruların önünde)", async (kartReddetti, ad) => {
  const spy = jest.spyOn(stop, "performEmergencyStop").mockResolvedValue({ confirmed: false, kartReddetti } as never);
  const { result } = renderHook(() => useSessionControl());
  await act(async () => { await result.current.emergencyStop(); });
  const metin = (son: string) => kritikMetin(`guvenlik.acilDurdur.${ad}${son}` as never);
  expect(mockAlert.mock.calls).toEqual([[metin("Baslik"), metin("Govde"), { guvenlik: true }]]);
  spy.mockRestore();
});
