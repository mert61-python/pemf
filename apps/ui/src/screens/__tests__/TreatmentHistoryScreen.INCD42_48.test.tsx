// Author: mertaygn, cglrgrkn
/**
 * R243 D:G5b-4b — Seans Geçmişi (TreatmentHistoryScreen) boş-liste kolları:
 *  - INC-D-42 (E-G5H-1 Geçmiş kolu): Seç → tümü sil → liste BOŞ → Seç kipi KAPANIR; sonraki seans (canlı bitiş tazelemesi) seçim kipinde GELMEZ.
 *  - INC-D-48 (R4a-7 VG-1): liste boşken iki klasör düğmesi GÖRÜNÜR (klasörlerde hasta dosyası olabilir); seçim / CSV / PDF gizli kalır.
 *  - INC-D-48 (R4a-7 TD-2): "Kontrol'e giremeyen profil" kolu ULAŞILAMAZ — ev sahibinin Geçmiş'inde seanslar sekmesi hiç yok
 *    (`gecmisSekmeleri`); bileşendeki `canAccess` koşulu yalnız savunma katmanıdır.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});

const mockApiGet = jest.fn();
const mockApiPost = jest.fn();
const mockConfirm = jest.fn(async () => true);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformConfirm: (...a: unknown[]) => (mockConfirm as (...x: unknown[]) => Promise<boolean>)(...a),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ selectedPatient: null, navigateTo: jest.fn(), setSelectedPatient: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
let mockKip: { userMode: string; isExpert: boolean; isResearcher: boolean } = { userMode: "veterinarian", isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));
let mockCanli: { activeTreatment?: { isActive: boolean } } | null = null;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: mockCanli }) }));
jest.mock("@/services/dosyaIndir", () => ({ downloadFileWithAuth: jest.fn() }));
let mockBuMakine = true;
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => mockBuMakine }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));
jest.mock("expo-file-system/legacy", () => ({ cacheDirectory: "file:///", downloadAsync: jest.fn(), deleteAsync: jest.fn() }));
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn(async () => false), shareAsync: jest.fn() }));

import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";

import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";
import { gecmisSekmeleri } from "@/config/access";
import { SAHIP, VET } from "./hastaEkraniAparati";
import { disaAktarMenusunuAc, klasoruAc } from "./gecmisEkraniAparati";

const SEANS = (id: number, ad: string) => ({
  id, patient_name: ad, session_date: "2026-11-25", start_time: "10:00", session_status: "completed", operator_email: "a@x.com",
  treatment_mode: "Manuel", target_condition: "", duration_minutes: 5, frequency_hz: 10, intensity_mt: null, patient_notes: "",
});

let mockListe: unknown[] = [];
beforeEach(() => {
  mockKip = VET;
  mockCanli = null;
  mockBuMakine = true;
  mockApiGet.mockReset();
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/history/statistics" ? { total_sessions: mockListe.length } : mockListe));
  mockApiPost.mockReset();
  mockApiPost.mockImplementation(async (yol: string) => (yol === "/history/delete_bulk" ? { status: "success", silinen: 1 } : { status: "success" }));
  mockConfirm.mockClear();
});

async function ekran(liste: unknown[]) {
  mockListe = liste;
  const u = render(<TreatmentHistoryScreen />);
  await waitFor(() => expect(mockApiGet).toHaveBeenCalled());
  await act(async () => {});
  return u;
}

describe("INC-D-42 — liste boşalınca Seç kipi kapanır (SIRA)", () => {
  it("KRİTİK: Seç → tümü sil → boş → yeni seans canlı tazelemeyle gelir → seçim kipinde DEĞİL (onay kutusu / seçim çubuğu yok)", async () => {
    const u = await ekran([SEANS(1, "Tekir")]);
    await waitFor(() => expect(u.getAllByText("Tekir").length).toBeGreaterThan(0));
    fireEvent.press(u.getByTestId("gecmis-secim-kipi"));
    fireEvent.press(u.getByTestId("gecmis-secim-1"));
    // silmeden sonra sunucu boş liste döner
    mockListe = [];
    await act(async () => {
      fireEvent.press(u.getByTestId("gecmis-secim-cubugu-sil"));
    });
    await act(async () => {});
    expect(mockApiPost).toHaveBeenCalledWith("/history/delete_bulk", expect.anything(), expect.anything());
    expect(u.getByText(i18n.t("seans.gecmis.kayitYok"))).toBeTruthy(); // ARA DOĞRULAMA: liste gerçekten boşaldı
    // başka cihazda biten seans: canlı veride AKTİF → BİTTİ geçişi listeyi sessiz tazeler (İstem 110 R1)
    mockListe = [SEANS(2, "Pamuk")];
    mockCanli = { activeTreatment: { isActive: true } };
    u.rerender(<TreatmentHistoryScreen />);
    await act(async () => {});
    mockCanli = { activeTreatment: { isActive: false } };
    u.rerender(<TreatmentHistoryScreen />);
    await waitFor(() => expect(u.getAllByText("Pamuk").length).toBeGreaterThan(0));
    expect(u.queryByTestId("gecmis-secim-2")).toBeNull();
    expect(u.queryByTestId("gecmis-secim-cubugu")).toBeNull();
    expect(u.getByText(i18n.t("hasta.liste.sec"))).toBeTruthy(); // Seç düğmesi kapalı kip metnini taşır
  });

  it("KARŞIT: liste DOLUYKEN kip kendiliğinden kapanmaz (yalnız boşalınca)", async () => {
    const u = await ekran([SEANS(1, "Tekir"), SEANS(2, "Pamuk")]);
    await waitFor(() => expect(u.getAllByText("Tekir").length).toBeGreaterThan(0));
    fireEvent.press(u.getByTestId("gecmis-secim-kipi"));
    await act(async () => {});
    expect(u.queryByTestId("gecmis-secim-cubugu")).not.toBeNull();
    expect(u.queryByTestId("gecmis-secim-1")).not.toBeNull();
  });
});

describe("INC-D-48 — boş geçmişte klasör düğmeleri KALIR", () => {
  it("KRİTİK: hiç seans yokken iki klasör düğmesi görünür ve uçlarına gider; seçim / CSV / PDF gizli", async () => {
    const u = await ekran([]);
    expect(u.getByText(i18n.t("seans.gecmis.kayitYok"))).toBeTruthy();
    expect(u.queryByTestId("gecmis-secim-kipi")).toBeNull();
    expect(u.queryByTestId("gecmis-disa-aktar")).not.toBeNull(); // boşken de klasörler için menü düğmesi VAR
    await disaAktarMenusunuAc(u);
    for (const k of ["gecmis-disa-pdf", "gecmis-disa-csv"]) expect([k, u.queryByTestId(k)]).toEqual([k, null]);
    await klasoruAc(u, "csv");
    await klasoruAc(u, "rapor");
    expect(mockApiPost).toHaveBeenCalledWith("/history/seans_csv_klasoru/ac", {}, null);
    expect(mockApiPost).toHaveBeenCalledWith("/history/raporlar_klasoru/ac", {}, null);
  });

  it("KARŞIT: uzak istemcide (backend bu makinede değil) klasör düğmesi boşken de YOK (Y331 / Y342 AYNEN)", async () => {
    mockBuMakine = false;
    const u = await ekran([]);
    expect(u.queryByTestId("gecmis-disa-aktar")).toBeNull(); // boş + uzak: menüde gösterecek satır yok → düğme de yok
    expect(u.queryByTestId("gecmis-csv-klasoru")).toBeNull();
    expect(u.queryByTestId("gecmis-rapor-klasoru")).toBeNull();
  });

  it("TD-2: ev sahibinin Geçmiş'inde seanslar sekmesi YOK — 'Kontrol'e giremeyen profil' boş durumu ulaşılamaz (savunma katmanı)", async () => {
    expect(gecmisSekmeleri("pet_owner")).not.toContain("seanslar");
    expect(gecmisSekmeleri("veterinarian")).toContain("seanslar");
    expect(gecmisSekmeleri("researcher")).toContain("seanslar");
    // savunma katmanı: ekran yine de doğrudan çizilirse Kontrol düğmesi çıkmaz (koşul kalır)
    mockKip = SAHIP;
    const u = await ekran([]);
    expect(u.queryByTestId("gecmis-bos-kontrol")).toBeNull();
  });
});
