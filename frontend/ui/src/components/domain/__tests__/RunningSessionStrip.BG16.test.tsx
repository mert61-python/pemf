// Author: mertaygn, cglrgrkn
/**
 * BG16 — seans sürerken sayfa yenilenince profil sorusu geliyor (profil bilinçli olarak hatırlanmaz) ama ekranda süren seanstan söz yoktu:
 * kullanıcı seansın kesildiğini sanabiliyordu. Karşılama ekranı süren seansın hastasını ve kalan süresini yazar.
 */
jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null) }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/ui/EstopLatchBand", () => ({ EstopLatchBand: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteMasaustu(),
}));
let mockLive: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
const mockSetMode = jest.fn();
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: null, setUserMode: mockSetMode }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "op@klinik.com" }, logout: jest.fn() }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ tier: "pro", research: true }) }));

import React from "react";
import { act, render } from "@testing-library/react-native";
import i18n from "i18next";

import { RunningSessionStrip } from "@/components/domain/RunningSessionStrip";
import { WelcomeScreen } from "@/screens/WelcomeScreen";
import { setActiveProfile } from "@/services/activeProfile";
import { gelisDamgala } from "@/services/twinBridge";

const T = (k: string, o?: object) => i18n.t(k as never, o as never) as unknown as string;
const session = (over: object = {}) => {
  const s = { isActive: true, durationSec: 1200, elapsedSec: 300, ...over };
  gelisDamgala(s, Date.now() / 1000);
  return s;
};
const live = (activeTreatment: object | null, over: object = {}, snap: object = {}) => ({
  snapshot: { coils: [], stm: "online", patient: { name: "Boncuk", owner: "Ayşe" }, activeTreatment, ...snap },
  wsConnected: true, telemetryStale: false, haveRealData: true, donanimBelirsiz: false, ...over,
});
const strip = "karsilama-seans-suruyor";
const REMAINING = (dk: number) => T("giris.hosGeldin.seansKalan", { dk });

beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_000_000 });
  mockSetMode.mockClear();
  mockLive = live(null);
});
afterEach(() => jest.useRealTimers());

it("KRİTİK SIRA (veri geç gelir): karşılama açıkken seans bilgisi gelince hasta adı ve kalan süre yazılır; profil kendiliğinden SEÇİLMEZ", () => {
  mockLive = live({ isActive: false });
  const u = render(<WelcomeScreen />);
  expect(u.queryByTestId(strip)).toBeNull();
  mockLive = live(session());
  u.rerender(<WelcomeScreen />);
  expect(u.getByTestId(strip)).toBeTruthy();
  expect(u.getByText(T("kontrol.ekran.seansSuruyor", { ad: "Boncuk (Ayşe)" }))).toBeTruthy();
  expect(u.getByText(new RegExp(REMAINING(15)))).toBeTruthy();
  expect(u.getByText(new RegExp(T("giris.hosGeldin.seansaDon")))).toBeTruthy();
  expect(mockSetMode).not.toHaveBeenCalled();
});

it("kalan süre ekranda beklerken azalır, seans bitince şerit kalkar", () => {
  mockLive = live(session());
  const u = render(<RunningSessionStrip />);
  act(() => void jest.advanceTimersByTime(121_000));
  expect(u.getByText(new RegExp(REMAINING(13)))).toBeTruthy();
  mockLive = live({ isActive: false });
  u.rerender(<RunningSessionStrip />);
  expect(u.toJSON()).toBeNull();
  expect(jest.getTimerCount()).toBe(0);
});

it("süre dolmuş ama seans hâlâ açıksa eksi süre yazılmaz", () => {
  mockLive = live(session({ elapsedSec: 5000 }));
  const u = render(<RunningSessionStrip />);
  expect(u.getByText(new RegExp(REMAINING(0)))).toBeTruthy();
});

it.each([
  ["süresiz seans", session({ durationSec: 0 })],
  ["geçen süre bilinmiyor", { isActive: true, durationSec: 1200 }],
])("%s: kalan süre UYDURULMAZ", (_name, s) => {
  mockLive = live(s);
  const u = render(<RunningSessionStrip />);
  expect(u.getByText(T("kontrol.ekran.seansSuruyor", { ad: "Boncuk (Ayşe)" }))).toBeTruthy();
  expect(u.getByText(T("giris.hosGeldin.seansaDon"))).toBeTruthy();
});

it("hasta adı bilinmiyorsa ad yazılmaz", () => {
  mockLive = live(session(), {}, { patient: null });
  const u = render(<RunningSessionStrip />);
  expect(u.getByText(T("kontrol.ekran.seansSuruyorAdsiz"))).toBeTruthy();
});

it.each([
  ["bağlantı koptu", { wsConnected: false }, {}, "adsiz"],
  ["canlı veri eski", { telemetryStale: true }, {}, "adli"],
  ["kart bağlı değil", {}, { stm: "offline" }, "adli"],
  ["ad da bilinmiyor", { telemetryStale: true }, { patient: null }, "adsiz"],
])("KRİTİK: %s → 'sürüyor' denmez, kalan süre yazılmaz", (_name, over, snap, kind) => {
  mockLive = live(session(), over, snap);
  const u = render(<RunningSessionStrip />);
  expect(u.getByText(kind === "adli" ? T("kontrol.ekran.seansSuruyorBayat", { ad: "Boncuk (Ayşe)" }) : T("kontrol.ekran.seansSuruyorBayatAdsiz"))).toBeTruthy();
  expect(u.getByText(T("giris.hosGeldin.seansaDon"))).toBeTruthy();
});

it.each([
  ["sürüyor", {}, {}, "Boncuk (Ayşe) için deney sürüyor"],
  ["adı bilinmiyor", {}, { patient: null }, "Deney sürüyor"],
  ["canlı veri eski", { telemetryStale: true }, {}, "Boncuk (Ayşe) için deney sürüyor olabilir — durum doğrulanamadı"],
  ["bağlantı koptu", { wsConnected: false }, {}, "Deney sürüyor olabilir — durum doğrulanamadı"],
])("KRİTİK (Y861, araştırma): %s → şerit «deney» der", (_name, over, snap, title) => {
  const clear = setActiveProfile("researcher");
  mockLive = live(session(), over, snap);
  const u = render(<RunningSessionStrip />);
  expect(u.getByText(title)).toBeTruthy();
  clear();
});

it("tanıtımın örnek seansı değil, gerçek seans yazılır", () => {
  mockLive = { ...live(session()), gercekSnapshot: { coils: [], stm: "online", activeTreatment: { isActive: false } } };
  expect(render(<RunningSessionStrip />).toJSON()).toBeNull();
});

it("KRİTİK (2.4.5): seansın kendi hastası yazar; seçili olan başkaysa onun adı da sahibi de yazılmaz", () => {
  mockLive = live(session({ hastaAdi: "Zeytin" }));
  const u = render(<RunningSessionStrip />);
  expect(u.getByText(T("kontrol.ekran.seansSuruyor", { ad: "Zeytin" }))).toBeTruthy();
  expect(u.queryByText(/Boncuk|Ayşe/)).toBeNull();
});
