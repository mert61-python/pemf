// Author: mertaygn, cglrgrkn
/**
 * UX-098 · Y561 · Y562 karar 6 (istem 136 G1) — telefonda seans sürerken Ana Ekran'da İLK GÖRÜNÜMDE basılabilir ACİL DURDUR VAR.
 * ============================================================================================================================
 * ÖLÇÜLEN KUSUR (`ZINCIR\ux\goruntu\tel\V\V-07-ana-seans.jpg`; 384×824, 360×800, 412×915, yan çevrik): Ana Ekran kendi düğmesini
 * çizdiği için `KendiDurdurmaIsareti` takılı → kabuk kayan ACİL DURDUR'u gizliyordu (A-51); Ana Ekran'ın düğmesi ise 1 034 px'te
 * (görünür alan 824'te biter) → kaydırmadan ACİL DURDUR YOK (Y221 / Ö.4-Y8'e aykırı). Bilgisayarda (1366 → 643 px) görünüyordu.
 * DÜZELTME: işaret Ana Ekran'da YALNIZ düğme kabuğun kaydırma alanının görünür kısmındayken sayılır; kaydırınca yeniden ölçülür.
 *
 * Gerçek olanlar: `AppShell`, `GlobalEmergencyStop`, `KendiDurdurmaIsareti` + kayıt, `DashboardScreen`, `gorunurAlan`. Sahte olan: canlı
 * veri, ağ / servisler, kabuk süsleri ve DÜĞÜM ÖLÇÜSÜ (`measureInWindow`, ekran görüntüsündeki koordinatlar).
 *
 * KARŞIT (sahip 2026-09-12 "zaten bir sürü var" — fazlalık karşıtı): kendi düğmesi görünür alandayken kayan kutu GİZLİ (tek düğme).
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
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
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
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0,
    loading: false, stopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(),
  }),
}));
let mockSnap: any;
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

/** Ekran görüntüsündeki pencere koordinatları (384 × 824): başlık 88 px, kaydırma alanı 88…824. */
const olcu = { alanY: 88, alanH: 736, dugmeY: 1034, dugmeH: 52 };
const DUGME_ETIKETI = /acil durdur/i;
const KAYAN = /ACİL DURDUR \(1 bobin\)/;

type Olcum = (x: number, y: number, g: number, h: number) => void;
/**
 * jest'te `ScrollView` / `View` (TouchableOpacity ref'i ona çözülür) sahte sınıf; `measureInWindow` İKİSİNDE de AYNI `jest.fn`
 * (geri çağırmaz) → tek uygulama, örneğe göre ölçü verir: kaydırma alanı (ScrollView) ya da etiketi ACİL DURDUR olan düğme.
 */
function olcumleriKur() {
  jest.spyOn((View as any).prototype, "measureInWindow").mockImplementation(function (this: any, cb: unknown) {
    if (this instanceof (ScrollView as any)) (cb as Olcum)(0, olcu.alanY, 384, olcu.alanH);
    else if (DUGME_ETIKETI.test(String(this.props?.accessibilityLabel ?? ""))) (cb as Olcum)(16, olcu.dugmeY, 352, olcu.dugmeH);
  });
}

const kabuk = () => (
  <AppShell activeRoute="dashboard" title="T" subtitle="" onRouteChange={jest.fn()}>
    <DashboardScreen />
  </AppShell>
);

async function ciz() {
  const u = render(kabuk());
  await act(async () => {});
  return u;
}
async function kaydir(u: ReturnType<typeof render>, dugmeY: number) {
  olcu.dugmeY = dugmeY;
  const sv = u.UNSAFE_root.findAll((n: { props: object }) => typeof (n.props as { onScroll?: unknown }).onScroll === "function")[0];
  await act(async () => {
    fireEvent.scroll(sv, { nativeEvent: { contentOffset: { y: 1034 - dugmeY } } });
  });
}

let hataSus: jest.SpyInstance;
beforeEach(() => {
  mockSnap = SEANS;
  Object.assign(olcu, { alanY: 88, alanH: 736, dugmeY: 1034, dugmeH: 52 });
  hataSus = jest.spyOn(console, "error").mockImplementation(() => undefined);
  olcumleriKur();
});
afterEach(() => {
  hataSus.mockRestore();
  jest.restoreAllMocks();
});

