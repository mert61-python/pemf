/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * BG99 — telefon tarayıcısında geri tuşu bir basışta programdan çıkıyordu (seans sürerken de): boş sayfa, ACİL DURDUR yok, bobinler sürüyor.
 * GERÇEK: AppShell, useBackKey, useTeardownGuard, tarayıcı geçmişi (jsdom `history`), react-native-web Modal, onay penceresi. Sahte: canlı veri, ağ.
 * "Siteden çıktı" ölçüsü: geri basışından sonra geçmişte bekçi kaydı YOK (sıradaki basış önceki siteye gider) ya da `history.go(-2)` çağrıldı.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/domain/PairingQrScanner", () => ({ PairingQrScanner: () => null }));
jest.mock("expo-sharing", () => ({}));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteTelefon(),
}));
const idle = { stm: "online", coils: [] as unknown[], activeTreatment: { isActive: false } };
const running = { stm: "online", coils: [{ id: 1, running: true }], activeTreatment: { isActive: true } };
let mockLive: { snapshot: unknown; donanimBelirsiz?: boolean } = { snapshot: idle };
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ connectionQuality: "live", unreadCount: 0, reconnect: jest.fn(), ...mockLive }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));
const mockStop = jest.fn(async () => true);
jest.mock("@/services/exitStop", () => ({ stopForExit: () => mockStop() }));
let mockModule = false;
jest.mock("@/services/modules", () => ({ ...jest.requireActual("@/services/modules"), useModulSuruyor: () => mockModule }));
jest.mock("@/services/accountHop", () => ({ ...jest.requireActual("@/services/accountHop"), onaySonrasiEngel: async () => null }));
let mockOwnScreen = false;
jest.mock("@/services/backendPlace", () => ({ ...jest.requireActual("@/services/backendPlace"), backendBuMakinede: () => mockOwnScreen }));

import React, { act } from "react";
import { Modal, Text } from "react-native";
import { AppShell } from "@/components/ui/AppShell";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { platformAlert, platformConfirm } from "@/services/apiClient";
import { useAcikForm } from "@/tutorial/openForm";
import type { RouteKey } from "@/types/domain";
import { Sahne } from "../../../context/__tests__/operatorRig";

let s: Sahne;
let go: jest.SpyInstance;
let clock: jest.SpyInstance;
let now = 1_000_000;
const navigate = jest.fn();

beforeEach(() => {
  jest.useFakeTimers();
  mockLive = { snapshot: idle };
  mockModule = false;
  mockOwnScreen = false;
  mockToast.mockReset();
  mockStop.mockClear();
  navigate.mockClear();
  now = 1_000_000;
  clock = jest.spyOn(Date, "now").mockImplementation(() => now);
  window.history.pushState({ id: "onceki-site" }, "");
  window.history.pushState({ id: "uygulama" }, "");
  go = jest.spyOn(window.history, "go").mockImplementation(() => undefined);
  s = new Sahne();
});
afterEach(async () => {
  await s.sok();
  go.mockRestore();
  clock.mockRestore();
  jest.useRealTimers();
});

function Form() {
  useAcikForm(true);
  return <Text>form</Text>;
}
const draw = (route: RouteKey, child: React.ReactNode = <Text>içerik</Text>) =>
  s.ciz(
    <ApprovalDialogProvider>
      <AppShell activeRoute={route} onRouteChange={navigate}>{child}</AppShell>
    </ApprovalDialogProvider>,
  );
/** Tarayıcının geri tuşu (jsdom geçmişi; popstate zamanlayıcıyla gelir). */
const back = async () => {
  await act(async () => { window.history.back(); jest.advanceTimersByTime(50); });
  await s.bosalt();
};
const wait = (ms: number) => act(async () => { now += ms; jest.advanceTimersByTime(ms); });
/** Soru, açıldıktan 400 ms sonra yanıt alır (2.4.5). */
const answer = async (testid: string) => { await wait(400); await s.testIdTikla(testid); };
/** Art arda geri gidişlerin tamamı biter. */
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { jest.advanceTimersByTime(20); }); };
const insideApp = () => window.history.state?.id === "uygulama";
const guarded = () => window.history.state?.pemfBackGuard === true;
const dialog = () => document.querySelector('[data-testid="onay-penceresi"]')?.textContent ?? null;
const unloadAsked = () => {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};

