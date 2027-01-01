/**
 * KT1c (istem 89 · Y411; sahip 04-12 12:2x Y410'a "eklensin"): geçmiş LİSTESİ satırında başlatma türü rozeti.
 * Eskiden (995bf7c9) tür yalnız seans DETAYI ve PDF'te görünüyordu; liste satırı söylemiyordu.
 *
 * Sözleşme: sunucu `/history/` öğesinde `baslatma_turu` (toplu / bobin / otomatik / ai_pro; eski kayıtta null) +
 * `bobin_ayar_araligi` (yalnız bobin ayarlıda). Rozet: "Toplu" / "Bobin ayarlı" / "AI Pro" / "Otomatik"; bobin ayarlıysa yanında
 * değer aralığı ipucu (detay ve PDF'le aynı biçim). Eski / tanınmayan kayıtta rozet YOK (boş, hata değil).
 * Düzen `ODD_B4-TreatmentHistory-unownedExample` ile aynı.
 */
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api" } }));
jest.mock("@/services/downloadFile", () => ({ downloadFileWithAuth: jest.fn(), backendBuMakinede: () => false }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/components/domain/SessionDetailModal", () => ({ SessionDetailModal: () => null }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));

import React from "react";
import { act, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";

const ARALIK = { frequency: [76, 107], duty: [20, 30], phase: [0, 90], duration_minutes: [1, 3] };

const seans = (id: number, ek: Record<string, unknown> = {}) => ({
  id, patient_name: `Hasta-${id}`, session_status: "completed", operator_email: "v@x.com", patient_notes: "",
  session_date: "2026-12-04", start_time: "12:30:00", treatment_mode: "Manuel", duration_minutes: 3, frequency_hz: 100, ...ek,
});

async function ekran(liste: unknown[]) {
  mockApiGet.mockImplementationOnce(async () => liste);
  const u = render(<TreatmentHistoryScreen />);
  await act(async () => {});
  return u;
}

const satir = (u: ReturnType<typeof render>, id: number) => within(u.getByTestId(`gecmis-ac-${id}`));
const rozet = (u: ReturnType<typeof render>, id: number) => within(u.getByTestId(`gecmis-baslatma-${id}`));

beforeEach(() => {
  mockApiGet.mockReset();
  mockApiGet.mockResolvedValue([]);
});
afterEach(async () => {
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

it("KRİTİK: bobin ayarlı seans 'Bobin ayarlı' rozeti + değer aralığı ipucu; toplu seans 'Toplu' (ipucu YOK)", async () => {
  const u = await ekran([
    seans(1, { baslatma_turu: "bobin", bobin_ayar_araligi: ARALIK }),
    seans(2, { baslatma_turu: "toplu", bobin_ayar_araligi: null }),
  ]);
  expect(rozet(u, 1).getByText("Bobin ayarlı")).toBeTruthy();
  expect(rozet(u, 1).getByText("76–107 Hz · Duty %20–30 · 0–90° · 1–3 dk")).toBeTruthy();
  expect(rozet(u, 2).getByText("Toplu")).toBeTruthy();
  expect(rozet(u, 2).queryByText(/Hz ·/)).toBeNull();
  expect(rozet(u, 1).queryByText("Toplu")).toBeNull();
  expect(rozet(u, 2).queryByText("Bobin ayarlı")).toBeNull();
});

it("KRİTİK: Otomatik ve AI Pro seansları kendi rozetiyle; türler karışmaz", async () => {
  const u = await ekran([
    seans(3, { baslatma_turu: "otomatik", treatment_mode: "Otomatik" }),
    seans(4, { baslatma_turu: "ai_pro", treatment_mode: "AI Pro · Gemini · Böbrek" }),
  ]);
  // GK6 YENİ-B3: türün adı mod yazısının başında olduğundan ayrıca yazılmaz ("Otomatik · Otomatik" okunuyordu).
  expect(satir(u, 3).getAllByText(/Otomatik/)).toHaveLength(1);
  expect(satir(u, 3).queryByText(/AI Pro/)).toBeNull();
  expect(satir(u, 4).getAllByText(/AI Pro/)).toHaveLength(1);
  expect(satir(u, 4).queryByText(/Otomatik/)).toBeNull();
});

it("KARŞIT: eski kayıt (alan yok / null / tanınmayan) rozetsiz — satır yine çizilir, hata yok", async () => {
  const u = await ekran([
    seans(5),
    seans(6, { baslatma_turu: null, bobin_ayar_araligi: null }),
    seans(7, { baslatma_turu: "hepsi" }),
  ]);
  for (const id of [5, 6, 7]) {
    expect(u.queryByTestId(`gecmis-baslatma-${id}`)).toBeNull();
    expect(u.getByText(`Hasta-${id}`)).toBeTruthy();
  }
});

it("KARŞIT: bobin ayarlı ama aralık yok (bozuk kayıt) → rozet var, ipucu uydurulmaz; toplu türde gelen aralık gösterilmez", async () => {
  const u = await ekran([
    seans(8, { baslatma_turu: "bobin", bobin_ayar_araligi: null }),
    seans(9, { baslatma_turu: "toplu", bobin_ayar_araligi: ARALIK }),
  ]);
  expect(rozet(u, 8).getByText("Bobin ayarlı")).toBeTruthy();
  expect(rozet(u, 8).queryByText(/Hz ·/)).toBeNull();
  expect(rozet(u, 9).getByText("Toplu")).toBeTruthy();
  expect(rozet(u, 9).queryByText(/Hz ·/)).toBeNull();
});

it("İngilizce: rozetler ve ipucu EN katalogdan", async () => {
  await act(async () => {
    await i18n.changeLanguage("en");
  });
  const u = await ekran([
    seans(1, { baslatma_turu: "bobin", bobin_ayar_araligi: ARALIK }),
    seans(2, { baslatma_turu: "toplu" }),
    seans(3, { baslatma_turu: "otomatik", treatment_mode: "Otomatik" }),
    seans(4, { baslatma_turu: "ai_pro", treatment_mode: "AI Pro · Gemini · Böbrek" }),
  ]);
  expect(rozet(u, 1).getByText("Coil settings")).toBeTruthy();
  expect(rozet(u, 1).getByText("76–107 Hz · Duty 20–30% · 0–90° · 1–3 min")).toBeTruthy();
  expect(rozet(u, 2).getByText("Bulk")).toBeTruthy();
  expect(satir(u, 3).getAllByText(/Automatic/)).toHaveLength(1);
  expect(satir(u, 4).getAllByText(/AI Pro/)).toHaveLength(1);
});
