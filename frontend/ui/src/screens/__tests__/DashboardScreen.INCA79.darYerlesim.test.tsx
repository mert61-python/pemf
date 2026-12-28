// Author: mertaygn, cglrgrkn
/**
 * INC-A-79 (1) + (2) (Y743 · telefon kontrolü 25-12, gerçek telefon) — dar veteriner Ana Ekran'ında "Ayrıntı" açılınca ölçü kartları
 * [▶ Yeni seans] ve "Son hastalar" kartlarının ÜSTÜNE biniyordu, düğme örtülüyordu.
 *  - NEDEN: Yoga, kapta esneyen (grow + shrink) TEK çocuk varsa onun tabanını 0 yapar (`singleFlexChild`); veterinerde tek sütun var →
 *    "Ayrıntı" SONRADAN açılınca ızgara yüksekliği 0. Tarayıcıda `flexBasis` gerçekten 320 px yükseklik → içerik (454) taşıyor.
 *  - jest yerleşim HESAPLAMAZ → ölçülmüş stil SÖZLEŞMESİ kilitlenir (Yoga ölçümü 360 / 384 / 412; tarayıcı: `ekran_taramasi.py --bosta`).
 *    `nowrap` ile çocukta `auto` + grow 0 + shrink 0 BİRLİKTE gerekli: tek başına ilki 0 yükseklikte kalır, ikincisi kartları dar çizer.
 *  - KARŞIT: geniş ekran AYNEN.
 * BG54 (gerçek kullanıcı denemesi A02): araştırmada da alt alta — iki sütunun `flexBasis`i (320 / 260) yükseklik sayılıyor, içerik taşıp
 * «Son analizler» «Son deneyler»in 4.-5. satırını ve «Geçmiş'te dışa aktar ›» düğmesini örtüyordu → aynı kural iki sütunda.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/domain/GatewayStatusPanel", () => ({ GatewayStatusPanel: () => null }));
jest.mock("@/components/domain/SystemInfoPanel", () => ({ SystemInfoPanel: () => null }));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, sessionStopping: false,
    error: null, lastError: () => null, startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(), benimse: jest.fn(),
    durdurmaTeyitsiz: () => false, dbSessionId: null,
  }),
}));
const mockSnap = {
  gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: null,
  activeTreatment: { isActive: false, mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  coils: [], notifications: [], system: {},
};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, eslesmemis: false, sonVeriZamani: null, telemetryStale: false,
    connectionQuality: "live", haveRealData: true, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
let mockMod = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMod, isExpert: mockMod === "veterinarian", isResearcher: mockMod === "researcher", setUserMode: jest.fn() }),
}));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "hekim@klinik.test", operators: [], kimlikDbOkunamiyor: false }),
}));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({
    navigateTo: jest.fn(), setSelectedPatient: jest.fn(), kontrolHafizasi: { current: {} }, selectedPatient: null, aiProModeli: "",
    setAiProModeli: jest.fn(),
  }),
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";
import { apiGet } from "@/services/apiClient";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { rs, spacing } from "@/theme/tokens";

const YANITLAR: Record<string, unknown> = {
  "/patients": { status: "success", data: [{ id: "u1", name: "Pamuk", species: "Kedi", breed: "" }] },
  "/history/": [{ id: 9, patient_name: "Fantom A", session_date: "2026-12-21", start_time: "23:19:00", treatment_mode: "Otomatik", duration_minutes: 20 }],
  "/ai/log": { status: "success", data: [{ id: 3, module_label: "Petri", patient_name: "Petri 24-1", created_at: "2026-12-21T23:22:00" }] },
};
let casus: jest.SpyInstance;
const pencere = (width: number, height: number) => casus.mockReturnValue({ width, height, scale: 1, fontScale: 1 });

beforeEach(() => {
  mockMod = "veterinarian";
  (apiGet as jest.Mock).mockImplementation(async (p: string) => YANITLAR[p.split("?")[0]] ?? null);
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- useWindowDimensions tembel getter: yalnız modül nesnesinde casuslanır
  casus = jest.spyOn(require("react-native"), "useWindowDimensions");
});
afterEach(() => casus.mockRestore());

type Agac = ReturnType<typeof render>;
const ciz = async (): Promise<Agac> => {
  const u = render(<DashboardScreen />);
  await act(async () => {});
  return u;
};
const duz = (stil: unknown) => StyleSheet.flatten(stil as never) as Record<string, unknown>;
/** İş kartları ızgarası + sütunları (sol; araştırmada sağ da). */
const izgara = (u: Agac) => {
  const g = u.getByTestId("ana-is-kartlari");
  const sutunlar = (g.children as { props: { style?: unknown } }[]).map((c) => duz(c.props.style));
  return { kap: duz(g.props.style), sutunlar };
};
const ozet = (u: Agac) => duz(u.getByTestId("ana-cihaz-ozeti").props.style);

