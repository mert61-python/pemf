// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-C5 — eşleştirmesi kaldırılan telefonda Geçmiş "Bağlantıyı kontrol edin." diyordu; bağlantı sağlamdı, eksik olan eşleştirme koduydu
 * (Hastalar ekranı doğrusunu yazıyordu). Geçmiş'in iki sekmesi de aynı sinyali (`pairingState`) kullanır.
 * GEÇ GELEN VERİ: ret, liste hatasından ÖNCE de SONRA da gelebilir; kodla eşleşince liste kendiliğinden yüklenir. Gerçek bağlantı hatasında metin AYNEN.
 * GERÇEK: iki ekran, pairingState. SAHTE: apiClient (ağ sınırı), bağlamlar.
 */
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a), apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: jest.fn(async () => true), platformAlert: jest.fn(), authHeaders: () => ({}),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [] }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { coils: [] } }) }));
jest.mock("@/components/domain/SessionDetailModal", () => ({ SessionDetailModal: () => null }));

import { act, render } from "@testing-library/react-native";
import React from "react";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";
import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";
import { eslesmeGerekli, eslesmeTamam } from "@/services/pairingState";

const UNPAIRED = "Bu cihaz eşleştirilmemiş — geçmişi görmek için cihaz ekranındaki eşleştirme kodunu girin.";
const SESSIONS = [{ id: 1, patient_name: "Boncuk", session_date: "2026-12-26", start_time: "10:00:00", session_status: "completed", operator_email: "a@x.com" }];
const ANALYSES = [{ id: 1, created_at: "2026-12-26T10:00:00", mode: "veterinarian", module_id: "landmark", module_label: "Ağrı", patient_name: "Boncuk", operator_email: "a@x.com", input_type: "image", result_summary: "özet" }];
let reachable = false;
const settle = () => act(async () => {});
const listReads = () => mockApiGet.mock.calls.filter(([p]) => /^\/(history\/\?|ai\/log)/.test(String(p))).length;

beforeEach(() => {
  eslesmeTamam();
  reachable = false;
  mockApiGet.mockReset().mockImplementation(async (path: string, fallback: unknown) => {
    if (!reachable) return fallback;
    if (path.startsWith("/history/?")) return SESSIONS;
    if (path.startsWith("/ai/log")) return { status: "success", data: ANALYSES };
    return fallback;
  });
});
afterEach(() => eslesmeTamam());

describe.each([
  ["Seanslar", TreatmentHistoryScreen, "Geçmiş yüklenemedi. Bağlantıyı kontrol edin."],
  ["Yapay zekâ", AiHistoryScreen, "Geçmiş yüklenemedi. Cihaza bağlı olduğunuzdan emin olun, sonra Yenile'ye dokunun."],
] as const)("%s sekmesi", (_name, Screen, offline) => {
  const open = async () => { const u = render(<Screen />); await settle(); return u; };
  const shown = (u: ReturnType<typeof render>) => ({ unpaired: u.queryAllByText(UNPAIRED).length, offline: u.queryAllByText(offline).length });

  it("KRİTİK: ret önce geldiyse açılışta eşleştirmeyi söyler; kodla eşleşince liste kendiliğinden gelir", async () => {
    eslesmeGerekli();
    const u = await open();
    expect(shown(u)).toEqual({ unpaired: 1, offline: 0 });
    reachable = true;
    await act(async () => { eslesmeTamam(); });
    await settle();
    expect(u.queryAllByText(/Boncuk/).length).toBeGreaterThan(0);
    expect(shown(u)).toEqual({ unpaired: 0, offline: 0 });
  });

  it("SIRA: ret liste hatasından sonra gelirse metin yeniden hesaplanır, liste boşuna yeniden istenmez", async () => {
    const u = await open();
    expect(shown(u)).toEqual({ unpaired: 0, offline: 1 });
    const reads = listReads();
    await act(async () => { eslesmeGerekli(); });
    expect([shown(u), listReads()]).toEqual([{ unpaired: 1, offline: 0 }, reads]);
  });

  it("KARŞIT: eşleşmiş telefonda bağlantı hatası bugünkü metinle", async () => {
    const u = await open();
    expect(shown(u)).toEqual({ unpaired: 0, offline: 1 });
  });
});
