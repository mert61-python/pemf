// Author: mertaygn, cglrgrkn
/**
 * DS-08 (K-d43) — Seans Geçmişi › "Dışa aktar" menüsünde TEK "Klasörü aç": raporlar (Y342) ve seans CSV'leri (Y331) aynı üst klasörde
 * (`~/PEMF Vet`). Yalnız sunucu bu bilgisayardayken çizilir; uzak istemciye yol söylenir. Sonuç her durumda bildirilir. Yeni kaydedilen
 * raporun yanındaki "Klasörü aç" ise doğrudan Raporlar klasörünü açar.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockYanit: unknown = null;
const mockApiPost = jest.fn(async () => mockYanit);
jest.mock("@/services/apiClient", () => ({
  // UX-079 (R243 E:G5-H): boş geçmişte dışa aktarma / klasör düğmeleri GİZLİ → bu kapı en az bir seansla çizer.
  apiGet: jest.fn(async (yol: string) =>
    String(yol).startsWith("/history/?limit") && !String(yol).includes("cursor=") ? [{ id: 1, patient_name: "Tekir", session_date: "2026-11-25", start_time: "10:00", session_status: "completed", operator_email: "a@x.com" }] : [],
  ),
  apiPost: (...a: unknown[]) => (mockApiPost as unknown as (...b: unknown[]) => Promise<unknown>)(...a),
  platformConfirm: jest.fn(async () => false),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ selectedPatient: null }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ isExpert: true, isResearcher: false }) }));
const mockIndir = jest.fn();
jest.mock("@/services/downloadFile", () => ({ downloadFileWithAuth: (...a: unknown[]) => mockIndir(...a) }));
let mockBuMakine = true;
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => mockBuMakine }));
jest.mock("expo-file-system/legacy", () => ({ cacheDirectory: "file:///", downloadAsync: jest.fn(), deleteAsync: jest.fn() }));
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn(async () => false), shareAsync: jest.fn() }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { Platform } from "react-native";

import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";
import { disaAktarMenusunuAc, klasoruAc, pdfIndir } from "./historyScreenRig";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { dilSec } from "@/i18n";

const depo = { setItem: async () => undefined };
const YOL = "C:\\Users\\vet\\PEMF Vet";

beforeEach(() => {
  mockBuMakine = true;
  mockYanit = null;
  mockApiPost.mockClear();
  mockToast.mockReset();
});
afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});

async function ekran() {
  const u = render(<TreatmentHistoryScreen />);
  await act(async () => {});
  return u;
}

it("menüde tek klasör satırı var; üst klasörü açtırır ve yolu söyler", async () => {
  mockYanit = { status: "success", yol: YOL };
  const u = await ekran();
  await disaAktarMenusunuAc(u);
  expect(u.getAllByText("Klasörü aç")).toHaveLength(1);
  expect(u.getByTestId("gecmis-klasor").props.accessibilityLabel).toBe("Raporların ve seans CSV dosyalarının klasörünü bu bilgisayarda aç");
  await act(async () => { fireEvent.press(u.getByTestId("gecmis-klasor")); });
  expect(mockApiPost.mock.calls.map((c) => c.slice(0, 3))).toEqual([["/history/pemf_vet_klasoru/ac", {}, null]]);
  expect(mockToast).toHaveBeenLastCalledWith(`PEMF Vet klasörü açıldı: ${YOL}`, "success");
});

it.each([
  [{ status: "uzak", yol: YOL }, `Dosyalar cihaz bilgisayarında: ${YOL}`, "info"],
  [{ status: "uzak" }, "Dosyalar cihaz bilgisayarında: ", "info"],
  [{ status: "success" }, "PEMF Vet klasörü açıldı: ", "success"],
  [null, "PEMF Vet klasörü açılamadı: bilgisayardan yanıt gelmedi. Yeniden deneyin.", "error"],
])("yanıt %j → %s", async (yanit, ileti, tur) => {
  mockYanit = yanit;
  const u = await ekran();
  await klasoruAc(u);
  expect(mockToast).toHaveBeenLastCalledWith(ileti, tur);
});

it.each([
  [{ status: "success", yol: `${YOL}\\Raporlar` }, `Raporlar klasörü açıldı: ${YOL}\\Raporlar`, "success"],
  [{ status: "uzak", yol: YOL }, `Raporlar cihaz bilgisayarında: ${YOL}`, "info"],
  [null, "Raporlar klasörü açılamadı: bilgisayardan yanıt gelmedi. Yeniden deneyin.", "error"],
])("yeni kaydedilen raporun yanındaki düğme Raporlar klasörünü açar (%j)", async (yanit, ileti, tur) => {
  mockIndir.mockImplementation((_url: string, _ad: string, _toast: unknown, o: { kaydedildi: (ad: string) => void }) => o.kaydedildi("PEMF_Rapor_Tekir.pdf"));
  mockYanit = yanit;
  const u = await ekran();
  await pdfIndir(u);
  await act(async () => { fireEvent.press(u.getByTestId("gecmis-kaydedildi-klasor")); });
  expect(mockApiPost.mock.calls.map((c) => c.slice(0, 3))).toEqual([["/history/raporlar_klasoru/ac", {}, null]]);
  expect(mockToast).toHaveBeenLastCalledWith(ileti, tur);
});

it("KRİTİK (2.4.5 göz R2-41): telefonda, sunucunun adresi daha bulunmamışken de (adres bu cihazı gösterir) klasör satırı yok", async () => {
  const phone = jest.replaceProperty(Platform, "OS", "android");
  const u = await ekran();
  await disaAktarMenusunuAc(u);
  const shown = ["gecmis-disa-pdf", "gecmis-klasor"].map((id) => u.queryByTestId(id) !== null);
  phone.restore();
  expect(shown).toEqual([true, false]);
});

it("telefon / uzak tarayıcıda klasör satırı yok", async () => {
  mockBuMakine = false;
  const u = await ekran();
  await disaAktarMenusunuAc(u);
  expect(u.queryByTestId("gecmis-klasor")).toBeNull();
});

it("EN: etiket ve bildirim İngilizce", async () => {
  __bayrakTestiAyarla(true);
  await act(async () => {
    await dilSec("en", depo);
  });
  mockYanit = { status: "success", yol: YOL };
  const u = await ekran();
  await disaAktarMenusunuAc(u);
  expect(u.getByText("Open folder")).toBeTruthy();
  await klasoruAc(u);
  expect(mockToast).toHaveBeenLastCalledWith(`PEMF Vet folder opened: ${YOL}`, "success");
});
