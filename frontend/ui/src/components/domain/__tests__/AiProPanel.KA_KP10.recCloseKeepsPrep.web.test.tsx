// Author: mertaygn, cglrgrkn
/**
 * KA KP10 (istem 112 · Y473 / Y476) — ÖNERİ PENCERESİ KAPATILINCA HAZIRLIK SÜRER + "Yeniden konumla".
 * KÖK NEDEN: web öneri gelince önizlemeyi durduruyor; pencerenin X'i yalnız `setProposal(null)` → hazırlık bitmiş kalıyor, canlı analiz /
 * kaydırma tepkisi görülmüyordu (tezgâh 09-12, kedi). SÖZLEŞME: X → `start()`un sıfırlamalarıyla hazırlık yeniden açılır
 * (`/ai/pro/hazirlik/baslat`, şerit + "Hazırlığı durdur" görünür); hastasız onay sorusu İKİNCİ KEZ sorulmaz; komut sunucuya ulaşmazsa
 * hazırlığa girilmez (eylem söyleyen hata). Pencerede "Konumu tazele" ölçüm taze iken de GÖRÜNÜR (eski uyarısı yalnız eskiyken).
 * Düzen `AiProPanel.ODD_B3…` ile aynı (web).
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockDurum: Record<string, unknown> = { active: false, localized: false };
let mockBaslatYok = false;
let mockBaslatRed: { durum: number; detay: string } | null = null;
const ODAK = { kip: "KUYUCUK", doz_mT: 0.6, beklenen_mT: 0.6, tavan_mT: 1.2, pay_yuzde: 5, kuyular: [] };
let mockOneriSayac = 0;
type Secenek = { onHttpError?: (durum: number, detay?: string) => void };
const mockPost = jest.fn(async (yol: string, _govde?: unknown, _yedek?: unknown, secenek?: Secenek): Promise<unknown> => {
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
  if (yol === "/ai/pro/hazirlik/baslat" && mockBaslatRed) {
    secenek?.onHttpError?.(mockBaslatRed.durum, mockBaslatRed.detay);
    return null;
  }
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
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: undefined, aiVisionFresh: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { AiProPanel } from "../AiProPanel";

beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { active: false, localized: false };
  mockBaslatYok = false;
  mockBaslatRed = null;
  mockPost.mockClear();
  mockConfirm.mockClear();
});
afterEach(() => jest.useRealTimers());

async function ilerle(ms: number, adim = 1000) {
  for (let t = 0; t < ms; t += adim) await act(async () => { jest.advanceTimersByTime(adim); await Promise.resolve(); });
}
const cagrilar = (yol: string) => mockPost.mock.calls.filter((k: unknown[]) => k[0] === yol);

async function oneriPenceresi(hastasiz = false) {
  const u = render(
    <AiProPanel patientName={hastasiz ? undefined : "Örnek-1"} secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" />,
  );
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByLabelText(/Petri Kuyu/)); });
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom deneyi başlat")); });
  mockDurum = { active: false, localized: true, hazirlikActive: true, model: "petri" };
  await ilerle(9000, 3000);
  expect(u.getByTestId("odak-ozeti")).toBeTruthy(); // ön-doğrulama: onay penceresi açık
  expect(u.queryByTestId("ai-pro-hazirlik-durdur")).toBeNull(); // öneri gelince önizleme durdu (bugünkü davranış)
  mockDurum = { active: false, localized: false, model: "petri" };
  return u;
}

it("KRİTİK KP10: X → hazırlık SÜRER (/hazirlik/baslat AYNI model / kip), şerit + 'Hazırlığı durdur' görünür; hastasız onay İKİNCİ KEZ sorulmaz", async () => {
  const u = await oneriPenceresi(true);
  expect(mockConfirm).toHaveBeenCalledTimes(1); // başlatırken bir kez soruldu
  const baslat0 = cagrilar("/ai/pro/hazirlik/baslat").length;
  await act(async () => { fireEvent.press(u.getByLabelText("Kapat")); });
  await act(async () => {});
  expect(u.queryByTestId("odak-ozeti")).toBeNull();
  const baslat = cagrilar("/ai/pro/hazirlik/baslat");
  expect(baslat).toHaveLength(baslat0 + 1);
  expect(baslat[baslat.length - 1][1]).toMatchObject({ model: "petri", client_id: "web-id", kosulsuz: false });
  expect(u.getByTestId("ai-pro-hazirlik-durdur")).toBeTruthy();
  expect(u.getByTestId("aipro-hazirlik-metni")).toBeTruthy();
  expect(mockConfirm).toHaveBeenCalledTimes(1);
});

it("KRİTİK KP10: X'ten sonra hazırlık start() ile AYNI sıfırlamalarla sürer — öneri TAZE ölçümle yeniden istenir (TE-9: konum anlamlı değişmedikçe 'Öneriyi göster' ile)", async () => {
  const u = await oneriPenceresi();
  const oneri0 = cagrilar("/ai/pro/propose").length;
  await act(async () => { fireEvent.press(u.getByLabelText("Kapat")); });
  await ilerle(3000, 1500);
  expect(cagrilar("/ai/pro/propose").length).toBe(oneri0); // konum yokken istenmez
  mockDurum = { active: false, localized: true, hazirlikActive: true, model: "petri" };
  await ilerle(6000, 3000);
  // TE-9 (tezgâh 15-12): kapatılan öneri konum değişmeden KENDİLİĞİNDEN açılmaz (konum değişince açılma: AiProPanel.TE9 testi)
  expect(cagrilar("/ai/pro/propose").length).toBe(oneri0);
  await act(async () => { fireEvent.press(u.getByTestId("aipro-oneriyi-goster")); });
  await ilerle(3000, 1500);
  expect(cagrilar("/ai/pro/propose").length).toBe(oneri0 + 1);
  expect(u.getByTestId("odak-ozeti")).toBeTruthy();
});

it("KP10: X'te hazırlık komutu sunucuya ULAŞMAZSA hazırlığa girilmez, eylem söyleyen hata görünür", async () => {
  const u = await oneriPenceresi();
  mockBaslatYok = true;
  await act(async () => { fireEvent.press(u.getByLabelText("Kapat")); });
  await act(async () => {});
  expect(u.queryByTestId("ai-pro-hazirlik-durdur")).toBeNull();
  expect(u.getAllByText(/Hazırlık komutu sunucuya ulaşmadı/).length).toBeGreaterThan(0);
});

it("YENİ-C19: X'te sunucu hazırlığı REDDEDERSE onun gerekçesi yazar, 'ulaşmadı' denmez; hazırlığa girilmez", async () => {
  const u = await oneriPenceresi();
  mockBaslatRed = { durum: 409, detay: "Kabin kamerası seçilmedi." };
  await act(async () => { fireEvent.press(u.getByLabelText("Kapat")); });
  await act(async () => {});
  expect(u.getAllByText(/Kabin kamerası seçilmedi/).length).toBeGreaterThan(0);
  expect(u.queryByText(/ulaşmadı/)).toBeNull();
  expect(u.queryByTestId("ai-pro-hazirlik-durdur")).toBeNull();
});

it("KRİTİK KP10: ölçüm TAZE iken de 'Konumu tazele' GÖRÜNÜR (eski uyarısı YOK) ve konumTazele akışını çağırır", async () => {
  const u = await oneriPenceresi();
  expect(u.queryByTestId("odak-konum-eski")).toBeNull();
  // UX-117 (G5b-3b): taze konumda "Konumu tazele" araştırma onay penceresinin "Ayrıntılar ▸" katında
  fireEvent.press(u.getByTestId("ai-onay-ayrintilar-ac"));
  const dugme = u.getByTestId("odak-konum-tazele");
  const baslat0 = cagrilar("/ai/pro/hazirlik/baslat").length;
  await act(async () => { fireEvent.press(dugme); });
  const baslat = cagrilar("/ai/pro/hazirlik/baslat");
  expect(baslat).toHaveLength(baslat0 + 1);
  expect(baslat[baslat.length - 1][1]).toMatchObject({ model: "petri" });
  expect(u.getByTestId("odak-ozeti")).toBeTruthy(); // pencere kapanmaz (konumTazele: seçim kaybolmaz)
});
