// Author: mertaygn, cglrgrkn
/**
 * DA-14 (K-b42) + BG9 — belirti formu: seçili hayvanın kayıtlı yaşı ve kilosu hazır gelir; Türkçe klavyenin ondalık virgülü ("39,5") geçerli sayıdır
 * (eskiden "Ateş geçersiz" deniyordu). Bozuk kayıt formu yanlış değerle doldurmaz; hasta değişince önceki hastanın değeri kalmaz.
 */
let mockMode: "veterinarian" | "researcher" = "veterinarian";
let mockResearch = true;
let mockHasta: Record<string, unknown> = {};
const mockTost = jest.fn();
const mockPost = jest.fn(async () => ({ status: "error" }));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: (...a: unknown[]) => mockPost(...(a as [])),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockTost }) }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMode, hasAiHub: true }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: mockResearch }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: mockHasta }),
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

afterEach(async () => {
  mockMode = "veterinarian";
  await act(async () => { await i18n.changeLanguage("tr"); });
});

const ac = (hasta: Record<string, unknown>) => {
  mockHasta = hasta;
  const u = render(<AiHubScreen />);
  fireEvent.press(u.getAllByLabelText("Hastalık")[0]);
  return u;
};
const deger = (u: ReturnType<typeof render>, etiket: string) => u.getByLabelText(etiket).props.value;
const degerlendir = async (u: ReturnType<typeof render>) => {
  fireEvent.press(u.getByText("Öksürük"));
  fireEvent.press(u.getByText("Ateş"));
  await act(async () => { fireEvent.press(u.getByText("Belirtileri değerlendir")); });
};

describe("DA-14 — kayıtlı yaş ve kilo formda hazır", () => {
  it("KRİTİK: yaş ve kilo dolu gelir (TR'de virgüllü), nabız / ateş boş; gövdeye SAYI olarak gider", async () => {
    const u = ac({ id: "h1", name: "Zeytin", age: "3", weight: "4.5" });
    expect([deger(u, "Yaş"), deger(u, "Kilo (kg)")]).toEqual(["3", "4,5"]);
    expect(u.getByLabelText(/^Ateş/).props.value).toBe("");
    await degerlendir(u);
    expect((mockPost.mock.calls.at(-1) as unknown[]).slice(0, 2)).toMatchObject(["/ai/disease", { age: 3, weight: 4.5 }]);
  });

  it("KRİTİK: hasta değişince yeni hastanın değeri gelir; kayıtta yoksa ya da sayı değilse BOŞ", () => {
    ac({ id: "h1", name: "Zeytin", age: "3", weight: "4.5" }).unmount();
    const u = ac({ id: "h2", name: "Boncuk", age: "iki yaş" });
    expect([deger(u, "Yaş"), deger(u, "Kilo (kg)")]).toEqual(["", ""]);
  });

  it("EN: ondalık noktalı gelir", async () => {
    await act(async () => { await i18n.changeLanguage("en"); });
    mockHasta = { id: "h3", name: "Tarçın", weight: "4.5" };
    const u = render(<AiHubScreen />);
    fireEvent.press(u.getAllByLabelText("Disease")[0]);
    expect(deger(u, "Weight (kg)")).toBe("4.5");
  });
});

describe("BG9 — ondalık virgül", () => {
  it.each([["39,5", 39.5], ["39.5", 39.5], [" 38 ", 38]])("KRİTİK: ateş %s kabul edilir, modele %s gider", async (yazilan, giden) => {
    const u = ac({ id: `v${yazilan}`, name: "Pamuk" });
    fireEvent.changeText(u.getByLabelText(/^Ateş/), yazilan);
    mockTost.mockClear(); mockPost.mockClear();
    await degerlendir(u);
    expect(mockTost).not.toHaveBeenCalled();
    expect((mockPost.mock.calls[0] as unknown[]).slice(0, 2)).toMatchObject(["/ai/disease", { temp: giden }]);
  });

  it.each(["55", "otuz"])("KARŞIT: %s hâlâ reddedilir, istek gitmez", async (yazilan) => {
    const u = ac({ id: `r${yazilan}`, name: "Pamuk" });
    fireEvent.changeText(u.getByLabelText(/^Ateş/), yazilan);
    mockTost.mockClear(); mockPost.mockClear();
    await degerlendir(u);
    expect(mockTost.mock.calls[0][1]).toBe("error");
    expect(mockPost.mock.calls.filter((c: unknown[]) => c[0] === "/ai/disease")).toHaveLength(0);
  });
});
