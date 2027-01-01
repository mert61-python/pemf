// Author: mertaygn, cglrgrkn
/**
 * INC-A-62 (4)(5)(6) — öğretici katmanının YERLEŞİMİ.
 *  (4) balon ve kapanış iletisi hiçbir ACİL DURDUR'u örtmez (gerçek boyut ölçülür; yer yoksa balon çizilmez);
 *  (5) telefonda (APK) şerit + balon AKIŞTA — şeridi örtmez, dokunuş adımı geçilir;
 *  (6) hedef görünür alan dışında / açık pencerede (RN Modal) takılma yok.
 * GERÇEK: sağlayıcı, katman, motor, depo. Sahte: gerçek kart durumu, profil, gezinme, ölçücü (DOM yerine), güvenli alan payı.
 */
let mockGercek: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockGercek, gercekSnapshot: mockGercek, donanimBelirsiz: false }),
}));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: mockNav }) }));
const mockNav = jest.fn();
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/components/domain/LangCard", () => ({ useDilSecimi: () => ({ etkin: "tr", sec: jest.fn(async () => undefined) }) }));
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => ({ isCompact: false }) }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 24, bottom: 10, ...mockYan }),
}));
let mockYan = { left: 0, right: 0 };

import React, { useContext, useEffect } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { StyleSheet, Text } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import { GES_WEB_KATMAN } from "@/components/ui/GlobalEmergencyStop";
import { OgreticiProvider, useOgretici } from "@/tutorial/TutorialContext";
import { OGRETICI_WEB_KATMANI, TutorialLayer } from "@/tutorial/TutorialLayer";
import { bolumKaydet, defteriBosalt } from "@/tutorial/registry";
import { kesisir, type Dikdortgen, type Olcum } from "@/tutorial/dimming";
import type { Adim, Hedef } from "@/tutorial/engine";
import { olcucusuz, type AcikPencere, type HedefOlcucu } from "@/tutorial/gauge";
import { tanitimDeposu } from "@/tutorial/tourCard";
import { TopBandHeightContext } from "@/tutorial/topBandHeight";

const HEDEF: Dikdortgen = { x: 400, y: 200, w: 200, h: 60 };
let hedefOlcumu: Olcum = HEDEF;
let acil: Olcum[] = [];
let pencere: AcikPencere | null = null;
let ekranBoyu = 800;
let dinlenen: Hedef[] = [];
const kaydir = jest.fn();
let ortulu = false;
let kapali = false;
const bas = jest.fn((_id: string) => true);
const olcucu: HedefOlcucu = {
  olcer: true,
  ekran: () => ({ x: 0, y: 0, w: 1000, h: ekranBoyu }),
  olc: () => hedefOlcumu,
  gorunurAlan: () => olcucu.ekran(),
  acilDurdurlar: () => acil,
  pencere: () => pencere,
  dokunusDinle: (id) => {
    dinlenen.push(id);
    return () => undefined;
  },
  ortulu: () => ortulu,
  kapali: () => kapali,
  kaydir,
  bas,
  yaz: jest.fn(),
};

const yap = jest.fn(() => void tanitimDeposu.yanitla("POST", "/session/start", { duration_minutes: 5 }));
const adim = (id: string, ek: Partial<Adim> = {}): Adim => ({ id, ekran: null, hedef: null, metin: () => `metin-${id}`, beklenen: "ileri", ...ek });
const kaydet = (...adimlar: Adim[]) => bolumKaydet("veterinarian", "masaustu", { id: "b", baslik: () => "x", ekranlar: [], adimlar });

