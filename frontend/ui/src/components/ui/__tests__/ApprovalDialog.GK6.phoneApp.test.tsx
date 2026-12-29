// Author: mertaygn, cglrgrkn
/**
 * GK6a YENİ-A10 (telefon uygulaması, Y221) — soru ve uyarı Android'in kendi penceresiyle (`Alert.alert`) açılınca ACİL DURDUR karartmanın
 * altında kalıyor, pencere kapanmadan bobinler durdurulamıyordu. Artık uygulama içi pencerede açılır ve pencere kendi çubuğunu çizer.
 * Sağlayıcı kökte, canlı veri ondan İÇERİDE takılıdır (`app/_layout.tsx` ↔ `PemfApp`): çubuk yine canlı durumu görür.
 * GERÇEK: LiveDataProvider, onay sağlayıcısı, köprü, apiClient'ın soru / uyarısı, GlobalEmergencyStop. SAHTE: WS, ağ, STOP isteği.
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api", websocketUrl: "ws://192.168.1.5:8000/ws", apiToken: "" },
  loadStoredApiToken: jest.fn(async () => undefined),
  isPairingUri: () => false,
}));
jest.mock("@/services/discovery", () => ({ discoverBackend: jest.fn(async () => null) }));
jest.mock("@/hooks/useNetworkReachability", () => ({ useNetworkReachability: () => undefined }));
jest.mock("@/hooks/useForegroundReconnect", () => ({ useForegroundReconnect: () => undefined }));
jest.mock("@/components/notice/DeviceNoticeSource", () => ({ DeviceNoticeSource: () => null }));
const mockStop = jest.fn(async () => ({ confirmed: true }));
jest.mock("@/services/emergencyStop", () => ({ performEmergencyStop: () => mockStop() }));
const mockWs: { onMessage?: (m: unknown) => void; onState?: (c: boolean) => void } = {};
jest.mock("@/services/wsClient", () => ({
  connectPemfWebSocket: (onMessage: (m: unknown) => void, onState: (c: boolean) => void) => {
    mockWs.onMessage = onMessage;
    mockWs.onState = onState;
    return () => undefined;
  },
}));

import React from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { Alert, Modal, Platform, StyleSheet, Text } from "react-native";
import i18n from "i18next";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { LiveDataProvider } from "@/context/LiveDataContext";
import { platformAlert, platformConfirm } from "@/services/apiClient";
import { uygulamaIciOnay } from "@/services/okBridge";
import { kritikMetin } from "@/i18n/critical";
import { useTeardownGuard } from "@/hooks/useTeardownGuard";

const realOS = Platform.OS;
const setOS = (os: string) => Object.defineProperty(Platform, "OS", { configurable: true, get: () => os });
let alert: jest.SpyInstance;
beforeEach(() => {
  setOS("android");
  mockStop.mockClear();
  alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  jest.spyOn(globalThis, "fetch").mockRejectedValue(new Error("ağ yok"));
});
afterEach(() => { setOS(realOS); jest.restoreAllMocks(); });

let guard: ReturnType<typeof useTeardownGuard>;
const Screen = () => { guard = useTeardownGuard(); return <Text>içerik</Text>; };
const App = ({ live = true }: { live?: boolean }) => (
  <ApprovalDialogProvider>{live ? <LiveDataProvider><Screen /></LiveDataProvider> : <Text>açılış</Text>}</ApprovalDialogProvider>
);
const open = async (live = true) => {
  const u = render(<App live={live} />);
  await act(async () => {});
  await act(async () => mockWs.onState?.(true));
  return u;
};
const coil = (running: boolean) => act(async () => {
  mockWs.onMessage?.({ type: "snapshot", data: {
    stm: "online", gateway: "online", mqtt: "devre_disi", activeTreatment: { isActive: false, mode: "Sistem Hazır" },
    coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, connected: true, running: running && id === 1 })), notifications: [],
  } });
});
const BAR = "acil-durdur-cubugu";
/** Soruyu açar; yanıtın sözü nesnede döner (async işlev sözü döndürse yanıtı beklerdi). */
const ask = async (fn: () => unknown) => { const asked: { answer?: unknown } = {}; await act(async () => { asked.answer = fn(); }); return asked as { answer: Promise<boolean> }; };

