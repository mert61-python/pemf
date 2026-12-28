// Author: mertaygn, cglrgrkn
/**
 * TEL-2 (istem 136B G5-AI; UX-102'nin AiProPanel kolu): telefonda AI Pro'yu başlatırken kamera izni reddedilince panel HİÇBİR ŞEY
 * söylemiyordu (yalnız düğme yeniden basılabilir oluyordu). SONRA: KALICI kutu "Kamera izni verilmedi …" + [Telefon ayarlarını aç];
 * izin sonradan verilince kutu kapanır. Hazırlık kapısı AYNEN (KP4-AiProPanel-autonomyFlow: /calibrate gitmez).
 */

let mockIzin: { granted: boolean } = { granted: true };
const mockIzinIste = jest.fn();
const mockFoto = jest.fn();
let mockFacing: string | undefined;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: null, aiVisionFresh: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("expo-camera", () => {
  const R = require("react");
  return {
    CameraView: R.forwardRef((p: { facing?: string }, ref: unknown) => {
      mockFacing = p.facing;
      R.useImperativeHandle(ref, () => ({ takePictureAsync: mockFoto }));
      return null;
    }),
    useCameraPermissions: () => [mockIzin, mockIzinIste],
  };
});

import React from "react";
import { Alert } from "react-native";
import { act, fireEvent, render, type RenderResult } from "@testing-library/react-native";
import i18n from "i18next";

import { serviceConfig } from "@/services/config";
import { AiProPanel } from "../AiProPanel";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

type Yanit = [number, unknown];
let oneriYanitlari: Yanit[];
let kare: Record<string, unknown>;
let fetchSahte: jest.Mock;
let uyari: jest.SpyInstance;
let kareAsili = false;

const ONERI = {
  proposalId: "p-kp4", expiresAt: 0, meta: {},
  specs: { organ_id: 0, duration_minutes: 20, coil_ids: [1, 2, 3, 4, 5, 6, 7], D: [1, 1, 1, 1, 1, 1, 1], P: [0, 0, 0, 0, 0, 0, 0], e_field: 0.07 },
};

function yolu(url: unknown): string {
  return String(url).replace(/^[a-z]+:\/\/[^/]+/i, "").replace(/^\/api/, "");
}
const postlar = (yol: string) =>
  fetchSahte.mock.calls.filter((c) => yolu(c[0]) === yol && (c[1] as { method?: string } | undefined)?.method === "POST");

beforeEach(() => {
  jest.useFakeTimers();
  mockIzin = { granted: true };
  mockIzinIste.mockReset().mockResolvedValue({ granted: true });
  mockFoto.mockReset().mockResolvedValue({ base64: "QUFBQQ==" });
  mockFacing = undefined;
  oneriYanitlari = [[200, ONERI]];
  kare = { status: "success", detected: true, catDetected: true, reliability: 0.9 };
  uyari = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  uyari.mockClear();
  kareAsili = false;
  fetchSahte = jest.fn(async (url: unknown, init: { signal?: AbortSignal } = {}) => {
    const yol = yolu(url);
    if (kareAsili && yol === "/ai/ai_pro/frame") {
      // Asılı istek: yalnız istemcinin İPTALİ (AbortController) bitirir — gerçek fetch gibi AbortError ile düşer.
      return new Promise((_coz, reddet) => {
        init.signal?.addEventListener("abort", () => reddet(Object.assign(new Error("aborted"), { name: "AbortError" })));
      });
    }
    let y: Yanit = [200, { status: "success" }];
    if (yol === "/ai/pro/status") y = [200, { active: false }];
    else if (yol === "/ai/ai_pro/frame") y = [200, kare];
    else if (yol === "/ai/pro/propose") y = oneriYanitlari.length > 1 ? oneriYanitlari.shift()! : oneriYanitlari[0];
    // Gerçek ağ gibi her yanıt YENİ nesne (aynı başvuru React durumunu değiştirmez — ürün kare kimliğine dayanır).
    return { ok: y[0] < 400, status: y[0], json: async () => JSON.parse(JSON.stringify(y[1])), text: async () => JSON.stringify(y[1]),
      headers: { get: () => "application/json" } };
  });
  (global as unknown as { fetch: unknown }).fetch = fetchSahte;
});
afterEach(() => {
  uyari.mockRestore();
  jest.useRealTimers();
});

async function bosalt(n = 40) {
  for (let i = 0; i < n; i++) await act(async () => { await Promise.resolve(); });
}
async function ilerle(ms: number) {
  await act(async () => { jest.advanceTimersByTime(ms); });
  await bosalt();
}
async function panel(): Promise<RenderResult> {
  const u = render(<AiProPanel patientName="Tekir" />);
  await bosalt();
  return u;
}
async function baslat(u: RenderResult) {
  await act(async () => { fireEvent.press(u.getByLabelText(T("ai.pro.dugme.baslatEtiket"))); });
  await bosalt();
}
const hazirlikMetni = (u: RenderResult) => String(u.getByTestId("aipro-hazirlik-metni-metin").props.children);

it("TEL-2: kamera izni reddedilince KALICI kutu + [Telefon ayarlarını aç]; izin verilince kutu kapanır", async () => {
  mockIzin = { granted: false };
  mockIzinIste.mockResolvedValue({ granted: false });
  const u = await panel();
  expect(u.queryByTestId("izin-kutusu")).toBeNull();
  await baslat(u);
  expect(u.queryByTestId("izin-kutusu")).not.toBeNull();
  expect(u.queryByText(/^Kamera izni verilmedi/)).not.toBeNull();
  expect(u.queryByText("Telefon ayarlarını aç")).not.toBeNull();
  expect(postlar("/ai/pro/calibrate")).toHaveLength(0);
  await ilerle(5000);
  mockIzinIste.mockResolvedValue({ granted: true });
  await baslat(u);
  expect(u.queryByTestId("izin-kutusu")).toBeNull();
});
