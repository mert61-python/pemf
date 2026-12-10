/**
 * İstem 110 R1 (tezgâh 09-12 A1, sahip ekran görüntüsü) — Seans Geçmişi AÇIKKEN biten seans "Aktif · 0 dk" KALMAZ.
 *
 * KUSUR: liste yalnız ekran açılışında yükleniyordu; geçmiş açıkken seans bitince kart "Aktif" kalıyor, ancak Kontrol'e gidip dönünce
 * "Tamamlandı" oluyordu (kayıt doğru, görünüm bayat). Düzeltme: canlı veride seans AKTİF → BİTTİ geçişinde liste SESSİZ yenilenir
 * (yükleniyor göstergesi yok, yüklü eski sayfalar korunur); yedek olarak listede aktif satır varken periyodik sessiz yenileme
 * (WS kopuk / başka cihazın seansı).
 * GERÇEK: TreatmentHistoryScreen. SAHTE (en alt kat): apiClient (ağ) · canlı veri bağlamı · kimlik / profil bağlamları · zamanlayıcı.
 */
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: jest.fn(async () => true),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://192.168.1.50:8123/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "vet@klinik.test" } }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn() }) }));
let mockCanliAktif = false;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { activeTreatment: { isActive: mockCanliAktif } }, wsConnected: true }),
}));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import { TreatmentHistoryScreen, GECMIS_YENILEME_MS } from "@/screens/TreatmentHistoryScreen";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const seans = (id: number, durum: string, ek: Record<string, unknown> = {}) => ({
  id, patient_name: `Hasta ${id}`, session_date: "2026-12-09", start_time: "15:17:00", end_time: durum === "active" ? null : "15:19:00",
  duration_minutes: durum === "active" ? null : 2, session_status: durum, treatment_mode: "Manuel", operator_email: "vet@klinik.test",
  frequency_hz: 100, ...ek,
});
let liste: Record<string, unknown>[] = [];
let ikinciSayfa: Record<string, unknown>[] = [];
const listeCagrilari = () => mockApiGet.mock.calls.filter((c) => String(c[0]).startsWith("/history/?limit=")).length;

beforeEach(() => {
  jest.useFakeTimers();
  mockCanliAktif = false;
  ikinciSayfa = [];
  mockApiGet.mockReset();
  mockApiGet.mockImplementation(async (yol: string) => {
    if (yol.includes("cursor=")) return ikinciSayfa;
    if (yol.startsWith("/history/?limit=")) return liste;
    if (yol === "/history/statistics") return { total_sessions: liste.length + ikinciSayfa.length };
    return null;
  });
});
afterEach(() => jest.useRealTimers());

async function ekran() {
  const u = render(<TreatmentHistoryScreen />);
  await act(async () => {});
  return u;
}

it("KRITIK (tezgâh A1): geçmiş açıkken canlı seans BİTİNCE liste yenilenir — 'Aktif' kart 'Tamamlandı' olur", async () => {
  mockCanliAktif = true;
  liste = [seans(81, "active"), seans(80, "completed")];
  const u = await ekran();
  expect(u.getAllByText(T("seans.durum.active")).length).toBeGreaterThan(0);
  liste = [seans(81, "completed"), seans(80, "completed")];
  mockCanliAktif = false;
  u.rerender(<TreatmentHistoryScreen />);
  await act(async () => {});
  expect(listeCagrilari()).toBe(2);
  expect(u.queryAllByText(T("seans.durum.active"))).toHaveLength(0);
  expect(u.getAllByText(T("seans.durum.completed")).length).toBe(2);
});

it("KRITIK (yedek): listede aktif seans varken periyodik SESSİZ yenileme; aktif kalmayınca durur", async () => {
  liste = [seans(81, "active")];
  const u = await ekran();
  act(() => { jest.advanceTimersByTime(GECMIS_YENILEME_MS - 100); });
  expect(listeCagrilari()).toBe(1);
  liste = [seans(81, "completed")];
  await act(async () => { jest.advanceTimersByTime(200); });
  expect(listeCagrilari()).toBe(2);
  expect(u.getByText(T("seans.durum.completed"))).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(GECMIS_YENILEME_MS * 3); });
  expect(listeCagrilari()).toBe(2); // aktif satır kalmadı → tur yok
});

it("KRITIK: sessiz yenileme yüklü ESKİ sayfaları korur (yalnız ilk sayfa tazelenir)", async () => {
  liste = Array.from({ length: 50 }, (_, i) => seans(200 - i, i === 0 ? "active" : "completed"));
  ikinciSayfa = [seans(120, "completed", { patient_name: "Eski Kayıt" })];
  const u = await ekran();
  await act(async () => { fireEvent.press(u.getByText(T("seans.gecmis.dahaFazla"))); });
  expect(u.getByText("Eski Kayıt")).toBeTruthy();
  liste = [seans(201, "completed", { patient_name: "Yeni Kayıt" }), ...liste.slice(0, 49).map((s, i) => (i === 0 ? { ...s, session_status: "completed" } : s))];
  await act(async () => { jest.advanceTimersByTime(GECMIS_YENILEME_MS); });
  expect(u.getByText("Yeni Kayıt")).toBeTruthy();
  expect(u.getByText("Eski Kayıt")).toBeTruthy(); // 2. sayfa silinmedi
});

it("KARŞIT: canlı seans BAŞLAYINCA ya da hiç seans yokken ek istek YOK; yenileme hatası listeyi silmez", async () => {
  liste = [seans(80, "completed")];
  const u = await ekran();
  mockCanliAktif = true;
  u.rerender(<TreatmentHistoryScreen />);
  await act(async () => { jest.advanceTimersByTime(GECMIS_YENILEME_MS * 2); });
  expect(listeCagrilari()).toBe(1);
  mockApiGet.mockImplementation(async () => null); // ağ düştü
  mockCanliAktif = false;
  u.rerender(<TreatmentHistoryScreen />);
  await act(async () => {});
  expect(listeCagrilari()).toBe(2); // bitişte sessiz yenileme denendi
  expect(u.getByText("Hasta 80")).toBeTruthy(); // okunamayan yanıt listeyi SİLMEZ (sessiz yol)
});