let o: ReturnType<typeof useOgretici> = null;
let kurulum = 0;
let ustPay: number | undefined;
let klavyePayi = -1;
function Uygulama() {
  o = useOgretici();
  ustPay = useContext(SafeAreaInsetsContext)?.top;
  klavyePayi = useContext(TopBandHeightContext);
  useEffect(() => {
    kurulum += 1;
  }, []);
  return <Text testID="uygulama">uygulama</Text>;
}
type U = ReturnType<typeof render>;
const ciz = async (olc: HedefOlcucu) => {
  const u = render(<OgreticiProvider><TutorialLayer olcucu={olc}><Uygulama /></TutorialLayer></OgreticiProvider>);
  await act(async () => {});
  return u;
};
const baslat = (ilkAcilis = false) => act(async () => void o!.baslat("b", { ilkAcilis }));
const bas_ = (u: U, id: string) => act(async () => void fireEvent.press(u.getByTestId(id)));
const olcumBekle = (n = 1) => act(async () => void jest.advanceTimersByTime(400 * n));
const balonKutusu = (u: U, h: number): Dikdortgen => {
  const s = StyleSheet.flatten(u.getByTestId("ogretici-balon-yeri").props.style) as { left: number; top: number; width: number };
  return { x: s.left, y: s.top, w: s.width, h };
};
const boyutla = (u: U, id: string, height: number) => act(async () => void fireEvent(u.getByTestId(id), "layout", { nativeEvent: { layout: { height } } }));
/** Ağaçta `once`, `sonra`dan önce mi çizilir (akışta üstte)? */
const once = (u: U, a: string, b: string) => {
  const s = JSON.stringify(u.toJSON());
  return s.indexOf(`"testID":"${a}"`) >= 0 && s.indexOf(`"testID":"${a}"`) < s.indexOf(`"testID":"${b}"`);
};

beforeEach(async () => {
  jest.useFakeTimers();
  await AsyncStorage.clear();
  defteriBosalt();
  tanitimDeposu.kapat("kullanici");
  tanitimDeposu.kapanisiOkundu();
  mockGercek = {};
  hedefOlcumu = HEDEF;
  acil = [];
  pencere = null;
  ekranBoyu = 800;
  ortulu = false;
  kapali = false;
  dinlenen = [];
  mockYan = { left: 0, right: 0 };
  kurulum = 0;
  [kaydir, bas, yap].forEach((f) => f.mockClear());
});
afterEach(() => jest.useRealTimers());

