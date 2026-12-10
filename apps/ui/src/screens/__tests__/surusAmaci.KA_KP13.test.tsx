// Author: mertaygn, cglrgrkn
/**
 * KA KP13 (istem 112 · Y476): AI Pro seansının SÜRÜŞ AMACI (Odaklı / Hedefte en yüksek alan) geçmiş kartında ("Sürüş: …" küçük ek) ve seans
 * detayında ("Sürüş amacı" satırı) — backend `session_parameters.odak_amac` kodundan (PDF / CSV ile AYNI kaynak; ad onay penceresindekiyle
 * aynı). Eski / AI Pro dışı kayıt (kod yok ya da bilinmeyen) → satır YOK. ⚠️ Beklenen metinler BURADA sabittir. Düzen YS2a ile aynı.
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
jest.mock("@/services/dosyaIndir", () => ({ downloadFileWithAuth: jest.fn() }));
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => false }));
jest.mock("expo-file-system/legacy", () => ({ cacheDirectory: "file:///", downloadAsync: jest.fn(), deleteAsync: jest.fn() }));
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn(async () => false), shareAsync: jest.fn() }));

import { act, render, waitFor } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";

import { SessionDetailModal } from "@/components/domain/SessionDetailModal";
import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { dilSec } from "@/i18n";
import { surusAmaciEtiketi } from "@/utils/seansDegerEtiketi";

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

describe("surusAmaciEtiketi", () => {
  it("bilinen kod onay penceresindeki ad; bilinmeyen / boş / null → boş", () => {
    expect(surusAmaciEtiketi(i18n.t, "odakli")).toBe("Odaklı");
    expect(surusAmaciEtiketi(i18n.t, "en_yuksek")).toBe("Hedefte en yüksek alan");
    for (const yok of [undefined, null, "", "uydurma"]) expect(surusAmaciEtiketi(i18n.t, yok)).toBe("");
  });
});

describe("TreatmentHistoryScreen kartı", () => {
  beforeEach(() => {
    mockSeanslar = [
      KAYIT(1, { patient_name: "PetriOdakli", odak_amac: "odakli" }),
      KAYIT(2, { patient_name: "PetriYuksek", odak_amac: "en_yuksek" }),
      KAYIT(3, { patient_name: "Eski", odak_amac: null }),
      KAYIT(4, { patient_name: "Uydurma", odak_amac: "uydurma" }),
    ];
  });
  const ekran = async () => {
    const u = render(<TreatmentHistoryScreen />);
    await waitFor(() => expect(u.getAllByText(/PetriYuksek/).length).toBeGreaterThan(0));
    return u;
  };

  it("KRİTİK TR: kartta 'Sürüş: Odaklı' / 'Sürüş: Hedefte en yüksek alan'; eski ve bilinmeyen kodda ek YOK", async () => {
    const u = await ekran();
    expect(u.getByTestId("gecmis-amac-1").props.children).toBe("Sürüş: Odaklı");
    expect(u.getByTestId("gecmis-amac-2").props.children).toBe("Sürüş: Hedefte en yüksek alan");
    expect(u.queryByTestId("gecmis-amac-3")).toBeNull();
    expect(u.queryByTestId("gecmis-amac-4")).toBeNull();
  });

  it("EN: 'Drive: Highest field at target'", async () => {
    await enYap();
    const u = await ekran();
    expect(u.getByTestId("gecmis-amac-2").props.children).toBe("Drive: Highest field at target");
    expect(u.getByTestId("gecmis-amac-1").props.children).toBe("Drive: Focused");
  });
});

describe("SessionDetailModal", () => {
  const ac = async (amac: string | null) => {
    mockDetay = {
      session: { ...KAYIT(7, { patient_name: "PetriT8" }), end_time: "13:09", operator_name: "Dr. A", odak_amac: amac },
      coil_runs: [],
      sensor_samples: [],
    };
    const u = render(<SessionDetailModal visible sessionId={7} onClose={() => {}} />);
    await waitFor(() => expect(u.getAllByText(/PetriT8/).length).toBeGreaterThan(0));
    return u;
  };

  it("KRİTİK TR: detayda 'Sürüş amacı' satırı amacın adıyla; eski kayıtta satır YOK", async () => {
    const u = await ac("en_yuksek");
    expect(u.getAllByText("Sürüş amacı").length).toBe(1);
    expect(u.getAllByText("Hedefte en yüksek alan").length).toBe(1);
    u.unmount();
    const e = await ac(null);
    expect(e.queryByText("Sürüş amacı")).toBeNull();
  });

  it("EN: 'Drive goal' · 'Focused'", async () => {
    await enYap();
    const u = await ac("odakli");
    expect(u.getAllByText("Drive goal").length).toBe(1);
    expect(u.getAllByText("Focused").length).toBe(1);
  });
});
