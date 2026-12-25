// Author: mertaygn, cglrgrkn
/**
 * INC-A-39 (1) (Y666 · erken inceleme A:G5b-1b A-G5b-1b-GY-2, ORTA · Ö.4-Y8 / A-59 "ACİL DURDUR her zaman görünür") — gözlem notu penceresi
 * RN `Modal` (native'de AYRI pencere katmanı) ve içinde ACİL DURDUR YOK. Görünürlüğü yalnız "çalışan bobin yok + mandal yok"a bakıyordu; oysa
 * kayan ACİL DURDUR (GlobalEmergencyStop) şu durumlarda da GÖRÜNÜR: STM belirsiz (USB koptu — "belirsiz = çalışıyor"), acil durdurma
 * TEYİTSİZ, geliştirici modülü sürüyor, canlı durumda seans hâlâ etkin. Seans bu sırada biterse pencere açılıp ACİL DURDUR'u ÖRTÜYORDU.
 * KURAL: pencere YALNIZ kayan ACİL DURDUR'un gerekmediği anda görünür; o durumlar geçince bekleyen not AÇILIR (kaybolmaz).
 * ÇAPRAZ KAPI: her durumda GERÇEK GlobalEmergencyStop aynı anlık görüntüyle çizilir — ACİL DURDUR görünürken pencere HİÇBİR durumda açık değil.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb ?? null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/services/emergencyStop", () => ({ performEmergencyStop: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
let mockModul = false;
jest.mock("@/services/moduller", () => ({ ...jest.requireActual("@/services/moduller"), useModulSuruyor: () => mockModul }));
jest.mock("@/components/domain/ObservationNotesModal", () => {
  const { Text } = jest.requireActual("react-native");
  return {
    ObservationNotesModal: (p: { visible: boolean }) => (p.visible ? <Text testID="gozlem-penceresi">not</Text> : null),
  };
});
let mockKanca: { isActive: boolean; treatment: unknown; durdurmaTeyitsiz?: () => boolean; dbSessionId: number | null };
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, sessionStopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(), benimse: jest.fn(), ...mockKanca,
  }),
}));
let mockSnap: Record<string, unknown>;
let mockBelirsiz = false; // uygulama boyu kilit (LiveDataProvider `donanimBelirsiz`) — INC-A-41
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, donanimBelirsiz: mockBelirsiz, wsConnected: true, eslesmemis: false, sonVeriZamani: null, telemetryStale: false,
    connectionQuality: "live", haveRealData: true, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));

import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";
import { performEmergencyStop } from "@/services/emergencyStop";

const TEDAVI = { mode: "Otomatik", frequencyHz: 15, intensityMt: 1.2, durationSec: 1800 };
const bobinler = (calisiyor: boolean) =>
  [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: calisiyor, connected: true, stm32Driven: true, frequencyHz: 15, dutyCycle: 25,
    objectTemp: 30, magneticMt: 1, currentA: 0.5, ambientTemp: 25, measuredFields: [] }));
const BOS_TEDAVI = { isActive: false, mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 };
const anlik = (o: Record<string, unknown> = {}) => ({
  gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: { name: "Pamuk", species: "Kedi" },
  activeTreatment: BOS_TEDAVI, coils: bobinler(false), notifications: [], system: {}, ...o,
});
const Ekran = () => (
  <>
    <DashboardScreen />
    <GlobalEmergencyStop />
  </>
);
const pencereAcik = (u: ReturnType<typeof render>) => u.queryByTestId("gozlem-penceresi") !== null;
// INC-A-49 (UX-001 +087): Ana Ekran'da da pencere kendiliğinden açılmaz. "Sunuldu" = satır VAR ya da pencere açık (güvenlik iddiası İKİSİNİ
// de yasaklar — yalnız pencereye bakmak artık boşuna geçerdi); notuAc = satıra dokun → pencere açık mı (Kontrol'deki UX001 / INCA39 kalıbı).
const notSunuldu = (u: ReturnType<typeof render>) => u.queryByTestId("ana-gozlem-satiri") !== null || pencereAcik(u);
const notuAc = (u: ReturnType<typeof render>) => {
  const satir = u.queryByTestId("ana-gozlem-satiri-ac");
  if (satir) fireEvent.press(satir);
  return pencereAcik(u);
};
const acilDurdurGorunur = (u: ReturnType<typeof render>) => u.queryByTestId("acil-durdur-cubugu") !== null;

/** Seans sürerken (bobinler enerjili) çiz, kartın Durdur'una bas (INC-A-40), kancada teyitli kapat; `sonra` = kapanış anındaki canlı durum. */
function durdur(sonra: Record<string, unknown>) {
  mockKanca = { isActive: true, treatment: TEDAVI, dbSessionId: 41, durdurmaTeyitsiz: () => false };
  mockSnap = anlik({ coils: bobinler(true), activeTreatment: { ...BOS_TEDAVI, isActive: true, mode: "Otomatik" } });
  const u = render(<Ekran />);
  fireEvent.press(u.getByLabelText(i18n.t("seans.kart.durdurEtiketi")));
  mockKanca = { ...mockKanca, isActive: false, treatment: null };
  mockSnap = anlik(sonra);
  u.rerender(<Ekran />);
  return u;
}

beforeEach(() => {
  mockModul = false;
  mockBelirsiz = false;
});