describe("(5) telefon (APK): şerit ve balon AKIŞTA — uygulamayı iter, hiçbir şeyi örtmez", () => {
  it("KRİTİK (DG-6 / GUV-7 / PLT-3): şerit → balon → uygulama sırayla; üstte mutlak katman yok; şerit durum çubuğunun altında", async () => {
    kaydet(adim("1"), adim("2"));
    const u = await ciz(olcucusuz);
    await baslat();
    expect(once(u, "ogretici-tanitim-seridi", "ogretici-balon")).toBe(true);
    expect(once(u, "ogretici-balon", "uygulama")).toBe(true);
    expect(u.queryByTestId("ogretici-katmani")).toBeNull();
    for (const id of ["ogretici-ust-bant", "ogretici-tanitim-seridi", "ogretici-balon", "ogretici-akis-balonu"])
      expect((StyleSheet.flatten(u.getByTestId(id).props.style) as { position?: string } | undefined)?.position).not.toBe("absolute");
    expect((StyleSheet.flatten(u.getByTestId("ogretici-tanitim-seridi").props.style) as { paddingTop: number }).paddingTop).toBeGreaterThanOrEqual(24);
  });

  it("KRİTİK (DG-5 / PLT-2): dokunuş adımı [İleri] ile geçilir; adımın işi örnek kartta YAPILIR (seans gerçekten başlar)", async () => {
    kaydet(adim("1", { hedef: "h", beklenen: "hedef", yap, tamam: (d) => d.seans !== null }), adim("2"), adim("3"));
    const u = await ciz(olcucusuz);
    await baslat();
    expect(u.queryByTestId("ogretici-ileri")).not.toBeNull();
    await bas_(u, "ogretici-ileri");
    expect(yap).toHaveBeenCalledTimes(1);
    expect(tanitimDeposu.durum().seans).not.toBeNull();
    expect(o!.durum.adim).toBe(1); // tek adım (durum değişimi + düğme iki kez ilerletmez)
  });

  it("güvenli alan payı bir kez: şerit açıkken uygulamanın üst payı 0, kapalıyken aynen; uygulama YENİDEN KURULMAZ", async () => {
    kaydet(adim("1"));
    const u = await ciz(olcucusuz);
    expect(ustPay).toBe(24);
    await baslat();
    expect(ustPay).toBe(0);
    await bas_(u, "ogretici-cik");
    expect(ustPay).toBe(24);
    expect(kurulum).toBe(1);
  });

  it("INC-A-69 (6) · PLT-5: yan çevrilmiş telefonda şerit, balon ve kapanış iletisi yan güvenli alana (sistem çubuğu / kamera kesiği) girmez", async () => {
    mockYan = { left: 32, right: 48 };
    kaydet(adim("1"));
    const u = await ciz(olcucusuz);
    await baslat();
    const stil = (id: string) => StyleSheet.flatten(u.getByTestId(id).props.style) as Record<string, number>;
    expect(stil("ogretici-tanitim-seridi").paddingLeft).toBeGreaterThanOrEqual(32);
    expect(stil("ogretici-tanitim-seridi").paddingRight).toBeGreaterThanOrEqual(48);
    expect(stil("ogretici-akis-balonu")).toMatchObject({ marginLeft: 32, marginRight: 48 });
    await act(async () => tanitimDeposu.kapat("gercekKart"));
    expect(stil("ogretici-kapanis-iletisi")).toMatchObject({ marginLeft: 32, marginRight: 48 });
  });

  it("KRİTİK SIRA (DA-37 · PLT-6): klavye payı bandın ÖLÇÜLEN yüksekliğidir; balon büyüyünce yeniden, tanıtım kapanınca 0", async () => {
    kaydet(adim("1"), adim("2"));
    const u = await ciz(olcucusuz);
    expect(klavyePayi).toBe(0);
    await baslat();
    await boyutla(u, "ogretici-ust-bant", 210);
    expect(klavyePayi).toBe(210);
    await boyutla(u, "ogretici-ust-bant", 260);
    expect(klavyePayi).toBe(260);
    await bas_(u, "ogretici-cik");
    expect(klavyePayi).toBe(0);
  });

  it("dil sorusu da akışta; [Tanıtımdan çık] kapatır", async () => {
    kaydet(adim("1"));
    const u = await ciz(olcucusuz);
    await baslat(true);
    expect(once(u, "ogretici-dil-sorusu", "uygulama")).toBe(true);
    expect((StyleSheet.flatten(u.getByTestId("ogretici-akis-balonu").props.style) as { marginTop: number }).marginTop).toBe(24);
    await bas_(u, "ogretici-dil-cik");
    expect(u.queryByTestId("ogretici-ust-bant")).toBeNull();
  });
});

