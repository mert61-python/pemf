// Author: mertaygn, cglrgrkn
/**
 * INC-A-16 (Y596 · erken inceleme A:G5-K2 AG5K2-DG-1 + A-G5K2-GY-1 + G5K2-INCG12-1, ORTA) — INC-G1-2'nin eksik kolu: mutabakat 409'dan ÖNCE gelir.
 * ================================================================================================================================
 * KUSUR: sunucu `/session/stop`'ta seans kaydını (is_active=False) 409'dan ÖNCE kapatır. STM kablosu çıkıkken Durdur'a basılınca `stopSession`
 * teyitsizlik bayrağını başta SIFIRLAR, yanıt gelmeden 2 sn'lik mutabakat (`GET /session/active`) `is_active: false` getirir → kanca seansı
 * KENDİSİ kapatır, düşen kenarda bayrak henüz kurulmamış olduğundan gözlem notu penceresi açılır; ardından gelen 409 "Durdurma onaylanamadı"
 * uyarısını AÇAR ama pencere zaten uyarının ve ekranın ACİL DURDUR'unun ÜSTÜNDEDİR (RN Modal ayrı pencere — Android'de örter).
 * DÜZELTME: durdurma isteği uçuştayken mutabakat seansı KAPATMAZ — seansı durdurma yanıtı kapatır (teyitsizlik bayrağı ondan ÖNCE kurulur).
 * KARŞIT: teyitli durdurma (200) mutabakattan sonra gelse de not AÇILIR (kaybolmaz); uçuşta OLMAYAN durdurmada (süre doldu / başka istemci)
 * mutabakat seansı bugünkü gibi kapatır.
 *
 * Gerçek: `ControlScreen` + `useSessionControl`. Sahte: apiClient (durdurma yanıtı ELLE çözülür), pencere (her `visible` kaydedilir).
 */
const mockApiPost = jest.fn();
const mockAlert = jest.fn();
let mockAktif = true;
let mockKalanSn = 595;
let mockSessizMutabakat = false;
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) =>
    yol === "/session/active"
      ? mockSessizMutabakat
        ? null
        : mockAktif
        ? { is_active: true, mode: "Manuel", frequency: 10, intensity: 1, duration_minutes: 10, elapsed_sec: 600 - mockKalanSn, db_session_id: 41 }
        : { is_active: false }
      : null,
  ),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformAlert: (...a: unknown[]) => mockAlert(...a),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/emergencyStop", () => ({ performEmergencyStop: jest.fn() }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
let mockSnap: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true,
    telemetryStale: false, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X" }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn() }) }));