it.each<[string, () => unknown]>([
  ["uyarı", () => platformAlert("Parametreler uygulandı", "Yeni değerler sürüyor.")],
  ["onay", () => platformConfirm("Ayarı güncelle", "Kısa güncellensin mi?", "Güncelle")],
  ["silme sorusu", () => platformConfirm("Ayarı sil", "Kısa silinsin mi?", "Sil", { tehlikeli: true })],
])("KRİTİK: bobin sürülürken %s uygulama içinde açılır; pencerenin ACİL DURDUR'u basılır, tek dokunuş STOP yollar", async (_n, fn) => {
  await open();
  await coil(true);
  await ask(fn);
  expect(alert).not.toHaveBeenCalled();
  const dialog = screen.UNSAFE_getByType(Modal);
  expect(within(dialog).queryAllByTestId(BAR)).toHaveLength(1);
  await act(async () => void fireEvent.press(within(dialog).getByTestId(BAR)));
  expect(mockStop).toHaveBeenCalledTimes(1);
  // STOP soruyu yanıtlamaz: pencere açık kalır.
  expect(screen.getByTestId("onay-penceresi")).toBeTruthy();
});

it("KRİTİK SIRA: pencere açıkken bobin SONRADAN başlarsa çubuk gelir, kart onun üstüne kayar; bobin durunca kalkar", async () => {
  await open();
  await ask(() => platformAlert("Başlık", "Gövde"));
  const space = () => StyleSheet.flatten(screen.getByTestId("onay-penceresi-kart-perde").props.style).paddingBottom;
  expect([screen.queryByTestId(BAR), space()]).toEqual([null, 0]);
  await coil(true);
  fireEvent(screen.getByTestId(BAR), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 60 } } });
  expect(space()).toBeGreaterThan(60);
  await coil(false);
  expect([screen.queryByTestId(BAR), space()]).toEqual([null, 0]);
});

it("KRİTİK: pencere kapanınca çubuğu da kalkar (çift çizilmez)", async () => {
  await open();
  await coil(true);
  await ask(() => platformAlert("Başlık", "Gövde"));
  await act(async () => void fireEvent.press(screen.getByTestId("onay-penceresi-onay")));
  expect(screen.queryByTestId("onay-penceresi")).toBeNull();
  expect(screen.queryByTestId(BAR)).toBeNull();
});

it("KRİTİK: geri tuşu soruda VAZGEÇ demektir; ilk düğme İptal'dir", async () => {
  await open();
  const { answer } = await ask(() => platformConfirm("Ayarı sil", "Silinsin mi?", "Sil", { tehlikeli: true }));
  const labels = within(screen.UNSAFE_getByType(Modal)).getAllByRole("button").map((b) => b.props.accessibilityLabel);
  expect(labels).toEqual(["İptal", "Sil"]);
  await act(async () => screen.UNSAFE_getByType(Modal).props.onRequestClose());
  await expect(answer).resolves.toBe(false);
});

it("KRİTİK: üst üste iki soru sıraya girer, her biri kendi yanıtını alır", async () => {
  await open();
  const first = await ask(() => platformConfirm("Birinci", "1"));
  const second = await ask(() => platformConfirm("İkinci", "2"));
  expect(screen.getByTestId("onay-penceresi-baslik").props.children).toBe("Birinci");
  await act(async () => void fireEvent.press(screen.getByTestId("onay-penceresi-vazgec")));
  expect(screen.getByTestId("onay-penceresi-baslik").props.children).toBe("İkinci");
  await act(async () => void fireEvent.press(screen.getByTestId("onay-penceresi-onay")));
  await expect(Promise.all([first.answer, second.answer])).resolves.toEqual([false, true]);
});

