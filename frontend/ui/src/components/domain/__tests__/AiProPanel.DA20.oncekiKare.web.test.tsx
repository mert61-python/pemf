// Author: mertaygn, cglrgrkn
/**
 * DA-20 (K-b29, G5b3a-5 — GEÇ GELEN VERİ): `aiVisionData` bağlamda kalıcıdır, hazırlıklar arasında silinmez. ÖNCE: ikinci hazırlıkta sunucu
 * kamerası hiç kare vermese de önceki hazırlığın karesi "✓ kamera", "Bulundu", güven yazdırıyor; "Kamera görüntü vermiyor" hiç çıkmıyordu.
 * SÖZLEŞME: hazırlık başladığı anda eldeki kare ESKİDİR — yeni kare gelene dek yok sayılır; hazırlık da seans da yokken kutuda duran kare
 * "Son görüntü — canlı değil" diye etiketlenir. PUI-04: "İşaretleri denetle ve sürdür"ün erişilebilir adı görünen adla başlar.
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
let mockVision: Record<string, unknown> | undefined;
let mockWs = true;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: mockWs, aiVisionData: mockVision, aiVisionFresh: !!mockVision }),
}));
let mockKalYok = false;
jest.mock("@/components/domain/KabinKalibrasyonuKarti", () => {
  const React3 = require("react");
  return {
    KabinKalibrasyonuKarti: ({ onKalibrasyonYok }: { onKalibrasyonYok?: (y: boolean) => void }) => {
      React3.useEffect(() => { onKalibrasyonYok?.(mockKalYok); });
      return null;
    },
  };
});
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";

import { AiProPanel } from "../AiProPanel";

beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { active: false, localized: false };
  mockPost.mockClear();
  mockVision = undefined;
  mockWs = true;
  mockKalYok = false;
});
afterEach(() => jest.useRealTimers());

async function ilerle(ms: number, adim = 3000) {
  for (let t = 0; t < ms; t += adim) await act(async () => { jest.advanceTimersByTime(adim); await Promise.resolve(); });
}
const metin = (u: ReturnType<typeof render>) => JSON.stringify(u.toJSON());


async function fantomHazirlik() {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom"]} kullaniciKipi="researcher" />);
  await ilerle(3000);
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "fantom" };
  await ilerle(3000);
  return u;
}
const GORUNTU_YOK = "Kamera görüntü vermiyor";
const SON = "AI Pro durdu — son görüntü, canlı değil";
const kareVer = (ek: Record<string, unknown> = {}) => { mockVision = { imageBase64: "QUJD", detected: true, reliability: 0.94, target: { x: 1, y: 2, z: 3 }, ...ek }; };
const goruntuVar = (u: ReturnType<typeof render>) => metin(u).includes("data:image/jpeg;base64,");
async function vazgec(u: ReturnType<typeof render>) {
  await act(async () => { fireEvent.press(u.getAllByLabelText(/^Hazırlığı durdur/)[0]); });
  mockDurum = { active: false, localized: false, hazirlikActive: false };
  await ilerle(3000);
}
async function yenidenBaslat(u: ReturnType<typeof render>) {
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "fantom" };
}

it("KRİTİK DA-20 (sıra): 1. hazırlık kare verdi → durdu → 2. hazırlıkta kamera kare VERMİYOR: eski kare canlı sayılmaz, 'görüntü vermiyor' çıkar; yeni kare gelince düzelir", async () => {
  const u = await fantomHazirlik();
  kareVer({ detected: false, reliability: 0 });
  await ilerle(3000);
  expect(u.queryByTestId("aipro-hazirlik-ilerleme-kamera-done")).not.toBeNull();
  expect(goruntuVar(u)).toBe(true);
  expect(u.queryByTestId("aipro-son-goruntu")).toBeNull(); // hazırlık sürüyor: görüntü canlı
  await vazgec(u);
  expect(goruntuVar(u)).toBe(true);
  expect(u.getByTestId("aipro-son-goruntu").props.children).toBe(SON);
  await yenidenBaslat(u);
  await ilerle(3000);
  expect(goruntuVar(u)).toBe(false);
  expect(u.queryByTestId("aipro-hazirlik-ilerleme-kamera-pending")).not.toBeNull();
  expect(u.queryByTestId("aipro-hazirlik-ilerleme-kamera-done")).toBeNull();
  expect(metin(u)).toContain("Sunucu kamerası açılıyor");
  await ilerle(9000);
  expect(metin(u)).toContain(GORUNTU_YOK);
  kareVer({ detected: false, reliability: 0 });
  await ilerle(3000);
  expect(goruntuVar(u)).toBe(true);
  expect(u.queryByTestId("aipro-hazirlik-ilerleme-kamera-done")).not.toBeNull();
  expect(metin(u)).not.toContain(GORUNTU_YOK);
  expect(u.queryByTestId("aipro-son-goruntu")).toBeNull();
});

it("KRİTİK DA-20 (sıra): önceki hazırlığın 'Bulundu' / güveni yeni hazırlıkta gösterilmez", async () => {
  const u = await fantomHazirlik();
  kareVer();
  await ilerle(3000);
  expect(metin(u)).toContain("%94");
  await vazgec(u);
  await yenidenBaslat(u);
  await ilerle(3000);
  expect(metin(u)).not.toContain("%94");
  expect(metin(u)).not.toContain("Bulundu");
  kareVer({ reliability: 0.88 });
  await ilerle(3000);
  expect(metin(u)).toContain("%88");
});

it("KARŞIT DA-20: seans sürerken gelen kare canlıdır, 'Son görüntü' etiketi YOK", async () => {
  mockDurum = { active: true, localized: true, model: "fantom", method: "sabit_duzlem" };
  kareVer();
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom"]} kullaniciKipi="researcher" />);
  await ilerle(6000);
  expect(goruntuVar(u)).toBe(true);
  expect(u.queryByTestId("aipro-son-goruntu")).toBeNull();
});

it.each([
  ["tr", "İşaretleri denetle ve sürdür"],
  ["en", "Check markers and continue"],
])("PUI-04 (%s): erişilebilir ad görünen metinle BAŞLAR (sesle denetim) ve sürdürmeyi söyler", async (dil, gorunen) => {
  const u = await fantomHazirlik();
  mockDurum = { ...mockDurum, kapiEylemKodu: "kamera_oynamis", kapiEylem: "Kamera oynamış." };
  await ilerle(3000);
  await act(async () => { await i18n.changeLanguage(dil); });
  const dugme = u.getByTestId("aipro-isaret-denetle");
  expect(within(dugme).getByText(gorunen)).toBeTruthy();
  expect(String(dugme.props.accessibilityLabel).startsWith(gorunen)).toBe(true);
  await act(async () => { await i18n.changeLanguage("tr"); });
});
