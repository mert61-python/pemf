// Author: mertaygn, cglrgrkn
/**
 * BG27 — telefonda Geçmiş'teyken "?" ile açılan tanıtımın ilk adımı Ana Ekran'da ("alt menüdeki Geçmiş'e dokunun"). [Atla] ya da
 * [Tanıtımdan çık] kullanıcıyı Ana Ekran'da bırakıyordu → yarıda bırakılınca BAŞLATTIĞI ekrana dönülür. Bitirilen bölüm son adımının
 * ekranında kalır; dışarıdan kapanış (ACİL DURDUR / gerçek kart) kullanıcının ekranını DEĞİŞTİRMEZ.
 */
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {}, donanimBelirsiz: false }) }));
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => ({ isCompact: true }) }));
jest.mock("@/services/installedProfiles", () => ({ ...jest.requireActual("@/services/installedProfiles"), installedModes: () => null }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api" } }));

import React, { useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, render } from "@testing-library/react-native";
import { AppNavProvider } from "@/context/AppNavContext";
import { UserModeProvider, useUserMode, type UserMode } from "@/context/UserModeContext";
import { bolumKaydet, defteriBosalt } from "@/tutorial/registry";
import type { Bolum } from "@/tutorial/engine";
import { OgreticiProvider, useOgretici } from "@/tutorial/TutorialContext";
import { tanitimDeposu } from "@/tutorial/tourCard";
import type { RouteKey } from "@/types/domain";

let o: ReturnType<typeof useOgretici> = null;
let sec: (m: UserMode) => void;
let git: (r: RouteKey) => void;
let rota: RouteKey = "gecmis";
function Yakala() {
  o = useOgretici();
  return null;
}
/** PemfApp'in iskeleti: gezinme rotayı değiştirir, rota sağlayıcıya verilir. */
function Ekran() {
  const { userMode, setUserMode } = useUserMode();
  const [r, setR] = useState<RouteKey>("gecmis");
  [sec, git, rota] = [setUserMode, setR, r];
  return userMode ? (
    <AppNavProvider navigateTo={setR} profil={userMode}>
      <OgreticiProvider route={r}><Yakala /></OgreticiProvider>
    </AppNavProvider>
  ) : null;
}
const ORTAK = { hedef: null, metin: () => "x", beklenen: "ileri" as const };
const BOLUM: Bolum = {
  id: "vt4", baslik: () => "b", ekranlar: ["gecmis"],
  adimlar: [{ id: "vt4.a1", ekran: "dashboard", ...ORTAK }, { id: "vt4.a2", ekran: "settings", ...ORTAK }],
};

let birak: () => void = () => {};
beforeEach(async () => {
  await AsyncStorage.clear();
  birak = tanitimDeposu.seridiBagla();
  defteriBosalt();
  bolumKaydet("veterinarian", "telefon", BOLUM);
  bolumKaydet("researcher", "telefon", { ...BOLUM, id: "r" });
  render(<UserModeProvider><Ekran /></UserModeProvider>);
  await act(async () => {});
  await act(async () => sec("veterinarian"));
  await act(async () => git("gecmis"));
  await act(async () => void o!.baslat("vt4"));
  expect(rota).toBe("dashboard"); // motor ilk adımın ekranına gezdi
});
afterEach(() => act(() => birak()));

it.each([["[Atla]", () => o!.atla()], ["[Tanıtımdan çık]", () => o!.cik()]] as const)("KRİTİK: %s → başlattığı ekran (Geçmiş); ikinci adımdan da", async (_ad, bas) => {
  await act(async () => bas());
  expect([tanitimDeposu.acikMi(), rota]).toEqual([false, "gecmis"]);
  await act(async () => git("patients"));
  await act(async () => void o!.baslat("vt4"));
  if (o!.adim?.id === "vt4.a1") await act(async () => o!.ileri());
  expect(rota).toBe("settings");
  await act(async () => bas());
  expect(rota).toBe("patients"); // her başlatışta o anki ekran
});

it("bölüm BİTİNCE son adımın ekranında kalınır", async () => {
  await act(async () => o!.ileri());
  await act(async () => o!.ileri());
  expect([tanitimDeposu.acikMi(), rota]).toEqual([false, "settings"]);
});

it.each(["acilDurdur", "gercekKart"] as const)("KRİTİK (KARŞIT): dışarıdan kapanışta (%s) ekran değişmez", async (neden) => {
  await act(async () => tanitimDeposu.kapat(neden));
  expect([o!.durum.bolum, rota]).toEqual([null, "dashboard"]);
});

it("KARŞIT: kullanıcı profil değiştirdiği için kapandıysa eski profilin ekranına gidilmez", async () => {
  await act(async () => sec("researcher"));
  expect([o!.durum.bolum, tanitimDeposu.acikMi(), rota]).toEqual([null, false, "dashboard"]);
});