describe("KRİTİK (H4-D.4): durdurma uyarısı sorunun ARKASINDA beklemez", () => {
  const title = () => screen.queryByTestId("onay-penceresi-baslik")?.props.children;
  const close = () => act(async () => void fireEvent.press(screen.getByTestId("onay-penceresi-onay")));
  const safety = (name: string) => ask(() => platformAlert(name, "Cihazın gücünü kesin.", { guvenlik: true }));

  it("açık sorunun üstünde ACİL DURDUR'a basılıp durma doğrulanamazsa uyarı HEMEN görünür; kapanınca soru yanıtsız yerinde", async () => {
    await open();
    await coil(true);
    const { answer } = await ask(() => platformConfirm("Ayarı sil", "Silinsin mi?", "Sil", { tehlikeli: true }));
    let settled = false;
    void answer.then(() => { settled = true; });
    mockStop.mockResolvedValueOnce({ confirmed: false });
    await act(async () => void fireEvent.press(screen.getByTestId(BAR)));
    expect(title()).toBe(kritikMetin("guvenlik.acilDurdur.teyitsizBaslik"));
    expect(screen.queryByTestId("onay-penceresi-vazgec")).toBeNull(); // sorunun düğmeleri uyarının altında basılmaz
    await close();
    expect([title(), settled]).toEqual(["Ayarı sil", false]);
    await close();
    await expect(answer).resolves.toBe(true);
    expect(title()).toBeUndefined();
  });

  it("sıradaki öteki uyarı ve soruların önüne geçer; iki güvenlik uyarısı geliş sırasıyla, sonra bekleyenler sırasıyla", async () => {
    await open();
    await ask(() => platformAlert("Parametreler uygulandı", "1"));
    await ask(() => platformConfirm("Soru", "2"));
    await safety("Birinci durdurma");
    await safety("İkinci durdurma");
    const seen: unknown[] = [];
    while (title()) { seen.push(title()); await close(); }
    expect(seen).toEqual(["Birinci durdurma", "İkinci durdurma", "Parametreler uygulandı", "Soru"]);
  });

  it("KARŞIT SIRA: uyarı açıkken gelen soru uyarının yerini almaz", async () => {
    await open();
    await safety("Durdurma");
    await ask(() => platformConfirm("Soru", "2"));
    expect(title()).toBe("Durdurma");
    await close();
    expect(title()).toBe("Soru");
  });
});

describe("KRİTİK (YENİ-A16): süren sürüşe dayanan soru, dayanağı kalkınca VAZGEÇİLMİŞ sayılır", () => {
  const title = () => screen.queryByTestId("onay-penceresi-baslik")?.props.children;
  const askExit = () => ask(() => guard("Profil değiştirmek"));
  const latch = (aktif: boolean, running = false) => act(async () => {
    mockWs.onMessage?.({ type: "snapshot", data: {
      stm: "online", gateway: "online", mqtt: "devre_disi", activeTreatment: { isActive: false, mode: "Sistem Hazır" }, estopMandali: { aktif },
      coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, connected: true, running })), notifications: [],
    } });
  });

  it("ACİL DURDUR'a basılınca soru HEMEN kalkar (yanıt beklenmez), arkasındaki iş yapılmaz; STOP bir kez gider", async () => {
    await open();
    await coil(true);
    const { answer } = await askExit();
    expect(title()).toBe(i18n.t("guvenlik.teardown.seansSuruyor"));
    mockStop.mockReturnValueOnce(new Promise(() => undefined));
    await act(async () => void fireEvent.press(screen.getByTestId(BAR)));
    expect(title()).toBeUndefined();
    expect(await Promise.race([answer, new Promise((r) => { setTimeout(r, 200, "yanıtsız"); })])).toBe(false);
    expect(mockStop).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => Promise<void>]>([
    ["mandal başka yerden takılınca (bobinler henüz sürüyor görünse de)", () => latch(true, true)],
    ["sürüş kendiliğinden bitince", () => coil(false)],
  ])("%s de kalkar", async (_n, change) => {
    await open();
    await coil(true);
    const { answer } = await askExit();
    await change();
    expect(title()).toBeUndefined();
    await expect(answer).resolves.toBe(false);
  });

  it("KARŞIT: sürüş sürerken gelen canlı veri soruyu kapatmaz; kilit takılıyken sorulan soru da durur", async () => {
    await open();
    await latch(true, true);
    const { answer } = await askExit();
    await latch(true, true);
    await coil(true);
    expect(title()).toBe(i18n.t("guvenlik.teardown.seansSuruyor"));
    await act(async () => void fireEvent.press(screen.getByTestId("onay-penceresi-vazgec")));
    await expect(answer).resolves.toBe(false);
  });

  it("KARŞIT: sürüşle ilgisi olmayan soru ACİL DURDUR'da da, sürüş bitince de yerinde durur ve yanıtlanır", async () => {
    await open();
    await coil(true);
    const { answer } = await ask(() => platformConfirm("Ayarı sil", "Silinsin mi?", "Sil", { tehlikeli: true }));
    await act(async () => void fireEvent.press(screen.getByTestId(BAR)));
    await latch(true);
    expect(title()).toBe("Ayarı sil");
    await act(async () => void fireEvent.press(screen.getByTestId("onay-penceresi-onay")));
    await expect(answer).resolves.toBe(true);
  });

  it("arkada sırada bekleyen soru da kalkar", async () => {
    await open();
    await coil(true);
    await ask(() => platformConfirm("Ayarı sil", "Silinsin mi?", "Sil"));
    const { answer } = await askExit();
    await coil(false);
    await expect(answer).resolves.toBe(false);
    await act(async () => void fireEvent.press(screen.getByTestId("onay-penceresi-vazgec")));
    expect(title()).toBeUndefined();
  });
});

