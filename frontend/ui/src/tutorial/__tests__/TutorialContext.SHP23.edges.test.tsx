// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) — öğretici bağlamının kenar kolları: telefon (dar) bölüm defteri · profilsiz (profil seçilmeden) kayıt yok · canlı veri
 * sağlayıcısı gerçek görüntüyü ayrıca vermezse (`gercekSnapshot` yok) görünen görüntü · kayıt okunmadan söküm · boş bölüm.
 */
let mockMod: string | null = "veterinarian";
let mockDar = true;
let mockSnap: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnap, donanimBelirsiz: false }),
}));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMod }) }));
jest.mock("@/components/domain/LangCard", () => ({ useDilSecimi: () => ({ etkin: "tr", sec: jest.fn(async () => undefined) }) }));
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => ({ isCompact: mockDar }) }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api" } }));

import React from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, render } from "@testing-library/react-native";
import { OgreticiProvider, useOgretici } from "@/tutorial/TutorialContext";
import { TutorialLayer } from "@/tutorial/TutorialLayer";
import { olcucusuz } from "@/tutorial/gauge";
import { bolumKaydet, defteriBosalt } from "@/tutorial/registry";
import { tanitimDeposu } from "@/tutorial/tourCard";

let o: ReturnType<typeof useOgretici> = null;
function Yakala() {
  o = useOgretici();
  return null;
}
const ciz = () =>
  render(
    <OgreticiProvider>
      <Yakala />
      <TutorialLayer olcucu={olcucusuz} />
    </OgreticiProvider>,
  );

beforeEach(async () => {
  await AsyncStorage.clear();
  defteriBosalt();
  tanitimDeposu.kapat("kullanici");
  mockMod = "veterinarian";
  mockDar = true;
  mockSnap = { coils: [{ id: 1, running: true }] };
  o = null;
});

describe("SHP-23 (1) öğretici bağlamı — kenar kolları", () => {
  it("telefonda (dar) TELEFON bölümleri; gerçekSnapshot yoksa görünen görüntü (çalışan bobin) engel sayılır", async () => {
    bolumKaydet("veterinarian", "telefon", { id: "VT", baslik: () => "x", ekranlar: [], adimlar: [] });
    bolumKaydet("veterinarian", "masaustu", { id: "V", baslik: () => "x", ekranlar: [], adimlar: [] });
    ciz();
    await act(async () => {});
    expect(o!.cihaz).toBe("telefon");
    expect(o!.bolumler.map((b) => b.id)).toEqual(["VT"]);
    expect(o!.engel).toBe("gercekSuruyor");
  });

  it("profil seçilmeden: kayıt okunmaz, öneri yok; [Sonra] etkisiz (yazılacak profil yok)", async () => {
    mockMod = null;
    bolumKaydet("veterinarian", "telefon", { id: "VT", baslik: () => "x", ekranlar: [], adimlar: [] });
    ciz();
    await act(async () => {});
    expect(o!.oneriGoster).toBe(false);
    await act(async () => o!.oneriyiKapat());
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
  });

  it("kayıt okunmadan söküm → yanıt yazılmaz (sızıntı / uyarı yok)", async () => {
    let coz!: (v: string | null) => void;
    const oku = jest.spyOn(AsyncStorage, "getItem").mockImplementationOnce(() => new Promise((r) => (coz = r)));
    const uyari = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const u = ciz();
    const sonGorunen = o;
    u.unmount();
    await act(async () => coz(null));
    expect([o === sonGorunen, uyari.mock.calls]).toEqual([true, []]);
    uyari.mockRestore();
    oku.mockRestore();
  });

  it("adımsız bölüm: şerit çizilir, balon yok (motor boş bölümde durur)", async () => {
    mockDar = false;
    bolumKaydet("veterinarian", "masaustu", { id: "bos", baslik: () => "x", ekranlar: [], adimlar: [] });
    const u = ciz();
    await act(async () => {});
    expect(o!.baslat("bos")).toBe("gercekSuruyor"); // gerçek bobin çalışıyor → açılmaz
    expect(u.queryByTestId("ogretici-katmani")).toBeNull();
    mockSnap = {};
    u.rerender(
      <OgreticiProvider>
        <Yakala />
        <TutorialLayer olcucu={olcucusuz} />
      </OgreticiProvider>,
    );
    await act(async () => {
      o!.baslat("bos");
    });
    expect(u.queryByTestId("ogretici-tanitim-seridi")).not.toBeNull();
    expect(u.queryByTestId("ogretici-balon")).toBeNull();
    await act(async () => o!.cik());
  });
});
