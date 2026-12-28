// Author: mertaygn, cglrgrkn
/**
 * INC-B-34 (1) PUI-1 (erken inceleme B:G5b-4a, ORTA; istem 136B G5b-4a2 — Y688). ÖLÇÜLEN (r243/b 3644db98): hastalık kartında ton + yorum
 * `top.probability > 0.6` ile, nitel olasılık `guvenBandi` (≥ %90 / ≥ %70) ile seçiliyordu → p = 0,65'te AYNI kart "tablosuyla uyumlu
 * (düşük olasılık)" + uyarı tonu + listede kırmızı %65.0 diyordu (bir sonuç, iki zıt cümle). SÖZLEŞME: TEK eşik kaynağı `guvenBandi` —
 * "düşük olasılık" bandında yorum "birden çok olası duruma işaret ediyor" (bilgi tonu), liste satırı kırmızı DEĞİL; ≥ %70'te uyumlu + kırmızı.
 */
let mockMode: "veterinarian" | "researcher" = "veterinarian";
let mockResearch = true;
let mockHastaNo = 1;
const mockApiPost = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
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
  // her deneme AYRI hasta: modül önbelleği (seçili belirtiler) profil + hasta başına — aynı hastada geri yüklenip basış belirtiyi KALDIRIRDI
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: mockHastaNo, name: `Test Hasta ${mockHastaNo}` } }),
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
import { StyleSheet } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { AiHubScreen } from "@/screens/AiHubScreen";
import { colors } from "@/theme/tokens";

afterEach(async () => {
  mockMode = "veterinarian";
  mockApiPost.mockReset();
  await act(async () => { await i18n.changeLanguage("tr"); });
});

async function teshis(p: number) {
  mockHastaNo += 1;
  mockApiPost.mockImplementation(async (yol: string) => (yol === "/ai/disease"
    ? { status: "success", results: [{ disease: "Gastroenteritis", probability: p }, { disease: "Intestinal Parasites", probability: 0.05 }] }
    : null));
  const u = render(<AiHubScreen />);
  fireEvent.press(u.getAllByLabelText("Hastalık")[0]);
  fireEvent.press(u.getByText(i18n.t("ai.hastalik.semptom.istahKaybi")));
  fireEvent.press(u.getByText(i18n.t("ai.hastalik.semptom.kusma")));
  await act(async () => { fireEvent.press(u.getByText("Belirtileri değerlendir")); });
  expect(mockApiPost.mock.calls.filter((c) => c[0] === "/ai/disease")).toHaveLength(1);
  return u;
}
/** Yorum kutusunun tonu = metnin içinde durduğu kutunun kenar rengi (DA-60 · R4: ton ayrı eşikle seçilirse metinle çelişir). */
const yorumTonu = (u: ReturnType<typeof render>, metin: RegExp): unknown => {
  let n: ReturnType<typeof u.getByText> | null = u.getByText(metin);
  while (n && !StyleSheet.flatten(n.props.style)?.borderColor) n = n.parent;
  return StyleSheet.flatten(n?.props.style)?.borderColor;
};
const yuzdeRengi = (u: ReturnType<typeof render>, deger: string) =>
  StyleSheet.flatten(u.getByText(i18n.t("ai.ortak.yuzde", { deger })).props.style)?.color;
const UYUMLU = /tablosuyla uyumlu/;
const BIRDEN_COK = /birden çok olası duruma işaret ediyor/;

describe("PUI-1 — hastalık kartında tek eşik kaynağı (guvenBandi)", () => {
  it("KRİTİK p = 0,65 (düşük olasılık): yorum 'birden çok olası' — 'uyumlu' DEĞİL; liste %65.0 kırmızı DEĞİL", async () => {
    const u = await teshis(0.65);
    expect(u.queryAllByText(UYUMLU)).toHaveLength(0);
    expect(u.queryAllByText(BIRDEN_COK)).toHaveLength(1);
    expect(u.queryAllByText(/düşük olasılık/).length).toBeGreaterThan(0);
    expect(yuzdeRengi(u, "65.0")).toBe(colors.warning);
    expect(yorumTonu(u, BIRDEN_COK)).toBe(colors.primary); // bilgi tonu: uyarı rengi 'düşük olasılık' ile çelişirdi
  });

  it("KRİTİK sınır p = 0,699 (gösterilen %69.9 → düşük): 'birden çok', kırmızı DEĞİL", async () => {
    const a = await teshis(0.699);
    expect(a.queryAllByText(BIRDEN_COK)).toHaveLength(1);
    expect(yuzdeRengi(a, "69.9")).toBe(colors.warning);
    expect(yorumTonu(a, BIRDEN_COK)).toBe(colors.primary);
  });

  it("KRİTİK sınır p = 0,70 (%70.0 → olası): 'uyumlu' + kırmızı", async () => {
    const b = await teshis(0.7);
    expect(b.queryAllByText(UYUMLU)).toHaveLength(1);
    expect(b.queryAllByText(BIRDEN_COK)).toHaveLength(0);
    expect(yuzdeRengi(b, "70.0")).toBe(colors.danger);
    expect(yorumTonu(b, UYUMLU)).toBe(colors.warning);
  });

  it("KARŞIT p = 0,95 (çok olası): 'uyumlu' + kırmızı; ikinci satır %5.0 soluk", async () => {
    const u = await teshis(0.95);
    expect(u.queryAllByText(UYUMLU)).toHaveLength(1);
    expect(yuzdeRengi(u, "95.0")).toBe(colors.danger);
    expect(yuzdeRengi(u, "5.0")).toBe(colors.textMuted);
  });
});
