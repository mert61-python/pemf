/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * YENİ-B18 — kaydırma alanı kabuğundur, bütün ekranlar paylaşır: Geçmiş'te 483 px inip Seans'a dönen hekim Seans'ı 494 px'te buluyor, hasta
 * kartını görmüyordu. İlk açılışta sayfa yüklenirken yer kendiliğinden 0'a düştüğü için kusur yalnız İKİNCİ girişte görünür.
 * SÖZLEŞME: ekran (profil + rota) değişince sayfa animasyonsuz başa döner; aynı ekranda kullanıcının yeri durur; açılırken kendi hedefine
 * kaydıran ekran ezilmez; «ekranın kendi ACİL DURDUR'u görünür mü» yeni yerden ölçülür (yüzen düğme yanlışlıkla gizli kalmaz).
 * GERÇEK: AppShell, ScrollToContext, ResultAnchor, KendiDurdurmaIsareti, SettingsScreen, react-native-web. SAHTE: kutu ölçüleri ve kaydırma
 * konumu (jsdom'da yerleşim yok), canlı veri, ağ.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require("react-native");
  return { GlobalEmergencyStop: ({ gizle }: { gizle: boolean }) => (gizle ? null : <View testID="floating-stop" />) };
});
jest.mock("@/components/domain/PairingQrScanner", () => ({ PairingQrScanner: () => null }));
jest.mock("expo-sharing", () => ({}));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
let mockWide = false;
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockWide ? m.sahteMasaustu() : m.sahteTelefon();
  },
}));
let mockLive: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
let mockMode = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, isExpert: true, isResearcher: false, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn(), session: { email: "dr@klinik.com" } }) }));
jest.mock("@/context/AppNavContext", () => ({
  ...jest.requireActual("@/context/AppNavContext"),
  useAppNav: () => ({ navigateTo: jest.fn(), ayarBolumuIste: jest.fn(), ayarBolumuIstegiOku: () => "baglanti" }),
}));
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { version: "2.4.4" } } }));

import React, { act, useRef } from "react";
import { View } from "react-native";
import { AppShell } from "@/components/ui/AppShell";
import { KendiDurdurmaIsareti } from "@/components/ui/OwnStopControl";
import { ResultAnchor } from "@/components/domain/ResultAnchor";
import { useBringIntoView } from "@/context/ScrollToContext";
import { useSubPage } from "@/context/SubPageContext";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { spacing } from "@/theme/tokens";
import type { RouteKey } from "@/types/domain";
import { Sahne } from "../../../context/__tests__/operatorRig";

/** Kaydırma alanı pencerede 60…760; içindeki kutunun sayfadaki yeri `data-y`. */
const AREA_TOP = 60, AREA_HEIGHT = 700, SECTION = 640;
let position = 0;
/** `late`: telefon uygulaması — yer sonradan değişir, kısılan kaydırma olayı hiç gelmez. */
let late = false;
const calls: { top: number; behavior?: string }[] = [];
let s: Sahne;
let boxes: jest.SpyInstance;

type Area = HTMLElement & { getInnerViewRef?: () => HTMLElement & { measureInWindow: unknown } };
const area = () => Array.from(document.querySelectorAll<Area>("div")).find((e) => e.getInnerViewRef && e.contains(document.querySelector('[data-testid="screen"]')))!;
const box = (top: number, height: number) => ({ x: 0, y: top, left: 0, top, right: 360, bottom: top + height, width: 360, height, toJSON: () => ({}) }) as DOMRect;

