// Author: mertaygn, cglrgrkn
/**
 * INC-B-33 / K-b27 VG-2 (R4a3-VG-2, istem 136B G5b-4a2) — GEÇ GELEN VERİ. ÖLÇÜLEN (r243/b ab64dbc6): ızgaranın üstündeki UX-049 açıklaması
 * "Kilitli modüller Araştırma eklentisiyle açılır — bu hesapta kurulu değil" hak verisi YÜKLENİRKEN ve Y58 "doğrulanamadı" durumunda da
 * (internetsiz ilk açılış, launcher çevrimdışı oturumu) çiziliyordu: varsayılan hak `research=false` → eklentisi olan araştırmacıya da
 * "kurulu değil". SÖZLEŞME: açıklama yalnız hak BİLİNİYORKEN (loading=false, dogrulanamadi=false) ve eklenti yokken; hak geç gelince yeniden çizilir.
 */
let mockMode: "veterinarian" | "researcher" = "researcher";
let mockHak: { research: boolean; loading?: boolean; dogrulanamadi?: boolean } = { research: false };
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => ({ moduleLockEnforced: true })), // DS-11: kilidi uygulayan sunucu
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMode, hasAiHub: true }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => mockHak }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: 1, name: "Test Hasta" } }),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }),
}));
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));

import React from "react";
import { act, render } from "@testing-library/react-native";
import i18n from "i18next";

import { AiHubScreen } from "@/screens/AiHubScreen";

const ACIKLAMA = "🔒 Kilitli modüller Araştırma eklentisiyle açılır — bu hesapta kurulu değil. Ayrıntı için kilide dokunun.";

afterEach(async () => {
  mockMode = "researcher";
  mockHak = { research: false };
  await act(async () => { await i18n.changeLanguage("tr"); });
});

describe("VG-2 — kilitli modül açıklaması yalnız hak BİLİNİNCE", () => {
  it("KRİTİK sıra: hak yükleniyor → açıklama YOK; hak geldi (eklenti yok) → açıklama BİR kez (yeniden çizim)", async () => {
    mockHak = { research: false, loading: true, dogrulanamadi: false };
    const u = render(<AiHubScreen />);
    expect(u.queryByTestId("eklenti-aciklama")).toBeNull();
    mockHak = { research: false, loading: false, dogrulanamadi: false };
    u.rerender(<AiHubScreen />);
    await act(async () => {}); // kilit bilgisi geldi
    expect(u.queryAllByTestId("eklenti-aciklama")).toHaveLength(1);
    expect(u.getByTestId("eklenti-aciklama").props.children).toBe(ACIKLAMA);
  });

  it("KRİTİK Y58: hak doğrulanamadı (çevrimdışı) → 'bu hesapta kurulu değil' DENMEZ; doğrulanınca (eklenti var) yine YOK", () => {
    mockHak = { research: false, loading: false, dogrulanamadi: true };
    const u = render(<AiHubScreen />);
    expect(u.queryByTestId("eklenti-aciklama")).toBeNull();
    expect(u.queryAllByText(/bu hesapta kurulu değil/)).toHaveLength(0);
    mockHak = { research: true, loading: false, dogrulanamadi: false };
    u.rerender(<AiHubScreen />);
    expect(u.queryByTestId("eklenti-aciklama")).toBeNull();
  });

  it("KARŞIT: hak bilinmez iken bilinene dönerse (eklenti yok) açıklama çıkar; veteriner profilinde hiç YOK", async () => {
    mockHak = { research: false, loading: false, dogrulanamadi: true };
    const u = render(<AiHubScreen />);
    mockHak = { research: false, loading: false, dogrulanamadi: false };
    u.rerender(<AiHubScreen />);
    await act(async () => {}); // kilit bilgisi geldi
    expect(u.queryAllByTestId("eklenti-aciklama")).toHaveLength(1);
    mockMode = "veterinarian";
    u.rerender(<AiHubScreen />);
    expect(u.queryByTestId("eklenti-aciklama")).toBeNull();
  });
});
