// Author: mertaygn, cglrgrkn
/**
 * INC-A-60 (Y707) — tanıtım sürerken profil menüsünden profil YERİNDE değişince (Y339: sağlayıcılar sökülmez) önceki profilin bölümü yeni
 * profilde sürüyordu; bitince "görüldü" YENİ profilin kaydına yazılıyordu. KURAL: tanıtım kapanır, yeni profilin kaydına yazılmaz.
 * GERÇEK: OgreticiProvider + motor + tanıtım deposu + kayıt. Sahte: profil, canlı veri, gezinme.
 */
let mockMod = "veterinarian";
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {}, donanimBelirsiz: false }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: mockGez }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMod }) }));
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => ({ isCompact: false }) }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api" } }));
const mockGez = jest.fn();

import React from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, render } from "@testing-library/react-native";
import { OgreticiProvider, useOgretici } from "@/ogretici/OgreticiContext";
import { bolumKaydet, defteriBosalt, kaydiOku } from "@/ogretici/kayit";
import { tanitimDeposu } from "@/ogretici/tanitimKarti";

let o: ReturnType<typeof useOgretici> = null;
function Yakala() {
  o = useOgretici();
  return null;
}
const Agac = () => (
  <OgreticiProvider>
    <Yakala />
  </OgreticiProvider>
);
const ADIM = { ekran: null, hedef: null, metin: () => "x", beklenen: "ileri" as const };

/** INC-A-61 (1): depo yalnız TANITIM şeridi takılıyken açılır — bu dosya katmanı çizmez, şeridi elle bağlar. */
beforeAll(() => void tanitimDeposu.seridiBagla());
beforeEach(async () => {
  await AsyncStorage.clear();
  defteriBosalt();
  mockMod = "veterinarian";
  bolumKaydet("veterinarian", "masaustu", { id: "V1", baslik: () => "x", ekranlar: [], adimlar: [{ id: "1", ...ADIM }, { id: "2", ...ADIM }] });
});
afterEach(() => act(() => tanitimDeposu.kapat("kullanici")));

it("profil değişti → tanıtım KAPANIR, yeni profilin kaydı değişmez", async () => {
  const u = render(<Agac />);
  await act(async () => {});
  await act(async () => void o!.baslat("V1"));
  expect(tanitimDeposu.acikMi()).toBe(true);
  mockMod = "researcher";
  await act(async () => u.rerender(<Agac />));
  expect(tanitimDeposu.acikMi()).toBe(false);
  expect(o!.durum.bolum).toBeNull();
  expect(o!.kapanis).toBeNull(); // kullanıcının kendi eylemi: ACİL DURDUR / gerçek kart iletisi ÇIKMAZ
  expect((await kaydiOku("researcher")).kaldigi).toBeNull();
});

it("KARŞIT: profil aynı → tanıtım sürer, sonuç O profilin kaydına", async () => {
  const u = render(<Agac />);
  await act(async () => {});
  await act(async () => void o!.baslat("V1"));
  await act(async () => u.rerender(<Agac />));
  expect(o!.adim?.id).toBe("1");
  await act(async () => o!.ileri());
  await act(async () => o!.ileri());
  expect((await kaydiOku("veterinarian")).goruldu).toEqual(["V1"]);
});