beforeEach(() => {
  mockWide = false;
  mockMode = "veterinarian";
  mockLive = live();
  position = 0;
  late = false;
  calls.length = 0;
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => "{}", json: async () => ({}) }));
  boxes = jest.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if ((this as Area).getInnerViewRef) return box(AREA_TOP, AREA_HEIGHT);
    if ((this.getAttribute("data-testid") ?? "").startsWith("ayar-bolumu-")) return box(AREA_TOP + SECTION - position, 400);
    return box(AREA_TOP + Number(this.closest("[data-y]")?.getAttribute("data-y") ?? 0) - position, 50);
  });
  (Element.prototype as unknown as { scroll: unknown }).scroll = function (this: Element, to: { top: number; behavior?: string }) {
    calls.push(to);
    if (late) return void setTimeout(() => { position = to.top; }, 40);
    position = to.top;
    this.dispatchEvent(new Event("scroll"));
  };
  s = new Sahne();
});
afterEach(async () => {
  await s.sok();
  boxes.mockRestore();
  delete (Element.prototype as unknown as { scroll?: unknown }).scroll;
});

const live = (over: object = {}) => ({
  connectionQuality: "live", unreadCount: 0, reconnect: jest.fn(), wsConnected: true, snapshot: { stm: "online", coils: [], activeTreatment: { isActive: false } }, ...over,
});
const at = (y: number) => ({ dataSet: { y } }) as object;
const Plain = () => <View testID="screen" />;
const RESULT = 600;
const WithResult = ({ of }: { of: object }) => <View testID="screen"><View {...at(RESULT)}><ResultAnchor of={of} /></View></View>;
function OwnStop({ y }: { y: number }) {
  const button = useRef<View>(null);
  return <View testID="screen"><View ref={button} {...at(y)} /><KendiDurdurmaIsareti hedef={button} /></View>;
}
/** Basılan düğmenin yanıtı (ret / hata kutusu), sayfanın `y` yerinde. */
function WithAnswer({ y, answer }: { y: number; answer: object | null }) {
  const box = useBringIntoView(answer);
  return <View testID="screen">{answer ? <View ref={box} {...at(y)} /> : null}</View>;
}
function WithSubPage({ open }: { open: boolean }) {
  useSubPage(open ? "Bölüm" : null, () => {});
  return <View testID="screen" />;
}

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 250)); });
/** Gerçek yönlendiricideki gibi: rota değişince ekran yeniden kurulur, kabuk yerinde kalır. */
const show = async (route: RouteKey, screen: React.ReactElement = <Plain />) => {
  await s.ciz(<AppShell activeRoute={route} onRouteChange={jest.fn()}><React.Fragment key={`${mockMode}:${route}`}>{screen}</React.Fragment></AppShell>);
  await settle();
};
const userScrolls = async (y: number) => {
  position = y;
  await act(async () => { area().dispatchEvent(new Event("scroll")); });
  await settle();
  calls.length = 0;
};
const floating = () => document.querySelector('[data-testid="floating-stop"]') !== null;

it.each([["telefon", false], ["bilgisayar", true]])("KRİTİK (%s): daha önce açılmış ekrana dönünce de sayfa başından açılır, kayma canlandırılmaz", async (_ad, wide) => {
  mockWide = wide;
  await show("control");
  expect(calls).toEqual([]); // ilk açılışta kaydıracak bir şey yok
  await userScrolls(904);
  await show("gecmis");
  expect(position).toBe(0);
  await userScrolls(483);
  await show("control");
  expect([position, calls.map((c) => [c.top, c.behavior])]).toEqual([0, [[0, "auto"]]]);
});

it("KRİTİK: aynı rotada profil değişince açılan ekran da başından başlar", async () => {
  await show("patients");
  await userScrolls(300);
  mockMode = "researcher";
  await show("patients");
  expect(position).toBe(0);
});

it("KARŞIT: aynı ekranda veri, bağlantı, pencere boyu ya da alt bölüm değişince kullanıcının yeri durur", async () => {
  await show("control", <WithSubPage open={false} />);
  await userScrolls(420);
  mockLive = live({ snapshot: { stm: "online", coils: [], patient: { name: "Boncuk" }, activeTreatment: { isActive: true, durationSec: 600, elapsedSec: 5 } } });
  await show("control", <WithSubPage open={false} />);
  mockLive = live({ connectionQuality: "offline", wsConnected: false });
  await show("control", <WithSubPage open={false} />);
  mockLive = live();
  mockWide = true;
  await show("control", <WithSubPage open={false} />);
  mockWide = false;
  await show("control", <WithSubPage open />);
  await show("control", <WithSubPage open={false} />);
  expect([position, calls]).toEqual([420, []]);
});

