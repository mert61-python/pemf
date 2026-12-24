// Author: mertaygn, cglrgrkn
/**
 * INC-A-41 eki (Y675 · R4a-10 GUV-1, koordinatör 24-12) — Ana Ekran iş kartları ([▶ Yeni seans] / [Yeni deney] + son kayıtlar) yalnız BOŞTA
 * çizilir; ama `bosta = !kancaSeansi && !hardwareRunning` STM belirsizliğini saymıyordu (A-59: belirsiz = ÇALIŞIYOR sayılır): bobin sürülürken
 * STM USB'si koparsa `normalizeStmCoils` bobinleri running:false yapar, at.isActive false kalır → Ana Ekran "boşta" sayıp "Yeni deney"i
 * sunuyordu — tam cihaz durumu bilinmezken (oradan AI Pro'ya giden yol INC-B-30'un tetik sırası).
 * KURAL: uygulama boyu belirsizlik kilidi (`useLiveData().donanimBelirsiz` — GES'in INC-A-41'de okuduğu AYNI kaynak) varken boşta DEĞİL.
 * GERÇEK LiveDataProvider + WS dizisi (sahte soket): sür → kopar → iş kartı YOK; STM "durdu" derse geri gelir.
 */
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb),
  apiPost: jest.fn(async (_p: string, _b: unknown, fb: unknown) => fb),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", websocketUrl: "ws://127.0.0.1:8000/ws", apiToken: "" },
  loadStoredApiToken: jest.fn(async () => undefined),
}));
jest.mock("@/services/discovery", () => ({ discoverBackend: jest.fn(async () => null) }));
jest.mock("@/hooks/useNetworkReachability", () => ({ useNetworkReachability: () => undefined }));
jest.mock("@/hooks/useForegroundReconnect", () => ({ useForegroundReconnect: () => undefined }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const mockWs: { onMessage?: (m: any) => void; onState?: (c: boolean) => void } = {};
jest.mock("@/services/wsClient", () => ({
  connectPemfWebSocket: (onMessage: any, onState: any) => {
    mockWs.onMessage = onMessage;
    mockWs.onState = onState;
    return () => undefined;
  },
}));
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
let mockMod = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMod, setUserMode: jest.fn() }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "hekim@klinik.test", operators: [], kimlikDbOkunamiyor: false }),
}));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigateTo: jest.fn(), setSelectedPatient: jest.fn(), kontrolHafizasi: { current: {} }, selectedPatient: null,
    aiProModeli: "", setAiProModeli: jest.fn() }),
}));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { LiveDataProvider } from "@/context/LiveDataContext";
import { DashboardScreen } from "@/screens/DashboardScreen";

const anlik = (stm: string, calisan: boolean) => ({
  type: "snapshot",
  data: {
    stm, gateway: "online", mqtt: "devre_disi",
    activeTreatment: { isActive: false, mode: "Sistem Hazır" },
    coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, connected: true, running: calisan && id === 1 })),
    notifications: [],
  },
});
async function kur() {
  const u = render(<LiveDataProvider><DashboardScreen /></LiveDataProvider>);
  await act(async () => {});
  await act(async () => {
    mockWs.onState?.(true);
  });
  return u;
}
const gonder = async (m: unknown) => {
  await act(async () => {
    mockWs.onMessage?.(m);
  });
};

beforeEach(() => {
  mockMod = "veterinarian";
});

describe.each([
  ["veterinarian", "ana-yeni-seans"],
  ["researcher", "ana-yeni-deney"],
])("INC-A-41 eki (Y675) — STM belirsizken Ana Ekran 'boşta' değil (%s)", (mod, kart) => {
  it("KRİTİK SIRA: boşta kart VAR → bobin sürülür (YOK) → STM kopar, bobinler running:false → kart YİNE YOK → STM 'durdu' der → kart geri", async () => {
    mockMod = mod;
    const u = await kur();
    await gonder(anlik("online", false));
    expect(u.queryByTestId(kart)).not.toBeNull(); // aparat: boşta kart çiziliyor
    await gonder(anlik("online", true));
    expect(u.queryByTestId(kart)).toBeNull();
    await gonder(anlik("offline", false)); // USB koptu: durum BİLİNMİYOR
    expect(u.queryByTestId(kart)).toBeNull();
    await gonder(anlik("online", false)); // kart yeniden bağlandı, bobinler gerçekten durgun
    expect(u.queryByTestId(kart)).not.toBeNull();
  });

  it("KARŞIT: hiç sürülmeden STM çevrimdışı → belirsizlik yok, kart görünür (gürültü yok)", async () => {
    mockMod = mod;
    const u = await kur();
    await gonder(anlik("offline", false));
    expect(u.queryByTestId(kart)).not.toBeNull();
  });
});
