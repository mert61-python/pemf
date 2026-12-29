// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-A19 — kart ACİL DURDUR'a yanıt vermediğinde Seans ekranı yedi bobini "Hazır" gösteriyor, kendi ACİL DURDUR düğmesi de teyitsizliği
 * söylemiyordu (sunucu teyitten önce `running: false` yayınlar). Teyit SONRADAN gelir ve kalkar: her iki yönde de ekran yeniden çizilir.
 * Gerçek: iki ekran, bobin tablosu, bobin satırı, düğme. Sahte: canlı veri bağlamı, ağ.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async (_p: string, fallback: unknown) => fallback ?? null),
  apiPost: jest.fn(async () => ({ status: "success" })), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
let mockLive: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X", operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import React from "react";
import { StyleSheet, Text } from "react-native";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react-native";
import i18n from "i18next";
import { kritikMetin } from "@/i18n/critical";
import { ControlScreen } from "@/screens/ControlScreen";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { STOP_PROOF_WAIT_MS, yerelTeyitsizDuyur } from "@/services/estopReasons";
import { colors } from "@/theme/tokens";
import { textOf, wideWindow } from "./controlScreenKit";

const IDS = [1, 2, 3, 4, 5, 6, 7];
const coils = (...running: number[]) => ({
  coils: IDS.map((id) => ({
    id, running: running.includes(id), connected: true, stm32Driven: true, frequencyHz: 50, dutyCycle: 25, dutyEtkin: 25, phase: 0, objectTemp: 0, magneticMt: 0,
    currentA: 0, ambientTemp: 0, measuredFields: [],
  })),
});
const LATCH = { estopMandali: { aktif: true, neden: "manual", zaman: 1000 } };
const proof = (teyitli: boolean, calisiyordu = true) => ({ estopTeyit: { teyitli, kaynak: teyitli ? "estop" : "stm_yanitsiz", zaman: teyitli ? 1002 : 1001, calisiyordu } });
const patch = (snap: object) => { mockLive = { ...mockLive, snapshot: { ...(mockLive.snapshot as object), ...snap } }; };