it("ikinci yolu olan soru: üç düğme sırayla, ikincisi kendi işini çağırır ve onaylamış sayılmaz", async () => {
  await open();
  const share = jest.fn();
  const { answer } = await ask(() => uygulamaIciOnay({ baslik: "Rapor hazır", govde: "Rapor.pdf", tur: "onay", vazgecEtiketi: "Kapat", onayEtiketi: "Aç", ikinci: { etiket: "Paylaş", sec: share } }));
  const labels = within(screen.UNSAFE_getByType(Modal)).getAllByRole("button").map((b) => b.props.accessibilityLabel);
  expect(labels).toEqual(["Kapat", "Paylaş", "Aç"]);
  await act(async () => void fireEvent.press(screen.getByTestId("onay-penceresi-ikinci")));
  expect(share).toHaveBeenCalledTimes(1);
  await expect(answer).resolves.toBe(false);
});

it("KRİTİK: canlı veri takılmadan (açılışta) sorulan soru da görünür, çubuk çizilmez", async () => {
  render(<App live={false} />);
  await ask(() => platformAlert("Güncelleme var", "Gövde"));
  expect(screen.getByTestId("onay-penceresi")).toBeTruthy();
  expect(screen.queryByTestId(BAR)).toBeNull();
});

describe("KRİTİK: uygulama içi pencere takılı değilken soru KAYBOLMAZ, sistem penceresine düşer", () => {
  const systemAsks = async () => {
    platformAlert("Uyarı", "Gövde");
    expect(alert).toHaveBeenLastCalledWith("Uyarı", "Gövde");
    alert.mockImplementationOnce((_t, _m, buttons) => buttons[1].onPress());
    await expect(platformConfirm("Soru", "Gövde")).resolves.toBe(true);
    alert.mockImplementationOnce((_t, _m, buttons) => buttons[0].onPress());
    await expect(platformConfirm("Soru", "Gövde")).resolves.toBe(false);
  };

  it("takılmadan önce", systemAsks);

  it("söküldükten sonra (çizim hatası, kapanış)", async () => {
    const u = await open();
    u.unmount();
    await systemAsks();
  });

  it("iOS'ta her zaman (açık bir pencerenin üstüne ikinci RN penceresi sunulamaz)", async () => {
    setOS("ios");
    render(<App live={false} />);
    await systemAsks();
    expect(screen.queryByTestId("onay-penceresi")).toBeNull();
  });
});
