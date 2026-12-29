// Author: mertaygn, cglrgrkn
/**
 * YENİ-C13 — girişteki "Oturumunuz sona erdi" uyarısı üstündeki Türkçe / English düğmesine boşluksuz yapışıyordu (1366 × 768).
 * SÖZLEŞME: bant varsa dil düğmesiyle arası bantların kendi aralığı kadardır (kilit bandı dahil); bant yoksa hiç yer ayrılmaz.
 */
jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null) }));
jest.mock("@/services/supabaseAuth", () => ({ signInUser: jest.fn(), signUpUser: jest.fn(), sendPasswordReset: jest.fn() }));
let mockLatch = false;
jest.mock("@/components/ui/EstopLatchBand", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require("react-native");
  return { EstopLatchBand: () => (mockLatch ? <View testID="kilit" style={{ height: 40 }} /> : null) };
});
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, donanimBelirsiz: false }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: null, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: null, logout: jest.fn() }) }));

import React from "react";
import { StyleSheet, type ViewStyle } from "react-native";
import { render } from "@testing-library/react-native";
import { AuthScreen } from "@/screens/AuthScreen";

type Node = { props: { testID?: string; style?: unknown }; children: (Node | string)[] | null };
const find = (n: Node | string | null, id: string): Node | null => {
  if (!n || typeof n === "string") return null;
  if (n.props.testID === id) return n;
  for (const c of n.children ?? []) { const x = find(c, id); if (x) return x; }
  return null;
};
/** Bant kabının ÇİZİLEN çocukları: her biri boş mu, uyarı mı; ve kabın aralığı. */
const bands = (u: ReturnType<typeof render>) => {
  const kap = find(u.toJSON() as unknown as Node, "giris-bantlar")!;
  return {
    items: (kap.children ?? []).map((c) => (typeof c !== "string" && c.children === null && !c.props.testID && !c.props.style ? "boş" : "bant")),
    gap: Number((StyleSheet.flatten(kap.props.style as ViewStyle) as ViewStyle).gap),
  };
};

afterEach(() => { mockLatch = false; });

it("KRİTİK: oturum bitti uyarısı dil düğmesinden bantların aralığı kadar aşağıda başlar", () => {
  const u = render(<AuthScreen sessionEnded />);
  expect(u.getByTestId("giris-oturum-bitti")).toBeTruthy();
  expect(bands(u).items).toEqual(["boş", "bant"]);
  expect(bands(u).gap).toBeGreaterThanOrEqual(8);
});

it("KRİTİK GEÇ GELEN VERİ: kilit bandı sonradan belirince de önünde aralık açılır, kalkınca yer kalmaz", () => {
  const u = render(<AuthScreen />);
  expect(bands(u).items).toEqual(["boş"]);
  mockLatch = true;
  u.rerender(<AuthScreen />);
  expect(bands(u).items).toEqual(["boş", "bant"]);
  mockLatch = false;
  u.rerender(<AuthScreen />);
  expect(bands(u).items).toEqual(["boş"]);
});
