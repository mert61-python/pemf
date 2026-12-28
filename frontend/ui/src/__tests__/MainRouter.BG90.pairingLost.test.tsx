// Author: mertaygn, cglrgrkn
/**
 * BG90 — eşleşmesi kaldırılan telefonda O AN açık ekran (hasta adları) yerinde kalmaz: ekran yeniden kurulur, seçili hasta düşer.
 * GEÇ GELEN VERİ: "eşleştirilmemiş" sinyali ile soketin kapanması iki sırada da gelir. Soket 30 sn'de bir açılıp yeniden reddedilir → ekran BİR
 * KEZ kurulur (Ayarlar'da kod yazan kullanıcının kutusu silinmesin). Başka cihazın 401'i canlı bağlantıyla açık ekranı bozmaz.
 * GERÇEK: `MainRouter` (AuthGate), `AppNavProvider`, `eslesmeDurumu`; SAHTE: kabuk, canlı veri, ekranlar.
 */
let mockConnected = true;
const mockListeners = new Set<() => void>();
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "dr@klinik.com" }, loading: false }) }));
jest.mock("@/context/UserModeContext", () => ({ UserModeProvider: ({ children }: { children: unknown }) => children, useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/OperatorContext", () => ({ OperatorProvider: ({ children }: { children: unknown }) => children, useOperatorOptional: () => null }));
jest.mock("@/context/EntitlementContext", () => ({ EntitlementProvider: ({ children }: { children: unknown }) => children }));
jest.mock("@/context/LiveDataContext", () => {
  const R = require("react");
  return {
    useLiveData: () => {
      const [, redraw] = R.useReducer((n: number) => n + 1, 0);
      R.useEffect(() => { mockListeners.add(redraw); return () => { mockListeners.delete(redraw); }; }, []);
      return { snapshot: { activeTreatment: { isActive: false }, coils: [] }, wsConnected: mockConnected };
    },
  };
});
jest.mock("@/components/ui/AppShell", () => ({ AppShell: ({ children }: { children: unknown }) => children }));
let mockMounts = 0;
jest.mock("@/screens/DashboardScreen", () => {
  const R = require("react");
  const { Text } = require("react-native");
  const { useAppNav } = require("@/context/AppNavContext");
  return {
    DashboardScreen: () => {
      const { selectedPatient, setSelectedPatient } = useAppNav();
      const [names, setNames] = R.useState("");
      R.useEffect(() => { mockMounts += 1; }, []);
      return R.createElement(R.Fragment, null,
        R.createElement(Text, { onPress: () => { setNames("Pamuk, Karabaş"); setSelectedPatient({ id: "7", name: "Pamuk" }); } }, "yükle"),
        R.createElement(Text, { testID: "names" }, names), R.createElement(Text, { testID: "selected" }, selectedPatient?.name ?? "-"));
    },
  };
});

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { AuthGate } from "@/PemfApp";
import { deviceConnected } from "@/services/deviceData";
import { eslesmeGerekli, eslesmeTamam } from "@/services/eslesmeDurumu";
import { ToastProvider } from "@/components/ui/ToastProvider";

const connection = (on: boolean) => act(async () => { mockConnected = on; mockListeners.forEach((redraw) => redraw()); });
const open = async () => {
  mockConnected = true;
  const u = render(<ToastProvider><AuthGate /></ToastProvider>);
  await act(async () => void fireEvent.press(u.getByText("yükle")));
  mockMounts = 0;
  const shown = () => [u.getByTestId("names").props.children, u.getByTestId("selected").props.children, mockMounts];
  expect(shown()).toEqual(["Pamuk, Karabaş", "Pamuk", 0]);
  return shown;
};
afterEach(() => act(() => eslesmeTamam()));

it.each([["önce sinyal, sonra soket kapanır", true], ["önce soket kapanır, sonra sinyal", false]])("KRİTİK: %s → adlar ve seçili hasta hemen silinir", async (_ad, signalFirst) => {
  const shown = await open();
  if (signalFirst) await act(async () => eslesmeGerekli());
  else await connection(false);
  expect(shown()).toEqual(["Pamuk, Karabaş", "Pamuk", 0]); // tek başına ikisi de yetmez (öteki cihazın 401'i · Wi-Fi kesintisi)
  if (signalFirst) await connection(false);
  else await act(async () => eslesmeGerekli());
  expect(shown()).toEqual(["", "-", 1]);
});

it("KRİTİK (DA-57): bağlantı başka cihaza geçince önceki cihazın hastası seçili kalmaz, ekran yeni cihazdan yeniden kurulur", async () => {
  deviceConnected("PEMF-A");
  const shown = await open();
  await act(async () => void deviceConnected("PEMF-A")); // aynı cihaz, yeni adres
  expect(shown()).toEqual(["Pamuk, Karabaş", "Pamuk", 0]);
  await act(async () => void deviceConnected("PEMF-B"));
  expect(shown()).toEqual(["", "-", 1]);
});

it("KRİTİK: soket yeniden denenip yine reddedilince ekran bir daha kurulmaz; yeniden eşleşip tekrar kaldırılınca kurulur", async () => {
  const shown = await open();
  await connection(false);
  await act(async () => eslesmeGerekli());
  for (const on of [true, false, true, false]) await connection(on);
  expect(shown()[2]).toBe(1);
  await act(async () => eslesmeTamam());
  expect(shown()[2]).toBe(1); // eşleşince ekranlar kendileri yükler; yazılan form silinmez
  await act(async () => eslesmeGerekli());
  expect(shown()[2]).toBe(2);
});
