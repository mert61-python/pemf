// Author: mertaygn, cglrgrkn
/**
 * DA-43 (INC-E-40 (1)) — tanıtımın örnek kaydı PROFİLE göre: araştırmada fantom, öteki profillerde "Pamuk" (kedi). Üç açılış yolu da aynı:
 * doğrudan başlatma, ilk açılıştaki dil sorusu, Gösterim kipi. Ad, tanıtımın açıldığı andaki dilde.
 */
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {}, donanimBelirsiz: false }) }));
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => ({ isCompact: false }) }));
jest.mock("@/services/installedProfiles", () => ({ ...jest.requireActual("@/services/installedProfiles"), installedModes: () => new Set(["researcher"]) }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api" } }));

import React from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, render } from "@testing-library/react-native";
import { AppNavProvider } from "@/context/AppNavContext";
import { UserModeProvider, useUserMode, type UserMode } from "@/context/UserModeContext";
import i18n from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { gosterimIste, gosterimiBosalt, gosterimKaydet } from "@/tutorial/demo";
import { bolumKaydet, defteriBosalt } from "@/tutorial/registry";
import type { Bolum } from "@/tutorial/engine";
import { OgreticiProvider, useOgretici } from "@/tutorial/TutorialContext";
import { tanitimDeposu } from "@/tutorial/tourCard";

let o: ReturnType<typeof useOgretici> = null;
let sec: (m: UserMode) => void;
function Yakala() {
  o = useOgretici();
  return null;
}
function Ekran() {
  const { userMode, setUserMode } = useUserMode();
  sec = setUserMode;
  return userMode ? (
    <AppNavProvider navigateTo={jest.fn()} profil={userMode}>
      <OgreticiProvider><Yakala /></OgreticiProvider>
    </AppNavProvider>
  ) : null;
}
const BOLUM: Bolum = { id: "b", baslik: () => "b", ekranlar: ["dashboard"], adimlar: [{ id: "b.a1", ekran: null, hedef: null, metin: () => "x", beklenen: "ileri" }] };
const ornek = () => tanitimDeposu.durum().hastalar.map((h) => [h.name, h.species]);
const profille = async (p: UserMode) => {
  render(<UserModeProvider><Ekran /></UserModeProvider>);
  await act(async () => {});
  await act(async () => sec(p));
};

let birak: () => void = () => {};
beforeEach(async () => {
  await AsyncStorage.clear();
  __bayrakTestiAyarla(true);
  birak = tanitimDeposu.seridiBagla();
  defteriBosalt();
  gosterimiBosalt();
  for (const p of ["researcher", "veterinarian", "pet_owner"] as const) bolumKaydet(p, "masaustu", BOLUM);
});
afterEach(async () => {
  act(() => birak());
  await i18n.changeLanguage("tr");
  __bayrakTestiAyarla(null);
});

it.each([
  ["researcher", "tr", "Fantom (örnek)", "Fantom"], ["researcher", "en", "Phantom (sample)", "Phantom"],
  ["veterinarian", "tr", "Pamuk (örnek)", "Kedi"], ["pet_owner", "en", "Pamuk (sample)", "Cat"],
] as const)("KRİTİK: %s (%s) → %s / %s", async (profil, dil, ad, tur) => {
  await i18n.changeLanguage(dil);
  await profille(profil);
  await act(async () => void o!.baslat("b"));
  expect(ornek()).toEqual([[ad, tur]]);
});

it("KRİTİK SIRA: ilk açılışta örnek kayıt DİL SEÇİLİNCE kurulur — seçilen dilde ve profile göre", async () => {
  await profille("researcher");
  await act(async () => void o!.baslat("b", { ilkAcilis: true }));
  expect(tanitimDeposu.acikMi()).toBe(false);
  await i18n.changeLanguage("en");
  await act(async () => o!.dilSecildi());
  expect(ornek()).toEqual([["Phantom (sample)", "Phantom"]]);
});

it("Gösterim kipi yalnız araştırma kuruluyken araştırma profiliyle açılır → örnek yine fantom", async () => {
  gosterimKaydet("masaustu", { ...BOLUM, id: "gosterim", ekranlar: [], adimlar: [{ ...BOLUM.adimlar[0], profil: "researcher" }] });
  gosterimIste();
  await profille("researcher");
  expect([o!.durum.bolum?.id, ornek()]).toEqual(["gosterim", [["Fantom (örnek)", "Fantom"]]]);
});
