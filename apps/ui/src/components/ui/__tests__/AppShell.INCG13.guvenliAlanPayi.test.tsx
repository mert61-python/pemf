// Author: mertaygn, cglrgrkn
/**
 * INC-G1-3 (erken inceleme G1-DG-2 / G1-PLT-1, ORTA · UX-098) — "ekranın kendi ACİL DURDUR'u görünür alanda mı" ölçüsü alt GÜVENLİ ALANI sayar.
 * ===========================================================================================================================
 * KUSUR: ölçü payı yalnız alt menü (rs(76) / kısada rs(60) / rayda 0) idi; alt menü ve kayan çubuk ise `insets.bottom`ı ekliyor (APK kenardan
 * kenara; 3 tuşlu gezinmede ≈ 48 px). Alt menünün / sistem gezinme çubuğunun ARKASINDA kalan ≈ 37–48 px'lik şerit "görünür" sayılıyor → düğmenin
 * büyük kısmı örtülüyken kayan ACİL DURDUR gizleniyordu ("düğmenin TAMAMI görünür" sözleşmesi tutmuyordu; Y221 / Ö.4-Y8).
 * DÜZELTME: ölçü payı = kayan çubuğun ofsetiyle AYNI kaynak (alt menü / klavye + güvenli alan); güvenli alan değişince yeniden ölçülür.
 * KARŞIT (A-51): düğme güvenli alanın da üstünde tamamen görünürken kayan çubuk GİZLİ kalır.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb ?? null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/services/emergencyStop", () => ({
  performEmergencyStop: jest.fn(async () => ({ confirmed: true })),
  EMERGENCY_STOP_UNCONFIRMED_TITLE: "UYARI",
  EMERGENCY_STOP_UNCONFIRMED_BODY: "gövde",
}));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/AuroraBackground", () => ({ AuroraBackground: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
let mockAlt = 48;
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: mockAlt, left: 0, right: 0 }),
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
let mockKabuk: "bottom" | "rail" = "bottom";
let mockKisa = false;
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockKabuk === "rail" ? m.sahteRay() : m.sahteTelefon({ isShort: mockKisa });
  },
}));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0,
    loading: false, stopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(),
  }),
}));
let mockSnap: unknown;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live",
    haveRealData: true, telemetryStale: false, sensorHistory: {},
    unreadCount: 0, markAllRead: jest.fn(), clearNotifications: jest.fn(),
    refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" }, logout: jest.fn() }) }));

import React from "react";
import { ScrollView, View } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { rs } from "@/theme/tokens";

const bobin = (id: number, running: boolean) => ({
  id, running, connected: true, frequencyHz: running ? 87 : 0, dutyCycle: running ? 40 : 0,
  magneticMt: 0, objectTemp: 0, ambientTemp: 0, currentA: 0, measuredFields: [],
});
const SEANS = {
  gateway: "online", mqtt: "devre_disi", stm: "online", internet: "offline",
  patient: { name: "Boncuk", species: "Kedi", breed: "", owner: "S" },
  activeTreatment: { isActive: true, mode: "Manuel", frequencyHz: 87, intensityMt: 1, remainingMin: 27, elapsedSec: 180, durationSec: 1800 },
  coils: [1, 2, 3, 4, 5, 6, 7].map((i) => bobin(i, i === 1)).concat([bobin(8, false)]),
  notifications: [], system: {},
};
/** Kaydırma alanı pencerenin altına dek uzanır (kök alt dolgu almaz, kenardan kenara): 88…844. */
const ALT = 844;
const olcu = { alanY: 88, alanH: ALT - 88, dugmeY: 300, dugmeH: 52 };
const DUGME_ETIKETI = /acil durdur/i;
const KAYAN = /ACİL DURDUR \(1 bobin\)/;
type Olcum = (x: number, y: number, g: number, h: number) => void;

async function ciz() {
  jest.spyOn((View as any).prototype, "measureInWindow").mockImplementation(function (this: any, cb: unknown) {
    if (this instanceof (ScrollView as any)) (cb as Olcum)(0, olcu.alanY, 390, olcu.alanH);
    else if (DUGME_ETIKETI.test(String(this.props?.accessibilityLabel ?? ""))) (cb as Olcum)(16, olcu.dugmeY, 352, olcu.dugmeH);
  });
  const u = render(
    <AppShell activeRoute="dashboard" title="T" subtitle="" onRouteChange={jest.fn()}>
      <DashboardScreen />
    </AppShell>,
  );
  await act(async () => {});
  return u;
}
/** Düğmenin ALT kenarını pencere altından `alttan` px yukarıya getirir. */
async function kaydir(u: ReturnType<typeof render>, alttan: number) {
  olcu.dugmeY = ALT - alttan - olcu.dugmeH;
  const sv = u.UNSAFE_root.findAll((n: { props: object }) => typeof (n.props as { onScroll?: unknown }).onScroll === "function")[0];
  await act(async () => {
    fireEvent.scroll(sv, { nativeEvent: { contentOffset: { y: 1000 - olcu.dugmeY } } });
  });
}

