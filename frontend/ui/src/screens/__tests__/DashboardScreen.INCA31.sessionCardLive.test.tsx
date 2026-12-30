// Author: mertaygn, cglrgrkn
/**
 * INC-A-31 (R4 artımlı R4a-5 VG-1 / VG-2, Y644 — yayını tıkar) — Ana Ekran seans kartı kancanın YEREL durumuna bağlıydı:
 *  - VG-1 (SHP-6 / UX-101 gerilemesi): eşleşmesi kaldırılan telefonda /session/active 401 → kanca `if (!sess) return` ile sürer; canlı durum
 *    boşaltıldığı için `telemetryStale` da düşer → en üstte nabız atan "AKTİF SEANS" kalıyordu. KAPI: eşleşmemiş + soket kapalı → kart YOK;
 *    soket yalnız kopuk → kart BAYAT ("VERİ DOĞRULANMADI"); bağlantı / eşleşme dönünce kart canlı.
 *  - VG-2 (GEÇ GELEN VERİ, Y212 benimseme, D1.70): benimseme anındaki ölçülen / tepe mT kopyası seans boyunca DONUYORDU → canlı ölçüm önce;
 *    seans ortasında süre değişince çubuk eski toplamdan hesaplanıyordu → toplam mutabakattan (geçen + kalan).
 * Gerçek: DashboardScreen + useSessionControl + SessionProgressCard. Sahte: canlı veri bağlamı, ağ.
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
let mockCanli = { ws: true, eslesmemis: false as boolean | null };
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: mockCanli.ws, eslesmemis: mockCanli.eslesmemis, connectionQuality: mockCanli.ws ? "live" : "offline",
    haveRealData: true, telemetryStale: false, sensorHistory: {},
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
  mockCanli = { ws: true, eslesmemis: false };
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

const bayat = (u: ReturnType<typeof render>) => within(kart(u)!).queryByText(i18n.t("seans.kart.veriDogrulanmadi"));
const canli = (u: ReturnType<typeof render>) => within(kart(u)!).queryByText(i18n.t("seans.kart.aktifSeans"));
const mutabakat = async () => {
  await act(async () => { jest.advanceTimersByTime(2100); });
  await act(async () => {});
};

describe("INC-A-31 (VG-1) — eşleşme / bağlantı düşünce kart canlı GİBİ kalmaz", () => {
  it("KRİTİK SIRA: kart açıkken telefonun eşleşmesi kaldırılır (soket kapanır, canlı durum boşalır) → kart KALKAR; yeniden eşleşince GELİR", async () => {
    oturum = AKTIF;
    mockSnap = anlik({ activeTreatment: { ...WS_AKTIF }, coils: bobinler(true) });
    const u = await ciz();
    expect(canli(u)).not.toBeNull();
    oturum = null; // 401 → apiGet geri dönüşü null: kanca yerel sayaçla SÜRER
    mockCanli = { ws: false, eslesmemis: true };
    mockSnap = anlik({ patient: null });
    u.rerender(<DashboardScreen />);
    await mutabakat();
    expect(kart(u)).toBeNull();
    expect(u.getByText("EŞLEŞTİRİLMEMİŞ")).toBeTruthy();
    // kanca seansı hâlâ sürüyor sayıyor → "boşta" iş kartları da ÇİZİLMEZ (cihazda seans sürebilir; "Yeni seans" önerilmez)
    expect(u.queryByTestId("ana-yeni-seans")).toBeNull();
    oturum = AKTIF;
    mockCanli = { ws: true, eslesmemis: false };
    mockSnap = anlik({ activeTreatment: { ...WS_AKTIF }, coils: bobinler(true) });
    u.rerender(<DashboardScreen />);
    await mutabakat();
    expect(kart(u)).not.toBeNull();
    expect(canli(u)).not.toBeNull();
  });

  it("KRİTİK SIRA (BG96): soket açıkken KART kablosu çekilir ya da cihaz kilitlenir → seans kartı BAYAT; kart dönünce canlı", async () => {
    oturum = AKTIF;
    const suruyor = { activeTreatment: { ...WS_AKTIF }, coils: bobinler(true) };
    mockSnap = anlik(suruyor);
    const u = await ciz();
    expect(bayat(u)).toBeNull();
    for (const kopuk of [{ stm: "offline" }, { estopMandali: { aktif: true } }]) {
      mockSnap = anlik({ ...suruyor, ...kopuk });
      u.rerender(<DashboardScreen />);
      expect(bayat(u)).not.toBeNull();
      expect(canli(u)).toBeNull();
      mockSnap = anlik(suruyor);
      u.rerender(<DashboardScreen />);
      expect(bayat(u)).toBeNull();
    }
  });

  it("KRİTİK SIRA: kart açıkken soket KOPAR (eşleşme sürer) → kart kalır ama BAYAT ('VERİ DOĞRULANMADI', nabız yok); dönünce canlı", async () => {
    oturum = AKTIF;
    mockSnap = anlik({ activeTreatment: { ...WS_AKTIF }, coils: bobinler(true) });
    const u = await ciz();
    expect(bayat(u)).toBeNull();
    mockCanli = { ws: false, eslesmemis: false };
    u.rerender(<DashboardScreen />);
    expect(kart(u)).not.toBeNull();
    expect(bayat(u)).not.toBeNull();
    expect(canli(u)).toBeNull();
    // ACİL DURDUR kartta KALIR (muaf uç — eşleşmeli kopuk telefonda da gider)
    expect(within(kart(u)!).getByLabelText(kritikMetin("guvenlik.acilDurdur.seansKartiEtiketi"))).toBeTruthy();
    mockCanli = { ws: true, eslesmemis: false };
    u.rerender(<DashboardScreen />);
    expect(bayat(u)).toBeNull();
    expect(canli(u)).not.toBeNull();
  });

  it("KARŞIT: eşleşmemiş bayrağı varken soket AÇIKSA (başka cihazın 401'i) kart canlı kalır", async () => {
    oturum = AKTIF;
    mockCanli = { ws: true, eslesmemis: true };
    mockSnap = anlik({ activeTreatment: { ...WS_AKTIF }, coils: bobinler(true) });
    const u = await ciz();
    expect(canli(u)).not.toBeNull();
  });
});

describe("INC-A-31 (VG-2) — GEÇ GELEN VERİ: kart canlı ölçümle ve güncel toplamla yeniden çizilir", () => {
  it("KRİTİK SIRA: seans benimsendikten SONRA ölçülen / tepe mT değişir → kart YENİ değeri gösterir (benimseme kopyası donmaz)", async () => {
    const u = await ciz();
    expect(kart(u)).toBeNull();
    mockSnap = anlik({ activeTreatment: { ...WS_AKTIF, measuredIntensityMt: 0.8, measuredPeakMt: 1.6 }, coils: bobinler(true) });
    u.rerender(<DashboardScreen />);
    await act(async () => {});
    expect(kart(u)).not.toBeNull();
    expect(within(kart(u)!).queryByText("1,60 mT")).not.toBeNull();
    expect(within(kart(u)!).queryByText("0,80 mT")).not.toBeNull();
    mockSnap = anlik({ activeTreatment: { ...WS_AKTIF, measuredIntensityMt: 0.4, measuredPeakMt: 0.9 }, coils: bobinler(true) });
    u.rerender(<DashboardScreen />);
    expect(within(kart(u)!).queryByText("1,60 mT")).toBeNull();
    expect(within(kart(u)!).queryByText("0,90 mT")).not.toBeNull();
    expect(within(kart(u)!).queryByText("0,80 mT")).toBeNull();
    expect(within(kart(u)!).queryByText("0,40 mT")).not.toBeNull();
  });

  it("KRİTİK SIRA (INC-A-39 (2) · D1.76 / D1.89): benimsenen seansta ölçüm DÜŞER (sensör sustu → null) → kart benimseme kopyasını GÖSTERMEZ", async () => {
    const u = await ciz();
    mockSnap = anlik({ activeTreatment: { ...WS_AKTIF, measuredIntensityMt: 0.8, measuredPeakMt: 1.6 }, coils: bobinler(true) });
    u.rerender(<DashboardScreen />);
    await act(async () => {});
    expect(within(kart(u)!).queryByText("0,80 mT")).not.toBeNull(); // aparat: benimsendi, kopya dolu
    mockSnap = anlik({ activeTreatment: { ...WS_AKTIF, measuredIntensityMt: null, measuredPeakMt: null }, coils: bobinler(true) });
    u.rerender(<DashboardScreen />);
    expect(kart(u)).not.toBeNull();
    expect(within(kart(u)!).queryByText("0,80 mT")).toBeNull();
    expect(within(kart(u)!).queryByText("1,60 mT")).toBeNull();
  });

  it("KRİTİK SIRA (D1.70): seans ortasında süre uzatılır (başka istemci) → çubuk YENİ toplamdan (geçen 10 dk / 40 dk = %25)", async () => {
    oturum = AKTIF;
    mockSnap = anlik({ activeTreatment: { ...WS_AKTIF }, coils: bobinler(true) });
    const u = await ciz();
    expect(within(kart(u)!).queryByText(i18n.t("ai.ortak.yuzde", { deger: 33 }))).not.toBeNull();
    oturum = { ...AKTIF, duration_minutes: 40, remaining_sec: 1800 };
    await mutabakat();
    expect(within(kart(u)!).queryByText(i18n.t("ai.ortak.yuzde", { deger: 25 }))).not.toBeNull();
  });
});

it("KRİTİK SIRA (BG20): benimsenen hazır ayar seansının hedefi mutabakatta gelince Ana Ekran kartında yazar", async () => {
  const u = await ciz();
  mockSnap = anlik({ activeTreatment: { ...WS_AKTIF }, coils: bobinler(true) });
  oturum = AKTIF; // sunucu hedef bildirmiyor
  u.rerender(<DashboardScreen />);
  await act(async () => {});
  expect(kart(u)).not.toBeNull();
  expect(u.queryByTestId("seans-hedef")).toBeNull();
  oturum = { ...AKTIF, target_condition: "Doku İyileşmesi" };
  await mutabakat();
  expect(within(kart(u)!).getByTestId("seans-hedef").props.children).toBe(i18n.t("seans.kart.hedef", { hedef: i18n.t("kontrol.hedef.dokuIyilesmesi") }));
});

describe("2.4.5 #16 — başka cihazda başlayan seansın hastası ve hedefi kartta; duraklayınca \"0 Hz\" yok", () => {
  const hz = (u: ReturnType<typeof render>) => within(kart(u)!).queryAllByText(/ Hz$/).map((n) => n.props.children);
  it("KRİTİK SIRA (geç gelen veri): kart önce adsız açılır; ad, hedef ve frekans canlı durumla gelince yazar, önceki hayvanın sahibi yazılmaz", async () => {
    oturum = { ...AKTIF, frequency: 0 };
    const dur = { ...WS_AKTIF, frequencyHz: 0 };
    mockSnap = anlik({ patient: null, activeTreatment: dur });
    const u = await ciz();
    expect(u.queryByTestId("ana-seans-hasta")).toBeNull();
    expect([u.queryByTestId("seans-hedef"), hz(u)]).toEqual([null, []]);
    mockSnap = anlik({ activeTreatment: { ...dur, frequencyHz: 7.83, hastaAdi: "Zeytin", hedef: "Eklem Ağrısı" } }); // özet hâlâ Pamuk (Ayşe)
    u.rerender(<DashboardScreen />);
    expect(within(u.getByTestId("ana-seans-hasta")).getByText("Zeytin")).toBeTruthy();
    expect(within(u.getByTestId("ana-seans-hasta")).queryByText(/Ayşe|Kedi/)).toBeNull();
    expect(u.getByTestId("seans-hedef").props.children).toBe(i18n.t("seans.kart.hedef", { hedef: i18n.t("kontrol.hedef.eklemAgrisi") }));
    expect(hz(u)).toEqual(["7,83 Hz"]);
    // Aynı seansta değer sonradan değişir (ad aynı → kopya yenilenmez): kart canlı olanı yazar.
    mockSnap = anlik({ activeTreatment: { ...dur, frequencyHz: 12, hastaAdi: "Zeytin", hedef: "Kas Spazmı" } });
    u.rerender(<DashboardScreen />);
    expect([u.getByTestId("seans-hedef").props.children, hz(u)]).toEqual([i18n.t("seans.kart.hedef", { hedef: i18n.t("kontrol.hedef.kasSpazmi") }), ["12 Hz"]]);
  });
});
