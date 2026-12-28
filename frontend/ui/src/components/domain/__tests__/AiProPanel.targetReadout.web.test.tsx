// Author: mertaygn, cglrgrkn
/** Süren seansta hedefin konum kutuları ve kamera durumu: milimetre dilin ondalık işaretiyle en çok bir basamak; hedef görünürken durum yeşil, görünmezken değil. */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockDurum: Record<string, unknown> = { active: false, localized: false };
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) =>
    yol === "/ai/hazirlik"
      ? { moduller: [{ modul: "em_fantom", hazir: true }, { modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] }
      : mockDurum,
  ),
  apiPost: jest.fn(async () => ({ status: "success" })),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
  getClientInstanceId: jest.fn(async () => "web-id"),
}));
let mockVision: Record<string, unknown> | undefined;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: mockVision, aiVisionFresh: !!mockVision }),
}));
jest.mock("@/components/domain/KabinKalibrasyonuKarti", () => ({ KabinKalibrasyonuKarti: () => null }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, render, within } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";

import { textOf } from "@/components/ui/__tests__/textOf";
import { colors } from "@/theme/tokens";

import { AiProPanel } from "../AiProPanel";

beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { active: false, localized: false };
  mockVision = undefined;
});
afterEach(() => jest.useRealTimers());

const poll = () => act(async () => { jest.advanceTimersByTime(3000); await Promise.resolve(); });
const running = async (vision: Record<string, unknown>, status: Record<string, unknown> = {}) => {
  mockDurum = { active: true, localized: true, model: "petri", ...status };
  mockVision = { imageBase64: "QUJD", reliability: 0.9, ...vision };
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["petri"]} kullaniciKipi="researcher" />);
  await poll();
  return u;
};
const values = (u: Awaited<ReturnType<typeof running>>) => {
  const box = textOf(u.getByTestId("ai-pro-olcum"));
  return /X \(mm\)\s*(\S+)\s*Y \(mm\)\s*(\S+)\s*Z \(mm\)\s*(\S+)/.exec(box)?.slice(1);
};
const statusColor = (u: Awaited<ReturnType<typeof running>>) => StyleSheet.flatten(u.getByTestId("aipro-goruntu-durumu").props.style).color;

it("hedef görünüyor: konum en çok bir basamakla, dilin ondalık işaretiyle; durum yeşil", async () => {
  const u = await running({ detected: true, target: { x: -10.44, y: 42, z: 108.06 } });
  expect(values(u)).toEqual(["-10,4", "42", "108,1"]);
  expect(statusColor(u)).toBe(colors.good);
});

it("durum satırında hedefin ekrandaki dilde adı yazar; gösterim adı gelmediyse verideki adı", async () => {
  const targets = [{ id: 1, label: "Kuyu B4", etiketGosterim: "Well B4", reliability: 0.9 }, { id: 2, label: "Kuyu B5", etiketGosterim: "Well B5", reliability: 0.9 }];
  const u = await running({ detected: true, target: { x: 1, y: 2, z: 3 }, targets }, { targetLabel: "Kuyu B5" });
  expect(textOf(u.getByTestId("aipro-goruntu-durumu"))).toBe("Well B5 görünüyor · güven %90");
  u.unmount();
  const eski = await running({ detected: true, target: { x: 1, y: 2, z: 3 }, targets: [{ id: 2, label: "Kuyu B5", reliability: 0.9 }] }, { targetLabel: "Kuyu B5" });
  expect(textOf(eski.getByTestId("aipro-goruntu-durumu"))).toBe("Kuyu B5 görünüyor · güven %90");
});

it("hedef görünmüyor: konum kutuları '—', durum yeşil DEĞİL", async () => {
  const u = await running({ detected: false });
  expect(values(u)).toEqual(["—", "—", "—"]);
  expect(statusColor(u)).not.toBe(colors.good);
});

it.each([["telefon", 390, "left"], ["geniş ekran", 1440, "right"]] as const)("%s: görüntünün durumu bir kez yazar; telefonda başlığın altında tam satır, genişte başlığın sağında", async (_ad, width, align) => {
  const pencere = jest.spyOn(require("react-native"), "useWindowDimensions").mockReturnValue({ width, height: 900, scale: 1, fontScale: 1 });
  try {
    const u = await running({ detected: true, target: { x: 1, y: 2, z: 3 } });
    expect(u.getAllByTestId("aipro-goruntu-durumu")).toHaveLength(1);
    expect(StyleSheet.flatten(u.getByTestId("aipro-goruntu-durumu").props.style).textAlign).toBe(align);
    // Başlık şeridi: başlık yazısının kabı. Telefonda durum onun DIŞINDADIR (yanında sıkışınca dört satıra iniyordu).
    const header = u.getByRole("header", { name: "Kabin görüntüsü" }).parent!.parent!;
    expect(within(header).queryAllByTestId("aipro-goruntu-durumu")).toHaveLength(align === "right" ? 1 : 0);
  } finally {
    pencere.mockRestore();
  }
});
