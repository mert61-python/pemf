// Author: mertaygn, cglrgrkn
/**
 * INC-A-79 (1) + (2) (Y743 · telefon kontrolü 25-12, gerçek telefon) — dar veteriner Ana Ekran'ında "Ayrıntı" açılınca ölçü kartları
 * [Yeni seans] ve "Son hastalar" kartlarının ÜSTÜNE biniyordu, düğme örtülüyordu.
 *  - NEDEN: Yoga, kapta esneyen (grow + shrink) TEK çocuk varsa onun tabanını 0 yapar (`singleFlexChild`); veterinerde tek sütun var →
 *    "Ayrıntı" SONRADAN açılınca ızgara yüksekliği 0. Tarayıcıda `flexBasis` gerçekten 320 px yükseklik → içerik (454) taşıyor.
 *  - jest yerleşim HESAPLAMAZ → ölçülmüş stil SÖZLEŞMESİ kilitlenir (Yoga ölçümü 360 / 384 / 412; tarayıcı: `ekran_taramasi.py --bosta`).
 *    `nowrap` ile çocukta `auto` + grow 0 + shrink 0 BİRLİKTE gerekli: tek başına ilki 0 yükseklikte kalır, ikincisi kartları dar çizer.
 *  - KARŞIT: geniş ekran AYNEN.
 * BG54 (gerçek kullanıcı denemesi A02): araştırmada da alt alta — iki sütunun `flexBasis`i (320 / 260) yükseklik sayılıyor, içerik taşıp
 * «Son analizler» «Son deneyler»in 4.-5. satırını ve «Geçmiş'te dışa aktar» düğmesini örtüyordu → aynı kural iki sütunda.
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

import { act, fireEvent, render, within } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";
import { apiGet } from "@/services/apiClient";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { getDesign } from "@/theme/design";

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
/** Ana sütun + yan sütun (iş kartları) ve ikisini taşıyan kap. */
const izgara = (u: Agac) => {
  const g = u.getByTestId("ana-is-kartlari");
  const sutunlar = (g.children as { props: { style?: unknown } }[]).map((c) => duz(c.props.style));
  return { kap: duz(g.props.style), sutunlar };
};
const YAN = getDesign({ phone: false, owner: false, large: false }).layout.side;

// TG2b: ekran kendi ızgarasını kurmaz, ortak `Page`in iki sütunu kullanılır (tasarım s. 9, 78). Ölçülen kural aynı: darda sütunlar alt alta ve
// İÇERİĞİ KADAR yüksek (esneyen / tabanı olan sütun kısalır, öteki kart üstüne biner); genişte yan yana.
describe("INC-A-79 (1) — dar veteriner Ana Ekran: iş kartları içeriği kadar yükseklik tutar", () => {
  it.each([360, 384, 412])("KRİTİK: %i px'te sütunlar alt alta ve ESNEMEZ (Ayrıntı açılmadan önce ve SONRA)", async (en) => {
    pencere(en, 800);
    const u = await ciz();
    for (const acik of [false, true]) {
      if (acik) fireEvent.press(u.getByTestId("ana-ayrinti"));
      expect(u.queryByTestId("coil-table") !== null).toBe(acik);
      const { kap, sutunlar } = izgara(u);
      expect(kap.flexDirection).toBeUndefined();
      expect(sutunlar).toHaveLength(2);
      for (const s of sutunlar) for (const k of ["flex", "flexBasis", "flexGrow", "flexShrink", "height"]) expect(s).not.toHaveProperty(k);
    }
  });

  it("KARŞIT: geniş ekranda (1366) yan yana — ana sütun esner, yan sütun tasarımın eninde", async () => {
    pencere(1366, 768);
    const { kap, sutunlar } = izgara(await ciz());
    expect(kap).toMatchObject({ flexDirection: "row", alignItems: "flex-start" });
    expect(sutunlar).toHaveLength(2);
    expect(sutunlar[0]).toMatchObject({ flex: 1, minWidth: 0 });
    expect(sutunlar[1]).toMatchObject({ width: YAN });
  });

  it.each([360, 390, 412])("KRİTİK (BG54): araştırmada %i px'te iki sütun da içeriği kadar — biri ötekini örtmez", async (en) => {
    mockMod = "researcher";
    pencere(en, 844);
    const { kap, sutunlar } = izgara(await ciz());
    expect(kap.flexDirection).toBeUndefined();
    expect(sutunlar).toHaveLength(2);
    for (const s of sutunlar) for (const k of ["flex", "flexBasis", "flexGrow", "flexShrink", "height"]) expect(s).not.toHaveProperty(k);
  });

  it("KARŞIT: araştırma ızgarası geniş ekranda (1366) yan yana", async () => {
    mockMod = "researcher";
    pencere(1366, 768);
    expect(izgara(await ciz()).kap.flexDirection).toBe("row");
  });

  it("SIRA: ekran SONRADAN daralır / genişler (yan çevirme, pencere) → yerleşim yeniden hesaplanır", async () => {
    pencere(1366, 768);
    const u = await ciz();
    expect(izgara(u).kap.flexDirection).toBe("row");
    pencere(384, 800);
    u.rerender(<DashboardScreen />);
    expect(izgara(u).kap.flexDirection).toBeUndefined();
    expect(izgara(u).sutunlar[0]).not.toHaveProperty("flex");
    pencere(1366, 768);
    u.rerender(<DashboardScreen />);
    expect(izgara(u).kap.flexDirection).toBe("row");
    expect(izgara(u).sutunlar[1]).toMatchObject({ width: YAN });
  });
});

// Eskiden özet, "Ayrıntı" düğmesiyle aynı satırı paylaşıp dört satıra sıkışıyordu. Telefonda artık satırın tümü özetindir; aynı satırı paylaştığı
// tek yer ayrıntı açıkken → orada da sığmayınca düğmeler alt satıra iner.
describe("INC-A-79 (2) — dar Ana Ekran: cihaz özeti dört satıra sıkışmaz", () => {
  const kardesler = (u: Agac) => {
    let satir = u.getByTestId("ana-cihaz-durumu").parent!;
    while (within(satir).queryByTestId("ana-ayrinti") === null) satir = satir.parent!;
    return { sarar: duz(satir.props.style).flexWrap, yon: duz(satir.props.style).flexDirection };
  };
  it.each([
    [360, "veterinarian"], [384, "veterinarian"], [412, "veterinarian"], [384, "researcher"],
  ])("KRİTİK (DA-50, K-G88-1): %i px, %s — özet tek başına satır; ayrıntı açıkken satır sarar", async (en, mod) => {
    mockMod = mod;
    pencere(en, 800);
    const u = await ciz();
    const ozetSatiri = u.getByTestId("ana-cihaz-durumu");
    expect(within(ozetSatiri).queryByTestId("ana-ayrinti")).toBeNull();
    expect(duz(ozetSatiri.props.style).flexShrink).toBe(1);
    fireEvent.press(u.getByTestId("ana-ayrinti"));
    expect(kardesler(u)).toEqual({ sarar: "wrap", yon: "row" });
  });
});
