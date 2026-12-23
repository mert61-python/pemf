// Author: mertaygn, cglrgrkn
/**
 * INC-A-23 (A:G5b-1a K15, Y602) — öğretici (A:G8) "sol menü / alttaki ACİL DURDUR"u METİNLE değil kararlı KİMLİKLE hedefler:
 * `testID="acil-durdur-cubugu"` çubuğun BASILABİLİR öğesinde (sarmalayıcıda değil — vurgu / dokunma hedefi düğmenin kendisi). Metin ve
 * koşullar AYNEN (çubuk yalnız donanım çalışırken görünür — kimlik görünürlüğü DEĞİŞTİRMEZ).
 */
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb),
  apiPost: jest.fn(async (_p: string, _b: unknown, fb: unknown) => fb),
  platformAlert: jest.fn(),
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
const mockDurdur = jest.fn(async () => ({ confirmed: true, kartReddetti: false }));
jest.mock("@/services/emergencyStop", () => ({
  ...jest.requireActual("@/services/emergencyStop"),
  performEmergencyStop: (...a: unknown[]) => mockDurdur(...(a as [])),
}));
const mockWs: { onMessage?: (m: unknown) => void; onState?: (c: boolean) => void } = {};
jest.mock("@/services/wsClient", () => ({
  connectPemfWebSocket: (onMessage: (m: unknown) => void, onState: (c: boolean) => void) => {
    mockWs.onMessage = onMessage;
    mockWs.onState = onState;
    return () => undefined;
  },
}));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { LiveDataProvider } from "@/context/LiveDataContext";
import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";

const snapshot = (calisanBobin: boolean) => ({
  type: "snapshot",
  data: {
    stm: "online", gateway: "online", mqtt: "devre_disi",
    activeTreatment: { isActive: false, mode: "Sistem Hazır" },
    coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, connected: true, running: calisanBobin && id === 1 })),
    notifications: [],
  },
});

it("KRITIK INC-A-23: çubuğun BASILABİLİR öğesi `acil-durdur-cubugu` kimliğini taşır; kimlikle basınca ACİL DURDUR çağrılır", async () => {
  const u = render(
    <LiveDataProvider>
      <GlobalEmergencyStop />
    </LiveDataProvider>,
  );
  await act(async () => {});
  await act(async () => {
    mockWs.onState?.(true);
    mockWs.onMessage?.(snapshot(true));
  });
  const bulunan = u.queryAllByTestId("acil-durdur-cubugu");
  expect(bulunan).toHaveLength(1); // tek hedef (öğretici vurgusu belirsiz kalmaz)
  const cubuk = bulunan[0];
  expect(cubuk.props.accessibilityRole).toBe("button");
  await act(async () => {
    fireEvent.press(cubuk);
  });
  expect(mockDurdur).toHaveBeenCalledTimes(1);
});