describe("(4) kapanış iletisi ve balon ACİL DURDUR'u örtmez", () => {
  it("telefonda örnek metin adımı da [İleri] ile geçilir (kutuya yazılamaz, adım takılmaz)", async () => {
    kaydet(adim("a", { hedef: "ad-kutusu", yaz: () => "Mia" }), adim("b"));
    const u = await ciz(olcucusuz);
    await baslat();
    await act(async () => void fireEvent.press(u.getByTestId("ogretici-ileri")));
    expect(o!.adim?.id).toBe("b");
  });

  it.each([["web", olcucu], ["telefon", olcucusuz]])("KRİTİK (DG-8): gerçek kart sürmeye başlayınca ileti AKIŞTA, uygulamanın üstünde yer açar (%s)", async (_ad, olc) => {
    kaydet(adim("1"));
    const u = await ciz(olc);
    await baslat();
    await act(async () => tanitimDeposu.kapat("gercekKart"));
    expect(once(u, "ogretici-kapanis-iletisi", "uygulama")).toBe(true);
    expect((StyleSheet.flatten(u.getByTestId("ogretici-kapanis-iletisi").props.style) as { position?: string }).position).toBeUndefined();
    expect(ustPay).toBe(0);
    await bas_(u, "ogretici-kapanis-tamam");
    expect(u.queryByTestId("ogretici-ust-bant")).toBeNull();
    expect(kurulum).toBe(1);
  });

  it("KRİTİK (PLT-7): balonun ÖLÇÜLEN yüksekliği kullanılır — uzun metinde ACİL DURDUR'la kesişmez", async () => {
    acil = [{ x: 0, y: 500, w: 1000, h: 60 }];
    hedefOlcumu = { x: 0, y: 200, w: 1000, h: 60 }; // yanda yer yok → altı (274 + 180 < 500)
    kaydet(adim("1", { hedef: "h", beklenen: "hedef" }));
    const u = await ciz(olcucu);
    await baslat();
    expect(kesisir(balonKutusu(u, 180), acil[0]!)).toBe(false);
    await boyutla(u, "ogretici-balon-yeri", 230); // 274 + 230 > 494
    expect(kesisir(balonKutusu(u, 230), acil[0]!)).toBe(false);
  });

  it("KRİTİK SIRA (DA-38 · K-G82-5): alçak ekranda ACİL DURDUR'dan balona yer kalmazsa AYNI adım ince şerit olur, ACİL DURDUR'la kesişmez; şerit de sığmazsa çizilmez, sonraki kısa adım yine denenir", async () => {
    ekranBoyu = 330;
    acil = [{ x: 20, y: 130, w: 960, h: 200 }];
    hedefOlcumu = acil[0];
    kaydet(adim("1", { hedef: "h", beklenen: "anladim" }), adim("2"), adim("3"));
    const u = await ciz(olcucu);
    await baslat();
    expect(u.queryAllByTestId("ogretici-balon-yeri")).toHaveLength(0);
    const kutu = () => {
      const s = StyleSheet.flatten(u.getByTestId("ogretici-serit-yeri").props.style) as { left: number; top: number; width: number };
      return { x: s.left, y: s.top, w: s.width, h: 56 };
    };
    await boyutla(u, "ogretici-serit-yeri", 56);
    expect(kutu().w).toBeGreaterThan(900);
    expect(kutu().y).toBeGreaterThanOrEqual(0);
    expect(kesisir(kutu(), acil[0]!)).toBe(false);
    expect([u.queryAllByText("metin-1").length, u.queryAllByText("1 / 3").length]).toEqual([1, 0]);
    expect(StyleSheet.flatten(u.getByTestId("ogretici-balon").props.style)).toMatchObject({ flexDirection: "row" });
    await bas_(u, "ogretici-ileri");
    expect(u.queryAllByText("metin-2")).toHaveLength(1);
    await boyutla(u, "ogretici-serit-yeri", 120); // uzun metin: şerit de sığmıyor
    expect(u.queryAllByTestId("ogretici-balon")).toHaveLength(0);
    await act(async () => void o!.ileri());
    expect(u.queryAllByText("metin-3")).toHaveLength(1);
    acil = [];
    ekranBoyu = 800;
    await olcumBekle();
    expect([u.queryAllByTestId("ogretici-balon-yeri").length, u.queryAllByTestId("ogretici-serit-yeri").length]).toEqual([1, 0]);
  });

  it("DA-38: ekrandaki balonun ölçüsü adım değişince KORUNUR (boyu aynıysa yeniden ölçülmez); ekranda değilken ilk tahmine döner", async () => {
    acil = [{ x: 20, y: 560, w: 960, h: 200 }];
    hedefOlcumu = acil[0];
    kaydet(adim("1", { hedef: "h", beklenen: "anladim" }), adim("2", { hedef: "h", beklenen: "anladim" }), adim("3", { hedef: "h", beklenen: "anladim" }));
    const u = await ciz(olcucu);
    await baslat();
    await boyutla(u, "ogretici-balon-yeri", 400);
    await bas_(u, "ogretici-ileri");
    expect(balonKutusu(u, 400).y).toBeGreaterThanOrEqual(0);
    expect(kesisir(balonKutusu(u, 400), acil[0]!)).toBe(false);
    await boyutla(u, "ogretici-balon-yeri", 700); // sığmıyor → şerit
    expect(u.queryAllByTestId("ogretici-serit-yeri")).toHaveLength(1);
    await bas_(u, "ogretici-ileri");
    expect(u.queryAllByTestId("ogretici-balon-yeri")).toHaveLength(1);
  });

  it("KRİTİK: ACİL DURDUR'dan boş yer yoksa balon çizilmez; şerit ve [Tanıtımdan çık] kalır", async () => {
    acil = [40, 140, 240, 340, 440, 540, 640, 740].map((y) => ({ x: 0, y, w: 1000, h: 60 })); // aralar 40 px: ince şerit de sığmaz
    kaydet(adim("1"));
    const u = await ciz(olcucu);
    await baslat();
    expect(u.queryByTestId("ogretici-balon")).toBeNull();
    await bas_(u, "ogretici-cik");
    expect(tanitimDeposu.acikMi()).toBe(false);
  });

  it("şerit uygulamanın üstünde kendi yüksekliği kadar yer açar (başlığı örtmez); balon şeridin altında kalır", async () => {
    hedefOlcumu = { x: 0, y: 700, w: 1000, h: 60 };
    kaydet(adim("1", { hedef: "h", beklenen: "hedef" }));
    const u = await ciz(olcucu);
    await baslat();
    await boyutla(u, "ogretici-tanitim-seridi", 96);
    const bosluk = u.getByTestId("ogretici-ust-bant").children[0] as unknown as { props: { style: { height: number } } };
    expect(bosluk.props.style.height).toBe(96);
    expect(balonKutusu(u, 180).y).toBeGreaterThanOrEqual(96);
  });

  it("bölümsüz açık kalmış tanıtım: balon yok, şerit ve çıkış var (şerit ⟺ geçit kuralı)", async () => {
    kaydet(adim("1"));
    const u = await ciz(olcucu);
    await act(async () => void tanitimDeposu.ac(null));
    expect(u.queryByTestId("ogretici-balon")).toBeNull();
    await bas_(u, "ogretici-cik");
    expect(tanitimDeposu.acikMi()).toBe(false);
  });

  it("katman sırası: açık pencerelerin (RN-web Modal 9999) üstünde, kayan ACİL DURDUR'un ALTINDA", () => {
    expect(OGRETICI_WEB_KATMANI).toBeGreaterThan(9999);
    expect(OGRETICI_WEB_KATMANI).toBeLessThan(GES_WEB_KATMAN);
  });
});