beforeEach(() => {
  mockLive = {
    snapshot: {
      gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: { name: "", species: "", breed: "", owner: "" },
      activeTreatment: { isActive: false, mode: "Manuel", frequencyHz: 50, intensityMt: 1, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
      ...coils(), notifications: [], system: {}, sessions: [],
    },
    wsConnected: true, eslesmemis: false, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  };
});
afterEach(async () => { cleanup(); jest.restoreAllMocks(); await i18n.changeLanguage("tr"); });

/** Bobin satırlarının durum yazısı: Ana Ekran'da tablo, Seans'ta Bobin Ayarları'nın satırları. */
const SCREENS = [["Ana Ekran", DashboardScreen, "Çalışıyor"], ["Seans", ControlScreen, "Aktif"]] as const;
describe.each(SCREENS)("%s", (_name, Screen, runs) => {
  /** Ana Ekran'da bobin tablosu ayrıntının içindedir; çalışma durumu değişince ayrıntı kendi varsayılanına döner. */
  const reveal = async () => {
    if (Screen === DashboardScreen && screen.queryByTestId("coil-table") === null) await act(async () => { fireEvent.press(screen.getByTestId("ana-ayrinti")); });
  };
  const open = async () => {
    wideWindow();
    const u = render(<Screen />);
    await act(async () => {});
    if (Screen === ControlScreen) await act(async () => { fireEvent.press(screen.getByTestId("kontrol-sekme-manual")); });
    await reveal();
    return u;
  };
  const states = () => {
    const box = within(screen.getByTestId(Screen === ControlScreen ? "kontrol-bobinler" : "coil-table"));
    return box.UNSAFE_getAllByType(Text).map((n) => String(n.props.children)).filter((x) => ["Hazır", "Doğrulanamadı", "Durduruluyor…", runs].includes(x));
  };
  const all = (x: string) => IDS.map(() => x);
  const show = async (u: Awaited<ReturnType<typeof open>>, snap: object) => {
    patch(snap);
    await act(async () => { u.rerender(<Screen />); });
    await reveal();
  };

  it("KRİTİK SIRA: 'yanıt yok' bilgisi bobinlerin durma yayınından SONRA gelir → 'Doğrulanamadı'; teyit gelince 'Hazır'", async () => {
    const u = await open();
    expect(states()).toEqual(all("Hazır"));
    await show(u, coils(...IDS));
    expect(states()).toEqual(all(runs));
    await show(u, { ...LATCH, ...coils() });
    await show(u, proof(false));
    expect(states()).toEqual(all("Doğrulanamadı"));
    await show(u, proof(true));
    expect(states()).toEqual(all("Hazır"));
  });

  it("KRİTİK SIRA: kilit ve durma yayını teyitten önce gelir → teyit gelene dek 'Durduruluyor…', 'Hazır' değil; yanıt yoksa 'Doğrulanamadı'", async () => {
    const u = await open();
    await show(u, { ...coils(...IDS), ...proof(true), estopTeyit: { teyitli: true, kaynak: "estop", zaman: 500 } }); // önceki durdurmanın teyidi
    expect(states()).toEqual(all(runs));
    await show(u, { ...LATCH, ...coils() });
    expect(states()).toEqual(all("Durduruluyor…"));
    await show(u, proof(false));
    expect(states()).toEqual(all("Doğrulanamadı"));
    await show(u, proof(true));
    expect(states()).toEqual(all("Hazır"));
  });

  it("KRİTİK SIRA: teyit yayını hiç gelmezse 5 sn sonra 'Doğrulanamadı'; geç gelen teyit ve yeni durdurma satırı yeniden hesaplatır", async () => {
    jest.useFakeTimers();
    try {
      const u = await open();
      const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
      await show(u, { ...LATCH, ...coils() });
      await wait(STOP_PROOF_WAIT_MS - 1);
      expect(states()).toEqual(all("Durduruluyor…"));
      await wait(1);
      expect(states()).toEqual(all("Doğrulanamadı"));
      await show(u, { estopMandali: { ...LATCH.estopMandali, zaman: 2000 } });
      expect(states()).toEqual(all("Durduruluyor…"));
      await wait(STOP_PROOF_WAIT_MS);
      expect(states()).toEqual(all("Doğrulanamadı"));
      await show(u, { estopTeyit: { teyitli: true, kaynak: "stm_ack", zaman: 2001 } });
      expect(states()).toEqual(all("Hazır"));
    } finally {
      jest.useRealTimers();
    }
  });

  it("KRİTİK SIRA: kart komutu reddedince sunucu ACİL DURDUR yolundan durdurur → o kilit de teyidi bekler", async () => {
    const u = await open();
    await show(u, { estopMandali: { aktif: true, zaman: 1000, neden: "stm_komut_reddi" }, ...coils() });
    expect(states()).toEqual(all("Durduruluyor…"));
    await show(u, proof(true));
    expect(states()).toEqual(all("Hazır"));
  });

  it("KRİTİK: önceki durdurma doğrulanamamışken yeniden basılırsa, yeni yanıt beklenirken de 'Doğrulanamadı' kalır", async () => {
    const u = await open();
    await show(u, { ...LATCH, ...coils(), ...proof(false) });
    await show(u, { estopMandali: { ...LATCH.estopMandali, zaman: 2000 } });
    expect(states()).toEqual(all("Doğrulanamadı"));
  });

  it.each([
    ["önceki oturumdan kalan kilit", { oncekiOturum: true, neden: "manual" }],
    ["kartın kendi bekçisiyle kurulan kilit", { neden: "stm_watchdog_timeout" }],
    ["kart kopunca kurulan kilit", { neden: "stm_disconnected" }],
  ])("KARŞIT: %s teyit beklemez, satır 'Durduruluyor…'da takılmaz", async (_n, latch) => {
    const u = await open();
    await show(u, { estopMandali: { aktif: true, zaman: 1000, ...latch }, ...coils() });
    expect(states()).toEqual(all("Hazır"));
  });

  it("KRİTİK SIRA: 'yanıt yok' bilgisi önce gelirse çalıştığı bilinen bobin çalışıyor yazmayı sürdürür; durma yayını gelince 'Doğrulanamadı'", async () => {
    const u = await open();
    await show(u, { ...coils(...IDS), ...proof(false) });
    expect(states()).toEqual(all(runs));
    await show(u, coils(3));
    expect(states()).toEqual(IDS.map((id) => (id === 3 ? runs : "Doğrulanamadı")));
  });

  it("bobin çalışmıyorken verilen durdurmanın yanıtsızlığı satırları değiştirmez", async () => {
    const u = await open();
    await show(u, { ...LATCH, ...proof(false, false) });
    expect(states()).toEqual(all("Hazır"));
  });

  it("KRİTİK: sunucu iletisi gelmese de bu ekrandaki basış doğrulanamadıysa 'Doğrulanamadı'; doğrulanınca döner", async () => {
    const button = {};
    await open();
    await act(async () => yerelTeyitsizDuyur(button, true));
    expect(states()).toEqual(all("Doğrulanamadı"));
    await act(async () => yerelTeyitsizDuyur(button, false));
    expect(states()).toEqual(all("Hazır"));
  });
});

describe("Seans ekranının kendi ACİL DURDUR düğmesi", () => {
  const button = () => screen.getByTestId("kontrol-acil-durdur-tum");
  const label = () => { const [text] = within(button()).UNSAFE_getAllByType(Text); return { text: textOf(text as never), props: text.props as Record<string, unknown> }; };

  it.each(["tr", "en"] as const)("KRİTİK SIRA (%s): teyit gelene dek 'cihaz durduğunu bildirmedi' yazar, gelince eski yazısına döner", async (lang) => {
    await i18n.changeLanguage(lang);
    const u = render(<ControlScreen />);
    await act(async () => {});
    const usual = kritikMetin("guvenlik.acilDurdur.tumBobinlerDugme");
    expect(label().text).toBe(usual);
    const same = () => { const { accessibilityLabel, accessibilityHint } = button().props; return { accessibilityLabel, accessibilityHint }; };
    const color = () => (StyleSheet.flatten(button().props.style) as { backgroundColor?: string }).backgroundColor;
    expect(color()).toBe(colors.stopIdle);
    const before = same();
    patch({ ...LATCH, ...coils(), ...proof(false) });
    await act(async () => { u.rerender(<ControlScreen />); });
    expect(label().text).toBe(kritikMetin("guvenlik.acilDurdur.dugmeTeyitsiz"));
    // Olumsuzluk sondadır: satır sınırı web'de "…" ile keser, yazı tersine okunur (Y222).
    expect([label().props.numberOfLines, label().props.adjustsFontSizeToFit]).toEqual([undefined, undefined]);
    expect(same()).toEqual(before);
    expect(color()).toBe(colors.stop); // koyu kırmızı "bobin çalışmıyor" demektir; durduğu bilinmiyorken yazılmaz
    patch(proof(true));
    await act(async () => { u.rerender(<ControlScreen />); });
    expect(label().text).toBe(usual);
    expect(color()).toBe(colors.stopIdle);
  });

  it("kartın yanıtı beklenirken ve yanıt gecikince düğmenin yazısı ve basılabilirliği değişmez", async () => {
    jest.useFakeTimers();
    try {
      const u = render(<ControlScreen />);
      await act(async () => {});
      const look = () => [label().text, button().props.accessibilityState, button().props.accessibilityLabel];
      const before = look();
      patch({ ...LATCH, ...coils() });
      await act(async () => { u.rerender(<ControlScreen />); });
      expect(look()).toEqual(before);
      await act(async () => { jest.advanceTimersByTime(STOP_PROOF_WAIT_MS); });
      expect(look()).toEqual(before);
    } finally {
      jest.useRealTimers();
    }
  });

  it("bu ekrandaki basış doğrulanamadıysa da yazar", async () => {
    const mine = {};
    render(<ControlScreen />);
    await act(async () => yerelTeyitsizDuyur(mine, true));
    expect(label().text).toBe(kritikMetin("guvenlik.acilDurdur.dugmeTeyitsiz"));
    await act(async () => yerelTeyitsizDuyur(mine, false));
    expect(label().text).toBe(kritikMetin("guvenlik.acilDurdur.tumBobinlerDugme"));
  });
});
