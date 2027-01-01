// Author: mertaygn, cglrgrkn
/**
 * INC-A-1 (erken inceleme A-G5K-1 test + G5K-GY-1, YÜKSEK · UX-107) — telefonda alttaki tost ACİL DURDUR'a DOKUNUŞU YUTMAZ ve onu ÖRTMEZ.
 * =============================================================================================================================
 * KUSUR: UX-107 tostu telefonda içerik bandına (alttan ≈ 160 px) indirdi; tostun gövde View'unda `pointerEvents` yoktu → görünürken
 * (3–4 sn) altındaki dokunuşları yutuyordu. Ekranın KENDİ ACİL DURDUR'u (Ana Ekran, yerelde yapışkan değil) bu banda denk gelirse basılamıyor,
 * üstelik UX-098 ölçüsü düğmeyi "görünür" sayıp kayan çubuğu da gizliyordu. Giriş kayması (+20) tostu çubuğun üst ≈ 8 px'ine bindiriyordu.
 * DÜZELTME: tost gövdesi dokunuşu GEÇİRİR (`pointerEvents="none"`, kabı `box-none`) · altta görünen tostun bandı kabuğun görünürlük ölçüsüne
 * katılır (düğme tostun altında kalırsa kayan ACİL DURDUR GERİ GELİR) · giriş kayması tost ile çubuk arasındaki boşluğu (spacing.md) aşmaz.
 * Gerçek: `ToastProvider`, `AppShell`, `DashboardScreen`, `GlobalEmergencyStop`, ölçü işlevi. Sahte: düğüm ölçüsü (`measureInWindow`), ağ, bağlamlar.
 * KARŞIT (A-51 fazlalık karşıtı): düğme tostun ÜSTÜNDE görünürken tost çıkınca kayan çubuk gizli KALIR.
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
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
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
import { ScrollView, StyleSheet, View } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import { ToastProvider, useToast } from "@/components/ui/ToastProvider";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { rs, spacing, touch } from "@/theme/tokens";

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

/** Telefon (384 × 824): kaydırma alanı 88…824 (alt menü ve tost bu alanın ÜSTÜNDE çizilir — pencere altından ölçülür). */
const PENCERE_ALT = 824;
const olcu = { alanY: 88, alanH: 736, dugmeY: 300, dugmeH: 52 };
const DUGME_ETIKETI = /acil durdur/i;
const KAYAN = "acil-durdur-cubugu";
/** Yüzen çubuk yokken tostun pencere altından uzaklığı (güvenli alan 0) ve ölçülen yüksekliği. */
const TOST_ALT = rs(76) + spacing.md;
/** GES: bottom = altOrtu + inset + md, yükseklik ≥ max(min, rs52). */
const CUBUK_USTU = rs(76) + spacing.md + Math.max(touch.min, rs(52));
const tostAlti = (u: ReturnType<typeof render>) => (StyleSheet.flatten(tostKabi(u, "Kaydedildi").props.style as never) as { bottom: number }).bottom;
const TOST_H = 64;
type Olcum = (x: number, y: number, g: number, h: number) => void;

let goster: ReturnType<typeof useToast>["showToast"];
function Tuketici() {
  goster = useToast().showToast;
  return null;
}

async function ciz() {
  jest.spyOn((View as any).prototype, "measureInWindow").mockImplementation(function (this: any, cb: unknown) {
    if (this instanceof (ScrollView as any)) (cb as Olcum)(0, olcu.alanY, 384, olcu.alanH);
    else if (DUGME_ETIKETI.test(String(this.props?.accessibilityLabel ?? ""))) (cb as Olcum)(16, olcu.dugmeY, 352, olcu.dugmeH);
  });
  const u = render(
    <ToastProvider>
      <Tuketici />
      <AppShell activeRoute="dashboard" onRouteChange={jest.fn()}>
        <DashboardScreen />
      </AppShell>
    </ToastProvider>,
  );
  await act(async () => {});
  return u;
}
async function kaydir(u: ReturnType<typeof render>, dugmeY: number) {
  olcu.dugmeY = dugmeY;
  const sv = u.UNSAFE_root.findAll((n: { props: object }) => typeof (n.props as { onScroll?: unknown }).onScroll === "function")[0];
  await act(async () => {
    fireEvent.scroll(sv, { nativeEvent: { contentOffset: { y: 1000 - dugmeY } } });
  });
}
/** Tostu göster ve kabının yerleşimini bildir (jest onLayout'u kendiliğinden çağırmaz). */
async function tost(u: ReturnType<typeof render>, metin = "Kaydedildi") {
  await act(async () => {
    goster(metin, "success");
  });
  const kap = tostKabi(u, metin);
  if (typeof kap.props.onLayout !== "function") return; // düzeltme öncesi kap yerleşim bildirmiyordu
  await act(async () => {
    fireEvent(kap as never, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: TOST_H } } });
  });
}
type Dugum = { parent?: Dugum | null; props: { style?: unknown; pointerEvents?: string; onLayout?: unknown } };
function tostKabi(u: ReturnType<typeof render>, metin: string): Dugum {
  let n: Dugum | null | undefined = u.getByText(metin) as unknown as Dugum;
  for (let i = 0; i < 12 && n; i++) {
    const st = StyleSheet.flatten(n.props?.style as never) as Record<string, unknown> | undefined;
    if (st && st.position === "absolute") return n;
    n = n.parent;
  }
  throw new Error("tost kabı bulunamadı");
}

