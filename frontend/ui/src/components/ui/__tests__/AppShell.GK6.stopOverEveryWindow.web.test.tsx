/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * GK6a YENİ-A10 (web) — ekran kendi ACİL DURDUR düğmesini çizerken (Seans, Ana Ekran) kabuğun yüzen çubuğu gizlenir. Üstüne pencere açılınca
 * ekranın düğmesi karartmanın altında kalıyor, yüzen çubuk da yalnız kabuğun üç menüsünde geri geliyordu: «Parametreler uygulandı»,
 * ayar silme / güncelleme ve profil değiştirme sorularında basılabilir durdurma yoktu. Artık HANGİ pencere açılırsa açılsın çubuk gelir.
 * GERÇEK: AppShell, GlobalEmergencyStop + body portalı, pencerelerin hepsi, onay sağlayıcısı ve köprüsü. SAHTE: bağlamlar, STOP isteği.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("@/components/ui/TopLayer", () => jest.requireActual("@/components/ui/TopLayer.web"));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/domain/PairingQrScanner", () => ({ PairingQrScanner: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-sharing", () => ({}));
jest.mock("@/services/modules", () => ({ useModulSuruyor: () => false }));
const mockStop = jest.fn(async () => ({ confirmed: true }));
jest.mock("@/services/emergencyStop", () => ({ performEmergencyStop: () => mockStop() }));
let mockWindow: object;
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow }));
let mockSnap: object;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnap, connectionQuality: "live", unreadCount: 0, reconnect: jest.fn(), wsConnected: true, donanimBelirsiz: false }),
}));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: jest.fn(), setSelectedPatient: jest.fn() }) }));
const mockSetMode = jest.fn();
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: mockSetMode }) }));
const mockLogout = jest.fn();
jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ logout: mockLogout, session: { email: "a@b.com" }, hesaplar: ["a@b.com"], hesabaGec: jest.fn(), hesaptanCik: jest.fn(), hesapEkle: jest.fn() }),
}));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => null, AUTO_LOCK_MS: 600000 }));
jest.mock("@/services/supabaseAuth", () => ({
  supabaseAuth: { auth: {} },
  oturumDeposu: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));

import React, { act } from "react";
import { Text, View } from "react-native";
import i18n from "i18next";
import { CabinService } from "@/components/domain/CabinService";
import { DevicePairingGuide } from "@/components/domain/DevicePairingGuide";
import { AccountMenu } from "@/components/domain/AccountMenu";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { AppShell } from "@/components/ui/AppShell";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { ImageStage } from "@/components/ui/ImageStage";
import { MenuPopup } from "@/components/ui/MenuPopup";
import { KendiDurdurmaIsareti } from "@/components/ui/OwnStopControl";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { platformAlert, platformConfirm } from "@/services/apiClient";
import { kritikMetin } from "@/i18n/critical";
import type { RouteKey } from "@/types/domain";
import { Sahne } from "../../../context/__tests__/operatorRig";
import { sahteMasaustu, sahteRay, sahteTelefon } from "../../../hooks/__tests__/responsiveMock";

const DRIVING = { stm: "online", coils: [{ id: 1, running: true, connected: true }], activeTreatment: { isActive: true } };
const IDLE = { stm: "online", coils: [{ id: 1, running: false, connected: true }], activeTreatment: { isActive: false } };
const web = { isWeb: true, isNative: false };
const SCREENS: [string, object][] = [
  ["telefon", sahteTelefon(web)],
  ["yan telefon", sahteRay({ ...web, width: 844, height: 390, isShort: true, isLandscape: true, isLandscapePhone: true, layout: "phone", sidebarWidth: 72 })],
  ["kısa pencere", sahteRay({ ...web, width: 1024, height: 480, isShort: true, isLandscape: true, isLandscapePhone: true, layout: "desktop", isTablet: false, isDesktop: true })],
  ["tablet", sahteRay(web)],
  ["bilgisayar", sahteMasaustu(web)],
];
const anchor = { current: null };
const none = () => {};
/** Ekranın içinden açılan pencereler. */
const DIALOGS: [string, React.ReactElement][] = [
  ["ortadaki kart (AI Pro önerisi, gözlem notu)", <ScrollableModalCard key="k" visible onRequestClose={none} title="Pencere"><Text>Gövde</Text></ScrollableModalCard>],
  ["alttan açılan kart", <ScrollableModalCard key="a" visible align="bottom" onRequestClose={none} title="Pencere"><Text>Gövde</Text></ScrollableModalCard>],
  ["düğme menüsü", <ActionMenu key="m" visible onClose={none} anchor={anchor} title="Menü" items={[{ key: "x", label: "Satır", onPress: none }]} />],
  ["alttan açılan menü", <MenuPopup key="p" visible onClose={none} title="Menü"><Text>Satır</Text></MenuPopup>],
  ["eşleştirme rehberi", <DevicePairingGuide key="e" visible onClose={none} />],
  ["e-posta hesapları", <AccountMenu key="h" visible onClose={none} onTumundenCik={none} />],
  ["kabin servisi", <CabinService key="s" visible onKapat={none}><Text>Gövde</Text></CabinService>],
];

let s: Sahne;
let setDialog: (d: React.ReactElement | null) => void;
let setSnap: (snap: object) => void;
function App({ route }: { route: RouteKey }) {
  const [dialog, set] = React.useState<React.ReactElement | null>(null);
  const [, redraw] = React.useState(0);
  setDialog = set;
  setSnap = (snap) => { mockSnap = snap; redraw((n) => n + 1); };
  return (
    <ToastProvider>
      <ApprovalDialogProvider>
        <AppShell activeRoute={route} onRouteChange={none}><View><KendiDurdurmaIsareti />{dialog}</View></AppShell>
      </ApprovalDialogProvider>
    </ToastProvider>
  );
}
beforeEach(() => { s = new Sahne(); mockStop.mockClear(); mockSetMode.mockClear(); mockLogout.mockClear(); mockSnap = DRIVING; });
afterEach(async () => { await s.sok(); });

const bars = () => Array.from(document.querySelectorAll<HTMLElement>('[data-testid="acil-durdur-cubugu"]'));
/** Öğenin body düzeyindeki yığın yeri: [z-index, body çocukları arasındaki sıra]. */
function layer(el: Element): [number, number] {
  let z = 0;
  let top: Element = el;
  for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
    const css = getComputedStyle(n);
    if (css.position !== "" && css.position !== "static" && css.zIndex !== "" && css.zIndex !== "auto") z = Number(css.zIndex);
    top = n;
  }
  return [z, Array.from(document.body.children).indexOf(top)];
}
const windows = () => Array.from(document.querySelectorAll('[aria-modal="true"]'));
/** Pencerenin açılış / kapanış canlandırması biter (jsdom kendiliğinden bitirmez). Açılan pencere Esc'i ancak o zaman dinler. */
const closed = () => act(async () => {
  for (const w of windows()) for (let n = w.parentElement; n && n !== document.body; n = n.parentElement) n.dispatchEvent(new Event("animationend", { bubbles: true }));
});
/** Yerine geçen pencerenin basış almadığı 400 ms dolar (H4T4). */
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 420))));
/** Pencere açıkken ACİL DURDUR TEK, her pencerenin üstünde ve basınca STOP gider. */
async function stopWorksOver() {
  expect(windows().length).toBeGreaterThan(0);
  expect(bars()).toHaveLength(1);
  const [z, order] = layer(bars()[0]);
  for (const w of windows()) {
    const [wz, wOrder] = layer(w);
    expect(z > wz || (z === wz && order > wOrder)).toBe(true);
  }
  await act(async () => bars()[0].click());
  expect(mockStop).toHaveBeenCalledTimes(1);
}