describe("DA-43 (INC-E-40 (2)): vurgulanan düğme SOLUK (model paketi kurulu değil)", () => {
  const KAPALI = "Bu düğme şimdi kapalı. İleri'ye basıp sürdürün.";
  it("KRİTİK SIRA: durum sonradan gelir → bir anlık soluklukta düğme çıkmaz; kalıcıysa [İleri] ve nedeni çıkar, adım geçilir", async () => {
    kaydet(adim("1", { hedef: "h", beklenen: "hedef" }), adim("2", { hedef: "h2", beklenen: "hedef" }));
    const u = await ciz(olcucu);
    await baslat();
    expect(u.queryAllByTestId("ogretici-ileri")).toHaveLength(0);
    kapali = true; // hazırlık envanteri kart çizildikten sonra okunur
    await olcumBekle();
    expect([u.queryAllByTestId("ogretici-ileri").length, u.queryAllByText(KAPALI).length]).toEqual([0, 0]);
    kapali = false;
    await olcumBekle(5);
    expect(u.queryAllByTestId("ogretici-ileri")).toHaveLength(0);
    kapali = true;
    await olcumBekle(5);
    await act(async () => void o!.yanlis());
    expect(u.queryAllByText(KAPALI)).toHaveLength(1);
    expect(u.queryAllByTestId("ogretici-suraya")).toHaveLength(0); // "Şuraya dokunun" basılamayan düğmeyi istemez
    expect(u.queryAllByTestId("ogretici-vurgu")).toHaveLength(1);
    await bas_(u, "ogretici-ileri");
    expect(o!.adim?.id).toBe("2");
  });

  it("KARŞIT: [İleri] ile geçilen adımda ve hiç çizilmeyen öğede bu yazı çıkmaz", async () => {
    kapali = true;
    kaydet(adim("1", { hedef: "h" }), adim("2", { hedef: "h2", beklenen: "hedef" }));
    const u = await ciz(olcucu);
    await baslat();
    await olcumBekle(5);
    expect(u.queryAllByText(KAPALI)).toHaveLength(0);
    hedefOlcumu = undefined;
    await bas_(u, "ogretici-ileri");
    await olcumBekle(5);
    expect([u.queryAllByTestId("ogretici-ileri").length, u.queryAllByText(KAPALI).length]).toEqual([1, 0]);
  });
});

