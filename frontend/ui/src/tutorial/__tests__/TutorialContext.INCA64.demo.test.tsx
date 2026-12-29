// Author: mertaygn, cglrgrkn
/**
 * INC-A-64 (2)(3) — GÖSTERİM KİPİ: profil seçim ekranındaki düğme üç profili örnek verilerle sırayla gezer, bitince o ekrana döner.
 * GERÇEK: düğme + defter + OgreticiProvider + motor + tanıtım deposu + UserModeProvider + AppNavProvider. Sahte: canlı veri, kurulu profiller.
 * + `Bolum.hazirla` / `Adim.yap`: kaldığı yerden sürdürmede sahne ve önceki adımların örnek karta etkisi yeniden kurulur.
 */
let mockGercek: { snapshot: Record<string, unknown>; donanimBelirsiz: boolean } = { snapshot: {}, donanimBelirsiz: false };
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockGercek }));
let mockDar = false;
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => ({ isCompact: mockDar }) }));
let mockKurulu: Set<string> | null = null;
jest.mock("@/services/installedProfiles", () => ({ ...jest.requireActual("@/services/installedProfiles"), installedModes: () => mockKurulu }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api" } }));
const mockTost = jest.fn();
const mockConfirm = jest.fn();
jest.mock("@/services/apiClient", () => ({ ...jest.requireActual("@/services/apiClient"), platformConfirm: (...a: unknown[]) => mockConfirm(...a) }));
jest.mock("@/services/toastBridge", () => ({ emitToast: (...a: unknown[]) => mockTost(...a) }));

import React from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, render } from "@testing-library/react-native";
import { AppNavProvider, useAppNav } from "@/context/AppNavContext";
import { UserModeProvider, useUserMode } from "@/context/UserModeContext";
import { DemoButton } from "@/tutorial/DemoButton";
import { gosterimIste, gosterimIsteginiAl, gosterimiBosalt, gosterimKaydet, type Gosterim } from "@/tutorial/demo";
import { bolumKaydet, defteriBosalt, kaydiOku, kaydiYaz, BOS_KAYIT } from "@/tutorial/registry";
import { OgreticiProvider, useOgretici } from "@/tutorial/TutorialContext";
import { useAcikForm } from "@/tutorial/openForm";
import { ORNEK_HASTA_KIMLIGI, tanitimDeposu } from "@/tutorial/tourCard";

let o: ReturnType<typeof useOgretici> = null;
let nav: ReturnType<typeof useAppNav>;
let kip: ReturnType<typeof useUserMode>;
const gezilen: string[] = [];
function Yakala() {
  o = useOgretici();
  nav = useAppNav();
  return null;
}
/** PemfApp.MainRouter'ın iskeleti: profil yoksa profil ekranı, varsa sağlayıcılar. */
function Yonlendirici() {
  kip = useUserMode();
  if (!kip.userMode) return <DemoButton />;
  return (
    <AppNavProvider navigateTo={(r) => void gezilen.push(r)} profil={kip.userMode}>
      <OgreticiProvider>
        <Yakala />
      </OgreticiProvider>
    </AppNavProvider>
  );
}
const ciz = async () => {
  const u = render(<UserModeProvider><Yonlendirici /></UserModeProvider>);
  await act(async () => {});
  return u;
};
const ORTAK = { hedef: null, metin: () => "x", beklenen: "ileri" as const };
const GOSTERIM: Gosterim = {
  id: "gosterim", baslik: () => "Gösterim", ekranlar: [],
  adimlar: [
    { id: "g1", ekran: "control", profil: "veterinarian", ...ORTAK, yap: (a) => a.hastaSec() },
    { id: "g2", ekran: "simulator", profil: "researcher", ...ORTAK },
    { id: "g3", ekran: "dashboard", profil: "pet_owner", ...ORTAK },
  ],
};
const bas = async (u: ReturnType<typeof render>) => {
  await act(async () => void fireEvent.press(u.getByTestId("gosterim-kipi")));
};
const ileri = () => act(async () => o!.ileri());

let birak: () => void = () => {};
beforeEach(async () => {
  await AsyncStorage.clear();
  birak = tanitimDeposu.seridiBagla();
  defteriBosalt();
  gosterimiBosalt();
  mockGercek = { snapshot: {}, donanimBelirsiz: false };
  mockDar = false;
  mockKurulu = null;
  mockTost.mockClear();
  mockConfirm.mockReset();
  gezilen.length = 0;
  o = null;
});
afterEach(() => act(() => birak()));

describe("düğme", () => {
  it("gösterim kayıtlı değilse ya da kurulu profile düşen adım yoksa ÇİZİLMEZ; cihaz türü ayrı", async () => {
    expect((await ciz()).queryAllByTestId("gosterim-kipi")).toHaveLength(0);
    gosterimKaydet("telefon", GOSTERIM);
    expect((await ciz()).queryAllByTestId("gosterim-kipi")).toHaveLength(0); // masaüstü
    mockDar = true;
    expect((await ciz()).queryAllByTestId("gosterim-kipi")).toHaveLength(1);
    gosterimKaydet("telefon", { ...GOSTERIM, adimlar: GOSTERIM.adimlar.slice(0, 1) });
    mockKurulu = new Set(["pet_owner"]);
    expect((await ciz()).queryAllByTestId("gosterim-kipi")).toHaveLength(0);
  });

  it("KRİTİK: gerçek cihaz sürerken soluk, nedeni yazılı; basınca profil AÇILMAZ", async () => {
    gosterimKaydet("masaustu", GOSTERIM);
    mockGercek = { snapshot: { activeTreatment: { isActive: true } }, donanimBelirsiz: false };
    const u = await ciz();
    expect(u.getByTestId("gosterim-kipi").props.accessibilityState).toMatchObject({ disabled: true });
    expect(u.queryAllByText("Seans bitince açılır")).toHaveLength(1);
    await bas(u);
    expect(kip.userMode).toBeNull();
    expect(gosterimIsteginiAl()).toBe(false);
  });
});

describe("gösterim üç profili gezer", () => {
  beforeEach(() => gosterimKaydet("masaustu", GOSTERIM));

  it("KRİTİK: profil adımla değişir, tanıtım KAPANMAZ; örnek hasta seçimi sonraki profile taşınmaz; bitince profil ekranı", async () => {
    const u = await ciz();
    expect(u.queryAllByText("Programı örnek verilerle baştan sona gösterir. Gerçek cihaz çalışmaz, kayıt yazılmaz.")).toHaveLength(1);
    await bas(u);
    expect([kip.userMode, o!.adim?.id, tanitimDeposu.acikMi()]).toEqual(["veterinarian", "g1", true]);
    act(() => o!.adim!.yap!(o!.araclar));
    expect(nav.selectedPatient?.id).toBe(ORNEK_HASTA_KIMLIGI);
    await ileri();
    expect([kip.userMode, o!.adim?.id, tanitimDeposu.acikMi()]).toEqual(["researcher", "g2", true]);
    expect(nav.selectedPatient).toBeNull();
    await ileri();
    expect([kip.userMode, o!.adim?.id]).toEqual(["pet_owner", "g3"]);
    expect(gezilen).toEqual(expect.arrayContaining(["control", "simulator", "dashboard"]));
    await ileri();
    expect(kip.userMode).toBeNull(); // profil SEÇİLMİŞ sayılmaz
    expect(tanitimDeposu.acikMi()).toBe(false);
    for (const p of ["veterinarian", "researcher", "pet_owner"] as const) expect(await kaydiOku(p)).toEqual(BOS_KAYIT); // bölüm kaydına karışmaz
    expect(mockTost).not.toHaveBeenCalled();
  });

  it("yarıda çıkınca da profil ekranına dönülür; sonraki profil seçiminde gösterim KENDİLİĞİNDEN başlamaz", async () => {
    await bas(await ciz());
    await act(async () => o!.cik());
    expect(kip.userMode).toBeNull();
    await act(async () => kip.setUserMode("veterinarian"));
    expect(o!.durum.bolum).toBeNull();
    expect(tanitimDeposu.acikMi()).toBe(false);
  });

  it("KARŞIT: gösterim sürerken kullanıcı profil menüsünden KENDİSİ geçerse tanıtım kapanır ve seçtiği profilde kalır", async () => {
    await bas(await ciz());
    await act(async () => kip.setUserMode("pet_owner"));
    expect(tanitimDeposu.acikMi()).toBe(false);
    expect(o!.durum.bolum).toBeNull();
    expect(kip.userMode).toBe("pet_owner");
  });

  it("GERÇEK ACİL DURDUR: gösterim durur, ileti kalır, profil DEĞİŞMEZ (ekran kullanıcının elinden alınmaz)", async () => {
    await bas(await ciz());
    await act(async () => tanitimDeposu.kapat("acilDurdur"));
    expect(o!.durum.bolum).toBeNull();
    expect(o!.kapanis).toBe("acilDurdur");
    expect(kip.userMode).toBe("veterinarian");
  });

  it("bilgisayarda kurulu olmayan profilin adımları atlanır", async () => {
    mockKurulu = new Set(["researcher", "pet_owner"]);
    await bas(await ciz());
    expect([kip.userMode, o!.adim?.id]).toEqual(["researcher", "g2"]);
    await ileri();
    await ileri();
    expect(kip.userMode).toBeNull();
  });
});

describe("başlatılamayan istek", () => {
  const profileGir = async () => {
    await ciz();
    gosterimIste();
    await act(async () => kip.setUserMode("veterinarian"));
  };
  it("KRİTİK: düğmeden sonra gerçek cihaz çalıştı → açılmaz, nedeni söylenir, profil seçilmiş SAYILMAZ", async () => {
    gosterimKaydet("masaustu", GOSTERIM);
    mockGercek = { snapshot: {}, donanimBelirsiz: true };
    await profileGir();
    expect(tanitimDeposu.acikMi()).toBe(false);
    expect(kip.userMode).toBeNull();
    expect(mockTost.mock.calls).toEqual([["Seans bitince açılır", "info"]]);
  });

  it("TANITIM şeridi çizilemiyorsa açılmaz (iletisiz), profil ekranına dönülür", async () => {
    gosterimKaydet("masaustu", GOSTERIM);
    birak();
    await profileGir();
    expect(tanitimDeposu.acikMi()).toBe(false);
    expect(kip.userMode).toBeNull();
    expect(mockTost).not.toHaveBeenCalled();
  });

  it("oynatılacak gösterim yoksa profil olduğu gibi açılır", async () => {
    await profileGir();
    expect(kip.userMode).toBe("veterinarian");
    expect(o!.durum.bolum).toBeNull();
  });
});

describe("Y791: profilin içinden (tek bölümde Ayarlar'dan)", () => {
  function Form() {
    useAcikForm(true);
    return null;
  }
  const inSettings = async (form: boolean) => {
    gosterimKaydet("masaustu", GOSTERIM);
    mockKurulu = new Set(["veterinarian"]);
    function Settings() {
      kip = useUserMode();
      return (
        <AppNavProvider navigateTo={(r) => void gezilen.push(r)} profil={kip.userMode}>
          <OgreticiProvider route="settings"><Yakala /><DemoButton />{form ? <Form /> : null}</OgreticiProvider>
        </AppNavProvider>
      );
    }
    const ui = () => <UserModeProvider><Settings /></UserModeProvider>;
    const u = render(ui());
    await act(async () => kip.setUserMode("veterinarian"));
    return { ...u, draw: () => act(async () => u.rerender(ui())) };
  };

  it("KRİTİK: yalnız kurulu profilin adımı oynar; bitince Ayarlar'a dönülür, profil bırakılmaz", async () => {
    await bas(await inSettings(false));
    expect([o!.adim?.id, o!.durum.bolum!.adimlar.length, mockConfirm.mock.calls.length]).toEqual(["g1", 1, 0]);
    gezilen.length = 0;
    await ileri();
    expect([tanitimDeposu.acikMi(), kip.userMode, gezilen]).toEqual([false, "veterinarian", ["settings"]]);
  });

  it.each([[true, ["g1", true]], [false, [undefined, false]]])("KRİTİK: yarım form varsa önce sorulur; «aç» = %s", async (answer, expected) => {
    mockConfirm.mockResolvedValue(answer);
    await bas(await inSettings(true));
    expect(mockConfirm).toHaveBeenCalledTimes(1);
    expect([o!.adim?.id, tanitimDeposu.acikMi()]).toEqual(expected);
  });

  it("KRİTİK SIRA: soru beklerken gerçek cihaz çalıştı → açılmaz, nedeni söylenir, profil ve ekran değişmez", async () => {
    let reply: (v: boolean) => void = () => {};
    mockConfirm.mockReturnValue(new Promise<boolean>((r) => { reply = r; }));
    const u = await inSettings(true);
    await bas(u);
    mockGercek = { snapshot: {}, donanimBelirsiz: true };
    await u.draw();
    await act(async () => reply(true));
    expect([tanitimDeposu.acikMi(), kip.userMode, gezilen, mockTost.mock.calls]).toEqual([false, "veterinarian", [], [["Seans bitince açılır", "info"]]]);
  });
});

describe("bölümün sahnesi ve kaldığı yer", () => {
  const iz: string[] = [];
  const adim = (id: string) => ({ id, ekran: null, ...ORTAK, yap: () => void iz.push(id) });
  beforeEach(async () => {
    iz.length = 0;
    bolumKaydet("veterinarian", "masaustu", { id: "S", baslik: () => "S", ekranlar: [], hazirla: () => void iz.push("sahne"), adimlar: [adim("a"), adim("b"), adim("c")] });
    bolumKaydet("veterinarian", "masaustu", { id: "Y", baslik: () => "Y", ekranlar: [], adimlar: [{ id: "y", ekran: null, ...ORTAK }, { id: "y2", ekran: null, ...ORTAK }] });
  });
  const gir = async () => {
    await ciz();
    await act(async () => kip.setUserMode("veterinarian"));
    await act(async () => {});
  };

  it("baştan başlarken yalnız sahne; kaldığı yerden sürerken önceki adımların etkisi de sırayla kurulur", async () => {
    await gir();
    await act(async () => void o!.baslat("S"));
    expect(iz).toEqual(["sahne"]);
    await ileri();
    await ileri();
    await act(async () => o!.cik());
    iz.length = 0;
    await act(async () => void o!.baslat("S"));
    expect([o!.adim?.id, iz]).toEqual(["c", ["sahne", "a", "b"]]);
  });

  it("dil sorusuyla açılışta sahne dil SEÇİLİNCE kurulur (tanıtım o ana dek kapalı)", async () => {
    await kaydiYaz("veterinarian", { ...BOS_KAYIT, kaldigi: { bolum: "S", adim: 1 } });
    await gir();
    await act(async () => void o!.baslat("S", { ilkAcilis: true }));
    expect([iz, tanitimDeposu.acikMi()]).toEqual([[], false]);
    await act(async () => o!.dilSecildi());
    expect([iz, tanitimDeposu.acikMi()]).toEqual([["sahne", "a"], true]);
  });

  it("sahnesiz / etkisiz adımlı bölüm de kaldığı yerden sürer; izlenen bölüm işaretlenir", async () => {
    await kaydiYaz("veterinarian", { ...BOS_KAYIT, kaldigi: { bolum: "Y", adim: 1 } });
    await gir();
    expect(o!.goruldu).toEqual([]);
    await act(async () => void o!.baslat("Y"));
    expect(o!.adim?.id).toBe("y2");
    await ileri();
    expect(o!.goruldu).toEqual(["Y"]);
  });
});
