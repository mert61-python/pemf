// Author: mertaygn, cglrgrkn
/**
 * UX-098 (G5b kolu, Y562 karar 6) + UX-010 KAPI — seans sürerken Ana Ekran'ın EN ÜSTÜNDE Kontrol'deki seans kartının AYNISI
 * (hasta · geçen / kalan · [Durdur] [ACİL DURDUR]); Ana Ekran "KALAN 30 dk" derken Kontrol "29:13" demez (aynı kanca, aynı sayaç; ikinci,
 * yuvarlanmış özet — "Kalan süre" ölçüsü ve "Aktif seans" kartı — kart üstteyken çizilmez).
 * GEÇ GELEN VERİ (S-242.5): seans (a) `/session/active` yanıtı ekran açıldıktan SONRA gelince, (b) açılıştan sonra başka istemcide başlayıp
 * WS'te belirince (Y212 benimseme — Kontrol'le aynı kural) kart çizilir; seans bitince kart kalkar, özetler geri gelir.
 * GERÇEK: DashboardScreen, useSessionControl, SessionProgressCard, i18n. SAHTE: ağ (apiClient), ACİL DURDUR servisi, canlı veri bağlamı.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(),
  apiPost: jest.fn(async () => ({ status: "ok" })),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/services/emergencyStop", () => ({
  performEmergencyStop: jest.fn(async () => ({ confirmed: true })),
  EMERGENCY_STOP_UNCONFIRMED_TITLE: "UYARI",
  EMERGENCY_STOP_UNCONFIRMED_BODY: "gövde",
}));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
let mockSnap: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {},
    unreadCount: 0, markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));

import React from "react";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import { apiGet, apiPost } from "@/services/apiClient";
import { performEmergencyStop } from "@/services/emergencyStop";
import { kritikMetin } from "@/i18n/critical";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { StyleSheet } from "react-native";
import { spacing } from "@/theme/tokens";
import { localeUpperCase } from "@/utils/localeUpperCase";

const BOS_SEANS = { isActive: false, mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 };
const bobinler = (calisan: boolean) =>
  [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: calisan, connected: true, stm32Driven: true, frequencyHz: calisan ? 15 : 0, dutyCycle: 0,
    objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [] }));
const anlik = (over: Record<string, unknown> = {}) => ({
  gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online",
  patient: { name: "Pamuk", species: "Kedi", breed: "Tekir", owner: "Ayşe" },
  activeTreatment: BOS_SEANS, coils: bobinler(false), notifications: [], system: {}, ...over,
});
/** `/session/active` — 30 dk'lık seansın 10. dakikası (geçen 10:00 · kalan 20:00). */
const AKTIF = { is_active: true, mode: "Otomatik", frequency: 15, intensity: 1.2, duration_minutes: 30, elapsed_sec: 600, remaining_sec: 1200 };
const WS_AKTIF = { isActive: true, mode: "Otomatik", frequencyHz: 15, intensityMt: 1.2, remainingMin: 30, elapsedSec: 47, durationSec: 1800 };

let oturum: unknown;
const mockGet = apiGet as jest.Mock;
// Sahte saat: kancanın saniye sayacı yük altında ilerleyip "10:00"ı "10:01" yapmasın (ölçü kararlı); mutabakat 2 sn'de bir — elle ilerletilir.
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockSnap = anlik();
  oturum = null;
  mockGet.mockImplementation(async (yol: string, fb: unknown) => (yol === "/session/active" ? oturum : fb ?? null));
});

afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

const ciz = async () => {
  const u = render(<DashboardScreen />);
  await act(async () => {});
  return u;
};
const kart = (u: ReturnType<typeof render>) => u.queryByTestId("ana-seans-karti");

