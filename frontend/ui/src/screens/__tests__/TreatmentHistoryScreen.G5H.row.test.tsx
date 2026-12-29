// Author: mertaygn, cglrgrkn
/**
 * R243 E:G5-H — Seans Geçmişi (TreatmentHistoryScreen): INC-D-29 (telefonda uzun durum etiketi ad / tarih sütununu sıkıştırmaz — satır
 * sarar).
 * ⚠️ Beklenen metinler katalogdan (`i18n.t`); ortak yardımcılar `patientScreenRig`.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});

const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: jest.fn(async () => false),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
const mockNavigate = jest.fn();
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ selectedPatient: null, navigateTo: mockNavigate, setSelectedPatient: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
let mockOpEposta = "a@x.com";
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: mockOpEposta, operators: [], kimlikDbOkunamiyor: false }),
}));
let mockKip: { userMode: string; isExpert: boolean; isResearcher: boolean } = { userMode: "veterinarian", isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));
jest.mock("@/services/downloadFile", () => ({ downloadFileWithAuth: jest.fn() }));
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => true }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));
jest.mock("expo-file-system/legacy", () => ({ cacheDirectory: "file:///", downloadAsync: jest.fn(), deleteAsync: jest.fn() }));
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn(async () => false), shareAsync: jest.fn() }));

import { act, render, waitFor } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";

import { NAME_MIN_WIDTH } from "@/components/domain/SessionHistoryRow";
import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";
import { VET, ata, stil, type Dugum, type Kip } from "./patientScreenRig";

const SEANS = (id: number, ad: string, ek: Record<string, unknown> = {}) => ({
  id, patient_name: ad, session_date: "2026-11-25", start_time: "10:00", session_status: "completed", operator_email: "a@x.com",
  treatment_mode: "Manuel", target_condition: "", duration_minutes: 5, frequency_hz: 10, intensity_mt: null, patient_notes: "", ...ek,
});

function api(liste: unknown[] | null) {
  mockApiGet.mockReset();
  mockApiGet.mockImplementation(async (yol: string) =>
    yol === "/history/statistics" ? { total_sessions: liste ? liste.length : 0 } : liste,
  );
}

async function ekran(liste: unknown[] | null, kip: Kip = VET) {
  mockKip = kip;
  api(liste);
  const u = render(<TreatmentHistoryScreen />);
  await waitFor(() => expect(mockApiGet).toHaveBeenCalled());
  await act(async () => {});
  return u;
}

beforeEach(() => {
  mockKip = VET;
  mockOpEposta = "a@x.com";
  mockNavigate.mockClear();
});

describe("INC-D-29 — uzun durum etiketi ad / tarih sütununu sıkıştırmaz", () => {
  it("KRİTİK: seans kartı satırı SARAR — ad sütunu tabanlı (flex: 1 değil); durum bloğu sığmazsa alt satıra, tam genişliğe dek", async () => {
    const u = await ekran([SEANS(7, "Boncuk Prenses", { session_status: "emergency_stopped", durdurma_nedeni: "uyku" })]);
    await waitFor(() => expect(u.getAllByText("Boncuk Prenses").length).toBeGreaterThan(0));
    const ad = u.getAllByText("Boncuk Prenses")[0] as unknown as Dugum;
    const sutun = ata(ad, (s) => s.minWidth === NAME_MIN_WIDTH);
    expect(sutun).not.toBeNull();
    const s = stil(sutun!);
    expect(s.flex).toBeUndefined(); // flex: 1 (taban 0) adı sıfıra sıkıştırıyordu
    expect([s.flexBasis, s.flexGrow, s.flexShrink]).toEqual([NAME_MIN_WIDTH, 1, 1]);
    const satir = ata(sutun!.parent!, (x) => x.flexDirection === "row" && x.justifyContent === "space-between");
    expect(satir && stil(satir).flexWrap).toBe("wrap");
    const etiket = u.getByText(/Acil Durduruldu/) as unknown as Dugum;
    const sag = ata(etiket, (x) => x.marginLeft === "auto");
    // GK6 YENİ-A21: blok kendi içinde sarmaz (⋮ alt satıra düşüyordu); sığmayan yazı blokta iki satıra iner.
    expect(sag && [stil(sag).maxWidth, stil(sag).flexWrap]).toEqual(["100%", "nowrap"]);
    expect(NAME_MIN_WIDTH).toBeGreaterThanOrEqual(150);
  });
});

describe("BG2 — aynı adlı iki hayvanın satırları", () => {
  it("KRİTİK: sunucu sahibi verdiyse satırda ve sesli adda yazar; vermediyse (eski sunucu) satır eskisi gibi", async () => {
    const u = await ekran([SEANS(1, "Zeytin", { patient_owner: "Ayşe Deneme" }), SEANS(2, "Zeytin", { patient_owner: "Murat Kaya" }), SEANS(3, "Zeytin")]);
    await waitFor(() => expect(u.getAllByText("Zeytin")).toHaveLength(3));
    expect(u.getByTestId("gecmis-sahip-1").props.children).toBe("Sahip: Ayşe Deneme");
    expect(u.getByTestId("gecmis-ac-2").props.accessibilityLabel).toContain("Zeytin, Sahip: Murat Kaya");
    expect(u.queryByTestId("gecmis-sahip-3")).toBeNull();
    expect(u.getByTestId("gecmis-ac-3").props.accessibilityLabel).not.toContain("Sahip");
  });
});
