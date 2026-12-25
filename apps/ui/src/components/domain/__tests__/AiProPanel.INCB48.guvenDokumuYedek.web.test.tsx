// Author: mertaygn, cglrgrkn
/**
 * INC-B-48 (6) (Y737 · CI fark kapsamı 80206ea2 tabanıyla) — güven dökümünde EKSİK çarpan.
 * Sunucu bir çarpanı göndermezse (eski sürüm / kısmi yanıt) cümle bozulmaz: o çarpan etkisiz sayılır ("1,00"), `NaN` / `undefined` yazmaz ve
 * "maske-dışı" İDDİA EDİLMEZ. Maske çarpanı gerçekten < 1 ise söylenir. Poz güveni hiç yoksa cümle çizilmez (dayanaksız döküm yok).
 * GERÇEK: AiProPanel (web) + katalog. SAHTE: ağ · canlı veri · kimlik · kamera.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web"; // IS_WEB import anında hesaplanır
  return RN;
});
let mockDurum: Record<string, unknown> = { active: false, localized: false };
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => mockDurum), apiPost: jest.fn(async () => ({ status: "success" })), authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" }, getClientInstanceId: jest.fn(async () => "web-id"),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: null, aiVisionFresh: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef((_p: unknown, _ref: unknown) => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, render } from "@testing-library/react-native";
import React from "react";
import { AiProPanel } from "../AiProPanel";

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

/** Ekrandaki güven dökümü cümlesi (çizilmediyse null). */
async function dokum(guvenDokumu: Record<string, unknown>): Promise<string | null> {
  mockDurum = { active: false, localized: true, reliability: 0.62, guvenDokumu };
  const u = render(<AiProPanel patientName="Tekir" />);
  await act(async () => {});
  for (let i = 0; i < 2; i++) await act(async () => { await jest.advanceTimersByTimeAsync(3000); });
  const s = u.queryByText(/Güven dökümü:/);
  return s === null ? null : String(s.props.children);
}

it.each([
  ["yalnız poz güveni", { pose_confidence: 0.7 }, "Güven dökümü: poz %70 × derinlik 1,00 × belirsizlik 1,00"],
  ["çarpanlar null", { pose_confidence: 0.7, depth_factor: null, mask_factor: null, uncertainty_factor: null, calibration_cap: null }, "Güven dökümü: poz %70 × derinlik 1,00 × belirsizlik 1,00"],
  ["yalnız maske yok", { pose_confidence: 0.7, depth_factor: 0.95, uncertainty_factor: 0.93 }, "Güven dökümü: poz %70 × derinlik 0,95 × belirsizlik 0,93"],
  ["maske içinde", { pose_confidence: 0.7, depth_factor: 0.95, mask_factor: 1, uncertainty_factor: 0.93 }, "Güven dökümü: poz %70 × derinlik 0,95 × belirsizlik 0,93"],
  ["maske DIŞINDA", { pose_confidence: 0.7, depth_factor: 0.95, mask_factor: 0.6, uncertainty_factor: 0.93 }, "Güven dökümü: poz %70 × derinlik 0,95 × maske-dışı ×0,6 × belirsizlik 0,93"],
  ["poz güveni sıfır", { pose_confidence: 0 }, "Güven dökümü: poz %0 × derinlik 1,00 × belirsizlik 1,00"],
])("KRİTİK: %s → cümle tam ve doğru", async (_ad, gelen, beklenen) => {
  expect(await dokum(gelen)).toBe(beklenen);
});

it.each([["alan yok", { depth_factor: 0.95 }], ["null", { pose_confidence: null, depth_factor: 0.95 }]])("KARŞIT: poz güveni bilinmiyor (%s) → cümle çizilmez", async (_ad, gelen) => {
  expect(await dokum(gelen)).toBeNull();
});
