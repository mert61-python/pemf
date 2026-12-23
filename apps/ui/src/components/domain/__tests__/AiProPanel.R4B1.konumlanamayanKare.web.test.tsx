// Author: mertaygn, cglrgrkn
/**
 * R4-B.1 (2.4.2 R4 mercek B, ORTA) — TE-9 düzeltmesinin eksiği: araya TEK konumlanamayan kare girince kapatılan öneri kendiliğinden açılıyordu.
 * KÖK: sunucu konumlanamayan / kalitesi kalan karede hedefi (0, 0, 0) yayar (`ai_router._kalite_engel_sonucu`); panel bunu KONUM sayıp
 * ≥ 20 mm "taşındı" kararıyla bastırmayı kaldırıyordu → sonraki "bulundu" karede öneri yeniden açılıyordu (kabin petri karelerinin çoğu bir
 * kapıda kaldığı için SIK yol). SÖZLEŞME: konum YALNIZ bulunan karede okunur (web: WS karesinin kendi `detected`'i — /status'un gecikmiş
 * "konumlandı"sı sayılmaz; mobil: HTTP yanıtı); bilinmeyen konum bastırmayı KALDIRMAZ; anlamlı kaydırma (KP10) AYNEN. Düzen R4 sondası
 * `ZINCIR\R242\r4\bulgular\B_sonda\te9.test.tsx` (= `AiProPanel.TE9…web` düzeni).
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

import { AiProPanel, ONERI_YENIDEN_ACILMA_MM } from "@/components/domain/AiProPanel";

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


it("R4-B.1 KRİTİK: konum HİÇ değişmedi, arada TEK kare konumlanamadı (sunucu hedefi 0,0,0 yayar) → öneri kendiliğinden AÇILMAZ", async () => {
  const u = await oneriPenceresi();
  const oneri0 = cagrilar("/ai/pro/propose").length;
  await kapatVeAyniYerde(u);
  expect(cagrilar("/ai/pro/propose").length).toBe(oneri0);
  expect(u.getByTestId("aipro-oneri-kapatildi")).toBeTruthy(); // bastırma etkin
  // kalite / kapı bir kareyi geçirmedi: ai_router `_kalite_engel_sonucu` → (False, 0,0,0) → WS target {0,0,0}
  mockDurum = { ...LOKAL, localized: false };
  mockAiVision = { detected: false, reliability: 0, target: { x: 0, y: 0, z: 0 } };
  await ilerle(3000, 1500);
  mockDurum = { ...LOKAL };
  mockAiVision = { detected: true, reliability: 0.9, target: { ...KONUM } }; // hedef AYNI yerde yeniden bulundu
  await ilerle(9000, 3000);
  expect(cagrilar("/ai/pro/propose").length).toBe(oneri0);
  expect(u.queryByTestId("odak-ozeti")).toBeNull();
});
it("R4-B.1 KARŞIT: ara kare hedefi TAŞIMIYORSA (target yok) aynı akış bastırılmış kalır", async () => {
  const u = await oneriPenceresi();
  const oneri0 = cagrilar("/ai/pro/propose").length;
  await kapatVeAyniYerde(u);
  mockDurum = { ...LOKAL, localized: false };
  mockAiVision = { detected: false, reliability: 0 };
  await ilerle(3000, 1500);
  mockDurum = { ...LOKAL };
  mockAiVision = { detected: true, reliability: 0.9, target: { ...KONUM } };
  await ilerle(9000, 3000);
  expect(cagrilar("/ai/pro/propose").length).toBe(oneri0);
});

it("R4-B.1 GEÇ GELEN VERİ: status hâlâ 'konumlandı' derken WS karesi konumlanamadı (0,0,0) → konum SAYILMAZ, öneri AÇILMAZ", async () => {
  const u = await oneriPenceresi();
  const oneri0 = cagrilar("/ai/pro/propose").length;
  await kapatVeAyniYerde(u);
  mockDurum = { ...LOKAL }; // /status yoklaması bir önceki karenin "localized" bilgisini taşıyor (sıra: WS önce, status sonra)
  mockAiVision = { detected: false, reliability: 0, target: { x: 0, y: 0, z: 0 } };
  await ilerle(3000, 1500);
  mockAiVision = { detected: true, reliability: 0.9, target: { ...KONUM } };
  await ilerle(9000, 3000);
  expect(cagrilar("/ai/pro/propose").length).toBe(oneri0);
  expect(u.getByTestId("aipro-oneri-kapatildi")).toBeTruthy();
});
it("R4-B.1 KARŞIT: konum ANLAMLI değişince (bulunan karede) öneri yine kendiliğinden açılır (KP10 kaydırma AYNEN)", async () => {
  const u = await oneriPenceresi();
  const oneri0 = cagrilar("/ai/pro/propose").length;
  await kapatVeAyniYerde(u);
  mockAiVision = { detected: false, reliability: 0, target: { x: 0, y: 0, z: 0 } };
  await ilerle(3000, 1500);
  mockAiVision = { detected: true, reliability: 0.9, target: { ...KONUM, x: KONUM.x + ONERI_YENIDEN_ACILMA_MM + 1 } };
  await ilerle(9000, 3000);
  expect(cagrilar("/ai/pro/propose").length).toBeGreaterThan(oneri0);
});

// INC-B-6 (erken inceleme B:G2b, G2b-R4B1-1): son BULUNAN konum saklanmıyordu — X'e konumlanamayan karede basılınca (öneri gelince
// hazırlık durur, son WS karesi kapıda kalmış olabilir; `konumTazele` zaman aşımı) kapatılan önerinin konumu null kaydediliyor, KP10
// (plaka ≥ ONERI_YENIDEN_ACILMA_MM kaydırılınca öneri kendiliğinden açılır) o kapatma için HİÇ işlemiyordu. SÖZLEŞME: kapatmada SON
// BULUNAN konum kaydedilir (konumlanamayan kare onu silmez); bastırma kararı "şimdiki" konumu yine yalnız bulunan karede okur (R4-B.1 AYNEN).
async function kapatKonumlanamayanKarede(u: ReturnType<typeof render>) {
  mockAiVision = { detected: false, reliability: 0, target: { x: 0, y: 0, z: 0 } }; // son WS karesi kapıda kaldı
  await ilerle(3000, 1500); // yoklama yeniden çizer → panel bu kareyi görür
  await act(async () => { fireEvent.press(u.getByLabelText("Kapat")); });
  await ilerle(3000, 1500);
}
it("INC-B-6 KRİTİK: X konumlanamayan karede basıldı, sonra plaka ≥ 20 mm kaydırıldı → öneri kendiliğinden AÇILIR (KP10)", async () => {
  const u = await oneriPenceresi();
  const oneri0 = cagrilar("/ai/pro/propose").length;
  await kapatKonumlanamayanKarede(u);
  mockDurum = { ...LOKAL };
  mockAiVision = { detected: true, reliability: 0.9, target: { ...KONUM, x: KONUM.x + ONERI_YENIDEN_ACILMA_MM + 1 } };
  await ilerle(15000, 3000);
  expect(cagrilar("/ai/pro/propose").length).toBeGreaterThan(oneri0);
});
it("INC-B-6 KARŞIT: X konumlanamayan karede basıldı, hedef AYNI yerde bulundu → bastırma KALIR (son bulunan konum kaydedildi)", async () => {
  const u = await oneriPenceresi();
  const oneri0 = cagrilar("/ai/pro/propose").length;
  await kapatKonumlanamayanKarede(u);
  mockDurum = { ...LOKAL };
  mockAiVision = { detected: true, reliability: 0.9, target: { ...KONUM, x: KONUM.x + ONERI_YENIDEN_ACILMA_MM - 1 } };
  await ilerle(15000, 3000);
  expect(cagrilar("/ai/pro/propose").length).toBe(oneri0);
  expect(u.getByTestId("aipro-oneri-kapatildi")).toBeTruthy();
});
