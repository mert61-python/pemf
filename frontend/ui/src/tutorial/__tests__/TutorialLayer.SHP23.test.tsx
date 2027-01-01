// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) (A:G8.1) — öğretici bağlamı + katmanı + ilk açılış önerisi (senaryo §1 şartları, §2 adım davranışı, §10 kabul (3) / (4) / (6)).
 * GERÇEK: OgreticiProvider, TutorialLayer, TourRecommend, motor, kayıt (AsyncStorage sahtesi), tanıtım deposu + apiClient geçidi.
 * Sahte: canlı veri (gerçek kart durumu), gezinme, profil, dil seçimi (Ayarlar'daki `useDilSecimi`), ölçücü (DOM yerine).
 */
let mockGercek: Record<string, unknown> = {};
let mockBelirsiz = false;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockGercek, gercekSnapshot: mockGercek, donanimBelirsiz: mockBelirsiz }),
}));
const mockNav = jest.fn();
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: mockNav }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
const mockSec = jest.fn(async (_d: string) => {
  mockSecAnindaGecit.push(require("@/services/tourGateway").tanitimGecidiAcik());
});
const mockSecAnindaGecit: boolean[] = [];
jest.mock("@/components/domain/LangCard", () => ({ useDilSecimi: () => ({ etkin: "tr", sec: mockSec }) }));
let mockWindow: Record<string, unknown> = { isCompact: false };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api" } }));

import React from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { BackHandler, StyleSheet, Text } from "react-native";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import { OgreticiProvider, useOgretici } from "@/tutorial/TutorialContext";
import { TutorialLayer } from "@/tutorial/TutorialLayer";
import { screenJustChanged, TAP_GUARD_MS } from "@/hooks/useTapGuard";
import { olcucusuz, type HedefOlcucu } from "@/tutorial/gauge";
import { TourRecommend } from "@/tutorial/TourRecommend";
import { bolumKaydet, defteriBosalt, kaydiOku, OGRETICI_KAYIT_ONEKI } from "@/tutorial/registry";
import { kesisir, BALON_BOSLUGU, DELIK_PAYI, type Dikdortgen } from "@/tutorial/dimming";
import { tanitimDeposu } from "@/tutorial/tourCard";
import { tanitimGecidiAcik } from "@/services/tourGateway";
import { colors } from "@/theme/tokens";

const EKRAN = { x: 0, y: 0, w: 1000, h: 800 };
const HEDEF: Dikdortgen = { x: 400, y: 200, w: 200, h: 60 };
const ACIL: Dikdortgen = { x: 20, y: 700, w: 240, h: 70 };
let mockAcil: (Dikdortgen | null)[] = [ACIL];
let dokunus: (() => void) | null = null;
const olcucu: HedefOlcucu = {
  olcer: true,
  ekran: () => EKRAN,
  olc: (id) => (id === "hedef-1" ? HEDEF : undefined),
  gorunurAlan: () => EKRAN,
  acilDurdurlar: () => mockAcil,
  dokunusDinle: (_id, f) => {
    dokunus = f;
    return () => {
      dokunus = null;
    };
  },
  pencere: () => null,
  ortulu: () => false,
  kapali: () => false,
  kaydir: () => undefined,
  bas: () => false,
  yaz: () => undefined,
};

const BOLUM = {
  id: "deneme",
  baslik: () => "ogretici.oneri.baslik", ekranlar: [],
  adimlar: [
    { id: "a1", ekran: "dashboard" as const, hedef: "hedef-1", metin: () => i18n.t("ogretici.oneri.aciklama"), beklenen: "hedef" as const },
    { id: "a2", ekran: "control" as const, hedef: null, metin: () => i18n.t("ogretici.serit"), beklenen: "ileri" as const },
    { id: "a3", ekran: null, hedef: null, metin: () => i18n.t("ogretici.kapanis.tamam"), beklenen: "anladim" as const },
  ],
};

let o: ReturnType<typeof useOgretici> = null;
function Yakala() {
  o = useOgretici();
  return null;
}
const ciz = async () => {
  const u = render(
    <OgreticiProvider>
      <Yakala />
      <TourRecommend />
      <TutorialLayer olcucu={olcucu} />
    </OgreticiProvider>,
  );
  await act(async () => {});
  return u;
};
/** Turu bitiren basıştan sonra balon `TAP_GUARD_MS` yerinde kalır. */
const guardPasses = () => act(async () => { await new Promise((r) => setTimeout(r, TAP_GUARD_MS + 30)); });
const bas = async (u: ReturnType<typeof render>, id: string) => {
  await act(async () => {
    fireEvent.press(u.getAllByTestId(id)[0]);
  });
};
const karartmayaDokun = async (u: ReturnType<typeof render>) => {
  const p = u.getAllByTestId("ogretici-karartma")[0];
  expect(p.props.onStartShouldSetResponder()).toBe(true); // dokunuş alttaki öğeye GEÇMEZ
  await act(async () => {
    fireEvent(p, "responderRelease");
  });
};
const dugmeYazisi = (u: ReturnType<typeof render>, id: string) =>
  String((u.getByTestId(id).findByType(Text as never) as unknown as { props: { children: unknown } }).props.children);

