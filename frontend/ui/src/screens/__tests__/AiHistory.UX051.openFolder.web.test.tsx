// Author: mertaygn, cglrgrkn
/**
 * UX-051 (S, UX3 doğrulandı — yalnız bilgisayar) — ev sahibi "Sonucu paylaş (PDF)"a bastı: "Raporlar klasörüne kaydedildi … Seans Geçmişi'ndeki
 * «Raporlar klasörü» ile açın" — ev sahibi profilinde Seans Geçmişi YOK, dosyayı bulamıyor. Artık bilgisayarda ileti başka profilin ekranını ANMAZ
 * ("Raporlar klasörüne kaydedildi: <ad>") ve kaydın yanında [📂 Klasörü aç] çıkar (var olan uç `/history/raporlar_klasoru/ac`). [Dosyayı aç] için
 * dosya açan uç YOK (history_router tablo dışı — K-d23). Telefonda sistem paylaş penceresi AYNEN (dosyaIndir native dalı).
 * `downloadFileWithAuth` 4. parametresi (`kaydedildi`) verilmezse eski ileti AYNEN (Seans Geçmişi kendi yüzeyinde doğru).
 * SAHTE: fetch (backend bu makinede, kaydet=1 yanıtı) · apiPost · toast köprüsü.
 */
const mockApiGet = jest.fn();
const mockApiPost = jest.fn();
const mockToast = jest.fn();
const mockIndir = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({ "X-API-Key": "k" })),
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: (...a: unknown[]) => mockToast(...a) }));
// Hizmetin kendisi `services/__tests__/downloadFile.UX051.saved.test.ts`te; burada ekranın 4. parametreyle ne yaptığı ölçülür.
jest.mock("@/services/downloadFile", () => ({ downloadFileWithAuth: (...a: unknown[]) => mockIndir(...a), backendBuMakinede: () => true }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "pet_owner", isExpert: false, isResearcher: false }),
}));

import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";

const kayit = { id: 7, created_at: "2026-09-09T11:53:00", mode: "pet_owner", module_id: "landmark", module_label: "Ağrı Analizi (FGS)",
  patient_name: "Mia", operator_email: "a@x.com", input_type: "image", result_summary: "özet-7" };

// Ürünün `Button`'ı aynı düğmeye 400 ms içindeki ikinci basışı yutar → her okumada saat ilerler (gerçek bekleme yok).
let clock = 0;
beforeEach(() => {
  clock = Date.now();
  jest.spyOn(Date, "now").mockImplementation(() => (clock += 1000));
});
afterEach(() => { jest.mocked(Date.now).mockRestore(); });
beforeEach(() => {
  mockApiGet.mockReset().mockImplementation(async (yol: string, fb: unknown) => (String(yol).startsWith("/ai/log") ? { status: "success", data: [kayit] } : fb));
  mockApiPost.mockReset().mockResolvedValue({ status: "success", yol: "C:\\Kullanici\\PEMF Vet\\Raporlar" });
  mockToast.mockReset();
  // gerçek hizmetin masaüstü dalı gibi: dosya kaydedildi → 4. parametrenin `kaydedildi`i çağrılır
  mockIndir.mockReset().mockImplementation(async (_u: string, _a: string, _t: unknown, s?: { kaydedildi?: (ad: string) => void }) => {
    s?.kaydedildi?.("PEMF_AI_Mia_7.pdf");
  });
});

async function paylasildi() {
  const u = render(<AiHistoryScreen />);
  await act(async () => {});
  if (!u.queryByTestId("ai-paylas-7")) await act(async () => { fireEvent.press(u.getByText("özet-7")); });
  expect(u.queryByTestId("ai-klasoru-ac-7")).toBeNull(); // kayıttan ÖNCE yok
  await act(async () => {
    fireEvent.press(u.getByTestId("ai-paylas-7"));
  });
  return u;
}

it("KRITIK UX-051: bilgisayarda paylaş → ileti Seans Geçmişi'ni ANMAZ; kaydın yanında [Klasörü aç] çıkar ve Raporlar klasörünü açar", async () => {
  const u = await paylasildi();
  expect(mockIndir.mock.calls[0][3]).toEqual(expect.objectContaining({ kaydedildi: expect.any(Function) }));
  expect(mockToast).toHaveBeenCalledWith("Raporlar klasörüne kaydedildi: PEMF_AI_Mia_7.pdf", "success");
  expect(mockToast.mock.calls.map((c) => String(c[0])).join(" ")).not.toMatch(/Seans Geçmişi/);
  await act(async () => {
    fireEvent.press(u.getByTestId("ai-klasoru-ac-7"));
  });
  expect(mockApiPost).toHaveBeenCalledWith("/history/raporlar_klasoru/ac", {}, null, expect.anything());
  await waitFor(() => expect(mockToast).toHaveBeenLastCalledWith("Raporlar klasörü açıldı: C:\\Kullanici\\PEMF Vet\\Raporlar", "success"));
});

it("UX-051: klasör uzak makinedeyse yolu söyler, açılamazsa hata — sessiz düşme yok", async () => {
  const u = await paylasildi();
  mockApiPost.mockResolvedValueOnce({ status: "uzak", yol: "D:\\Raporlar" });
  await act(async () => {
    fireEvent.press(u.getByTestId("ai-klasoru-ac-7"));
  });
  expect(mockToast).toHaveBeenLastCalledWith("Raporlar cihaz bilgisayarında: D:\\Raporlar", "info");
  mockApiPost.mockResolvedValueOnce(null);
  await act(async () => {
    fireEvent.press(u.getByTestId("ai-klasoru-ac-7"));
  });
  expect(mockToast).toHaveBeenLastCalledWith("Raporlar klasörü açılamadı: bilgisayardan yanıt gelmedi. Yeniden deneyin.", "error");
});

it("UX-051: sunucu yolu vermezse ileti yine çıkar (boş yol, çökme yok)", async () => {
  const u = await paylasildi();
  mockApiPost.mockResolvedValueOnce({ status: "success" });
  await act(async () => {
    fireEvent.press(u.getByTestId("ai-klasoru-ac-7"));
  });
  expect(mockToast).toHaveBeenLastCalledWith("Raporlar klasörü açıldı: ", "success");
  mockApiPost.mockResolvedValueOnce({ status: "uzak" });
  await act(async () => {
    fireEvent.press(u.getByTestId("ai-klasoru-ac-7"));
  });
  expect(mockToast).toHaveBeenLastCalledWith("Raporlar cihaz bilgisayarında: ", "info");
});
