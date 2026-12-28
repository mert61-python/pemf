// Author: mertaygn, cglrgrkn
/**
 * UX-023 gizle mantığı (Y562 karar 10 · A-51 · istem 136 G5-K, SESSİZ ölçü bulgusu) — Kontrol'de seans sürerken İLK GÖRÜNÜMDE basılabilir
 * ACİL DURDUR VAR; kayan çubuk YALNIZ ekranın kendi ACİL DURDUR'u (kartınki ya da yapışkan "TÜM BOBİNLERİ") görünür alandayken gizlenir.
 * ============================================================================================================================
 * ÖLÇÜLEN KUSUR (kum243 + ekran_taramasi, 22-12, yan telefon 800 × 360, ÖNCE 21-12 turunda da aynı): Kontrol `KendiDurdurmaIsareti`'ni
 * hedefsiz takıyordu ("düğmesi hep sayfanın başında") → rayda kayan çubuk HEP gizli; oysa hasta kartı + seans kartı düğmeleri ekranın
 * altına itiyor (kartın ACİL DURDUR'u ~520 px, yapışkan düğme ~620 px; görünür alan 360'ta biter) → kaydırmadan ACİL DURDUR YOK
 * (Y221 / Ö.4-Y8). Yerelde (native) yapışkanlık yok: kaydırınca "TÜM BOBİNLERİ" de çıkıyor, kayan çubuk yine gizli kalıyordu.
 * DÜZELTME (UX-098 yöntemi): iki düğme de işarete `hedef` verir → işaret YALNIZ düğme görünür alandayken sayılır.
 *
 * Gerçek: `AppShell` (ray), `ControlScreen`, `SessionProgressCard`, `PatientGate`, `KendiDurdurmaIsareti` + kayıt, `gorunurAlan`. Sahte:
 * `GlobalEmergencyStop` (yalnız `gizle` kaydı), en alt katta fetch, bağlamlar, ağır paneller ve DÜĞÜM ÖLÇÜSÜ (`measureInWindow`).
 * KARŞIT (fazlalık karşıtı, sahip 2026-09-12): kendi düğmelerinden biri görünür alandayken kayan çubuk GİZLİ.
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api", apiToken: "" },
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("@/services/deviceRegistry", () => ({ getRemoteUrlForDevice: jest.fn(async () => null) }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/AuroraBackground", () => ({ AuroraBackground: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const mockGes: { gizle?: boolean }[] = [];
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({
  GlobalEmergencyStop: (p: { gizle?: boolean }) => {
    mockGes.push(p);
    return null;
  },
}));
let mockKabuk: "bottom" | "rail" = "rail";
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockKabuk === "rail" ? m.sahteRay() : m.sahteTelefon();
  },
}));
let mockSnap: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true,
    telemetryStale: false, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
    donanimBelirsiz: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn(), isExpert: true, isResearcher: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" }, logout: jest.fn() }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operator: "Dr. X" }),
  useOperatorOptional: () => null,
}));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({
    navigate: jest.fn(), goTo: jest.fn(), navigateTo: jest.fn(),
    selectedPatient: { id: "h1", name: "Boncuk" }, setSelectedPatient: jest.fn(),
  }),
}));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { Alert, ScrollView, View } from "react-native";
import { AppShell } from "@/components/ui/AppShell";
import { ControlScreen } from "@/screens/ControlScreen";

const yanit = (o: unknown) =>
  Promise.resolve({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
const bobinler = () =>
  [1, 2, 3, 4, 5, 6, 7].map((id) => ({
    id, running: id === 1, connected: true, stm32Driven: true, frequencyHz: 0, dutyCycle: 0,
    objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
  }));

/** Yan telefon (800 × 360) pencere koordinatları: başlık 64 px, kaydırma alanı 64…360 (ray solda, 72 px). */
const olcu = { alanY: 64, alanH: 296, kartY: 520, tumY: 620, dugmeH: 52 };
const KART_ETIKETI = "Acil durdurma — tüm bobinleri anında durdur";
type Olcum = (x: number, y: number, g: number, h: number) => void;

function olcumleriKur() {
  jest.spyOn((View as any).prototype, "measureInWindow").mockImplementation(function (this: any, cb: unknown) {
    if (this instanceof (ScrollView as any)) (cb as Olcum)(72, olcu.alanY, 728, olcu.alanH);
    else if (this.props?.testID === "kontrol-acil-durdur-tum") (cb as Olcum)(88, olcu.tumY, 696, olcu.dugmeH);
    else if (this.props?.accessibilityLabel === KART_ETIKETI) (cb as Olcum)(400, olcu.kartY, 300, olcu.dugmeH);
  });
}

async function ciz() {
  const u = render(
    <AppShell activeRoute="control" onRouteChange={jest.fn()}>
      <ControlScreen />
    </AppShell>
  );
  await act(async () => {});
  await act(async () => {});
  return u;
}
async function kaydir(u: ReturnType<typeof render>, kartY: number, tumY: number) {
  Object.assign(olcu, { kartY, tumY });
  const sv = u.UNSAFE_root.findAll((n: { props: object }) => typeof (n.props as { onScroll?: unknown }).onScroll === "function")[0];
  await act(async () => {
    fireEvent.scroll(sv, { nativeEvent: { contentOffset: { y: 300 } } });
  });
}
const sonGizle = () => mockGes[mockGes.length - 1]?.gizle;

