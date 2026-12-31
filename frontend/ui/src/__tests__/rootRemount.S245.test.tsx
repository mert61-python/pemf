// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 · HASTA GÜVENLİĞİ: Android ekranı AYNI süreçte yeniden kurunca (uygulama güncellenince ölçüldü) yeni kök takılır, ESKİSİ sonra sökülür.
 * Sökülürken yeninin kaydını siliyordu → sorular Android'in kendi penceresiyle açılıyor, ACİL DURDUR karartmanın altında kalıyordu (GK6 YENİ-A10).
 * GERÇEK: ileti çubuğu, onay penceresi, canlı veri, profil ve hekim sağlayıcıları, köprüler, istek başlıkları. SAHTE: canlı soket, ağ, STOP isteği.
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
jest.mock("@/context/AuthContext", () => ({ useAuth: () => mockSession }));
const mockSession = { session: { email: "dr.a@klinik.com" } };
/** Her kök kendi soketini açar; takılma sırasıyla. */
const mockSockets: ((m: unknown) => void)[] = [];
jest.mock("@/services/wsClient", () => ({
  connectPemfWebSocket: (onMessage: (m: unknown) => void) => { mockSockets.push(onMessage); return () => undefined; },
}));

import React from "react";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import { Alert, Modal, Platform, Text } from "react-native";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { LiveDataProvider } from "@/context/LiveDataContext";
import { OperatorProvider, useOperator } from "@/context/OperatorContext";
import { UserModeProvider, useUserMode } from "@/context/UserModeContext";
import { authHeaders, platformConfirm, setOperatorToken, setProfilBasligi } from "@/services/apiClient";
import { closeJobError, emitToast, noteJobError } from "@/services/toastBridge";
import { seansSorulariniKapat } from "@/services/okBridge";

const realOS = Platform.OS;
let alert: jest.SpyInstance;
beforeEach(() => {
  Object.defineProperty(Platform, "OS", { configurable: true, get: () => "android" });
  mockStop.mockClear();
  mockSockets.length = 0;
  setProfilBasligi(null);
  setOperatorToken(null);
  alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  jest.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const { email } = JSON.parse(String(init?.body ?? "{}")) as { email?: string };
    return new Response(JSON.stringify(String(url).endsWith("/operators/verify") ? { ok: true, operator_token: `jeton-${email}` } : { ok: true, data: [] }));
  });
});
afterEach(() => { Object.defineProperty(Platform, "OS", { configurable: true, get: () => realOS }); jest.restoreAllMocks(); });

type Screen = { mode: ReturnType<typeof useUserMode>; operator: ReturnType<typeof useOperator> };
/** Kökün gerçek düzeni (`app/_layout.tsx` → `PemfApp`): sorular ve iletiler dışta, canlı veri ve kimlik içeride. */
async function mountRoot() {
  const screen = {} as Screen;
  const Inside = () => { screen.mode = useUserMode(); screen.operator = useOperator(); return <Text>içerik</Text>; };
  const ui = render(
    <ToastProvider><ApprovalDialogProvider><LiveDataProvider><OperatorProvider><UserModeProvider><Inside /></UserModeProvider></OperatorProvider></LiveDataProvider></ApprovalDialogProvider></ToastProvider>,
  );
  await act(async () => undefined);
  const socket = mockSockets[mockSockets.length - 1];
  /** Bu kökün canlı verisi: 1. bobin sürülüyor mu. */
  const coil = (running: boolean) => act(async () => socket({ type: "snapshot", data: {
    stm: "online", gateway: "online", mqtt: "devre_disi", activeTreatment: { isActive: false, mode: "Sistem Hazır" },
    coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, connected: true, running: running && id === 1 })), notifications: [],
  } }));
  return Object.assign(screen, { ui, coil });
}
/** Önce yeni kök takılır, eskisi sonra sökülür. `between`: ikisi yan yana yaşarken olanlar. */
async function remount(between: (old: Awaited<ReturnType<typeof mountRoot>>, fresh: Awaited<ReturnType<typeof mountRoot>>) => Promise<void> = async () => undefined) {
  const old = await mountRoot();
  const fresh = await mountRoot();
  await between(old, fresh);
  await act(async () => old.ui.unmount());
  return fresh;
}
const ask = async (seansaBagli = false) => {
  const asked: { answer?: Promise<boolean> } = {};
  await act(async () => { asked.answer = platformConfirm("Kilidi aç", "Açılsın mı?", "Kilidi aç", { seansaBagli }) as Promise<boolean>; });
  return asked as { answer: Promise<boolean> };
};
const BAR = "acil-durdur-cubugu";

