// Author: mertaygn, cglrgrkn
/**
 * UX-055 (istem 136B G5-AI) + SHP-14 k (hastalık kolu): belirti kartı "Kedi Hastalık Tahmini (XGBoost)", "semptom", "model daha
 * spesifik hastalığa yönelir" diyordu. SONRA: başlık "Belirtilerden ön değerlendirme" (teknik model adı YOK), "semptom" → "belirti",
 * ipucu "nabız / ateş bilmiyorsanız boş bırakın". Aynı kart ev sahibi ekranında da (DiseaseModule) kullanılır.
 */
let mockMode: "veterinarian" | "researcher" = "veterinarian";
let mockResearch = true;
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
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: mockResearch }) }));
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
import { TextInput } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { AiHubScreen } from "@/screens/AiHubScreen";

afterEach(async () => {
  mockMode = "veterinarian";
  await act(async () => { await i18n.changeLanguage("tr"); });
});

function hastalikAc() {
  const u = render(<AiHubScreen />);
  fireEvent.press(u.getAllByLabelText("Hastalık")[0]);
  return u;
}

describe("UX-055 — belirti kartı metinleri", () => {
  it("başlık soru: 'Hangi belirtiler var?'; XGBoost / semptom / 'spesifik hastalığa yönelir' YOK; ipucu boş bırakmayı söyler", () => {
    const u = hastalikAc();
    expect(u.queryByText("Hangi belirtiler var?")).not.toBeNull();
    expect(u.queryAllByText(/Kedi Hastalık Tahmini|\(XGBoost\)$/)).toHaveLength(0); // modül kartı açıklaması SHP-14 k'da
    expect(u.queryAllByText(/semptom/i)).toHaveLength(0);
    expect(u.queryAllByText(/spesifik hastalığa yönelir/)).toHaveLength(0);
    for (const ipucu of ["En az 2 belirti seçmeniz yeterli", "Nabız, ateş ve kilo zorunlu değildir; girerseniz değerlendirme belirginleşir", "Bilmiyorsanız boş bırakın"]) {
      expect(u.queryAllByText(ipucu)).toHaveLength(1);
    }
  });

  it("İngilizce: 'signs' (K-4 sözlüğü, INC-B-7), 'leave … blank'", async () => {
    await act(async () => { await i18n.changeLanguage("en"); });
    const u = render(<AiHubScreen />);
    fireEvent.press(u.getAllByLabelText("Disease")[0]);
    expect(u.queryByText(i18n.t("ai.hastalik.hangiBelirtiler"))).not.toBeNull();
    expect(i18n.t("ai.hastalik.hangiBelirtiler")).toMatch(/\bsigns\b/i);
    expect(u.queryAllByText(/symptom/i)).toHaveLength(0);
    expect(u.queryAllByText(/Cat Disease Prediction/)).toHaveLength(0);
    expect(u.queryAllByText(/leave (it |them )?blank/i).length).toBe(1);
  });
});

it("KRİTİK (K-b22 #20): ekran metinlerinde 'semptom' / 'symptom' kalmaz; ısı haritası kararı sonuçtaki adla ('Riskli') söyler", () => {
  const degerler = (o: unknown): string[] => (typeof o === "string" ? [o] : Object.values(o as object).flatMap(degerler));
  for (const [dil, eski, risk] of [["tr", /semptom/i, "“Riskli”"], ["en", /symptom/i, "“At risk”"]] as const) {
    const ai = require(`@/i18n/${dil}/ai.json`);
    expect(degerler(ai).filter((m) => eski.test(m))).toEqual([]);
    expect(ai.xai.isiHaritasiHasta).toContain(risk);
    expect(risk).toContain(ai.termal.hastaRiskli);
  }
});
