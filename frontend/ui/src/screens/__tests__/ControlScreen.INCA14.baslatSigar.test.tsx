// Author: mertaygn, cglrgrkn
/**
 * INC-A-14 + SHP-14 c (Y595 K12 · DÜŞÜK) — ekran taramasının kesik ölçütü (INC-A-4) telefonda (360 px) Kontrol › Manuel'deki yan yana iki
 * düğmenin etiketini KESİK buldu (`control|telefon|kesik|Bobin Ayarlarıyla Başlat`, `…|Parametreleri Uygula`): satır `flex: 1` iki hücreye
 * bölünüyor (~150 px), metin 2 satıra kilitli (`numberOfLines={2}`) → 3. satır kırpılıyordu. Y222: metin kısaltılmaz / küçültülmez.
 * KURAL: düğme satırları SARAR (dar ekranda her düğme tam genişlik, geniş ekranda yan yana), düğme metni satır sınırına KİLİTLİ DEĞİL.
 * RNTL yerleşim ölçemez → stil sözleşmesi burada, gerçek ölçü kapanış ekran taramasında (iki girdi tabandan çıkar).
 */
let mockKaynak = "literature_exact";
let mockKanit: string | undefined;
const mockApiPost = jest.fn(async () => ({
  status: "success",
  parameters: { freq: 87, duty: 47, duration: 27, intensity: 1.25, source: mockKaynak, ...(mockKanit ? { evidence: mockKanit } : {}) },
}));

jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: (...a: unknown[]) => mockApiPost(...(a as [])),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));

jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 600,
    loading: false, stopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(),
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockSnap = {
  gateway: "online", mqtt: "online", stm: "online",
  patient: { name: "Boncuk", species: "Kedi", breed: "", owner: "S" },
  activeTreatment: { isActive: false, mode: "Manuel", frequencyHz: 10, intensityMt: 1, remainingMin: 10, elapsedSec: 0, durationSec: 600 },
  notifications: [],
  coils: Array.from({ length: 8 }, (_, i) => ({
    id: i + 1, running: false, connected: true, freq: 10, duty: 0.2, temperature: 30, objectTemp: 30, magneticMt: 1,
  })),
  system: {}, sessions: [],
};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true,
    telemetryStale: false, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X" }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn() }) }));
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({
  PatientGate: ({ children }: { children: React.ReactNode }) => children,
}));

import { act, render, screen } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";

import { ControlScreen } from "@/screens/ControlScreen";

type Stil = { flexWrap?: string; flex?: number; flexGrow?: number; flexBasis?: number; flexDirection?: string; width?: unknown };
const stil = (el: { props: { style?: unknown } } | null) => (StyleSheet.flatten(el?.props.style as never) ?? {}) as Stil;

async function manuel() {
  render(<ControlScreen />);
  await act(async () => {});
  return screen;
}

describe("INC-A-14 + SHP-14 c — Kontrol Başlat düğmeleri telefonda kesilmez", () => {
  it.each([["Toplu Başlat"], ["Bobin Ayarlarıyla Başlat"], ["Durdur"]])("KRİTİK: '%s' metni tek satıra kilitli değil (alt satıra iner, sığmazsa küçülür)", async (ad) => {
    const s = await manuel();
    expect(s.getByText(ad).props).toMatchObject({ numberOfLines: 3, adjustsFontSizeToFit: true }); // jest'te yazı 2,0 kat
  });

  it("KRİTİK: iki Başlat alt alta, panelin tam eninde (yan yana ikiye bölünmez)", async () => {
    const s = await manuel();
    const satir = s.getByTestId("kontrol-baslat-satiri");
    expect(stil(satir).flexDirection ?? "column").toBe("column");
    const hucreler = s.getAllByTestId("kontrol-baslat-hucre");
    expect(hucreler).toHaveLength(2);
    for (const h of hucreler) {
      expect(stil(h).flex).toBeUndefined();
      expect(stil(h).width).toBe("100%"); // telefonda ve bilgisayarda düğme panelin tam eninde
    }
    expect(s.getByTestId("kontrol-baslat-satiri").findAllByProps({ testID: "kontrol-bobin-ayarlariyla-baslat" }).length).toBeGreaterThan(0);
  });

  it("KRİTİK: Durdur da kendi sırasında ve tam enli (Parametreleri Uygula'nın altında)", async () => {
    const s = await manuel();
    expect(stil(s.getByTestId("kontrol-durdur-satiri")).flexDirection ?? "column").toBe("column");
    expect(stil(s.getByTestId("kontrol-durdur-hucre")).width).toBe("100%");
  });
});