describe("UX-098 / UX-010 — Ana Ekran'ın üstünde seans kartı", () => {
  it("KRİTİK: seans sürerken kart EN ÜSTTE (ekranın ilk öğesi): hasta, GEÇEN 10:00 / KALAN 20:00, Durdur + ACİL DURDUR", async () => {
    oturum = AKTIF;
    mockSnap = anlik({ activeTreatment: { ...WS_AKTIF }, coils: bobinler(true) });
    const u = await ciz();
    const k = kart(u);
    expect(k).not.toBeNull();
    // EN ÜSTTE: ekran kabının ilk çocuğu (durum rozetlerinden, ölçülerden ÖNCE) — telefonda ilk görünümde.
    const kap = u.toJSON() as { children: { props: { testID?: string } }[] };
    expect(kap.children[0].props.testID).toBe("ana-seans-karti");
    const ic = within(k!);
    expect(ic.getByTestId("ana-seans-hasta").props.children).toBe("Pamuk · Kedi · Sahip: Ayşe");
    expect(ic.getByText("10:00")).toBeTruthy();
    expect(ic.getByText("20:00")).toBeTruthy();
    expect(ic.getByLabelText(i18n.t("seans.kart.durdurEtiketi"))).toBeTruthy();
    expect(ic.getByLabelText(kritikMetin("guvenlik.acilDurdur.seansKartiEtiketi"))).toBeTruthy();
  });

  // G5b-1a gerçek ekran (23-12, 360 × 800, iki tarama koşusu + kare): SessionProgressCard etkin seansta TÜM kartı nabızla 1,08'e büyütür
  // (merkezden, her yönde ~%4 — telefonda ~15 px). Hasta satırıyla arada 4 px vardı → "Pamuk" kartın altında yarı kesikti, kartın altı
  // da durum rozetlerine biniyordu (metin-metin ölçüsü kutu örtüşmesini görmez). jsdom yerleşim ölçmez → yapısal karşılık.
  it("KRİTİK: hasta satırı ile kart arası ve kartın altı nabız taşmasından geniş — hasta adı kartın altında KALMAZ", async () => {
    oturum = AKTIF;
    mockSnap = anlik({ activeTreatment: { ...WS_AKTIF }, coils: bobinler(true) });
    const u = await ciz();
    const stil = StyleSheet.flatten(kart(u)!.props.style);
    expect(Number(stil.gap ?? 0)).toBeGreaterThanOrEqual(spacing.xl);
    expect(Number(stil.paddingBottom ?? 0)).toBeGreaterThanOrEqual(spacing.lg);
  });

  it("KRİTİK: kartın Durdur'u seansı durdurur (/session/stop), ACİL DURDUR'u acil durdurmayı gönderir — Kontrol'le aynı yollar", async () => {
    oturum = AKTIF;
    mockSnap = anlik({ activeTreatment: { ...WS_AKTIF }, coils: bobinler(true) });
    const u = await ciz();
    const ic = within(kart(u)!);
    await act(async () => { fireEvent.press(ic.getByLabelText(kritikMetin("guvenlik.acilDurdur.seansKartiEtiketi"))); });
    expect(performEmergencyStop).toHaveBeenCalledTimes(1);
    u.unmount();
    oturum = AKTIF;
    const u2 = await ciz();
    await act(async () => { fireEvent.press(within(kart(u2)!).getByLabelText(i18n.t("seans.kart.durdurEtiketi"))); });
    expect((apiPost as jest.Mock).mock.calls.some((c) => c[0] === "/session/stop")).toBe(true);
  });

  it("KRİTİK UX-010: kart üstteyken ikinci, yuvarlanmış özet YOK ('Kalan Süre' ölçüsü + 'Aktif Seans' kartı); kalan süre yalnız kartta", async () => {
    oturum = AKTIF;
    mockSnap = anlik({ activeTreatment: { ...WS_AKTIF }, coils: bobinler(true) });
    const u = await ciz();
    expect(u.queryByText(localeUpperCase(i18n.t("ana.kalanSure")), { includeHiddenElements: true })).toBeNull();
    expect(u.queryByText(i18n.t("ana.aktifSeans"))).toBeNull();
    expect(u.queryByText(i18n.t("ana.dakika", { dk: 30 }))).toBeNull();
  });

  it("hasta seçilmemiş seans (WS'te hasta yok) — kart YİNE çizilir, hasta satırı çizilmez", async () => {
    oturum = AKTIF;
    mockSnap = anlik({ activeTreatment: { ...WS_AKTIF }, coils: bobinler(true), patient: null });
    const u = await ciz();
    expect(kart(u)).not.toBeNull();
    expect(u.queryByTestId("ana-seans-hasta")).toBeNull();
    expect(within(kart(u)!).getByLabelText(kritikMetin("guvenlik.acilDurdur.seansKartiEtiketi"))).toBeTruthy();
  });

  it("KARŞIT: boşta seans kartı YOK; boşta 'Aktif Seans' özeti de YOK — tek cihaz satırı (G5b-1b UX-008 / UX-007)", async () => {
    const u = await ciz();
    expect(kart(u)).toBeNull();
    expect(u.getByTestId("ana-cihaz-durumu")).toBeTruthy();
    expect(u.queryByTestId("ana-yeni-seans")).not.toBeNull(); // B2 iş kartı (UX-003)
    expect(u.queryByText(i18n.t("ana.aktifSeans"))).toBeNull();
  });

  it("KARŞIT (güvenlik aynen): seanssız çalışan bobin → kart YOK, 'Aktif Seans' kartı 'donanım çalışıyor' der, yapışkan ACİL DURDUR çizilir", async () => {
    mockSnap = anlik({ coils: bobinler(true) });
    const u = await ciz();
    expect(kart(u)).toBeNull();
    expect(u.queryByText(i18n.t("ana.aktifSeans"))).not.toBeNull();
    expect(u.getByLabelText(kritikMetin("guvenlik.acilDurdur.erisimEtiketi"))).toBeTruthy();
  });
});

