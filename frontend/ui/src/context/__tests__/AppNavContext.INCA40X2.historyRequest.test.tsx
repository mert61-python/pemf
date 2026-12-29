// Author: mertaygn, cglrgrkn
/**
 * INC-A-40 X-2 — AppNav'ın tek kullanımlık Geçmiş açılış sekmesi isteği GERÇEK sağlayıcıyla: Ana Ekran isteği kurar → rota Geçmiş'e geçer →
 * Geçmiş istenen sekmeyle açılır ve isteği TEMİZLER (sonraki menü ziyareti varsayılan sekmeyle). İstek çizimler arasında AYNI nesnede yaşar.
 */
let mockKip: string | null = "researcher";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockKip }) }));
jest.mock("@/lazyScreens", () => {
  const { Text } = require("react-native");
  const R = require("react");
  // Sekmeler açık ekranın araç satırındadır (`sections`).
  const ekran = (ad: string) => () => Promise.resolve({ default: (p: { sections?: unknown }) => R.createElement(R.Fragment, null, p.sections, R.createElement(Text, null, ad)) });
  return {
    tembelEkranlar: {
      TreatmentHistoryScreen: ekran("ICERIK:seanslar"),
      AiHistoryScreen: ekran("ICERIK:yapayZeka"),
    },
  };
});

import React, { useState } from "react";
import { Pressable, Text } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { AppNavProvider, useAppNav } from "@/context/AppNavContext";
import { HistoryScreen } from "@/screens/HistoryScreen";

function AnaEkranSahtesi() {
  const { gecmisSekmesiIste, navigateTo } = useAppNav();
  return (
    <Pressable testID="tumu" onPress={() => { gecmisSekmesiIste?.("yapayZeka"); navigateTo("gecmis"); }}>
      <Text>Tümü</Text>
    </Pressable>
  );
}
function Kabuk() {
  const [rota, setRota] = useState<string>("dashboard");
  return (
    <AppNavProvider navigateTo={(r) => setRota(r)}>
      {rota === "gecmis" ? <HistoryScreen /> : <AnaEkranSahtesi />}
      <Pressable testID="ana" onPress={() => setRota("dashboard")}><Text>Ana</Text></Pressable>
      <Pressable testID="menu-gecmis" onPress={() => setRota("gecmis")}><Text>Geçmiş</Text></Pressable>
    </AppNavProvider>
  );
}
const secili = (u: ReturnType<typeof render>, s: string) => u.getByTestId(`gecmis-sekme-${s}`).props.accessibilityState?.selected;

it("KRİTİK SIRA: Ana Ekran 'Tümü' → Geçmiş Analizler sekmesinde; menüden yeniden açılış → varsayılan (Seanslar)", async () => {
  mockKip = "researcher";
  const u = render(<Kabuk />);
  await act(async () => {});
  fireEvent.press(u.getByTestId("tumu"));
  await act(async () => {});
  expect(secili(u, "yapayZeka")).toBe(true);
  fireEvent.press(u.getByTestId("ana"));
  await act(async () => {});
  fireEvent.press(u.getByTestId("menu-gecmis"));
  await act(async () => {});
  expect(secili(u, "seanslar")).toBe(true);
});