jest.mock("@/components/domain/SessionProgressCard", () => {
  const { Text } = jest.requireActual("react-native");
  return { SessionProgressCard: (p: { onStop: () => void }) => <Text onPress={p.onStop}>kart-durdur</Text> };
});
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
const mockGorunur: boolean[] = [];
jest.mock("@/components/domain/ObservationNotesModal", () => ({
  ObservationNotesModal: (p: { visible?: boolean }) => {
    mockGorunur.push(!!p.visible);
    return null;
  },
}));
jest.mock("@/components/domain/PatientGate", () => ({
  PatientGate: ({ children }: { children: React.ReactNode }) => children,
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { ControlScreen } from "@/screens/ControlScreen";

// UX-001 (+087, LISTE-243-TAMAM §1-5): not penceresi artık kendiliğinden AÇILMAZ — seans kartının yerinde isteğe bağlı TEK SATIR.
// "Sunuldu" = satır VAR ya da pencere açık (güvenlik iddiası ikisini de yasaklar); notuAc = satıra dokun → pencere açık mı.
let sonEkran: ReturnType<typeof render> | null = null;
const notSatiri = () => sonEkran?.queryByTestId("kontrol-gozlem-satiri-ac") ?? null;
const notSunuldu = () => notSatiri() !== null || mockGorunur[mockGorunur.length - 1] === true;
const notuAc = () => {
  const satir = notSatiri();
  if (satir) fireEvent.press(satir);
  return mockGorunur[mockGorunur.length - 1] === true;
};

const bobin = (id: number) => ({
  id, running: false, connected: true, stm32Driven: id <= 7, frequencyHz: 0, dutyCycle: 0,
  objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
});
type Secenek = { onHttpError?: (k: number, d?: string, g?: unknown) => void };
let durdurmaYaniti: ((tur: "409" | "ok") => void) | null;

afterEach(() => jest.useRealTimers());
beforeEach(() => {
  jest.useFakeTimers();
  mockApiPost.mockReset();
  mockAlert.mockReset();
  mockGorunur.length = 0;
  mockAktif = true;
  mockKalanSn = 595;
  mockSessizMutabakat = false;
  durdurmaYaniti = null;
  mockSnap = {
    gateway: "devre_disi", mqtt: "devre_disi", stm: "online",
    patient: { name: "Boncuk", species: "Kedi", breed: "", owner: "S" },
    activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
    notifications: [], coils: [1, 2, 3, 4, 5, 6, 7].map(bobin), system: {}, sessions: [],
  };
  // `/session/stop` yanıtı ELLE çözülür (uçuşta kalır); sunucu kaydı ilk anda kapatır → mutabakat `is_active: false` görür.
  mockApiPost.mockImplementation((yol: string, _g: unknown, _f: unknown, op?: Secenek) => {
    if (yol !== "/session/stop") return Promise.resolve({ status: "success" });
    mockAktif = false;
    return new Promise((coz) => {
      durdurmaYaniti = (tur) => {
        if (tur === "409") {
          op?.onHttpError?.(409, "STOP doğrulanamadı", { hardware_stop_unconfirmed: [1, 2, 3, 4, 5, 6, 7] });
          coz(null);
        } else coz({ status: "success" });
      };
    });
  });
});

async function seansliEkran() {
  const u = render(<ControlScreen />);
  sonEkran = u;
  await act(async () => {});
  await act(async () => {});
  return u;
}
/** Mutabakat aralığı (2 sn) en az bir kez işlesin. DA-60 (B-G7b-TD-7): sahte saat — kalan süresi 1 sn olan sıra makinenin yüküne bağlı değil. */
const mutabakatBekle = () => act(async () => { await jest.advanceTimersByTimeAsync(2300); });

describe("INC-A-16 — durdurma uçuştayken gelen mutabakat seansı kapatmaz; 409 pencereyi HİÇBİR karede açtırmaz", () => {
  it("KRİTİK: Durdur → mutabakat is_active:false (409'dan ÖNCE) → 409 → uyarı VAR, pencere HİÇBİR karede görünmez", async () => {
    const u = await seansliEkran();
    fireEvent.press(u.getByText("kart-durdur"));
    await mutabakatBekle();
    expect(durdurmaYaniti).not.toBeNull(); // aparat: durdurma uçuşta, mutabakat koştu
    // INC-B-38 (2): UX-001'den beri pencere kendiliğinden açılmaz → yalnız `mockGorunur`a bakan iddia her koşulda doğruydu; SATIR da ölçülür.
    expect(notSunuldu()).toBe(false);
    expect(mockGorunur).not.toContain(true);
    await act(async () => durdurmaYaniti!("409"));
    await act(async () => {});
    expect(mockAlert.mock.calls.map((c) => String(c[0]))).toContain("Durdurma onaylanamadı");
    expect(notSunuldu()).toBe(false);
    expect(mockGorunur).not.toContain(true);
  }, 15000);

  // INC-B-38 (4) GY-1: aynı sıra, bu kez kapanışı mutabakat değil YEREL SAYAÇ dener (süreli seansın son saniyesinde basılan Durdur).
  it("KRİTİK SIRA (GY-1): durdurma uçuştayken yerel sayaç 0'a iner → seans kapanmaz; 409 → not SUNULMAZ", async () => {
    mockKalanSn = 1;
    const u = await seansliEkran();
    fireEvent.press(u.getByText("kart-durdur"));
    mockSessizMutabakat = true; // mutabakat yanıtsız: yalnız yerel sayaç yürür
    await mutabakatBekle();
    expect(durdurmaYaniti).not.toBeNull();
    expect(u.queryByText("kart-durdur")).not.toBeNull(); // seans kartı duruyor: kapanışı durdurma yanıtı yapar
    expect(notSunuldu()).toBe(false);
    await act(async () => durdurmaYaniti!("409"));
    await act(async () => {});
    expect(mockAlert.mock.calls.map((c) => String(c[0]))).toContain("Durdurma onaylanamadı");
    expect(notSunuldu()).toBe(false);
  }, 15000);

  it("KARŞIT (GY-1): durdurma uçuşta DEĞİLKEN sayaç 0'a inince seans yerelde kapanır (eski davranış), not sunulur", async () => {
    mockKalanSn = 1;
    mockSessizMutabakat = false;
    const u = await seansliEkran();
    mockSessizMutabakat = true;
    await mutabakatBekle();
    expect(u.queryByText("kart-durdur")).toBeNull();
    expect(notuAc()).toBe(true);
  }, 15000);

  it("KARŞIT: teyitli durdurma (200) mutabakattan SONRA gelse de not AÇILIR (kaybolmaz)", async () => {
    const u = await seansliEkran();
    fireEvent.press(u.getByText("kart-durdur"));
    await mutabakatBekle();
    await act(async () => durdurmaYaniti!("ok"));
    await act(async () => {});
    expect(notuAc()).toBe(true);
  }, 15000);

  it("KARŞIT: durdurma uçuşta DEĞİLKEN (süre doldu / başka istemci durdurdu) mutabakat seansı bugünkü gibi kapatır, not açılır", async () => {
    const u = await seansliEkran();
    mockAktif = false;
    expect(mockGorunur).not.toContain(true); // aparat: seans sürüyor, not yok
    await mutabakatBekle();
    expect(notuAc()).toBe(true);
  }, 15000);

  it("KARŞIT: durdurma YANITLANINCA (sunucuya ulaşılamadı — seans kapanmaz) bekleme biter: sonraki mutabakat seansı yine kapatır", async () => {
    mockApiPost.mockImplementation(async () => null); // /session/stop ulaşamadı (409 değil) → kanca seansı kapatmaz
    const u = await seansliEkran();
    fireEvent.press(u.getByText("kart-durdur"));
    await act(async () => {});
    expect(mockAlert.mock.calls.map((c) => String(c[0]))).toContain("Durdurma onaylanamadı");
    expect(mockGorunur).not.toContain(true); // aparat: seans kapanmadı
    mockAktif = false; // seans sunucuda sonra bitti (ör. süre doldu)
    await mutabakatBekle();
    expect(notuAc()).toBe(true);
  }, 15000);
});