describe("(6) hedef görünür alan dışında / açık pencerede", () => {
  it("KRİTİK (PLT-4): hedef aşağıdaysa bir kez kaydırılır, görünene dek karartma yok; kullanıcı geri kaydırınca yeniden çekilmez", async () => {
    hedefOlcumu = { x: 400, y: 1000, w: 200, h: 60 };
    kaydet(adim("1", { hedef: "h", beklenen: "hedef" }));
    const u = await ciz(olcucu);
    await baslat();
    expect(kaydir.mock.calls).toEqual([["h"]]);
    expect(u.queryByTestId("ogretici-karartma")).toBeNull();
    expect(u.queryByTestId("ogretici-vurgu")).toBeNull();
    expect(u.queryByTestId("ogretici-balon")).not.toBeNull();
    hedefOlcumu = HEDEF;
    await olcumBekle();
    expect(u.queryByTestId("ogretici-vurgu")).not.toBeNull();
    hedefOlcumu = { x: 400, y: 1000, w: 200, h: 60 };
    await olcumBekle();
    expect(kaydir).toHaveBeenCalledTimes(1);
  });

  it("KRİTİK: karartma ve balon TANITIM şeridinin ALTINDA başlar — hedef nerede olursa olsun şerit ve [Tanıtımdan çık] örtülmez", async () => {
    kaydet(adim("1", { hedef: "h", beklenen: "hedef" }));
    const u = await ciz(olcucu);
    await baslat();
    const serit = 44; // `touch.min` — şeridin ölçülmeden önceki en az yüksekliği
    for (const y of [60, 160, 260, 420, 700]) {
      hedefOlcumu = { x: 0, y, w: 1000, h: 60 };
      await olcumBekle();
      const ustler = u.getAllByTestId("ogretici-karartma").map((k) => StyleSheet.flatten(k.props.style).top as number);
      expect(Math.min(...ustler)).toBeGreaterThanOrEqual(serit);
      expect(balonKutusu(u, 180).y).toBeGreaterThanOrEqual(serit);
    }
  });

  it("KRİTİK (INC-A-67): ekranda görünen ama sabit çubuğun ARKASINDAKİ hedef de kaydırılır — adım başına bir kez", async () => {
    ortulu = true;
    kaydet(adim("1", { hedef: "h", beklenen: "hedef" }));
    await ciz(olcucu);
    await baslat();
    await olcumBekle(3);
    expect(kaydir.mock.calls).toEqual([["h"]]);
  });

  it("görünen hedef kaydırılmaz", async () => {
    kaydet(adim("1", { hedef: "h", beklenen: "hedef" }));
    await ciz(olcucu);
    await baslat();
    expect(kaydir).not.toHaveBeenCalled();
  });

  it("KRİTİK (PLT-5): hedefi içermeyen pencere açıkken karartma / vurgu yok, balon pencerenin düğmesinden kaçar; hedef penceredeyse vurgulanır", async () => {
    kaydet(adim("1", { hedef: "h", beklenen: "hedef" }));
    const u = await ciz(olcucu);
    await baslat();
    expect(u.queryAllByTestId("ogretici-karartma").length).toBeGreaterThan(0);
    const dugme: Dikdortgen = { x: 450, y: 640, w: 120, h: 48 };
    pencere = { hedefIcinde: false, dugmeler: [dugme] };
    await olcumBekle();
    expect(u.queryAllByTestId("ogretici-karartma")).toHaveLength(0);
    expect(u.queryByTestId("ogretici-vurgu")).toBeNull();
    expect(kesisir(balonKutusu(u, 180), dugme)).toBe(false);
    pencere = { hedefIcinde: true, dugmeler: [] };
    await olcumBekle();
    expect(u.queryByTestId("ogretici-vurgu")).not.toBeNull();
  });

  it("KRİTİK (göz R2-3): adım, kapanmakta olan pencerenin («Tanıtımlar») üstünde başlarsa balon onu bekler, doğrudan yerine çizilir", async () => {
    pencere = { hedefIcinde: false, dugmeler: [] };
    kaydet(adim("1", { hedef: "h" }));
    const u = await ciz(olcucu);
    await baslat();
    expect(u.queryByTestId("ogretici-balon-yeri")).toBeNull();
    expect(u.queryByTestId("ogretici-serit-yeri")).toBeNull();
    for (const h of [60, 72, 84]) await boyutla(u, "ogretici-tanitim-seridi", h); // şeridin boyu gelince ölçüm hemen yinelenir: bekleme kısalmaz
    expect(u.queryByTestId("ogretici-balon-yeri")).toBeNull();
    pencere = null;
    await olcumBekle();
    expect(u.queryByTestId("ogretici-vurgu")).not.toBeNull();
    expect(kesisir(balonKutusu(u, 180), HEDEF)).toBe(false);
  });

  it("KARŞIT: pencere kapanmazsa (kullanıcı yanıtlayacak) balon ~1 sn'de gelir; hedefsiz adım ve hedefi içeren pencere hiç beklemez", async () => {
    pencere = { hedefIcinde: false, dugmeler: [] };
    kaydet(adim("1", { hedef: "h" }), adim("2"), adim("3", { hedef: "h" }));
    const u = await ciz(olcucu);
    await baslat();
    await olcumBekle(2);
    expect(u.queryByTestId("ogretici-balon-yeri")).toBeNull();
    await olcumBekle();
    await bas_(u, "ogretici-ileri");
    expect(u.queryByTestId("ogretici-balon-yeri")).not.toBeNull();
    pencere = { hedefIcinde: true, dugmeler: [] };
    await bas_(u, "ogretici-ileri");
    expect(u.queryByTestId("ogretici-balon-yeri")).not.toBeNull();
  });

  it("KARŞIT: adım, hedefi içeren pencere açıkken başlarsa balon beklemez", async () => {
    pencere = { hedefIcinde: true, dugmeler: [] };
    kaydet(adim("1", { hedef: "h" }));
    const u = await ciz(olcucu);
    await baslat();
    expect(u.queryByTestId("ogretici-vurgu")).not.toBeNull();
    expect(u.queryByTestId("ogretici-balon-yeri")).not.toBeNull();
  });

  it("KRİTİK (DG-5): hedef ≈ 1 sn boyunca ekranda yoksa [İleri] çıkar (takılma yok); sonradan gelirse yine dokunuş beklenir", async () => {
    hedefOlcumu = undefined;
    kaydet(adim("1", { hedef: "h", beklenen: "hedef" }), adim("2"));
    const u = await ciz(olcucu);
    await baslat();
    await olcumBekle();
    expect(u.queryByTestId("ogretici-ileri")).toBeNull(); // ekran henüz açılıyor olabilir
    await olcumBekle();
    expect(u.queryByTestId("ogretici-ileri")).not.toBeNull();
    hedefOlcumu = HEDEF;
    await olcumBekle();
    expect(u.queryByTestId("ogretici-ileri")).toBeNull();
    hedefOlcumu = undefined;
    await olcumBekle(3);
    await bas_(u, "ogretici-ileri");
    expect(o!.durum.adim).toBe(1);
  });
});

