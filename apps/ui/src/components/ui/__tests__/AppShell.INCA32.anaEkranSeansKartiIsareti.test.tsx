// Author: mertaygn, cglrgrkn
/**
 * INC-A-32 (R4 artımlı R4a-5 T1, Y644 — yayını tıkar; sahip kuralı "ACİL DURDUR her zaman görünür", Y221 / Ö.4-Y8): Ana Ekran seans kartının
 * işareti `<KendiDurdurmaIsareti hedef={kartAcilDurdurRef} />` hiçbir testle kilitli değildi. `hedef` silinse işaret KOŞULSUZ sayılır ve kart
 * kaydırılıp görünür alandan çıkınca (yapışkan Ana Ekran düğmesi ~1 000 px aşağıda) kayan ACİL DURDUR gizli kalırdı → ekranda ACİL DURDUR YOK.
 * G1'in kapısı (AppShell.UX098.anaEkranAcilDurdur) kancayı kapalı sahteliyor; bu kapı seans AÇIK, gerçek kabuk + Ana Ekran + kayıt ile:
 *  (a) kartın ve yapışkan düğmenin ACİL DURDUR'u alan DIŞINDA → kayan çubuk VAR · (b) kartınki alan İÇİNDE → YOK (tek düğme) · (c) kaydırınca
 *  kart alandan çıkar → kayan çubuk GERİ GELİR. Önce-KIRMIZI: `hedef` silinince (a) / (c) KIRMIZI (mutant).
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
// INC-A-32: G1 kapısı kancayı KAPALI sahteliyordu → seans kartı ve onun işareti hiç çizilmiyordu. Burada seans AÇIK (kart çizilir).
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: true,
    treatment: { mode: "Manuel", frequencyHz: 87, intensityMt: 1, durationSec: 1800 },
    elapsedSec: 180, remainingSec: 1620, loading: false, stopping: false, sessionStopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(), benimse: jest.fn(), durdurmaTeyitsiz: () => false,
    dbSessionId: 5,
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

import { kritikMetin } from "@/i18n/kritik";

/** 384 × 824 telefon: kaydırma alanı 88…824; kartın ACİL DURDUR'u (kartY) ve Ana Ekran'ın yapışkan düğmesi (yapY) ayrı ölçülür. */
const olcu = { alanY: 88, alanH: 736, kartY: 300, yapY: 1034, h: 52 };
const KAYAN = /ACİL DURDUR \(1 bobin\)/;
const KART_ETIKETI = () => kritikMetin("guvenlik.acilDurdur.seansKartiEtiketi");
const YAPISKAN_ETIKETI = () => kritikMetin("guvenlik.acilDurdur.erisimEtiketi");
type Olcum = (x: number, y: number, g: number, h: number) => void;
function olcumleriKur() {
  jest.spyOn((View as any).prototype, "measureInWindow").mockImplementation(function (this: any, cb: unknown) {
    const etiket = String(this.props?.accessibilityLabel ?? "");
    if (this instanceof (ScrollView as any)) (cb as Olcum)(0, olcu.alanY, 384, olcu.alanH);
    else if (etiket === KART_ETIKETI()) (cb as Olcum)(16, olcu.kartY, 170, olcu.h);
    else if (etiket === YAPISKAN_ETIKETI()) (cb as Olcum)(16, olcu.yapY, 352, olcu.h);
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
async function kaydir(u: ReturnType<typeof render>, kartY: number) {
  olcu.kartY = kartY;
  const sv = u.UNSAFE_root.findAll((n: { props: object }) => typeof (n.props as { onScroll?: unknown }).onScroll === "function")[0];
  await act(async () => {
    fireEvent.scroll(sv, { nativeEvent: { contentOffset: { y: 300 - kartY } } });
  });
}

let hataSus: jest.SpyInstance;
beforeEach(() => {
  mockSnap = SEANS;
  Object.assign(olcu, { alanY: 88, alanH: 736, kartY: 300, yapY: 1034, h: 52 });
  hataSus = jest.spyOn(console, "error").mockImplementation(() => undefined);
  olcumleriKur();
});
afterEach(() => {
  hataSus.mockRestore();
  jest.restoreAllMocks();
});

describe("INC-A-32 — seans kartının ACİL DURDUR işareti hedefli (kart alandan çıkınca kayan çubuk geri gelir)", () => {
  it("aparat: seans açık → kart + kartın ACİL DURDUR'u + yapışkan Ana Ekran düğmesi çizili", async () => {
    const u = await ciz();
    expect(u.queryByTestId("ana-seans-karti")).not.toBeNull();
    expect(u.queryByLabelText(KART_ETIKETI())).not.toBeNull();
    expect(u.queryByLabelText(YAPISKAN_ETIKETI())).not.toBeNull();
  });

  it("KRİTİK (a): kartın ve yapışkan düğmenin ACİL DURDUR'u alan DIŞINDA → kayan ACİL DURDUR VAR", async () => {
    olcu.kartY = -300;
    const u = await ciz();
    expect(u.queryByText(KAYAN)).not.toBeNull();
  });

  it("KARŞIT (b): kartın ACİL DURDUR'u alan İÇİNDE → kayan çubuk YOK (tek düğme — A-51 / UX-023)", async () => {
    const u = await ciz();
    expect(u.queryByText(KAYAN)).toBeNull();
  });

  it("KRİTİK (c) SIRA: kart görünürken çubuk yok → kaydırınca kart alandan çıkar → çubuk GERİ GELİR; geri kaydırınca yine gizli", async () => {
    const u = await ciz();
    expect(u.queryByText(KAYAN)).toBeNull();
    await kaydir(u, -200);
    expect(u.queryByText(KAYAN)).not.toBeNull();
    await kaydir(u, 300);
    expect(u.queryByText(KAYAN)).toBeNull();
  });
});
