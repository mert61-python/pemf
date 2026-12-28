// Author: mertaygn, cglrgrkn
/**
 * INC-B-34 (1) PUI-1 (erken inceleme B:G5b-4a, ORTA; istem 136B G5b-4a2 — Y688). ÖLÇÜLEN (r243/b 3644db98): hastalık kartında ton + yorum
 * `top.probability > 0.6` ile, nitel olasılık `guvenBandi` (≥ %90 / ≥ %70) ile seçiliyordu → p = 0,65'te AYNI kart "tablosuyla uyumlu
 * (düşük olasılık)" + uyarı tonu + listede kırmızı %65.0 diyordu (bir sonuç, iki zıt cümle). SÖZLEŞME: TEK eşik kaynağı `guvenBandi` —
 * "düşük olasılık" bandında yorum "birden çok olası duruma işaret ediyor" (bilgi tonu), liste satırı kırmızı DEĞİL; ≥ %70'te uyumlu + kırmızı.
 */
let mockMode: "veterinarian" | "researcher" | "pet_owner" = "veterinarian";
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
  useUserMode: () => ({ userMode: mockMode, hasAiHub: mockMode !== "pet_owner" }),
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
import { openSection, rowLabels } from "./aiHubNavigation";
import { colors } from "@/theme/tokens";

afterEach(async () => {
  mockMode = "veterinarian";
  mockApiPost.mockReset();
  await act(async () => { await i18n.changeLanguage("tr"); });
});

async function teshis(p: number, kip: "veterinarian" | "pet_owner" = "veterinarian") {
  mockHastaNo += 1;
  mockMode = kip;
  mockApiPost.mockImplementation(async (yol: string) => (yol === "/ai/disease"
    ? { status: "success", results: [{ disease: "Gastroenteritis", probability: p }, { disease: "Intestinal Parasites", probability: 0.05 }] }
    : null));
  const u = render(<AiHubScreen />);
  if (kip === "pet_owner") openSection(u, "belirti");
  else fireEvent.press(u.getAllByLabelText("Hastalık")[0]);
  fireEvent.press(u.getByText(i18n.t("ai.hastalik.semptom.istahKaybi")));
  fireEvent.press(u.getByText(i18n.t("ai.hastalik.semptom.kusma")));
  await act(async () => { fireEvent.press(u.getByText("Belirtileri değerlendir")); });
  expect(mockApiPost.mock.calls.filter((c) => c[0] === "/ai/disease")).toHaveLength(1);
  return u;
}
/** Cümlenin ve ilk yüzdenin rengi: "düşük olasılık" derken kırmızı ya da sarı yazmak metinle çelişirdi (DA-60 · R4) → ikisi de düz metin. */
const renk = (u: ReturnType<typeof render>, metin: string | RegExp) => StyleSheet.flatten(u.getByText(metin).props.style)?.color;
const yuzde = (deger: string) => i18n.t("ai.ortak.yuzde", { deger });
const UYUMLU = /tablosuyla uyumlu/;
const BIRDEN_COK = /birden çok olası duruma işaret ediyor/;

describe("PUI-1 — hastalık kartında tek eşik kaynağı (guvenBandi)", () => {
  it.each([[0.65, "65.0"], [0.699, "69.9"]])("KRİTİK p = %s (gösterilen %%%s → düşük): 'birden çok olası' + 'düşük olasılık'; 'uyumlu' DEĞİL; uyarı rengi yok", async (p, deger) => {
    const u = await teshis(p);
    expect(u.queryAllByText(UYUMLU)).toHaveLength(0);
    expect(u.queryAllByText(BIRDEN_COK)).toHaveLength(1);
    expect(u.queryAllByText("En olası · düşük olasılık")).toHaveLength(1);
    expect(rowLabels(u, "hastalik-olasiliklar")[0]).toBe(`Gastroenterit ${yuzde(deger)}`);
    expect([renk(u, BIRDEN_COK), renk(u, yuzde(deger))]).toEqual([colors.text, colors.text]);
  });

  it.each([[0.7, "olası", "70.0"], [0.95, "çok olası", "95.0"]])("KRİTİK sınır p = %s → '%s'; 'birden çok' ve 'düşük olasılık' DEĞİL", async (p, soz, deger) => {
    const u = await teshis(p);
    expect(u.queryAllByText(BIRDEN_COK)).toHaveLength(0);
    expect(u.queryAllByText(/düşük olasılık/)).toHaveLength(0);
    expect(u.queryAllByText(`En olası · ${soz}`)).toHaveLength(1);
    expect(u.queryAllByText(UYUMLU)).toHaveLength(0); // hekime "hekim muayenesi önerilir" denmez
    expect(rowLabels(u, "hastalik-olasiliklar")).toEqual([`Gastroenterit ${yuzde(deger)}`, expect.stringContaining(yuzde("5.0"))]);
  });

  it.each([[0.65, 0], [0.699, 0], [0.7, 1], [0.95, 1]])("KRİTİK: ev sahibinde aynı eşik — p = %s → 'uyumlu … hekim muayenesi' %s kez, yoksa 'birden çok'", async (p, uyumlu) => {
    const u = await teshis(p, "pet_owner");
    expect(u.queryAllByText(UYUMLU)).toHaveLength(uyumlu);
    expect(u.queryAllByText(BIRDEN_COK)).toHaveLength(1 - uyumlu);
  });
});