describe("UX-098 — Ana Ekran'da kendi düğmesi görünür alanda değilken kayan ACİL DURDUR görünür", () => {
  it("KIRMIZI (telefon, seans sürüyor): kendi düğmesi 1 034 px'te (alan 824'te biter) → İLK görünümde kayan ACİL DURDUR VAR", async () => {
    const u = await ciz();
    expect(u.queryAllByLabelText(DUGME_ETIKETI).length).toBeGreaterThanOrEqual(1); // aparat: Ana Ekran düğmesi çizili
    expect(u.queryByText(KAYAN)).not.toBeNull();
  });

  it("kaydırıp kendi düğmesi görünür alana gelince kayan kutu GİZLENİR (tek düğme); geri kaydırınca GERİ GELİR", async () => {
    const u = await ciz();
    expect(u.queryByText(KAYAN)).not.toBeNull();
    await kaydir(u, 300);
    expect(u.queryByText(KAYAN)).toBeNull();
    expect(u.queryAllByLabelText(DUGME_ETIKETI)).toHaveLength(1);
    await kaydir(u, 1034);
    expect(u.queryByText(KAYAN)).not.toBeNull();
  });

  it("düğme alanın ALT kenarına taşıyorsa (yarısı görünür) görünür SAYILMAZ → kayan kutu kalır", async () => {
    const u = await ciz();
    await kaydir(u, olcu.alanY + olcu.alanH - 20);
    expect(u.queryByText(KAYAN)).not.toBeNull();
  });

  it("KARŞIT (kendi düğmesi İLK görünümde görünür alanda, ör. bilgisayar): kayan kutu GİZLİ — tek düğme (fazlalık karşıtı)", async () => {
    Object.assign(olcu, { dugmeY: 300 });
    const u = await ciz();
    expect(u.queryAllByLabelText(DUGME_ETIKETI)).toHaveLength(1);
    expect(u.queryByText(KAYAN)).toBeNull();
  });

  it("düğme alanın içinde ama ALT MENÜNÜN arkasında (telefon) → görünür SAYILMAZ, kayan kutu kalır", async () => {
    const u = await ciz();
    await kaydir(u, olcu.alanY + olcu.alanH - olcu.dugmeH - 10); // alanın içinde; alt 10 px alt menü bandında
    expect(u.queryByText(KAYAN)).not.toBeNull();
    await kaydir(u, 300);
    expect(u.queryByText(KAYAN)).toBeNull(); // aparat: aynı ölçü düzeneğinde görünür konum gizler
  });

  it("içerik boyu değişince (kartlar yüklendi, düğme aşağı kaydı) yeniden ölçülür", async () => {
    Object.assign(olcu, { dugmeY: 400 });
    const u = await ciz();
    expect(u.queryByText(KAYAN)).toBeNull();
    olcu.dugmeY = 1034;
    const sv = u.UNSAFE_root.findAll((n: { props: object }) => typeof (n.props as { onScroll?: unknown }).onScroll === "function")[0];
    await act(async () => {
      (sv.props as { onContentSizeChange: (w: number, h: number) => void }).onContentSizeChange(384, 2400);
    });
    expect(u.queryByText(KAYAN)).not.toBeNull();
  });

  it("kabuk boyutu değişince (döndürme) yeniden ölçülür", async () => {
    Object.assign(olcu, { dugmeY: 400 });
    const u = await ciz();
    expect(u.queryByText(KAYAN)).toBeNull();
    Object.assign(olcu, { alanY: 60, alanH: 324, dugmeY: 574 }); // yan çevrik: 384 yükseklik, düğme 574'te
    const sv = u.UNSAFE_root.findAll((n: { props: object }) => typeof (n.props as { onScroll?: unknown }).onScroll === "function")[0];
    await act(async () => {
      fireEvent(sv, "layout", { nativeEvent: { layout: { x: 0, y: 60, width: 824, height: 324 } } });
    });
    expect(u.queryByText(KAYAN)).not.toBeNull();
  });
});