let hataSus: jest.SpyInstance;
beforeEach(() => {
  mockSnap = SEANS;
  Object.assign(olcu, { alanY: 88, alanH: 736, dugmeY: 300, dugmeH: 52 });
  hataSus = jest.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  hataSus.mockRestore();
  jest.restoreAllMocks();
});

describe("INC-A-1 — telefonda alttaki tost ACİL DURDUR'a dokunuşu yutmaz ve onu örtmez", () => {
  it("KRİTİK: tostun HİÇBİR katmanı dokunuş almaz (gövde `none`, kap `box-none`) — altındaki ACİL DURDUR basılabilir", async () => {
    const u = await ciz();
    await act(async () => {
      goster("Kaydedildi", "success");
    });
    let n: Dugum | null | undefined = u.getByText("Kaydedildi") as unknown as Dugum;
    const katmanlar: (string | undefined)[] = [];
    for (let i = 0; i < 12 && n; i++) {
      if (n.props.pointerEvents !== undefined || n === tostKabi(u, "Kaydedildi")) katmanlar.push(n.props.pointerEvents);
      if (n === tostKabi(u, "Kaydedildi")) break;
      n = n.parent;
    }
    expect(katmanlar).toContain("none");
    expect(katmanlar.every((p) => p === "none" || p === "box-none")).toBe(true);
  });

  it("KRİTİK: kendi ACİL DURDUR'u tostun bandında kalınca kayan ACİL DURDUR GERİ GELİR (tost yokken gizli)", async () => {
    const u = await ciz();
    await kaydir(u, PENCERE_ALT - TOST_ALT - olcu.dugmeH); // düğmenin alt kenarı tostun alt kenarında — eski ölçüye göre "görünür"
    expect(u.queryByTestId(KAYAN)).toBeNull(); // aparat: tost yokken düğme görünür → çubuk gizli
    await tost(u);
    expect(u.queryByTestId(KAYAN)).not.toBeNull();
    // Geri gelen çubuğun yerinde ileti duruyordu: çubuğun üstüne çıkar, çubuk kalır (gidip gelmez).
    expect(tostAlti(u)).toBeGreaterThanOrEqual(CUBUK_USTU + spacing.md);
    await kaydir(u, olcu.dugmeY);
    expect(u.queryByTestId(KAYAN)).not.toBeNull();
  });

  it("KARŞIT (A-51): düğme tostun ÜSTÜNDE görünürken tost çıkınca kayan çubuk gizli KALIR", async () => {
    const u = await ciz();
    await kaydir(u, 300);
    await tost(u);
    expect(u.queryByTestId(KAYAN)).toBeNull();
  });

  it("KRİTİK (G5K-GY-1): giriş / çıkış kayması tost ile ACİL DURDUR çubuğu arasındaki boşluğu aşmaz (çubuğa binmez)", async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Animated } = require("react-native");
    const deger = jest.spyOn(Animated.Value.prototype, "setValue");
    const u = await ciz();
    await kaydir(u, 5000); // kendi düğmesi ekranda değil → yüzen çubuk çizili
    expect(u.queryByTestId(KAYAN)).not.toBeNull();
    await tost(u);
    const kaymalar = deger.mock.calls.map((c) => Number(c[0])).filter((v) => v !== 0);
    expect(kaymalar.length).toBeGreaterThan(0);
    for (const k of kaymalar) expect(tostAlti(u) - k).toBeGreaterThanOrEqual(CUBUK_USTU);
  });
});