describe("`tamam` / `yap` — adım örnek kartın durumuyla ilerler", () => {
  const seansli = () => kaydet(adim("1", { hedef: "h", beklenen: "hedef", tamam: (d) => d.seans !== null }), adim("2"), adim("3"));
  const seansBaslat = () => act(async () => void tanitimDeposu.yanitla("POST", "/session/start", { duration_minutes: 5 }));

  it("KRİTİK: öğeye dokunmak tek başına ilerletmez (dinlenmez), seans başlayınca ilerler; geri dönünce kendiliğinden atlanmaz, [İleri] vardır", async () => {
    seansli();
    const u = await ciz(olcucu);
    await baslat();
    expect(dinlenen).toEqual([]);
    expect(u.queryByTestId("ogretici-ileri")).toBeNull();
    await seansBaslat();
    expect(o!.durum.adim).toBe(1);
    await bas_(u, "ogretici-geri");
    expect(o!.durum.adim).toBe(0);
    await olcumBekle(2);
    expect(o!.durum.adim).toBe(0);
    await bas_(u, "ogretici-ileri");
    expect(o!.durum.adim).toBe(1);
  });

  it("[Benim yerime yap]: adımın kendi işi varsa o yapılır (öğeye basılmaz); yoksa öğeye basılır", async () => {
    kaydet(adim("1", { hedef: "h", beklenen: "hedef", yap, tamam: (d) => d.seans !== null }), adim("2", { hedef: "h2", beklenen: "hedef" }));
    const u = await ciz(olcucu);
    await baslat();
    await act(async () => [1, 2, 3].forEach(() => o!.yanlis()));
    await bas_(u, "ogretici-benim-yerime");
    expect(yap).toHaveBeenCalledTimes(1);
    expect(bas).not.toHaveBeenCalled();
    expect(o!.durum.adim).toBe(1);
    expect(dinlenen).toEqual(["h2"]);
    await act(async () => [1, 2, 3].forEach(() => o!.yanlis()));
    await bas_(u, "ogretici-benim-yerime");
    expect(bas).toHaveBeenCalledWith("h2");
    expect(o!.durum.adim).toBe(1); // dokunuş dinleyicisi ilerletir
  });

  it("yanlış dokunuşta ok hedefin YÖNÜNE bakar", async () => {
    kaydet(adim("1", { hedef: "h", beklenen: "hedef" }));
    const u = await ciz(olcucu);
    hedefOlcumu = { x: 0, y: 100, w: 1000, h: 60 }; // balon altta → ok yukarı
    await baslat();
    await act(async () => o!.yanlis());
    expect(u.getByTestId("ogretici-suraya").props.children).toBe("Şuraya dokunun ↑");
    hedefOlcumu = { x: 0, y: 700, w: 1000, h: 60 };
    await olcumBekle();
    expect(u.getByTestId("ogretici-suraya").props.children).toBe("Şuraya dokunun ↓");
    hedefOlcumu = { x: 100, y: 300, w: 100, h: 60 }; // balon hedefin sağında
    await olcumBekle();
    expect(u.getByTestId("ogretici-suraya").props.children).toBe("Şuraya dokunun ←");
    hedefOlcumu = { x: 800, y: 300, w: 100, h: 60 };
    await olcumBekle();
    expect(u.getByTestId("ogretici-suraya").props.children).toBe("Şuraya dokunun →");
  });

  it.each([
    ["mandal", "ACİL DURDUR KİLİTLİ — yeni başlatma kapalı"],
    ["teyitsiz", "⚠️ ACİL DURDURMA DOĞRULANAMADI"],
  ] as const)("«ÖRNEK» uyarı kartı (%s): gerçek güvenlik metni, etiketli ve dokunulamaz; gerçek durum değişmez", async (ornek, baslik) => {
    kaydet(adim("1", { ornek }));
    const u = await ciz(olcucu);
    await baslat();
    const kart = u.getByTestId(`ogretici-ornek-${ornek}`);
    expect(kart.props.pointerEvents).toBe("none");
    expect(within(kart).getByText("ÖRNEK")).toBeTruthy();
    expect(within(kart).getByText(baslik)).toBeTruthy();
  });
});

it("KRİTİK (INC-A-69 (3)): balonun söz ettiği öteki öğe (`goster`) karartmanın altında KALMAZ; vurgu yalnız hedefte", async () => {
  const DEGERLER: Dikdortgen = { x: 100, y: 500, w: 300, h: 80 };
  kaydet(adim("1", { hedef: "h", goster: ["degerler"] }), adim("2", { hedef: "h" }));
  const u = await ciz({ ...olcucu, olc: (h) => (h === "degerler" ? DEGERLER : HEDEF) });
  await baslat();
  await olcumBekle();
  const ortulen = () => u.getAllByTestId("ogretici-karartma").map((k) => StyleSheet.flatten(k.props.style) as { left: number; top: number; width: number; height: number })
    .some((s) => kesisir({ x: s.left, y: s.top, w: s.width, h: s.height }, DEGERLER));
  expect(ortulen()).toBe(false);
  expect(u.getAllByTestId("ogretici-vurgu")).toHaveLength(1);
  await bas_(u, "ogretici-ileri");
  await olcumBekle();
  expect(ortulen()).toBe(true); // karşıt: söz edilmeyen öğe karartılır
});