describe("BG99 — telefon tarayıcısında geri tuşu", () => {
  it("KRİTİK: seans sürerken ana ekranda geri → sayfa açık kalır, sorulur; İptal'de seans sürer ve çıkılmaz", async () => {
    mockLive = { snapshot: running };
    await draw("dashboard");
    await back();
    expect(guarded()).toBe(true);
    expect(dialog()).toBe("Seans sürüyor");
    await answer("onay-penceresi-vazgec");
    expect(dialog()).toBeNull();
    expect(mockStop).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
  });

  it("KRİTİK: onaylanınca bobinler ÖNCE durur, sonra siteden çıkılır; tarayıcı ikinci kez sormaz", async () => {
    mockLive = { snapshot: running };
    await draw("dashboard");
    await back();
    let stoppedFirst = false;
    go.mockImplementation(() => { stoppedFirst = mockStop.mock.calls.length === 1; });
    await answer("onay-penceresi-onay");
    expect(go).toHaveBeenCalledWith(-2);
    expect(stoppedFirst).toBe(true);
    expect(unloadAsked()).toBe(false);
    await wait(2000); // geride sayfa yoktu, uygulama açık kaldı → koruma geri gelir
    expect(unloadAsked()).toBe(true);
  });

  // Yenilenen sayfada yönlendirici bekçi kaydının işaretini siler, kabuk yenisini ekler: geçmişte uygulamanın fazladan kaydı kalır.
  it("KRİTİK (yenilenmiş sayfa): onaydan sonra kalan eski kayıtlar da geçilir, siteden çıkılır", async () => {
    window.history.pushState({ id: "uygulama" }, "");
    go.mockRestore();
    mockLive = { snapshot: running };
    await draw("dashboard");
    await back();
    await answer("onay-penceresi-onay");
    await settle();
    expect(insideApp()).toBe(false);
  });

  it("yenilenmiş sayfa, boşta: ikinci basış eski kaydı da geçer ve çıkar; geride sayfa yoksa koruma geri gelir", async () => {
    window.history.pushState({ id: "uygulama" }, "");
    go.mockRestore();
    await draw("dashboard");
    await back();
    expect(mockToast).toHaveBeenCalledTimes(1);
    expect(insideApp()).toBe(true);
    await back();
    await settle();
    expect(insideApp()).toBe(false);
    expect(mockToast).toHaveBeenCalledTimes(1);
    await wait(2000);
    expect(guarded()).toBe(true);
  });

  it("KRİTİK (geç gelen veri): seans ekran açıldıktan sonra başlarsa da sorulur", async () => {
    await draw("dashboard");
    mockLive = { snapshot: running };
    await draw("dashboard");
    await back();
    expect(guarded()).toBe(true);
    expect(dialog()).toBe("Seans sürüyor");
  });

  it("KRİTİK: durum yalnız modülden biliniyorsa da ACİL DURDUR'un kalkacağı söylenir", async () => {
    mockModule = true;
    await draw("dashboard");
    await back();
    expect(dialog()).toBe("Bobinler çalışıyor olabilir");
    expect(document.body.textContent).toContain("Bu sayfadan çıkarsanız ACİL DURDUR düğmesi ekrandan kalkar.");
  });

  it("alt ekranda geri → ana ekran; sayfa açık kalır, yönlendirici olayı görmez", async () => {
    const router = jest.fn();
    window.addEventListener("popstate", router);
    await draw("gecmis");
    await back();
    window.removeEventListener("popstate", router);
    expect(navigate).toHaveBeenCalledWith("dashboard");
    expect(guarded()).toBe(true);
    expect(router).not.toHaveBeenCalled();
  });

  it("KRİTİK: seans sürerken ALT ekranda geri → sorulmaz, ana ekrana dönülür; bobinlere dokunulmaz", async () => {
    mockLive = { snapshot: running };
    await draw("gecmis");
    await back();
    expect(dialog()).toBeNull();
    expect(navigate).toHaveBeenCalledWith("dashboard");
    expect(guarded()).toBe(true);
    expect(mockStop).not.toHaveBeenCalled();
  });

  it("KRİTİK: yarım kalan form varsa önce sorulur; İptal'de form kalır, onayda ana ekrana dönülür", async () => {
    await draw("patients", <Form />);
    await back();
    expect(navigate).not.toHaveBeenCalled();
    expect(dialog()).toBe("Açık bir form var");
    await answer("onay-penceresi-vazgec");
    expect([dialog(), navigate.mock.calls.length]).toEqual([null, 0]);
    await back();
    await answer("onay-penceresi-onay");
    expect(navigate).toHaveBeenCalledWith("dashboard");
  });

  it("KRİTİK (H4T4): uyarının yerine gelen soruda hemen basılan geri soruyu yanıtlamaz, siteden de çıkarmaz; 400 ms sonra vazgeçer", async () => {
    mockLive = { snapshot: running };
    await draw("dashboard");
    let answer: boolean | undefined;
    await act(async () => { void platformConfirm("Ayarı sil", "Silinsin mi?", "Sil").then((ok) => { answer = ok; }); });
    await act(async () => platformAlert("Durdurma", "Gücü kesin.", { guvenlik: true }));
    await wait(400);
    await s.testIdTikla("onay-penceresi-onay");
    // Pencere geri tuşunu açılış canlandırması bitince dinler (jsdom kendiliğinden bitirmez).
    await act(async () => { for (let n = document.querySelector('[aria-modal="true"]')!.parentElement; n && n !== document.body; n = n.parentElement) n.dispatchEvent(new Event("animationend", { bubbles: true })); });
    await back();
    expect([dialog(), answer, guarded(), go.mock.calls.length, mockStop.mock.calls.length]).toEqual(["Ayarı sil", undefined, true, 0, 0]);
    await wait(400);
    await back();
    expect([dialog(), answer, guarded(), go.mock.calls.length, mockStop.mock.calls.length]).toEqual([null, false, true, 0, 0]);
  });

  it("açık pencere varken geri yalnız onu kapatır", async () => {
    const close = jest.fn();
    await draw("gecmis", <Modal visible transparent onRequestClose={close}><Text>pencere</Text></Modal>);
    await back();
    expect(close).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
    expect(guarded()).toBe(true);
  });

  it("boşta: ilk basış uyarır, 2 sn içindeki ikinci basış tarayıcıya kalır; süre dolunca koruma geri gelir", async () => {
    await draw("dashboard");
    await back();
    expect(mockToast).toHaveBeenCalledWith("Çıkmak için geri tuşuna tekrar basın", "info");
    expect(guarded()).toBe(false);
    await wait(2000);
    expect(guarded()).toBe(true);
  });

  it("KRİTİK: uyarının 2 sn'lik boşluğunda seans başlarsa koruma beklemeden gelir", async () => {
    await draw("dashboard");
    await back();
    mockLive = { snapshot: running };
    await draw("dashboard");
    expect(guarded()).toBe(true);
  });

  it("uyarı görünmediyse (hata iletisi ekranda) sayfa korumasız kalmaz", async () => {
    mockToast.mockReturnValue(false);
    await draw("dashboard");
    await back();
    expect(guarded()).toBe(true);
  });

  it("ileri tuşuyla dönülünce bir şey sorulmaz, ekran değişmez", async () => {
    await draw("dashboard");
    await back();
    mockToast.mockClear();
    await act(async () => { window.history.forward(); jest.advanceTimersByTime(50); });
    expect(guarded()).toBe(true);
    expect(mockToast).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it("sekme kapatma / yenileme: seans sürerken tarayıcı sorar; boşta ve cihazın kendi ekranında sormaz", async () => {
    await draw("dashboard");
    expect(unloadAsked()).toBe(false);
    mockLive = { snapshot: running };
    await draw("dashboard");
    expect(unloadAsked()).toBe(true);
    mockOwnScreen = true;
    expect(unloadAsked()).toBe(false);
  });

  it("kabuk sökülünce geri tuşu tarayıcınındır", async () => {
    await draw("gecmis");
    await s.ciz(<Text>giriş</Text>);
    await back();
    expect(navigate).not.toHaveBeenCalled();
    expect(guarded()).toBe(false);
    mockLive = { snapshot: running };
    expect(unloadAsked()).toBe(false);
  });
});