beforeEach(async () => {
  await AsyncStorage.clear();
  defteriBosalt();
  bolumKaydet("veterinarian", "masaustu", BOLUM);
  tanitimDeposu.kapat("kullanici");
  tanitimDeposu.kapanisiOkundu();
  mockGercek = {};
  mockBelirsiz = false;
  mockWindow = { isCompact: false };
  mockAcil = [ACIL];
  mockNav.mockClear();
  mockSec.mockClear();
  mockSecAnindaGecit.length = 0;
  dokunus = null;
  o = null;
});

describe("SHP-23 (1) ilk açılış önerisi + kabul (3): gerçek kart sürerken AÇILMAZ", () => {
  it.each([
    ["seans sürüyor", { activeTreatment: { isActive: true } }, false, "Seans bitince açılır"],
    ["bobin çalışıyor", { coils: [{ id: 1, running: true }] }, false, "Seans bitince açılır"],
    ["STM belirsiz", {}, true, "Seans bitince açılır"],
    ["ACİL DURDUR mandalı", { estopMandali: { aktif: true } }, false, "ACİL DURDUR kilidi açılınca açılır"],
    ["durdurma teyitsiz", { estopTeyit: { teyitli: false, calisiyordu: true } }, false, "Cihaz durduğunu bildirince açılır"],
  ])("KRİTİK: %s → [Başla] SOLUK + neden; basılsa da tanıtım açılmaz", async (_ad, gercek, belirsiz, neden) => {
    mockGercek = gercek;
    mockBelirsiz = belirsiz as boolean;
    const u = await ciz();
    expect(u.getByTestId("ogretici-oneri-engel").props.children).toBe(neden);
    expect(u.getByTestId("ogretici-oneri-basla").props.accessibilityState).toMatchObject({ disabled: true });
    let sonuc: unknown;
    await act(async () => {
      sonuc = o!.baslat(undefined, { ilkAcilis: true });
    });
    expect(sonuc).not.toBeNull();
    expect(u.queryByTestId("ogretici-katmani")).toBeNull();
    expect(tanitimDeposu.acikMi()).toBe(false);
  });

  it("öneri yalnız bölüm varken ve hiç görülmemişken; [Sonra] kalıcı kapatır (profil başına)", async () => {
    const u = await ciz();
    expect(u.queryByTestId("ogretici-oneri")).not.toBeNull();
    await bas(u, "ogretici-oneri-sonra");
    expect(u.queryByTestId("ogretici-oneri")).toBeNull();
    expect((await kaydiOku("veterinarian")).oneriKapandi).toBe(true);
    defteriBosalt();
    await AsyncStorage.clear();
    const bos = await ciz();
    expect(bos.queryByTestId("ogretici-oneri")).toBeNull(); // defter boş → öneri yok
  });
});

