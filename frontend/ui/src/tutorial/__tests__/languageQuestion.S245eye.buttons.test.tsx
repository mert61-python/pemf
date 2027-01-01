// Author: mertaygn, cglrgrkn
/** Göz R2-25: dik telefonda «Tanıtımdan çık» English ile aynı satırda, Türkçe ayrı satırdaydı; iki dil eşit seçenek gibi durmuyordu. */
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {}, gercekSnapshot: {}, donanimBelirsiz: false }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
let mockLang = "tr";
jest.mock("@/components/domain/LangCard", () => ({ useDilSecimi: () => ({ etkin: mockLang, sec: jest.fn(async () => undefined) }) }));
const mockWindow = { shellKind: "bottom", isCompact: true };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api" } }));

import React from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { StyleSheet, Text } from "react-native";
import { act, render, within } from "@testing-library/react-native";
import { OgreticiProvider, useOgretici } from "@/tutorial/TutorialContext";
import { TutorialLayer } from "@/tutorial/TutorialLayer";
import { olcucusuz } from "@/tutorial/gauge";
import { bolumKaydet, defteriBosalt } from "@/tutorial/registry";
import { tanitimDeposu } from "@/tutorial/tourCard";

let o: ReturnType<typeof useOgretici> = null;
const App = () => { o = useOgretici(); return <Text>uygulama</Text>; };
const ask = async () => {
  const u = render(<OgreticiProvider><TutorialLayer olcucu={olcucusuz}><App /></TutorialLayer></OgreticiProvider>);
  await act(async () => {});
  await act(async () => void o!.baslat("b", { ilkAcilis: true }));
  const box = u.getByTestId("ogretici-dil-dugmeleri");
  return { ids: within(box).getAllByRole("button").map((b) => b.props.testID), style: StyleSheet.flatten(box.props.style) as { flexDirection: string; alignItems?: string } };
};
beforeEach(async () => {
  await AsyncStorage.clear();
  defteriBosalt();
  tanitimDeposu.kapat("kullanici");
  tanitimDeposu.kapanisiOkundu();
  for (const device of ["masaustu", "telefon"] as const) {
    bolumKaydet("veterinarian", device, { id: "b", baslik: () => "x", ekranlar: [], adimlar: [{ id: "1", ekran: null, hedef: null, metin: () => "m", beklenen: "ileri" }] });
  }
  mockLang = "tr";
  mockWindow.shellKind = "bottom";
});

it.each([["tr", ["ogretici-dil-tr", "ogretici-dil-en", "ogretici-dil-cik"]], ["en", ["ogretici-dil-en", "ogretici-dil-tr", "ogretici-dil-cik"]]])(
  "KRİTİK (%s): dik telefonda iki dil alt alta, tam genişlikte; çıkış onlardan sonra", async (lang, ids) => {
    mockLang = lang as string;
    const got = await ask();
    expect(got.ids).toEqual(ids);
    expect(got.style).toMatchObject({ flexDirection: "column", alignItems: "stretch" });
  });

it("geniş pencerede yan yana kalır, kullanılan dil sonda", async () => {
  mockWindow.shellKind = "sidebar";
  const got = await ask();
  expect([got.ids, got.style.flexDirection]).toEqual([["ogretici-dil-cik", "ogretici-dil-en", "ogretici-dil-tr"], "row"]);
});