beforeEach(() => {
  mockGes.length = 0;
  mockKabuk = "rail";
  Object.assign(olcu, { alanY: 64, alanH: 296, kartY: 520, tumY: 620, dugmeH: 52 });
  jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  jest.spyOn(console, "error").mockImplementation(() => {});
  (global as { fetch: unknown }).fetch = jest.fn((url: string) => {
    const yol = String(url).replace("http://127.0.0.1:8000/api", "");
    if (yol === "/session/active")
      return yanit({ is_active: true, mode: "Manuel", frequency: 50, intensity: 1, duration_minutes: 30, elapsed_sec: 10 });
    return yanit({ status: "success" });
  });
  mockSnap = {
    gateway: "devre_disi", mqtt: "devre_disi", stm: "online", patient: null,
    activeTreatment: { isActive: true, mode: "Manuel", frequencyHz: 50, intensityMt: 1, remainingMin: 29, elapsedSec: 10, durationSec: 1800 },
    notifications: [], coils: bobinler(), system: {}, sessions: [],
  };
  olcumleriKur();
});
afterEach(() => jest.restoreAllMocks());

describe("UX-023 gizle mantığı — Kontrol'de kendi ACİL DURDUR'u görünür alanda değilken kayan çubuk GÖRÜNÜR", () => {
  it("KRİTİK (ray, seans sürüyor): kartın ve yapışkan düğmenin ikisi de görünür alanın altında → kayan çubuk GİZLİ DEĞİL", async () => {
    const u = await ciz();
    expect(u.queryAllByLabelText(KART_ETIKETI)).toHaveLength(1); // aparat: seans kartı + düğmesi çizili
    expect(u.queryByTestId("kontrol-acil-durdur-tum")).not.toBeNull();
    expect(sonGizle()).toBe(false);
  });

  it("KARŞIT: kaydırıp kartın ACİL DURDUR'u görünür alana gelince kayan çubuk GİZLENİR; geri kaydırınca GERİ GELİR", async () => {
    const u = await ciz();
    await kaydir(u, 200, 300);
    expect(sonGizle()).toBe(true);
    await kaydir(u, 520, 620);
    expect(sonGizle()).toBe(false);
  });

  it("KARŞIT: yapışkan 'TÜM BOBİNLERİ' görünür alanda (kart yukarıda kaldı) → kayan çubuk GİZLİ", async () => {
    const u = await ciz();
    await kaydir(u, -200, 72);
    expect(sonGizle()).toBe(true);
  });

  it("düğme alanın ALT kenarına taşıyorsa (yarısı görünür) görünür SAYILMAZ → kayan çubuk kalır", async () => {
    const u = await ciz();
    await kaydir(u, olcu.alanY + olcu.alanH - 20, 900);
    expect(sonGizle()).toBe(false);
  });

  it("KARŞIT (telefon, ilk görünüm): kartın ACİL DURDUR'u görünür alanda → kayan çubuk GİZLİ (A-51 fazlalık karşıtı aynen)", async () => {
    mockKabuk = "bottom";
    Object.assign(olcu, { alanY: 120, alanH: 600, kartY: 400, tumY: 760 });
    await ciz();
    expect(sonGizle()).toBe(true);
  });

  // INC-G1-1 (erken inceleme G1-DG-1 / G1-PLT-2, YÜKSEK): DİK telefonda (APK — yerelde yapışkanlık YOK) Kontrol > Manuel'de bobin kartlarına
  // kaydırınca kartın ACİL DURDUR'u da "TÜM BOBİNLERİ" de görünür alanın ÜSTÜNDE kalır → kayan çubuk GERİ GELMELİ (hedefsiz işaret onu
  // koşulsuz gizliyordu). Alt kenara taşma kolu yukarıda; bu, ÜST kenar (y < alan başı) kolu.
  it("KRİTİK INC-G1-1 (dik telefon, aşağı kaydırılmış): iki düğme de görünür alanın ÜSTÜNDE → kayan çubuk GİZLİ DEĞİL; geri kaydırınca gizlenir", async () => {
    mockKabuk = "bottom";
    Object.assign(olcu, { alanY: 120, alanH: 600, kartY: 400, tumY: 760 });
    const u = await ciz();
    expect(sonGizle()).toBe(true); // aparat: ilk görünümde kart düğmesi görünür
    await kaydir(u, -900, -800);
    expect(sonGizle()).toBe(false);
    await kaydir(u, olcu.alanY - 10, olcu.alanY + 200); // kartın üst kenarı alanın 10 px üstünde (yarım) — yapışkan düğme görünür
    expect(sonGizle()).toBe(true);
    await kaydir(u, olcu.alanY - 10, -800); // yalnız yarım kart düğmesi → görünür SAYILMAZ
    expect(sonGizle()).toBe(false);
  });
});