describe("SHP-23 (1) DIL-3 + adımlar", () => {
  it("KRİTİK (DIL-3): [Başla] → dil sorusu tanıtım KAPALIYKEN; seçim Ayarlar'daki yoldan (geçit kapalıyken) → tanıtım açılır, 1. adım", async () => {
    const u = await ciz();
    await bas(u, "ogretici-oneri-basla");
    expect(u.queryByTestId("ogretici-dil-sorusu")).not.toBeNull();
    expect(tanitimGecidiAcik()).toBe(false);
    expect(u.queryByTestId("ogretici-karartma")).toBeNull(); // dil sorusunda dokunuş örtüsü yok
    expect(u.getByTestId("ogretici-dil-perdesi").props.pointerEvents).toBe("none"); // arkası yalnız kararır
    await bas(u, "ogretici-dil-en");
    expect(mockSec).toHaveBeenCalledWith("en");
    expect(mockSecAnindaGecit).toEqual([false]); // dil sunucuya GERÇEK yoldan gitti
    expect(tanitimDeposu.acikMi()).toBe(true);
    expect(u.getByTestId("ogretici-balon-metni").props.children).toBe(i18n.t("ogretici.oneri.aciklama"));
    expect(mockNav).toHaveBeenLastCalledWith("dashboard");
    expect(u.queryByTestId("ogretici-tanitim-seridi")).not.toBeNull();
  });

  it("dil sorusu: kullanılan dil sarı ve sonda, öteki çerçeveli; adımlarda ekran KARARMAZ, öğenin çevresinden sarı çizgi geçer (tasarım s. 76–77)", async () => {
    const u = await ciz();
    await bas(u, "ogretici-oneri-basla");
    const look = (id: string) => StyleSheet.flatten(u.getByTestId(id).props.style) as Record<string, unknown>;
    expect([look("ogretici-dil-tr").backgroundColor, look("ogretici-dil-en").backgroundColor]).toEqual([colors.accent, undefined]);
    expect(within(u.getByTestId("ogretici-dil-sorusu")).getAllByRole("button").map((b) => b.props.testID)).toEqual(["ogretici-dil-cik", "ogretici-dil-en", "ogretici-dil-tr"]);
    await bas(u, "ogretici-dil-tr");
    expect([u.queryByTestId("ogretici-dil-perdesi"), u.getAllByTestId("ogretici-karartma").map((p) => StyleSheet.flatten(p.props.style).backgroundColor).filter(Boolean)]).toEqual([null, []]);
    expect(look("ogretici-vurgu")).toMatchObject({ borderColor: colors.accent, left: HEDEF.x - 7, top: HEDEF.y - 7, width: HEDEF.w + 14, height: HEDEF.h + 14 });
  });

  it("balon anlatılanı örtmesin diye dardır; çok geniş ekranda yazıyla birlikte büyür", async () => {
    const width = (u: ReturnType<typeof render>) => (StyleSheet.flatten(u.getByTestId("ogretici-balon-yeri").props.style) as { width: number }).width;
    const u = await ciz();
    await act(async () => void o!.baslat("deneme"));
    expect(width(u)).toBe(400);
    u.unmount();
    tanitimDeposu.kapat("kullanici");
    mockWindow = { isCompact: false, width: 2560, height: 1440 };
    const large = await ciz();
    await act(async () => void o!.baslat("deneme"));
    expect(width(large)).toBe(540);
  });

  it("KRİTİK: dil sorusu açıkken gerçek kart sürmeye başlarsa dil seçimi tanıtımı AÇMAZ, öğretici kapanır", async () => {
    const u = await ciz();
    await bas(u, "ogretici-oneri-basla");
    mockGercek = { coils: [{ id: 2, running: true }] };
    u.rerender(
      <OgreticiProvider>
        <Yakala />
        <TourRecommend />
        <TutorialLayer olcucu={olcucu} />
      </OgreticiProvider>,
    );
    await bas(u, "ogretici-dil-tr");
    expect(tanitimDeposu.acikMi()).toBe(false);
    expect(u.queryByTestId("ogretici-katmani")).toBeNull();
  });

  it("KRİTİK (kabul 4): karartma ACİL DURDUR'u ÖRTMEZ; hedef vurgulu; hedef dokunuşu sonraki adıma geçer", async () => {
    const u = await ciz();
    await act(async () => {
      o!.baslat("deneme");
    });
    const parcalar = u.getAllByTestId("ogretici-karartma").map((p) => StyleSheet.flatten(p.props.style) as { left: number; top: number; width: number; height: number });
    expect(parcalar.length).toBeGreaterThan(0);
    const acilPayli = { x: ACIL.x - DELIK_PAYI, y: ACIL.y - DELIK_PAYI, w: ACIL.w + 2 * DELIK_PAYI, h: ACIL.h + 2 * DELIK_PAYI };
    for (const p of parcalar) expect(kesisir({ x: p.left, y: p.top, w: p.width, h: p.height }, acilPayli)).toBe(false);
    expect(u.queryByTestId("ogretici-vurgu")).not.toBeNull();
    expect(u.queryByTestId("ogretici-ileri")).toBeNull(); // dokunuş adımında İleri yok
    await act(async () => dokunus?.());
    expect(u.getByTestId("ogretici-balon-metni").props.children).toBe(i18n.t("ogretici.serit"));
    expect(mockNav).toHaveBeenLastCalledWith("control");
  });

  it("KRİTİK: balon ACİL DURDUR'un ÜSTÜNE binmez (yeri çakışırsa başka yere alınır, her aday yeniden denetlenir)", async () => {
    const yer = (u: ReturnType<typeof render>): Dikdortgen => {
      const s = StyleSheet.flatten(u.getByTestId("ogretici-balon-yeri").props.style) as { left: number; top: number; width: number };
      return { x: s.left, y: s.top, w: s.width, h: 180 };
    };
    // Hedefin altı, ekranın altı VE üstü (şeridin hemen altındaki yapışkan kart düğmesi) ACİL DURDUR ile dolu.
    mockAcil = [{ x: 0, y: HEDEF.y + HEDEF.h + 20, w: 1000, h: 60 }, { x: 0, y: 700, w: 1000, h: 80 }, { x: 0, y: 70, w: 1000, h: 60 }];
    const u = await ciz();
    await act(async () => {
      o!.baslat("deneme");
    });
    for (const a of mockAcil) expect(kesisir(yer(u), a!)).toBe(false);
    mockAcil = [ACIL]; // çakışma yoksa hedefin yanında / altında
    await act(async () => {
      await new Promise((r) => setTimeout(r, 450));
    });
    expect(yer(u).y).toBe(HEDEF.y + HEDEF.h + DELIK_PAYI + BALON_BOSLUGU);
  });

  it("KRİTİK FAIL-SAFE: ekrandaki bir ACİL DURDUR ölçülemiyorsa karartma HİÇ çizilmez (balon yine var)", async () => {
    mockAcil = [ACIL, null];
    const u = await ciz();
    await act(async () => {
      o!.baslat("deneme");
    });
    expect(u.queryByTestId("ogretici-karartma")).toBeNull();
    expect(u.queryByTestId("ogretici-balon")).not.toBeNull();
  });

  it("yanlış yere dokunuş → 'Şuraya dokunun ↑'; 3. yanlışta [Benim yerime yap] (ölçücü basamazsa adımı kendisi geçer)", async () => {
    const u = await ciz();
    await act(async () => {
      o!.baslat("deneme");
    });
    expect(u.queryByTestId("ogretici-suraya")).toBeNull();
    await karartmayaDokun(u);
    expect(u.queryByTestId("ogretici-suraya")).not.toBeNull();
    expect(u.queryByTestId("ogretici-benim-yerime")).toBeNull();
    await karartmayaDokun(u);
    await karartmayaDokun(u);
    await bas(u, "ogretici-benim-yerime");
    expect(u.getByTestId("ogretici-balon-metni").props.children).toBe(i18n.t("ogretici.serit"));
  });

  it("İleri / Geri / son adımda 'Bitir' → görüldü kaydı, tanıtım kapanır, öneri bir daha çıkmaz", async () => {
    const u = await ciz();
    await act(async () => {
      o!.baslat("deneme");
    });
    await act(async () => dokunus?.());
    expect(u.queryByTestId("ogretici-geri")).not.toBeNull();
    await bas(u, "ogretici-geri");
    expect(u.queryByTestId("ogretici-geri")).toBeNull(); // ilk adımda Geri yok
    await act(async () => dokunus?.());
    expect(dugmeYazisi(u, "ogretici-ileri")).toBe(i18n.t("ogretici.ileri"));
    await bas(u, "ogretici-ileri");
    expect(dugmeYazisi(u, "ogretici-ileri")).toBe(i18n.t("ogretici.bitir"));
    await bas(u, "ogretici-ileri");
    // Çift basışın ikincisi balonda kalır: düğmeleri basılmaz, altındaki sayfaya da geçmez.
    expect(u.getByTestId("ogretici-balon").props.pointerEvents).toBe("box-only");
    await guardPasses();
    expect(screenJustChanged()).toBe(true); // sayfa şimdi açıldı: oradaki Başlat yarım saniye basış almaz
    expect(u.queryByTestId("ogretici-katmani")).toBeNull();
    expect(tanitimDeposu.acikMi()).toBe(false);
    expect((await kaydiOku("veterinarian")).goruldu).toEqual(["deneme"]);
    expect(u.queryByTestId("ogretici-oneri")).toBeNull();
  });

  it("[Tanıtımdan çık] kaldığı yeri saklar; yeniden başlatınca ORADAN sürer; [Atla] bölümü görüldü sayar", async () => {
    const u = await ciz();
    await act(async () => {
      o!.baslat("deneme");
    });
    await act(async () => dokunus?.());
    await bas(u, "ogretici-cik");
    expect(tanitimDeposu.acikMi()).toBe(false);
    expect((await kaydiOku("veterinarian")).kaldigi).toEqual({ bolum: "deneme", adim: 1 });
    await act(async () => {
      o!.baslat();
    });
    expect(u.getByTestId("ogretici-balon-metni").props.children).toBe(i18n.t("ogretici.serit"));
    expect(u.getByTestId("ogretici-balon").props.pointerEvents).toBe("auto");
    await bas(u, "ogretici-atla");
    await guardPasses();
    const k = await kaydiOku("veterinarian");
    expect(k.goruldu).toEqual(["deneme"]);
    expect(k.kaldigi).toBeNull();
    expect(JSON.parse((await AsyncStorage.getItem(`${OGRETICI_KAYIT_ONEKI}veterinarian`))!).goruldu).toEqual(["deneme"]);
  });

  it("'Anladım' adımı düğmesi 'Anladım'; Android geri tuşu = ‹ Geri", async () => {
    const dinleyiciler: (() => boolean)[] = [];
    const ekle = jest.spyOn(BackHandler, "addEventListener").mockImplementation((_t, f) => {
      dinleyiciler.push(f as () => boolean);
      return { remove: jest.fn() };
    });
    const tekAdim = { ...BOLUM, id: "tek", adimlar: [BOLUM.adimlar[2], BOLUM.adimlar[1]] };
    bolumKaydet("veterinarian", "masaustu", tekAdim);
    const u = await ciz();
    await act(async () => {
      o!.baslat("tek");
    });
    expect(dugmeYazisi(u, "ogretici-ileri")).toBe(i18n.t("ogretici.anladim"));
    await bas(u, "ogretici-ileri");
    expect(u.queryByTestId("ogretici-geri")).not.toBeNull();
    let sonuc = false;
    await act(async () => {
      sonuc = dinleyiciler[dinleyiciler.length - 1]();
    });
    expect(sonuc).toBe(true);
    expect(u.queryByTestId("ogretici-geri")).toBeNull();
    ekle.mockRestore();
  });

  it("bilinmeyen bölüm kimliği → ilk bölüm; bölüm yoksa başlatma etkisiz", async () => {
    const u = await ciz();
    await act(async () => {
      o!.baslat("yok-boyle");
    });
    expect(u.queryByTestId("ogretici-balon")).not.toBeNull();
    await bas(u, "ogretici-cik");
    u.unmount();
    defteriBosalt();
    const bos = await ciz();
    let sonuc: unknown = "x";
    await act(async () => {
      sonuc = o!.baslat();
    });
    expect(sonuc).toBeNull();
    expect(bos.queryByTestId("ogretici-katmani")).toBeNull();
  });
});

