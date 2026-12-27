// Author: mertaygn, cglrgrkn
/**
 * INC-B-39 (R4a-15 VG-1 / MET-1, istem 136B G7b) — GEÇ GELEN VERİ. ÖLÇÜLEN (yayin f7015bf1): VG-2 yalnız ızgaranın üstündeki açıklamayı
 * kapılamıştı; modül kartlarının "🔒 Kilitli" rozeti, erişilebilir adı ("… araştırma eklentisi gerekli") ve rozetin açtığı yükseltme penceresi
 * hak YÜKLENİRKEN ve Y58 "doğrulanamadı"da da çıkıyordu (varsayılan hak research=false) → eklentisi olan araştırmacıya da "kilitli".
 * SÖZLEŞME: rozet / erişilebilir ad / açıklama AYNI kapıdan (`eklentiYok`): hak bilinmiyorken YOK; hak geç gelince yeniden çizilir; bilinen
 * hak YENİLENİRKEN (loading=true) son bilinen durum KALIR (B4a2-PUI-5: her yenilemede satır kaybolup ızgara kayıyordu).
 */
let mockMode: "veterinarian" | "researcher" = "researcher";
let mockHak: { research: boolean; loading?: boolean; dogrulanamadi?: boolean } = { research: false };
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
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
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { AiHubScreen } from "@/screens/AiHubScreen";

const T = (a: string, p?: object) => i18n.t(a as never, p as never) as unknown as string;
type U = ReturnType<typeof render>;
const rozetler = (u: U) => u.queryAllByLabelText(T("ai.hub.eklentiGerekli"));
const kilitliAd = (u: U) => u.queryAllByLabelText(T("ai.hub.modulEtiketiEklenti", { ad: T("ai.modul.fantomTumor.ad") }));
const yalinAd = (u: U) => u.queryAllByLabelText(T("ai.modul.fantomTumor.ad"));
const hak = (research: boolean, loading: boolean, dogrulanamadi: boolean) => { mockHak = { research, loading, dogrulanamadi }; };

afterEach(async () => {
  mockMode = "researcher";
  mockHak = { research: false };
  await act(async () => { await i18n.changeLanguage("tr"); });
});

describe("INC-B-39 — kilit rozeti yalnız hak BİLİNİNCE", () => {
  it("KRİTİK sıra: hak yükleniyor → rozet / 'eklenti gerekli' adı YOK; hak geldi (eklenti yok) → araştırma kartlarının HEPSİNDE", () => {
    hak(false, true, false);
    const u = render(<AiHubScreen />);
    expect(rozetler(u)).toHaveLength(0);
    expect(kilitliAd(u)).toHaveLength(0);
    expect(yalinAd(u)).toHaveLength(1);
    hak(false, false, false);
    u.rerender(<AiHubScreen />);
    expect(rozetler(u)).toHaveLength(7);
    expect(kilitliAd(u)).toHaveLength(1);
    expect(u.queryAllByText(T("ai.hub.eklenti"))).toHaveLength(7);
  });

  it("KRİTİK Y58: doğrulanamadı (internetsiz ilk açılış) → rozet YOK; doğrulanınca (eklenti VAR) yine YOK", () => {
    hak(false, false, true);
    const u = render(<AiHubScreen />);
    expect(rozetler(u)).toHaveLength(0);
    expect(kilitliAd(u)).toHaveLength(0);
    hak(true, false, false);
    u.rerender(<AiHubScreen />);
    expect(rozetler(u)).toHaveLength(0);
    expect(yalinAd(u)).toHaveLength(1);
  });

  it("B4a2-PUI-5: bilinen hak YENİLENİRKEN rozet ve açıklama KALIR; yenileme 'doğrulanamadı' biterse kalkar", () => {
    hak(false, false, false);
    const u = render(<AiHubScreen />);
    hak(false, true, false);
    u.rerender(<AiHubScreen />);
    expect(rozetler(u)).toHaveLength(7);
    expect(u.queryAllByTestId("eklenti-aciklama")).toHaveLength(1);
    hak(false, false, true);
    u.rerender(<AiHubScreen />);
    expect(rozetler(u)).toHaveLength(0);
    expect(u.queryAllByTestId("eklenti-aciklama")).toHaveLength(0);
  });

  it("KARŞIT: hak biliniyor, eklenti yok → rozete dokununca yükseltme penceresi açılır (kilit AYNEN çalışır)", async () => {
    hak(false, false, false);
    const u = render(<AiHubScreen />);
    const once = JSON.stringify(u.toJSON());
    await act(async () => { fireEvent.press(rozetler(u)[0]); });
    expect(JSON.stringify(u.toJSON())).not.toBe(once);
  });
});
