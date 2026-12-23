// Author: mertaygn, cglrgrkn
/**
 * TE-9 (tezgâh 15-12: kedi 19:55, petri 16:22–16:24 — "öneri penceresi birkaç saniyede bir, X'ten sonra kendiliğinden" açılıyordu).
 * SÖZLEŞME: kullanıcının kapattığı öneri, hedef / konum ANLAMLI değişmedikçe (`ONERI_YENIDEN_ACILMA_MM`) kendiliğinden açılmaz; canlı
 * hazırlık SÜRER (KA KP10 — KP4 denemesi engellenmez); "Öneriyi göster" düğmesi; konum değişince yeniden açılma (KP10 kaydırma) KALIR.
 * GEÇ GELEN VERİ: konum bastırma sürerken sonradan değişirse karar yeniden verilir. Düzen `AiProPanel.KA_KP10…web` ile aynı.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockDurum: Record<string, unknown> = { active: false, localized: false };
let mockAiVision: Record<string, unknown> | undefined;
let mockBaslatYok = false;
const ODAK = { kip: "KUYUCUK", doz_mT: 0.6, beklenen_mT: 0.6, tavan_mT: 1.2, pay_yuzde: 5, kuyular: [] };
let mockOneriSayac = 0;
const mockPost = jest.fn(async (yol: string, _govde?: unknown): Promise<unknown> => {
  if (yol === "/ai/pro/propose") {
    return {
      proposalId: `p-${++mockOneriSayac}`,
      specs: { organ_id: 11, duration_minutes: 20, coil_ids: [1, 2, 3, 4, 5, 6, 7], D: [0.2, 0, 0, 0, 0, 0, 0], P: [0, 0, 0, 0, 0, 0, 0],
        e_field: 0, model: "petri", target_label: "Kuyu C6", odak: { ...ODAK } },
      meta: {},
      expiresAt: 0,
    };
  }
  if (yol === "/ai/pro/hazirlik/baslat" && mockBaslatYok) return null;
  return { status: "success" };
});
const mockConfirm = jest.fn(async () => true);
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) =>
    yol === "/ai/hazirlik"
      ? { moduller: [{ modul: "em_fantom", hazir: true }, { modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] }
      : mockDurum,
  ),
  apiPost: (...a: unknown[]) => (mockPost as unknown as (...b: unknown[]) => unknown)(...a),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: (...a: unknown[]) => (mockConfirm as unknown as (...b: unknown[]) => unknown)(...a),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
  getClientInstanceId: jest.fn(async () => "web-id"),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: mockAiVision, aiVisionFresh: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

import i18n from "@/i18n";

import { AiProPanel, ONERI_YENIDEN_ACILMA_MM } from "../AiProPanel";

beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { active: false, localized: false };
  mockAiVision = undefined;
  mockBaslatYok = false;
  mockPost.mockClear();
  mockConfirm.mockClear();
});
afterEach(() => jest.useRealTimers());

async function ilerle(ms: number, adim = 1000) {
  for (let t = 0; t < ms; t += adim) await act(async () => { jest.advanceTimersByTime(adim); await Promise.resolve(); });
}
const cagrilar = (yol: string) => mockPost.mock.calls.filter((k: unknown[]) => k[0] === yol);

const KONUM = { x: -24.5, y: -172.0, z: 33.1 };
const LOKAL = { active: false, localized: true, hazirlikActive: true, model: "petri" };

async function oneriPenceresi() {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByLabelText(/Petri Kuyu/)); });
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  mockDurum = { ...LOKAL };
  mockAiVision = { detected: true, reliability: 0.9, target: { ...KONUM } };
  await ilerle(9000, 3000);
  expect(u.getByTestId("odak-ozeti")).toBeTruthy(); // ön-doğrulama: onay penceresi açık
  mockDurum = { active: false, localized: false, model: "petri" };
  return u;
}
async function kapatVeAyniYerde(u: ReturnType<typeof render>, konum = KONUM) {
  await act(async () => { fireEvent.press(u.getByLabelText("Kapat")); });
  await ilerle(3000, 1500);
  mockDurum = { ...LOKAL };
  mockAiVision = { detected: true, reliability: 0.9, target: { ...konum } };
  await ilerle(15000, 3000);
}

it("KRİTİK TE-9: X'ten sonra konum DEĞİŞMEDİKÇE öneri kendiliğinden AÇILMAZ; not + 'Öneriyi göster'; canlı hazırlık sürer", async () => {
  const u = await oneriPenceresi();
  const oneri0 = cagrilar("/ai/pro/propose").length;
  await kapatVeAyniYerde(u, { x: KONUM.x + 4, y: KONUM.y - 3, z: KONUM.z }); // ölçüm gürültüsü (≈ 5 mm)
  expect(cagrilar("/ai/pro/propose").length).toBe(oneri0);
  expect(u.queryByTestId("odak-ozeti")).toBeNull();
  expect(u.getByTestId("ai-pro-hazirlik-durdur")).toBeTruthy(); // hazırlık (canlı görüntü) sürüyor
  expect(u.getByText(i18n.t("ai.pro.oneriKapali.not"))).toBeTruthy();
  await act(async () => { fireEvent.press(u.getByLabelText(i18n.t("ai.pro.oneriKapali.gosterEtiket"))); });
  await ilerle(3000, 1500);
  expect(cagrilar("/ai/pro/propose").length).toBe(oneri0 + 1);
  expect(u.getByTestId("odak-ozeti")).toBeTruthy();
  expect(u.queryByTestId("aipro-oneri-kapatildi")).toBeNull();
});

it("KRİTİK TE-9 / KP10 kaydırma KALIR: konum ANLAMLI değişince (≥ eşik) öneri kendiliğinden yeniden açılır", async () => {
  const u = await oneriPenceresi();
  const oneri0 = cagrilar("/ai/pro/propose").length;
  await kapatVeAyniYerde(u, { x: KONUM.x + ONERI_YENIDEN_ACILMA_MM + 5, y: KONUM.y, z: KONUM.z });
  expect(cagrilar("/ai/pro/propose").length).toBe(oneri0 + 1);
  expect(u.getByTestId("odak-ozeti")).toBeTruthy();
});

it("KRİTİK TE-9 GEÇ GELEN VERİ: bastırılmışken konum SONRADAN kayarsa (localized zaten true) öneri yeniden istenir", async () => {
  const u = await oneriPenceresi();
  const oneri0 = cagrilar("/ai/pro/propose").length;
  await kapatVeAyniYerde(u);
  expect(cagrilar("/ai/pro/propose").length).toBe(oneri0);
  expect(u.getByTestId("aipro-oneriyi-goster")).toBeTruthy();
  mockAiVision = { detected: true, reliability: 0.9, target: { x: KONUM.x, y: KONUM.y + 30, z: KONUM.z } }; // plaka kaydırıldı
  await ilerle(6000, 3000);
  expect(cagrilar("/ai/pro/propose").length).toBe(oneri0 + 1);
  expect(u.getByTestId("odak-ozeti")).toBeTruthy();
});

it("TE-9: konum BİLİNMİYORSA (WS konum taşımıyor) kendiliğinden açılmaz; yeni hazırlık (Vazgeç → Başlat) bastırmayı kaldırır", async () => {
  const u = await oneriPenceresi();
  const oneri0 = cagrilar("/ai/pro/propose").length;
  await act(async () => { fireEvent.press(u.getByLabelText("Kapat")); });
  await ilerle(3000, 1500);
  mockDurum = { ...LOKAL };
  mockAiVision = { detected: true, reliability: 0.9 };
  await ilerle(9000, 3000);
  expect(cagrilar("/ai/pro/propose").length).toBe(oneri0);
  expect(u.getByTestId("aipro-oneri-kapatildi")).toBeTruthy();
  await act(async () => { fireEvent.press(u.getByTestId("ai-pro-hazirlik-durdur")); }); // UX-084: araştırmada tek çıkış ana düğme
  await ilerle(1000);
  mockDurum = { active: false, localized: false, model: "petri" };
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  mockDurum = { ...LOKAL };
  await ilerle(9000, 3000);
  expect(cagrilar("/ai/pro/propose").length).toBe(oneri0 + 1);
});

it("TE-9 EN katalog: not ve düğme İngilizce", async () => {
  await act(async () => { await i18n.changeLanguage("en"); });
  try {
    expect(i18n.t("ai.pro.oneriKapali.goster")).toBe("Show proposal");
    expect(i18n.t("ai.pro.oneriKapali.not")).toContain("live view continues");
  } finally {
    await act(async () => { await i18n.changeLanguage("tr"); });
  }
});