const GENIS_KAP = { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: spacing.lg };
const SOL = { flexGrow: 1.6, flexShrink: 1, flexBasis: rs(320), minWidth: 0, gap: spacing.lg };
const SAG = { flexGrow: 1, flexShrink: 1, flexBasis: rs(260), minWidth: 0, gap: spacing.lg };

describe("INC-A-79 (1) — dar veteriner Ana Ekran: iş kartları içeriği kadar yükseklik tutar", () => {
  it.each([360, 384, 412])("KRİTİK: %i px'te ızgara sarmaz ve tek sütun ESNEMEZ (Ayrıntı açılmadan önce ve SONRA)", async (en) => {
    pencere(en, 800);
    const u = await ciz();
    for (const acik of [false, true]) {
      if (acik) fireEvent.press(u.getByTestId("ana-ayrinti"));
      expect(u.queryByTestId("ana-olcumler") !== null).toBe(acik);
      const { kap, sutunlar } = izgara(u);
      expect(kap).toMatchObject({ flexDirection: "column", alignItems: "stretch", flexWrap: "nowrap" });
      expect(sutunlar).toHaveLength(1);
      expect(sutunlar[0]).toMatchObject({ flexBasis: "auto", flexGrow: 0, flexShrink: 0, gap: spacing.lg });
    }
  });

  it("KARŞIT: geniş ekranda (1366) veteriner ızgarası AYNEN — satır, sarar, sol sütun esner", async () => {
    pencere(1366, 768);
    const { kap, sutunlar } = izgara(await ciz());
    expect(kap).toEqual(GENIS_KAP);
    expect(sutunlar).toEqual([SOL]);
  });

  it.each([360, 390, 412])("KRİTİK (BG54): araştırmada %i px'te iki sütun da içeriği kadar — biri ötekini örtmez", async (en) => {
    mockMod = "researcher";
    pencere(en, 844);
    const { kap, sutunlar } = izgara(await ciz());
    expect(kap).toMatchObject({ flexDirection: "column", alignItems: "stretch", flexWrap: "nowrap" });
    expect(sutunlar).toHaveLength(2);
    for (const s of sutunlar) expect(s).toMatchObject({ flexBasis: "auto", flexGrow: 0, flexShrink: 0 });
  });

  it("KARŞIT: araştırma ızgarası geniş ekranda (1366) yan yana — AYNEN", async () => {
    mockMod = "researcher";
    pencere(1366, 768);
    expect(izgara(await ciz())).toEqual({ kap: GENIS_KAP, sutunlar: [SOL, SAG] });
  });

  it("SIRA: ekran SONRADAN daralır / genişler (yan çevirme, pencere) → yerleşim yeniden hesaplanır", async () => {
    pencere(1366, 768);
    const u = await ciz();
    expect(izgara(u).kap.flexWrap).toBe("wrap");
    pencere(384, 800);
    u.rerender(<DashboardScreen />);
    expect(izgara(u).kap.flexWrap).toBe("nowrap");
    expect(izgara(u).sutunlar[0]).toMatchObject({ flexBasis: "auto", flexGrow: 0, flexShrink: 0 });
    pencere(1366, 768);
    u.rerender(<DashboardScreen />);
    expect(izgara(u)).toEqual({ kap: GENIS_KAP, sutunlar: [SOL] });
  });
});

describe("INC-A-79 (2) — dar veteriner Ana Ekran: cihaz özeti dört satıra sıkışmaz", () => {
  it.each([360, 384, 412])("KRİTİK: %i px'te özetin EN AZ genişliği var (sığmayınca 'Ayrıntı' alt satıra iner)", async (en) => {
    pencere(en, 800);
    const u = await ciz();
    expect(ozet(u).minWidth).toBe(rs(160));
    expect(rs(160)).toBeGreaterThanOrEqual(130); // en dar ölçekte (0,85) bile iki sözcük sığar — 0 / tanımsız DEĞİL
    expect(duz(u.getByTestId("ana-cihaz-durumu").props.style).flexWrap).toBe("wrap"); // alt satıra inebilmesinin koşulu
  });

  it("KRİTİK (DA-50, K-G88-1): araştırmada da aynı kural", async () => {
    mockMod = "researcher";
    pencere(384, 800);
    expect(ozet(await ciz()).minWidth).toBe(rs(160));
  });

  it("KARŞIT: geniş ekranda özetin stili AYNEN (en az genişlik yok)", async () => {
    pencere(1366, 768);
    const genis = await ciz();
    expect(ozet(genis)).toMatchObject({ flexShrink: 1, flexGrow: 1, flexBasis: rs(160) });
    expect(ozet(genis).minWidth).toBeUndefined();
  });
});
