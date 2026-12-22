/**
 * İstem 110 R1 (tezgâh 09-12: 16 sn'lik AI Pro seansı kartta "Süre 0 dk", detayda "Süre —"; elle Toplu seans da "0 dk") — 1 dakikadan
 * kısa biten seansın süresi SANİYE olarak gösterilir.
 *
 * Kayıt `duration_minutes`'i AŞAĞI yuvarlanmış tamsayı dakika yazar (< 60 sn → 0); kart "0 dk", detay "—" diyordu (kayıt doğru, gösterim
 * yanıltıcı). Süre 0 iken başlangıç / bitiş saatinden (HH:MM:SS; gece yarısını aşan seans +24 sa) saniye hesaplanır — mevcut
 * `seans.detay.sureSn` metniyle. ≥ 1 dk, aktif (bitişsiz) ya da saati okunamayan seans ESKİSİ gibi.
 * GERÇEK: TreatmentHistoryScreen, SessionDetailModal, `kisaSeansSaniyesi`. SAHTE: apiClient (ağ), bağlamlar.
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

import React from "react";
import { act, render } from "@testing-library/react-native";
import i18n from "i18next";
import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";
import { SessionDetailModal } from "@/components/domain/SessionDetailModal";
import { kisaSeansSaniyesi } from "@/utils/seansSuresi";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const seans = (ek: Record<string, unknown>) => ({
  id: 7, patient_name: "Mia", session_date: "2026-12-09", session_status: "completed", treatment_mode: "Manuel",
  operator_email: "vet@klinik.test", frequency_hz: 100, ...ek,
});

beforeEach(() => mockApiGet.mockReset());

it("kisaSeansSaniyesi: < 1 dk → saniye (gece yarısı dahil); ≥ 1 dk / bitişsiz / okunamayan → null", () => {
  expect(kisaSeansSaniyesi({ duration_minutes: 0, start_time: "16:02:10", end_time: "16:02:26" })).toBe(16);
  expect(kisaSeansSaniyesi({ duration_minutes: 0, start_time: "23:59:50", end_time: "00:00:05" })).toBe(15);
  expect(kisaSeansSaniyesi({ duration_minutes: null, start_time: "16:02:10", end_time: "16:02:10" })).toBe(0);
  expect(kisaSeansSaniyesi({ duration_minutes: 2, start_time: "16:00:00", end_time: "16:02:30" })).toBeNull();
  expect(kisaSeansSaniyesi({ duration_minutes: 1, start_time: "16:00:00", end_time: "16:00:30" })).toBeNull(); // kayıt 1 dk diyorsa kayda güven
  expect(kisaSeansSaniyesi({ duration_minutes: 0, start_time: "16:00:00", end_time: null })).toBeNull();
  expect(kisaSeansSaniyesi({ duration_minutes: 0, start_time: "bozuk", end_time: "16:00:10" })).toBeNull();
  expect(kisaSeansSaniyesi({ duration_minutes: 0, start_time: "16:00", end_time: "16:00:40" })).toBe(40); // saniyesiz HH:MM
  expect(kisaSeansSaniyesi({ duration_minutes: 0, start_time: "16:00:00", end_time: "16:05:00" })).toBeNull(); // tutarsız kayıt
});

it("KRITIK: geçmiş kartında 16 sn'lik seans '16sn' (eskiden '0 dk'); 2 dk'lık seans ESKİSİ gibi '2 dk'", async () => {
  mockApiGet.mockImplementation(async (yol: string) =>
    yol.startsWith("/history/?limit=")
      ? [seans({ id: 8, duration_minutes: 0, start_time: "16:02:10", end_time: "16:02:26" }),
         seans({ id: 7, patient_name: "Pamuk", duration_minutes: 2, start_time: "15:17:00", end_time: "15:19:05" })]
      : null,
  );
  const u = render(<TreatmentHistoryScreen />);
  await act(async () => {});
  expect(u.getByText(T("seans.detay.sureSn", { s: 16 }))).toBeTruthy();
  expect(u.getByText(T("seans.gecmis.sureDk", { sure: 2 }))).toBeTruthy();
  expect(u.queryByText(T("seans.gecmis.sureDk", { sure: 0 }))).toBeNull();
});

it("KRITIK: detay penceresinde < 1 dk seansın süresi saniye (eskiden '—')", async () => {
  mockApiGet.mockImplementation(async () => ({
    session: seans({ duration_minutes: 0, start_time: "16:02:10", end_time: "16:02:26" }), coil_runs: [], parameters: {},
  }));
  const u = render(<SessionDetailModal visible sessionId={7} onClose={jest.fn()} adsizAd="—" bildir={jest.fn()} />);
  await act(async () => {});
  expect(u.getByText(T("seans.detay.sureSn", { s: 16 }))).toBeTruthy();
});

// ── Y472 (4) (istem 110 R1 · TK1 eki): bobin ayarlı seans kartında Frekans = karta giden ARALIK (DT-K2, R0 birleşimi) ve gösterilecek
// reçete yoğunluğu YOKSA "Yoğunluk (kayıt) —" satırı GİZLENİR (bobin başına sürüşte reçete mT yok; boş satır yanıltıyordu).
const bobinAyarli = (ek: Record<string, unknown>) =>
  seans({
    id: 9, patient_name: "Boncuk", duration_minutes: 4, start_time: "15:10:00", end_time: "15:14:00", baslatma_turu: "bobin",
    bobin_ayar_araligi: { frequency: [76, 147], duty: [20, 50], phase: [0, 300], duration_minutes: [1, 4] }, frequency_hz: null, ...ek,
  });

it("Y472 (4) KRITIK: bobin ayarlı + reçetesiz seansta 'Yoğunluk (kayıt)' satırı YOK; Frekans aralık", async () => {
  mockApiGet.mockImplementation(async (yol: string) => (yol.startsWith("/history/?limit=") ? [bobinAyarli({ intensity_mt: null })] : null));
  const u = render(<TreatmentHistoryScreen />);
  await act(async () => {});
  expect(u.getByText("76–147 Hz")).toBeTruthy();
  expect(u.queryByText(T("seans.detay.siddetKayit"))).toBeNull(); // UX-026: Geçmiş kartı Seans Detayı ile tek ad
});

it("Y472 (4) KARŞIT: toplu / reçeteli seansta 'Yoğunluk (kayıt)' satırı AYNEN (değer ya da —)", async () => {
  mockApiGet.mockImplementation(async (yol: string) =>
    yol.startsWith("/history/?limit=")
      ? [bobinAyarli({ intensity_mt: 1.5 }), seans({ id: 3, duration_minutes: 5, start_time: "10:00:00", end_time: "10:05:00", baslatma_turu: "toplu", intensity_mt: null })]
      : null,
  );
  const u = render(<TreatmentHistoryScreen />);
  await act(async () => {});
  expect(u.getAllByText(T("seans.detay.siddetKayit"))).toHaveLength(2);
  expect(u.getByText("1,5 mT")).toBeTruthy(); // UX-026 + Y306: TR virgül
});