describe.each(SCREENS)("KRİTİK (Y221) · %s", (name, size) => {
  beforeEach(() => { mockWindow = size; });
  const before = name === "bilgisayar" ? 1 : 0; // bilgisayarda çubuk menünün altındadır, hiç gizlenmez

  describe.each<[string, RouteKey]>([["Seans", "control"], ["Ana Ekran", "dashboard"]])("%s", (_n, route) => {
    it.each<[string, () => void]>([
      ["«Parametreler uygulandı» uyarısı", () => platformAlert("Parametreler uygulandı", "Yeni değerler sürüyor.")],
      ["ayar silme sorusu", () => void platformConfirm("Ayarı sil", "Kısa silinsin mi?", "Sil", { tehlikeli: true })],
      ["ayar güncelleme sorusu", () => void platformConfirm("Ayarı güncelle", "Kısa güncellensin mi?", "Güncelle")],
    ])("%s açıkken ACİL DURDUR pencerenin üstünde ve basılıyor", async (_q, open) => {
      await s.ciz(<App route={route} />);
      expect(bars()).toHaveLength(before);
      await act(async () => open());
      await stopWorksOver();
    });

    it("profil değiştirme sorusu açıkken ACİL DURDUR pencerenin üstünde ve basılıyor", async () => {
      await s.ciz(<App route={route} />);
      await s.tikla(i18n.t("kabuk.profil.degistirEtiketi"));
      await s.metneTikla(i18n.t("kabuk.mod.evcilSahibi"));
      expect(document.querySelector('[data-testid="onay-penceresi"]')).not.toBeNull();
      await stopWorksOver();
    });
  });

  it.each(DIALOGS)("%s açıkken ACİL DURDUR TEK, pencerenin üstünde ve basılıyor; kapanınca ekranın kendi düğmesi yeter", async (_n, dialog) => {
    await s.ciz(<App route="control" />);
    await act(async () => setDialog(dialog));
    await stopWorksOver();
    await act(async () => setDialog(null));
    await s.bosalt();
    expect(bars()).toHaveLength(before);
  });

  it("KRİTİK (H4-D.4): soru açıkken durma doğrulanamazsa «gücü kesin» uyarısı hemen görünür; kapanınca soru yanıtsız durur", async () => {
    await s.ciz(<App route="control" />);
    const asked: { answer?: Promise<boolean> } = {};
    await act(async () => { asked.answer = platformConfirm("Ayarı sil", "Silinsin mi?", "Sil", { tehlikeli: true }); });
    const title = () => document.querySelector('[data-testid="onay-penceresi-baslik"]')?.textContent;
    mockStop.mockResolvedValueOnce({ confirmed: false });
    await stopWorksOver();
    expect(title()).toBe(kritikMetin("guvenlik.acilDurdur.teyitsizBaslik"));
    await settle();
    await s.metneTikla(i18n.t("ortak.kapat"));
    expect(title()).toBe("Ayarı sil");
    await settle();
    await s.metneTikla(i18n.t("ortak.iptal"));
    await expect(asked.answer).resolves.toBe(false);
  });

  it("KRİTİK (H4T4): uyarının yerine gelen soruda ACİL DURDUR ilk anda basılır; hemen basılan «Sil» ve Esc 400 ms geçmeden yanıt sayılmaz", async () => {
    let now = Date.now();
    const clock = jest.spyOn(Date, "now").mockImplementation(() => now);
    try {
      await s.ciz(<App route="control" />);
      let answer: boolean | undefined;
      await act(async () => { void platformConfirm("Ayarı sil", "Silinsin mi?", "Sil", { tehlikeli: true }).then((ok) => { answer = ok; }); });
      await act(async () => platformAlert("Durdurma", "Cihazın gücünü kesin.", { guvenlik: true }));
      now += 400;
      await s.metneTikla(i18n.t("ortak.kapat"));
      await stopWorksOver();
      await closed();
      const escape = () => act(async () => void document.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape" })));
      await s.testIdTikla("onay-penceresi-onay");
      await escape();
      expect([document.querySelector('[data-testid="onay-penceresi-baslik"]')?.textContent, answer]).toEqual(["Ayarı sil", undefined]);
      now += 400;
      await escape();
      expect(answer).toBe(false);
    } finally { clock.mockRestore(); }
  });

  it.each<[string, () => Promise<unknown>]>([
    ["profil değiştirme", () => s.metneTikla(i18n.t("kabuk.mod.evcilSahibi"))],
    ["çıkış", () => s.tikla(i18n.t("kabuk.cikis.etiket"))],
  ])("KRİTİK (YENİ-A16): %s sorusu açıkken ACİL DURDUR → soru ve menü kalkar, iş yapılmaz, kilit kutusu perdesiz görünür", async (_n, choose) => {
    await s.ciz(<App route="control" />);
    await s.tikla(i18n.t("kabuk.profil.degistirEtiketi"));
    await choose();
    expect(document.querySelector('[data-testid="onay-penceresi-baslik"]')?.textContent).toBe(i18n.t("guvenlik.teardown.seansSuruyor"));
    await act(async () => bars()[0].click());
    await act(async () => setSnap({ ...IDLE, estopMandali: { aktif: true, sebep: "UI" } }));
    await closed();
    expect(windows()).toEqual([]);
    expect(document.body.textContent).toContain(i18n.t("guvenlik.mandal.baslik"));
    expect(mockSetMode).not.toHaveBeenCalled();
    expect(mockLogout).not.toHaveBeenCalled();
    expect(mockStop).toHaveBeenCalledTimes(1);
  });

  it("KRİTİK SIRA: pencere açıkken SONRADAN başlayan seansta da çubuk gelir", async () => {
    mockSnap = IDLE;
    await s.ciz(<App route="control" />);
    await act(async () => platformAlert("Başlık", "Gövde"));
    expect(bars()).toHaveLength(0);
    await act(async () => setSnap(DRIVING));
    await stopWorksOver();
  });
});