it("KRİTİK: ekran yeniden kurulunca soru yine uygulamanın penceresinde açılır; ACİL DURDUR o pencerede basılır", async () => {
  const { ui, coil } = await remount();
  await coil(true);
  await ask();
  expect(alert).not.toHaveBeenCalled();
  const dialog = ui.UNSAFE_getByType(Modal);
  await act(async () => void fireEvent.press(within(dialog).getByTestId(BAR)));
  expect(mockStop).toHaveBeenCalledTimes(1);
});

it("KRİTİK: penceredeki ACİL DURDUR yeni kökün verisine bakar; eski kökün geç gelen verisi ve sökülmesi onu gizlemez", async () => {
  const { ui } = await remount(async (old, fresh) => {
    await fresh.coil(true);
    await old.coil(false);
  });
  await ask();
  expect(within(ui.UNSAFE_getByType(Modal)).queryAllByTestId(BAR)).toHaveLength(1);
});

it("KRİTİK: ACİL DURDUR'a basılınca süren sürüşe dayanan soru yeniden kurulan ekranda da kapanır", async () => {
  const { ui, coil } = await remount();
  await coil(true);
  const { answer } = await ask(true);
  expect(ui.getByTestId("onay-penceresi")).toBeTruthy();
  await act(async () => seansSorulariniKapat());
  await expect(answer).resolves.toBe(false);
  expect(ui.queryByTestId("onay-penceresi")).toBeNull();
});

it("KRİTİK: ileti çubuğu yerinde: uyarı görünür, biten işin hatası kapanır", async () => {
  const { ui } = await remount();
  noteJobError("analiz", "Analiz yapılamadı");
  await act(async () => { expect(emitToast("Analiz yapılamadı", "error")).toBe(true); });
  expect(ui.getByText("Analiz yapılamadı")).toBeTruthy();
  await act(async () => closeJobError("analiz"));
  expect(ui.queryByText("Analiz yapılamadı")).toBeNull();
});

it("KRİTİK: yeni ekran önceki hekimin jetonunu taşımaz; onda seçilen profil ve hekim, eski kök sökülünce düşmez", async () => {
  const sent = () => [authHeaders()["X-PEMF-Profil"], authHeaders()["X-PEMF-Operator"]];
  const old = await mountRoot();
  await act(async () => { old.mode.setUserMode("veterinarian"); await old.operator.switchTo("dr.a@klinik.com", "1234"); });
  expect(sent()).toEqual(["veterinarian", "jeton-dr.a@klinik.com"]);
  const fresh = await mountRoot();
  expect(sent()[1]).toBeUndefined();
  await act(async () => { fresh.mode.setUserMode("veterinarian"); await fresh.operator.switchTo("dr.b@klinik.com", "1234"); });
  await act(async () => old.ui.unmount());
  expect(sent()).toEqual(["veterinarian", "jeton-dr.b@klinik.com"]);
  await act(async () => fresh.ui.unmount());
  expect(sent()).toEqual([undefined, undefined]);
});

it("KARŞIT: son kök de sökülünce kayıt kalmaz: soru Android'in penceresine, ileti çağırana düşer", async () => {
  const { ui } = await remount();
  await act(async () => ui.unmount());
  void ask();
  expect(alert).toHaveBeenCalledTimes(1);
  expect(emitToast("x")).toBe(false);
});
