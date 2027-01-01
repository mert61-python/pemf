// Author: mertaygn, cglrgrkn
/**
 * KA KP14 (istem 112 · Y476): durma nedeni ZİNCİRİ — plaka kaydı / doğrulanamadı / hedef kaybı durdurmasından SONRA operatör seansı Durdur'la
 * kapattıysa geçmiş kartında ve detayda "Durduruldu (plaka kaydı → kullanıcı durdurdu)" (backend `session_parameters.kapanis_nedeni`, PDF / CSV
 * ile AYNI kaynak ve etiket). Kapanış yoksa bugünkü metin AYNEN; bilinmeyen kapanış kodu zincire eklenmez. ⚠️ Beklenen metinler BURADA sabit.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});

let mockSeanslar: unknown = [];
let mockDetay: unknown = null;
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) => (/\/details$/.test(yol) ? mockDetay : mockSeanslar)),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: jest.fn(async () => false),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null }) }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ selectedPatient: null }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ isExpert: false, isResearcher: false }) }));
jest.mock("@/services/downloadFile", () => ({ downloadFileWithAuth: jest.fn() }));
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => false }));
jest.mock("expo-file-system/legacy", () => ({ cacheDirectory: "file:///", downloadAsync: jest.fn(), deleteAsync: jest.fn() }));
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn(async () => false), shareAsync: jest.fn() }));

import { act, render, waitFor } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";

import { SessionDetailModal } from "@/components/domain/SessionDetailModal";
import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { dilSec } from "@/i18n";
import { nedenliDurum } from "@/utils/sessionValueTag";

const depo = { setItem: async () => undefined };

afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});
async function enYap() {
  __bayrakTestiAyarla(true);
  await act(async () => {
    await dilSec("en", depo);
  });
}

const KAYIT = (id: number, ek: Record<string, unknown> = {}) => ({
  id,
  patient_name: `Hasta${id}`,
  session_date: "2026-11-25",
  start_time: "13:06",
  session_status: "stopped",
  operator_email: "a@x.com",
  treatment_mode: "AI Pro · Petri Kuyu · Kuyu D3",
  target_condition: "Kuyu D3",
  duration_minutes: 1,
  frequency_hz: 10,
  intensity_mt: 1.43,
  patient_notes: "",
  ...ek,
});

describe("nedenliDurum zinciri", () => {
  it("KRİTİK: kapanış 'operator' → zincir; kapanış yok / bilinmeyen → bugünkü metin; nedensiz → yalın", () => {
    expect(nedenliDurum(i18n.t, "Durduruldu", "plaka_kaydi", "operator")).toBe("Durduruldu (plaka kaydı → kullanıcı durdurdu)");
    expect(nedenliDurum(i18n.t, "Durduruldu", "hedef_kaybi", "operator")).toBe("Durduruldu (hedef kaybı → kullanıcı durdurdu)");
    for (const yok of [undefined, null, "", "uydurma"]) {
      expect(nedenliDurum(i18n.t, "Durduruldu", "plaka_kaydi", yok)).toBe("Durduruldu (plaka kaydı)");
    }
    expect(nedenliDurum(i18n.t, "Durduruldu", null, "operator")).toBe("Durduruldu");
  });
});

describe("TreatmentHistoryScreen kartı", () => {
  beforeEach(() => {
    mockSeanslar = [
      KAYIT(1, { patient_name: "PetriZincir", durdurma_nedeni: "plaka_kaydi", kapanis_nedeni: "operator" }),
      KAYIT(2, { patient_name: "PetriYalin", durdurma_nedeni: "plaka_kaydi", kapanis_nedeni: null }),
      KAYIT(3, { patient_name: "Tuhaf", session_status: "tuhaf_durum", durdurma_nedeni: "plaka_kaydi", kapanis_nedeni: "operator" }),
    ];
  });
  const ekran = async () => {
    const u = render(<TreatmentHistoryScreen />);
    await waitFor(() => expect(u.getAllByText(/PetriZincir/).length).toBeGreaterThan(0));
    return u;
  };

  it("KRİTİK TR: kart 'Durduruldu (plaka kaydı → kullanıcı durdurdu)'; kapanışsız seans AYNEN", async () => {
    const u = await ekran();
    expect(u.getAllByText("Durduruldu (plaka kaydı → kullanıcı durdurdu)").length).toBe(1);
    expect(u.getAllByText("Durduruldu (plaka kaydı)").length).toBe(1);
    expect(u.getAllByText("Tuhaf_durum").length).toBe(1); // bilinmeyen durum ham (baş harfi büyük) — zincir eklenmez
  });

  it("EN: 'Stopped (plate moved → stopped by the operator)'", async () => {
    await enYap();
    const u = await ekran();
    expect(u.getAllByText("Stopped (plate moved → stopped by the operator)").length).toBe(1);
    expect(u.getAllByText("Stopped (plate moved)").length).toBe(1);
  });
});

describe("SessionDetailModal", () => {
  const ac = async (kapanis: string | null, durum = "stopped") => {
    mockDetay = {
      session: {
        ...KAYIT(7, { patient_name: "PetriT8", session_status: durum }), end_time: "13:09", operator_name: "Dr. A", durdurma_nedeni: "hedef_kaybi",
        kapanis_nedeni: kapanis,
      },
      coil_runs: [],
      sensor_samples: [],
    };
    const u = render(<SessionDetailModal visible sessionId={7} onClose={() => {}} />);
    await waitFor(() => expect(u.getAllByText(/PetriT8/).length).toBeGreaterThan(0));
    return u;
  };

  it("KRİTİK TR: detay durumu zincirli; kapanışsız AYNEN", async () => {
    expect((await ac("operator")).getAllByText("Durduruldu (hedef kaybı → kullanıcı durdurdu)").length).toBe(1);
    expect((await ac(null)).getAllByText("Durduruldu (hedef kaybı)").length).toBe(1);
    expect((await ac("operator", "tuhaf_durum")).getAllByText("Tuhaf_durum").length).toBe(1); // bilinmeyen durum ham
  });

  it("EN: 'Stopped (target lost → stopped by the operator)'", async () => {
    await enYap();
    expect((await ac("operator")).getAllByText("Stopped (target lost → stopped by the operator)").length).toBe(1);
  });
});