describe("açılırken kendi hedefine kaydıran ekran ezilmez", () => {
  it.each([["web: ölçü sonradan gelir", false], ["telefon uygulaması: ölçü hemen gelir", true]])("KRİTİK SIRA: beklerken biten değerlendirme (%s)", async (_ad, sync) => {
    await show("gecmis");
    await userScrolls(483);
    if (sync) {
      const measureNow = function (this: Element, cb: (x: number, y: number, w: number, h: number) => void) {
        const b = this.getBoundingClientRect();
        cb(b.left, b.top, b.width, b.height);
      };
      area().getInnerViewRef!().measureInWindow = measureNow;
    }
    await show("ai", <WithResult of={{}} />);
    expect(calls.map((c) => c.top)).toEqual([0, RESULT - spacing.md]);
    expect(position).toBe(RESULT - spacing.md);
  });

  it("KRİTİK: bildirimden istenen Ayarlar bölümü", async () => {
    await show("gecmis");
    await userScrolls(483);
    await show("settings", <View testID="screen"><SettingsScreen /></View>);
    expect(position).toBe(SECTION - spacing.md);
  });
});

describe("yüzen ACİL DURDUR yeni yerden ölçülür", () => {
  it.each([["web", false], ["telefon uygulaması: yer geç değişir, kaydırma olayı gelmez", true]])("KRİTİK SIRA (%s): ekranın kendi düğmesi eski yerde görünür, başa dönünce aşağıda → yüzen düğme GÖRÜNÜR", async (_ad, isLate) => {
    await show("gecmis");
    await userScrolls(483);
    expect(floating()).toBe(true);
    late = isLate;
    await show("control", <OwnStop y={900} />);
    expect([position, floating()]).toEqual([0, true]);
  });

  it("KARŞIT: kendi düğmesi sayfanın başındaysa dönüşte yüzen düğme gizlenir (tek düğme)", async () => {
    await show("gecmis");
    await userScrolls(483);
    await show("control", <OwnStop y={100} />);
    expect([position, floating()]).toEqual([0, false]);
  });
});

describe("2.4.5 #4 / #20: düğmenin yanıtı (ret / hata kutusu) görünen yere gelir", () => {
  it.each([
    ["yukarıda kaldı", false, 600, 100],
    ["aşağıda kaldı", false, 0, 900],
    ["telefonda alt menünün arkasında", false, 0, 640],
    ["bilgisayarda yukarıda kaldı", true, 600, 100],
  ])("KRİTİK: kutu %s → sayfa kutuya kayar", async (_ad, wide, from, y) => {
    mockWide = wide;
    await show("ai", <WithAnswer y={y} answer={null} />);
    await userScrolls(from);
    await show("ai", <WithAnswer y={y} answer={{}} />);
    expect(calls.map((c) => c.top)).toEqual([y - spacing.md]);
  });

  it("KARŞIT: kutu zaten görünüyorsa sayfa oynamaz", async () => {
    await show("ai", <WithAnswer y={500} answer={null} />);
    await userScrolls(300);
    await show("ai", <WithAnswer y={500} answer={{}} />);
    expect([position, calls]).toEqual([300, []]);
  });

  it("aynı yanıt yeniden çizilince oynamaz; yeni yanıt yine gösterilir", async () => {
    const first = {};
    await show("ai", <WithAnswer y={100} answer={first} />);
    await userScrolls(600);
    await show("ai", <WithAnswer y={100} answer={first} />);
    expect([position, calls]).toEqual([600, []]);
    await show("ai", <WithAnswer y={100} answer={{}} />);
    expect(position).toBe(100 - spacing.md);
  });
});
