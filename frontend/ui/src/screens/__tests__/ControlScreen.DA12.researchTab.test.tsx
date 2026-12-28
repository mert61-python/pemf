// Author: mertaygn, cglrgrkn
/**
 * DA-12 (INC-M-3 (1)) + DA-11 (INC-B-22 K-b55) — menü adı "Deney (AI Pro)" iken ilk açılış "Hazır ayar" sekmesine iniyordu; araştırma AI Pro'da
 * örnek iki kez soruluyordu (üstteki kart + panelin 1. adımı). KURAL: araştırmada ilk açılış AI Pro; belleğe yalnız SEÇİLEN sekme yazılır
 * (varsayılan başka profile taşınmaz); örnek AI Pro'da yalnız panelde sorulur, başka sekmede üstteki kart AYNEN; ACİL DURDUR hep çizilir.
 * GERÇEK: ControlScreen, PatientGate. SAHTE: ağ, canlı veri, profil, gezinme belleği.
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api", apiToken: "" },
}));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const mockSnap = {
  gateway: "devre_disi", mqtt: "devre_disi", stm: "online",
  patient: { name: "", species: "", breed: "", owner: "" },
  activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  notifications: [], coils: [], system: {}, sessions: [],
};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {},
    unreadCount: 0, markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
let mockProfil = "researcher";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockProfil, isExpert: mockProfil !== "pet_owner", isResearcher: mockProfil === "researcher" }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operator: "X" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com", operators: [] }),
}));
let mockHafiza: { current: Record<string, unknown> };
let mockHasta: { id: string; name: string } | null = null;
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), navigateTo: jest.fn(), selectedPatient: mockHasta, setSelectedPatient: jest.fn(), kontrolHafizasi: mockHafiza }),
}));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));

import { act, fireEvent, render, within } from "@testing-library/react-native";
import React from "react";
import { kritikMetin } from "@/i18n/critical";
import { ControlScreen } from "@/screens/ControlScreen";
import { wideWindow } from "./controlScreenKit";

beforeEach(() => {
  mockProfil = "researcher"; mockHafiza = { current: {} }; mockHasta = null;
  (global as any).fetch = jest.fn(() => Promise.resolve({ ok: true, status: 200, json: async () => ({ is_active: false }), text: async () => "{}" }));
});
const ac = async () => {
  const u = render(<ControlScreen />);
  await act(async () => {});
  return u;
};
const secili = (u: ReturnType<typeof render>) =>
  ["automatic", "manual", "sablon", "aipro"].filter((k) => u.getByTestId(`kontrol-sekme-${k}`).props.accessibilityState?.selected);
const acilDurdur = (u: ReturnType<typeof render>) => u.queryByLabelText(kritikMetin("guvenlik.acilDurdur.tumBobinlerEtiketi"));

describe("DA-12 — ilk açılan sekme", () => {
  it("KRİTİK: araştırmada ilk açılış AI Pro; veterinerde 'Hazır ayar'", async () => {
    const a = await ac();
    expect(secili(a)).toEqual(["aipro"]);
    a.unmount();
    mockProfil = "veterinarian"; mockHafiza = { current: {} };
    expect(secili(await ac())).toEqual(["automatic"]);
  });

  it("KRİTİK SIRA: veterinerde açılıp hiç sekme seçilmeden araştırmaya geçilirse yine AI Pro (varsayılan belleğe YAZILMAZ)", async () => {
    mockProfil = "veterinarian";
    (await ac()).unmount();
    expect(mockHafiza.current.sekme).toBeUndefined();
    mockProfil = "researcher";
    expect(secili(await ac())).toEqual(["aipro"]);
  });

  it("KARŞIT (AP-B1): SEÇİLEN sekme belleğe yazılır ve dönüşte aynen gelir", async () => {
    const u = await ac();
    fireEvent.press(u.getByTestId("kontrol-sekme-manual"));
    expect(mockHafiza.current.sekme).toBe("manual");
    u.unmount();
    expect(secili(await ac())).toEqual(["manual"]);
  });
});

describe("DA-11 — örnek bir kez sorulur", () => {
  const kart = "Analiz için önce bir örnek seçin — sonuç o kayda işlenecek.";
  // Açıklama satırı bilgisayar düzeninde yazılır; telefonda kart tek sıradır (aşağıdaki sınav).
  let pencere: jest.SpyInstance;
  beforeEach(() => { pencere = wideWindow(); });
  afterEach(() => pencere.mockRestore());

  it("KRİTİK (telefon): kart tek sıra — açıklama yok, 'Örnek seçin' düğmesi var; AI Pro'da kart yine YOK", async () => {
    pencere.mockRestore();
    const u = await ac();
    expect(u.queryByTestId("hasta-kapisi")).toBeNull();
    fireEvent.press(u.getByTestId("kontrol-sekme-manual"));
    expect(within(u.getByTestId("hasta-kapisi")).queryAllByText("Örnek seçin").length).toBeGreaterThan(0);
    expect(u.queryByText(kart)).toBeNull();
  });

  it("KRİTİK: araştırma AI Pro'da üstteki 'örnek seçin' kartı YOK, ACİL DURDUR yerinde; başka sekmede kart GELİR", async () => {
    const u = await ac();
    expect(u.queryByText(kart)).toBeNull();
    expect(acilDurdur(u)).not.toBeNull();
    fireEvent.press(u.getByTestId("kontrol-sekme-manual"));
    expect(u.queryByText(kart)).not.toBeNull();
    fireEvent.press(u.getByTestId("kontrol-sekme-aipro"));
    expect(u.queryByText(kart)).toBeNull();
  });

  it("KARŞIT: veteriner AI Pro'da kart AYNEN (panel hasta sormaz); araştırmada seçili örneğin şeridi AYNEN", async () => {
    mockProfil = "veterinarian"; mockHafiza = { current: { sekme: "aipro" } };
    const v = await ac();
    expect(v.queryByText(/İşlem için önce hasta seçin/)).not.toBeNull();
    v.unmount();
    mockProfil = "researcher"; mockHasta = { id: "p7", name: "Örnek-7" };
    expect((await ac()).queryByText("Örnek-7")).not.toBeNull();
  });
});