let hataSus: jest.SpyInstance;
beforeEach(() => {
  mockSnap = SEANS;
  mockAlt = 48;
  mockKabuk = "bottom";
  mockKisa = false;
  Object.assign(olcu, { alanY: 88, alanH: ALT - 88, dugmeY: 300, dugmeH: 52 });
  hataSus = jest.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  hataSus.mockRestore();
  jest.restoreAllMocks();
});

describe("INC-G1-3 — görünürlük ölçüsü alt güvenli alanı (3 tuşlu gezinme) sayar", () => {
  it("KRİTİK (telefon, güvenli alan 48): düğmenin alt kenarı alt menünün ÜSTÜNDE ama güvenli alan payının İÇİNDE → kayan ACİL DURDUR GÖRÜNÜR", async () => {
    const u = await ciz();
    await kaydir(u, rs(76) + 10); // eski pay (rs(76)) "görünür" derdi; gerçek alt menü rs(76) + 48'in arkasında
    expect(u.queryAllByLabelText(DUGME_ETIKETI).length).toBeGreaterThanOrEqual(1); // aparat: Ana Ekran düğmesi çizili
    expect(u.queryByText(KAYAN)).not.toBeNull();
  });

  it("KRİTİK (kısa telefon, pay rs(60) + 48): aynı kural", async () => {
    mockKisa = true;
    const u = await ciz();
    await kaydir(u, rs(60) + 30);
    expect(u.queryByText(KAYAN)).not.toBeNull();
  });

  it("KRİTİK (ray / tablet, alt menü yok, sistem gezinme çubuğu 48): düğme çubuğun arkasında → kayan ACİL DURDUR GÖRÜNÜR", async () => {
    mockKabuk = "rail";
    const u = await ciz();
    await kaydir(u, 20);
    expect(u.queryByText(KAYAN)).not.toBeNull();
  });

  it("KARŞIT (A-51): düğme güvenli alan + alt menünün ÜSTÜNDE tamamen görünür → kayan çubuk GİZLİ", async () => {
    const u = await ciz();
    await kaydir(u, rs(76) + 48 + 4);
    expect(u.queryByText(KAYAN)).toBeNull();
  });

  it("GEÇ GELEN VERİ: güvenli alan SONRADAN 48 olunca (ilk çizimde 0) yeniden ölçülür → kayan ACİL DURDUR GERİ GELİR", async () => {
    mockAlt = 0;
    const u = await ciz();
    await kaydir(u, rs(76) + 10);
    expect(u.queryByText(KAYAN)).toBeNull(); // aparat: pay 0'ken düğme görünür
    mockAlt = 48;
    await act(async () => {
      u.rerender(
        <AppShell activeRoute="dashboard" title="T" subtitle="" onRouteChange={jest.fn()}>
          <DashboardScreen />
        </AppShell>,
      );
    });
    expect(u.queryByText(KAYAN)).not.toBeNull();
  });

  it("KARŞIT: güvenli alan 0 (web / hareketli gezinme yok) → eski pay aynen (alt menünün hemen üstü görünür)", async () => {
    mockAlt = 0;
    const u = await ciz();
    await kaydir(u, rs(76) + 4);
    expect(u.queryByText(KAYAN)).toBeNull();
  });
});

// INC-G1-4 (erken inceleme G1-DG-3 / G1-PLT-3, DÜŞÜK · UX-098): yeniden ölçüm yalnız 100 ms'de bir kısılan onScroll'a bağlıydı; Android yerelde
// kısılan son kaydırma olayı sonradan gönderilmez → savrulma / sürükleyip durma sonunda son konum ölçülmeyebiliyordu (düğme dışarı kaymışken
// kayan çubuk gizli kalır). Kaydırma BİTİŞ olayları (momentum sonu, sürükleme bırakma) da yeniden ölçtürür.
describe("INC-G1-4 — kaydırma bitişinde (momentum sonu / sürükleme bırakma) yeniden ölçülür", () => {
  it.each(["momentumScrollEnd", "scrollEndDrag"] as const)(
    "KRİTİK: son onScroll düğme görünürken geldi, %s'de düğme alanın dışında → kayan ACİL DURDUR GERİ GELİR",
    async (olay) => {
      mockAlt = 0;
      const u = await ciz();
      await kaydir(u, 300);
      expect(u.queryByText(KAYAN)).toBeNull(); // aparat: son onScroll'da düğme görünür
      olcu.dugmeY = ALT + 40; // kısılan son kayma düğmeyi alanın dışına itti (onScroll GELMEDİ)
      const sv = u.UNSAFE_root.findAll((n: { props: object }) => typeof (n.props as { onScroll?: unknown }).onScroll === "function")[0];
      await act(async () => {
        fireEvent(sv, olay, { nativeEvent: { contentOffset: { y: 0 } } });
      });
      expect(u.queryByText(KAYAN)).not.toBeNull();
    },
  );
});
