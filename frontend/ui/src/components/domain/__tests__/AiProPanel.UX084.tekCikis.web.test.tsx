// Author: mertaygn, cglrgrkn
/**
 * UX-084 (istem 136B G5b-3a, B1 AZ; mercek B): araştırmada hazırlık sürerken AYNI işi yapan 4 çıkış vardı — ana düğme "Hazırlanıyor…"
 * (basınca hazırlığı YENİDEN başlatıyordu), ayrı "Hazırlığı durdur", şeritte "Vazgeç", üstte "‹ Geri". SÖZLEŞME: ana düğme hazırlıkta
 * "Hazırlığı durdur" (testID `ai-pro-hazirlik-durdur`, TEK), öbür üçü YOK; basınca hazırlık durur, yeniden BAŞLAMAZ; kilitlenmez (Y47 —
 * kart yoklaması `fantomEksik`'i hazırlık sürerken getirse de). KARŞIT: kedi ekranı AYNEN (ayrı durdur + "Vazgeç").
 * Y556: hazırlıktan çıkış 1 tık (değişmedi), hedef 4 → 1, ana düğme yeri AYNI.
 * Düzen ODD K-3 / K-4 / K-5 (ODK-B keşfi 18-11, sahip 14–15.png): hazırlık sürerken ana düğme pasif görünümlü "Hazırlanıyor…" idi (yalnız şeritte
 * küçük "Vazgeç"; düğmeye basmak hazırlığı YENİDEN başlatıyordu) → "Hazırlığı durdur" ve basınca hazırlık durur. Petride gecikme ipucu
 * "örneği" değil "plakayı" der. "Konumlandı" yalnız önizleme / seans sürerken (seans bitince yeşil kalıyordu). Düzen `AP22` ile aynı.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockDurum: Record<string, unknown> = { active: false, localized: false };
const mockPost = jest.fn(async (_yol: string, _g?: unknown): Promise<unknown> => ({ status: "success" }));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) =>
    yol === "/ai/hazirlik"
      ? { moduller: [{ modul: "em_fantom", hazir: true }, { modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] }
      : mockDurum,
  ),
  apiPost: (...a: unknown[]) => (mockPost as unknown as (...b: unknown[]) => unknown)(...a),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
  getClientInstanceId: jest.fn(async () => "web-id"),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: undefined, aiVisionFresh: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render, within } from "@testing-library/react-native";
import React from "react";

import { AiProPanel } from "../AiProPanel";

let mockFantomEksik = false;
jest.mock("@/components/domain/KabinKalibrasyonuKarti", () => {
  const React3 = require("react");
  return {
    KabinKalibrasyonuKarti: ({ onFantomEksik }: { onFantomEksik?: (e: boolean) => void }) => {
      React3.useEffect(() => { onFantomEksik?.(mockFantomEksik); });
      return null;
    },
  };
});

beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { active: false, localized: false };
  mockPost.mockClear();
  mockFantomEksik = false;
});
afterEach(() => jest.useRealTimers());

async function ilerle(ms: number, adim = 3000) {
  for (let t = 0; t < ms; t += adim) await act(async () => { jest.advanceTimersByTime(adim); await Promise.resolve(); });
}
async function hazirlikta() {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByLabelText(/Petri Kuyu/)); });
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "petri" };
  await ilerle(3000);
  return u;
}
const metin = (u: ReturnType<typeof render>) => JSON.stringify(u.toJSON());


it("KRİTİK UX-084: araştırma hazırlığında TEK çıkış — ana düğme 'Hazırlığı durdur'; ayrı durdur / 'Vazgeç' / '‹ Geri' YOK", async () => {
  const u = await hazirlikta();
  expect(u.queryAllByTestId("ai-pro-hazirlik-durdur")).toHaveLength(1);
  expect(u.queryByLabelText("Hazırlığı iptal et")).toBeNull(); // şeritteki "Vazgeç"
  expect(metin(u)).not.toContain("‹ Geri");
  expect(u.queryByLabelText("AI Pro otonom seansı başlat")).toBeNull(); // ana düğme artık başlatma değil
  const dugme = u.getByTestId("ai-pro-hazirlik-durdur");
  expect(dugme.props.accessibilityLabel).toBe("Hazırlığı durdur — kamera önizlemesi kapanır");
  expect(metin(u)).toContain("Hazırlığı durdur");
  expect(u.queryAllByRole("button").filter((d) => within(d).queryByText("Hazırlanıyor…"))).toHaveLength(0); // durum yazısı var, aynı adlı düğme yok
  const baslatOnce = mockPost.mock.calls.filter((k) => k[0] === "/ai/pro/hazirlik/baslat").length;
  await act(async () => { fireEvent.press(dugme); });
  expect(mockPost.mock.calls.filter((k) => k[0] === "/ai/pro/hazirlik/durdur").length).toBeGreaterThan(0);
  expect(mockPost.mock.calls.filter((k) => k[0] === "/ai/pro/hazirlik/baslat").length).toBe(baslatOnce);
  expect(u.queryByTestId("ai-pro-hazirlik-durdur")).toBeNull();
  expect(u.queryByLabelText("AI Pro otonom seansı başlat")).not.toBeNull();
});

it("KRİTİK UX-084 (Y47): hazırlık sürerken başlatma kapısı kapansa da (fantom kalınlığı sonradan eksik) çıkış KİLİTLENMEZ", async () => {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom"]} kullaniciKipi="researcher" />);
  await ilerle(3000);
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "fantom" };
  await ilerle(3000);
  mockFantomEksik = true;
  await ilerle(3000);
  const dugme = u.getByTestId("ai-pro-hazirlik-durdur");
  expect(dugme.props.accessibilityState).toEqual(expect.objectContaining({ disabled: false }));
  await act(async () => { fireEvent.press(dugme); });
  expect(mockPost.mock.calls.filter((k) => k[0] === "/ai/pro/hazirlik/durdur").length).toBeGreaterThan(0);
});

it("KARŞIT UX-084: hazırlık yokken durdur düğmesi YOK, ana düğme başlatır", async () => {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" />);
  await ilerle(3000);
  expect(u.queryByTestId("ai-pro-hazirlik-durdur")).toBeNull();
  expect(u.queryByLabelText("AI Pro otonom seansı başlat")).not.toBeNull();
});

it("KRİTİK: kedi ekranında da TEK çıkış — ana düğme 'Hazırlığı durdur'; 'Vazgeç' ve 'Hazırlanıyor…' düğmesi YOK", async () => {
  const u = render(<AiProPanel patientName="Tekir" />);
  await ilerle(3000);
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "kedi" };
  await ilerle(3000);
  expect(u.queryAllByTestId("ai-pro-hazirlik-durdur")).toHaveLength(1);
  expect(u.queryByLabelText("Hazırlığı iptal et")).toBeNull();
  expect(u.queryByText("Hazırlanıyor…")).not.toBeNull(); // durum yazısı
  expect(u.queryAllByRole("button").filter((d) => within(d).queryByText("Hazırlanıyor…"))).toHaveLength(0);
  const baslatOnce = mockPost.mock.calls.filter((k) => k[0] === "/ai/pro/hazirlik/baslat").length;
  await act(async () => { fireEvent.press(u.getByTestId("ai-pro-hazirlik-durdur")); });
  expect(mockPost.mock.calls.filter((k) => k[0] === "/ai/pro/hazirlik/durdur").length).toBeGreaterThan(0);
  expect(mockPost.mock.calls.filter((k) => k[0] === "/ai/pro/hazirlik/baslat").length).toBe(baslatOnce);
});
