// Author: mertaygn, cglrgrkn
/**
 * INC-A-63 (Y708 · erken inceleme A:G8.1):
 *  TD-13: engel kararı GERÇEK karttan (`gercekSnapshot`) verilir — tanıtım seansı sürerken görünen ÖRNEK kart engel SAYILMAZ (yoksa tanıtım
 *         içinden başka bölüm başlatılamaz), gerçek kart sürerken örnek kart boşta görünse de engel VAR.
 *  PLT-13: yan çevrilmiş telefon (kısa ve yatay) TELEFON bölümlerini alır; masaüstü penceresi alçak olsa da masaüstü bölümlerini.
 */
let mockGorunen: Record<string, unknown> = {};
let mockGercek: Record<string, unknown> = {};
let mockYerlesim: Record<string, boolean> = {};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockGorunen, gercekSnapshot: mockGercek, donanimBelirsiz: false }),
}));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: jest.fn(), setSelectedPatient: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockYerlesim }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api" } }));

import React from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, render } from "@testing-library/react-native";
import { OgreticiProvider, useOgretici } from "@/tutorial/TutorialContext";
import { bolumKaydet, defteriBosalt } from "@/tutorial/registry";

let o: ReturnType<typeof useOgretici> = null;
function Yakala() {
  o = useOgretici();
  return null;
}
const ciz = async () => {
  render(<OgreticiProvider><Yakala /></OgreticiProvider>);
  await act(async () => {});
};
const BOSTA = { coils: [], activeTreatment: { isActive: false } };
const SURUYOR = { coils: [], activeTreatment: { isActive: true } };

beforeEach(async () => {
  await AsyncStorage.clear();
  defteriBosalt();
  bolumKaydet("veterinarian", "telefon", { id: "VT", baslik: () => "x", ekranlar: [], adimlar: [] });
  bolumKaydet("veterinarian", "masaustu", { id: "V", baslik: () => "x", ekranlar: [], adimlar: [] });
  mockGorunen = BOSTA;
  mockGercek = BOSTA;
  mockYerlesim = { isCompact: false, isNative: false, isLandscapePhone: false };
});

describe("TD-13 — engel GERÇEK karttan", () => {
  it("KRİTİK: görünen örnek kart seans sürdürürken gerçek kart boştaysa engel YOK", async () => {
    mockGorunen = SURUYOR;
    await ciz();
    expect(o!.engel).toBeNull();
  });

  it("KRİTİK KARŞIT: görünen kart boşta ama GERÇEK kart sürüyorsa engel VAR", async () => {
    mockGercek = SURUYOR;
    await ciz();
    expect(o!.engel).toBe("gercekSuruyor");
  });
});

describe("PLT-13 — cihaz ayrımı", () => {
  it.each([
    ["yan çevrilmiş telefon", { isCompact: false, isNative: true, isLandscapePhone: true }, "telefon"],
    ["dik telefon", { isCompact: true, isNative: true, isLandscapePhone: false }, "telefon"],
    ["alçak masaüstü penceresi", { isCompact: false, isNative: false, isLandscapePhone: true }, "masaustu"],
    ["büyük tablet uygulaması", { isCompact: false, isNative: true, isLandscapePhone: false }, "masaustu"],
  ])("%s", async (_ad, yerlesim, beklenen) => {
    mockYerlesim = yerlesim;
    await ciz();
    expect(o!.cihaz).toBe(beklenen);
    expect(o!.bolumler.map((b) => b.id)).toEqual([beklenen === "telefon" ? "VT" : "V"]);
  });
});
