// Author: mertaygn, cglrgrkn
/**
 * YENİ-B12 — telefonda (390 px) süren seansın çipi ekranın adını bölmez. ÖLÇÜLEN: «00:48 kaldı · süre durdu» çipi 225 px, ada 33 px kalıyor,
 * «Seans» «Se / a…» oluyordu; araştırmada «Deney» (155 px) seans boyunca iki satırdı.
 * SÖZLEŞME: duraklayınca «süre durdu» sürenin ALTINA yazılır (iki satır da «00:48 kaldı»dan geniş değil → çip büyümez, ad kıpırdamaz);
 * araştırmada çip başlığın yanındayken alt menüdeki kısa ad yazılır. Bilgi eksilmez: tam cümleyi ve tam adı ekran okuyucu söyler.
 * GERÇEK: AppShell, SessionChip, useSessionClock. Sahte: canlı veri, profil, pencere ölçüsü (yerleşim burada ölçülmez).
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null),
}));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let mockLive: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
let mockMode = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React from "react";
import { Text } from "react-native";
import { render, within } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import i18n from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { gelisDamgala } from "@/services/twinBridge";
import type { RouteKey } from "@/types/domain";

const T = (k: string, o?: object) => i18n.t(k as never, o as never) as unknown as string;
const live = (over: object | null) => {
  const s = over && { isActive: true, durationSec: 60, elapsedSec: 12, ...over };
  if (s) gelisDamgala(s, Date.now() / 1000);
  return {
    snapshot: { coils: [], stm: "online", patient: { name: "Boncuk" }, activeTreatment: s },
    wsConnected: true, telemetryStale: false, haveRealData: true, connectionQuality: "live", unreadCount: 0, reconnect: jest.fn(),
  };
};
const shell = (route: RouteKey = "control") => <AppShell activeRoute={route} onRouteChange={jest.fn()}><Text>içerik</Text></AppShell>;

let size: jest.SpyInstance;
const phone = (width: number) => size.mockReturnValue({ width, height: 844, scale: 2, fontScale: 1 });
beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_000_000 });
  __bayrakTestiAyarla(true);
  mockMode = "veterinarian";
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- useWindowDimensions tembel getter: yalnız modül nesnesinde casuslanır
  size = jest.spyOn(require("react-native"), "useWindowDimensions");
  phone(390);
});
afterEach(async () => {
  size.mockRestore();
  await i18n.changeLanguage("tr");
  __bayrakTestiAyarla(null);
  jest.useRealTimers();
});

const PAUSED = { sureIsliyor: false };
type View = ReturnType<typeof render>;
/** Çipte görünen yazılar, satır satır. */
const chipLines = (u: View) => within(u.getByTestId("kabuk-seans-cipi")).UNSAFE_getAllByType(Text).map((x) => x.props.children as string);
const heading = (u: View) => within(u.getByTestId("kabuk-baslik-sol")).getByRole("header");

it.each(["tr", "en"])("KRİTİK (%s): süre durunca çip genişlemez — süre üstte, durduğu altta; tam cümle ekran okuyucuda", async (lang) => {
  await i18n.changeLanguage(lang);
  mockLive = live({});
  const u = render(shell());
  const left = T("kabuk.seansCipi.kalan", { sure: "00:48" });
  expect(chipLines(u)).toEqual([left]);
  mockLive = live(PAUSED);
  u.rerender(shell());
  expect(chipLines(u)).toEqual([left, T("kabuk.seansCipi.sureDurdu")]);
  expect(T("kabuk.seansCipi.durdu", { sure: left })).toBe(`${left} · ${T("kabuk.seansCipi.sureDurdu")}`);
  expect(u.getByLabelText(`Boncuk · ${T("kabuk.seansCipi.durdu", { sure: left })}`)).toBeTruthy();
  expect(heading(u).props.children).toBe(T("kabuk.menu.seans"));
});

it("KARŞIT: geniş ekranda çip tek satırda, tam cümleyle kalır", () => {
  size.mockReturnValue({ width: 1440, height: 900, scale: 1, fontScale: 1 });
  mockLive = live(PAUSED);
  expect(chipLines(render(shell()))).toEqual(["Boncuk ·", "00:48 kaldı · süre durdu"]);
});

it("KRİTİK (Y871): telefonda geniş bir yazı tipi seçiliyse de ad bölünmez: uzun adda çip alt satıra iner, kısa adda başlıkta kalır", () => {
  phone(400);
  mockLive = live({});
  const below = (route: RouteKey) => !!render(shell(route)).queryByTestId("kabuk-baslik-alt");
  expect([below("control"), below("simulator")]).toEqual([false, true]);
});

it("KRİTİK (araştırma): seans sürerken de bitince de başlık «Deney» (Y861)", () => {
  mockMode = "researcher";
  mockLive = live({});
  const u = render(shell());
  expect([heading(u).props.children, heading(u).props.accessibilityLabel]).toEqual(["Deney", undefined]);
  mockLive = live(null);
  u.rerender(shell());
  expect([heading(u).props.children, heading(u).props.accessibilityLabel]).toEqual(["Deney", undefined]);
});

it.each<[string, () => void, RouteKey, string]>([
  ["dar telefon (çip alttaki satırda)", () => phone(320), "control", "Deney"],
  ["bilgisayar", () => size.mockReturnValue({ width: 1440, height: 900, scale: 1, fontScale: 1 }), "control", "Deney"],
  ["kısa adı olmayan ekran", () => {}, "gecmis", "Geçmiş"],
])("KARŞIT (araştırma): %s → ad tam yazılır", (_ad, setUp, route, name) => {
  mockMode = "researcher";
  setUp();
  mockLive = live({});
  expect(heading(render(shell(route))).props.children).toBe(name);
});