describe("TESTID-G8 — öğretici hedefleri (VT1 1–3: 'en üstteki seans kartı', Durdur, ACİL DURDUR) kalıcı kimlikle", () => {
  it("seans kartı `ana-seans-karti` (+ hasta `ana-seans-hasta`), Ana Ekran'ın kendi ACİL DURDUR'u `ana-acil-durdur`", async () => {
    oturum = AKTIF;
    mockSnap = anlik({ activeTreatment: { ...WS_AKTIF }, coils: bobinler(true) });
    const u = await ciz();
    expect(u.getByTestId("ana-seans-karti")).toBeTruthy();
    expect(u.getByTestId("ana-seans-hasta")).toBeTruthy();
    expect(u.getByTestId("ana-acil-durdur").props.accessibilityLabel).toBe(kritikMetin("guvenlik.acilDurdur.erisimEtiketi"));
  });
});

describe("GEÇ GELEN VERİ (S-242.5) — kart, seans sonradan gelince de çizilir", () => {
  it("KRİTİK: `/session/active` yanıtı ekran açıldıktan SONRA gelir → ilk çizimde kart yok, yanıtla birlikte VAR", async () => {
    let coz: (v: unknown) => void = () => {};
    mockGet.mockImplementation((yol: string, fb: unknown) =>
      yol === "/session/active" ? new Promise((r) => { coz = r; }) : Promise.resolve(fb ?? null));
    mockSnap = anlik({ activeTreatment: { ...WS_AKTIF }, coils: bobinler(true) });
    const u = render(<DashboardScreen />);
    expect(kart(u)).toBeNull();
    await act(async () => { coz(AKTIF); });
    expect(kart(u)).not.toBeNull();
    expect(within(kart(u)!).getByText("20:00")).toBeTruthy();
  });

  it("KRİTİK: açılıştan SONRA başka istemcide başlayan seans (WS'te YOK → VAR) benimsenir → kart çizilir; WS'in sayacından", async () => {
    const u = await ciz();
    expect(kart(u)).toBeNull();
    mockSnap = anlik({ activeTreatment: { ...WS_AKTIF }, coils: bobinler(true) });
    u.rerender(<DashboardScreen />);
    await act(async () => {});
    expect(kart(u)).not.toBeNull();
    expect(within(kart(u)!).getByText("00:47")).toBeTruthy(); // geçen = WS elapsedSec
  });

  it("seans biterken (mutabakat: is_active false) kart kalkar, özetler geri gelir", async () => {
    oturum = AKTIF;
    mockSnap = anlik({ activeTreatment: { ...WS_AKTIF }, coils: bobinler(true) });
    const u = await ciz();
    expect(kart(u)).not.toBeNull();
    oturum = { is_active: false };
    mockSnap = anlik();
    u.rerender(<DashboardScreen />);
    await act(async () => { jest.advanceTimersByTime(2100); });
    await act(async () => {});
    expect(kart(u)).toBeNull();
    // G5b-1b: seans bitince Ana Ekran boşta düzenine döner (ayrıntı katlanır) — geç gelen mutabakat da yeniden çizer.
    expect(u.queryByTestId("ana-ayrinti-icerik")).toBeNull();
    expect(u.getByTestId("ana-cihaz-durumu")).toBeTruthy();
    expect(u.queryByTestId("ana-yeni-seans")).not.toBeNull(); // boşta iş kartları geri gelir (UX-003)
  });
});