describe("SHP-23 (1) şart 3 — GERÇEK ACİL DURDUR / gerçek kart tanıtımı DIŞARIDAN kapatınca", () => {
  it.each([
    // INC-A-62 (3) (PLT-6): sonuç bilinmeden "uygulandı" DENMEZ (teyitsizse çubuğun "DOĞRULANAMADI" iletisiyle çelişiyordu).
    ["acilDurdur", "ACİL DURDUR gönderildi — tanıtım durdu. Sonucu ekrandan izleyin."],
    ["gercekKart", "Gerçek cihaz çalışmaya başladı — tanıtım durdu."],
    ["durdurmaTeyitsiz", "Gerçek cihazın durduğu doğrulanamadı — tanıtım durdu. Gerçek ekranı kontrol edin."], // DA-33
  ])("KRİTİK: %s → öğretici durur, ileti gösterilir; [Tamam] kaldırır", async (neden, ileti) => {
    const u = await ciz();
    await act(async () => {
      o!.baslat("deneme");
    });
    await act(async () => tanitimDeposu.kapat(neden as "acilDurdur" | "gercekKart" | "durdurmaTeyitsiz"));
    expect(u.queryByTestId("ogretici-balon")).toBeNull();
    expect(u.queryByTestId("ogretici-kapanis-iletisi")).not.toBeNull();
    expect(u.queryByText(ileti)).not.toBeNull();
    await bas(u, "ogretici-kapanis-tamam");
    expect(u.queryByTestId("ogretici-kapanis-iletisi")).toBeNull();
  });
});

describe("sağlayıcısız / ölçücüsüz", () => {
  it("sağlayıcı yoksa katman ve öneri çizilmez; native ölçücü karartma vermez", () => {
    const u = render(
      <>
        <TourRecommend />
        <TutorialLayer />
      </>,
    );
    expect(u.toJSON()).toBeNull();
    expect(olcucusuz.olc("x")).toBeNull();
    expect(olcucusuz.acilDurdurlar()).toEqual([]);
    expect(olcucusuz.bas("x")).toBe(false);
    expect(olcucusuz.ekran()).toEqual({ x: 0, y: 0, w: 0, h: 0 });
    expect(olcucusuz.pencere("x")).toBeNull();
    olcucusuz.dokunusDinle("x", jest.fn())();
    olcucusuz.kaydir("x");
  });
});