describe("INC-A-39 (1) — kayan ACİL DURDUR görünürken gözlem notu penceresi AÇILMAZ (örtmez); durum geçince açılır", () => {
  it.each([
    ["STM belirsiz (USB koptu — 'belirsiz = çalışıyor')", { stm: "offline" }],
    ["acil durdurma TEYİTSİZ (bobin çalışıyordu)", { estopTeyit: { teyitli: false, calisiyordu: true, zaman: 5 } }],
    ["canlı durumda seans hâlâ etkin (WS kapanışı geç gelir)", { activeTreatment: { ...BOS_TEDAVI, isActive: true, mode: "Otomatik" } }],
  ])("KRİTİK: %s → ACİL DURDUR görünür, pencere KAPALI; durum geçince bekleyen not AÇILIR", (_ad, sonra) => {
    const u = durdur(sonra);
    expect(acilDurdurGorunur(u)).toBe(true);
    expect(notSunuldu(u)).toBe(false);
    mockSnap = anlik();
    u.rerender(<Ekran />);
    expect(acilDurdurGorunur(u)).toBe(false);
    expect(notuAc(u)).toBe(true);
  });

  it("KRİTİK: geliştirici modülü sürüyor (canlı durumda yok) → ACİL DURDUR görünür, pencere KAPALI; sürüş bitince açılır", () => {
    mockModul = true;
    const u = durdur({});
    expect(acilDurdurGorunur(u)).toBe(true);
    expect(notSunuldu(u)).toBe(false);
    mockModul = false;
    u.rerender(<Ekran />);
    expect(notuAc(u)).toBe(true);
  });

  it("KRİTİK SIRA (INC-A-41): STM ekran açılmadan ÖNCE koptu (yerel kilit çalışmayı görmedi), uygulama boyu kilit belirsiz → pencere KAPALI", () => {
    mockBelirsiz = true;
    mockKanca = { isActive: true, treatment: TEDAVI, dbSessionId: 41, durdurmaTeyitsiz: () => false };
    mockSnap = anlik({ stm: "offline" }); // bobinler running:false (USB kopuk) — bu ekran hiç çalışma görmedi
    const u = render(<Ekran />);
    fireEvent.press(u.getByLabelText(i18n.t("seans.kart.durdurEtiketi")));
    mockKanca = { ...mockKanca, isActive: false, treatment: null };
    u.rerender(<Ekran />);
    expect(acilDurdurGorunur(u)).toBe(true);
    expect(notSunuldu(u)).toBe(false);
    mockBelirsiz = false;
    mockSnap = anlik();
    u.rerender(<Ekran />);
    expect(notuAc(u)).toBe(true);
  });

  it.each([
    ["acil durdurma TEYİTSİZ gelir", { estopTeyit: { teyitli: false, calisiyordu: true, zaman: 9 } }],
    ["bobin yeniden enerjilenir (başka istemci / AI Pro)", { coils: bobinler(true) }],
    ["canlı durumda seans başlar", { activeTreatment: { ...BOS_TEDAVI, isActive: true, mode: "Otomatik" } }],
  ])("KRİTİK SIRA (K-G5b2-1): pencere AÇIKKEN %s → ACİL DURDUR çıkar, pencere AYNI çizimde kapanır; durum geçince geri gelir", (_ad, sonra) => {
    const u = durdur({});
    expect(notuAc(u)).toBe(true); // aparat: satıra dokunuldu, not açık, çubuk yok
    expect(acilDurdurGorunur(u)).toBe(false);
    mockSnap = anlik(sonra);
    u.rerender(<Ekran />);
    expect(acilDurdurGorunur(u)).toBe(true);
    expect(notSunuldu(u)).toBe(false);
    mockSnap = anlik();
    u.rerender(<Ekran />);
    expect(acilDurdurGorunur(u)).toBe(false);
    expect(pencereAcik(u)).toBe(true); // açık pencere AYNI seansla geri gelir (satıra yeniden dokunmadan)
  });

  it("KRİTİK SIRA (INC-A-69 (5)): ACİL DURDUR'un KENDİ basışı doğrulanamadı (istek sunucuya ulaşmadı), sonra seans Durdur ile teyitli bitti → çubuk hâlâ görünür, pencere KAPALI", async () => {
    (performEmergencyStop as jest.Mock).mockResolvedValue({ confirmed: false, kartReddetti: false });
    const u = durdur({ coils: bobinler(true) }); // çubuk görünür
    await act(async () => { fireEvent.press(u.getByTestId("acil-durdur-cubugu")); });
    mockSnap = anlik(); // canlı durum temiz: seans bitti, bobin durdu, backend teyitsizlik bildirmedi
    u.rerender(<Ekran />);
    expect(acilDurdurGorunur(u)).toBe(true);
    expect(notSunuldu(u)).toBe(false);
    (performEmergencyStop as jest.Mock).mockResolvedValue({ confirmed: true, kartReddetti: false });
    await act(async () => { fireEvent.press(u.getByTestId("acil-durdur-cubugu")); });
    expect(acilDurdurGorunur(u)).toBe(false);
    expect(notuAc(u)).toBe(true);
  });

  it("KARŞIT: hiçbiri yokken (teyitli durdurma, STM çevrimiçi) ACİL DURDUR kalkar, pencere AÇILIR", () => {
    const u = durdur({});
    expect(acilDurdurGorunur(u)).toBe(false);
    expect(notuAc(u)).toBe(true);
  });

  it("KARŞIT: acil durdurma teyitsiz AMA bobin çalışmıyordu (Y227 — boştayken verilen) pencereyi tutmaz", () => {
    const u = durdur({ estopTeyit: { teyitli: false, calisiyordu: false, zaman: 6 } });
    expect(acilDurdurGorunur(u)).toBe(false);
    expect(notuAc(u)).toBe(true);
  });
});
