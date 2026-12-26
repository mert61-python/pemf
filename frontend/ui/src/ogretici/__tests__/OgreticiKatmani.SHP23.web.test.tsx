/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) (A:G8.1) — web ölçücüsü (DOM: `data-testid` / ACİL DURDUR etiketi) + klavye (Enter = sonraki, Esc = çık). ACİL DURDUR öğesi
 * hem testID'den ("acil-durdur") hem TR / EN erişilebilirlik etiketinden ("ACİL DURDUR" / "acil durdur" / "EMERGENCY STOP") tanınır.
 */
import * as RN from "react-native";
let mockGercek: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockGercek, gercekSnapshot: mockGercek, donanimBelirsiz: false }),
}));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/components/domain/DilSecimKarti", () => ({ useDilSecimi: () => ({ etkin: "tr", sec: jest.fn(async () => undefined) }) }));
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => ({ isCompact: false }) }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api" } }));

import React from "react";
import i18n from "i18next";
import { act, fireEvent, render } from "@testing-library/react-native";
import { OgreticiProvider, useOgretici } from "@/ogretici/OgreticiContext";
import { OGRETICI_WEB_KATMANI, OgreticiKatmani } from "@/ogretici/OgreticiKatmani";
import { acilDurdurEtiketiMi, pencereAcikMi, webOlcucu } from "@/ogretici/olcucu";
import { bolumKaydet, defteriBosalt } from "@/ogretici/kayit";
import { tanitimDeposu } from "@/ogretici/tanitimKarti";

function oge(attr: Record<string, string>, rect = { left: 10, top: 20, width: 100, height: 40 }) {
  const el = document.createElement("div");
  for (const [k, v] of Object.entries(attr)) el.setAttribute(k, v);
  el.getBoundingClientRect = () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top, toJSON: () => ({}) }) as DOMRect;
  document.body.appendChild(el);
  return el;
}

beforeEach(() => {
  document.body.innerHTML = "";
  RN.Platform.OS = "web";
});

it("INC-A-69 (7) · TD-3: ÇİZİLEN katman açık pencerelerin üstünde sabit durur (onay penceresi açıkken de balon ve [Tanıtımdan çık] görünür)", async () => {
  defteriBosalt();
  bolumKaydet("veterinarian", "masaustu", { id: "k", baslik: () => "k", ekranlar: [], adimlar: [{ id: "k1", ekran: null, hedef: null, metin: () => "m", beklenen: "ileri" }] });
  let ac: ReturnType<typeof useOgretici> = null;
  const Yakala = () => ((ac = useOgretici()), null);
  const u = render(<OgreticiProvider><OgreticiKatmani olcucu={webOlcucu}><Yakala /></OgreticiKatmani></OgreticiProvider>);
  await act(async () => void ac!.baslat("k"));
  expect(RN.StyleSheet.flatten(u.getByTestId("ogretici-katmani").props.style)).toMatchObject({ position: "fixed", zIndex: OGRETICI_WEB_KATMANI });
  await act(async () => ac!.cik());
  u.unmount();
});

describe("SHP-23 (1) web ölçücüsü", () => {
  it("hedef testID ile ölçülür; ekranda yoksa undefined, gizliyse (0×0) null", () => {
    oge({ "data-testid": "ana-yeni-seans" });
    oge({ "data-testid": "gizli" }, { left: 0, top: 0, width: 0, height: 0 });
    expect(webOlcucu.olc("ana-yeni-seans")).toEqual({ x: 10, y: 20, w: 100, h: 40 });
    expect(webOlcucu.olc("yok")).toBeUndefined();
    expect(webOlcucu.olc("gizli")).toBeNull();
    expect(webOlcucu.ekran()).toEqual({ x: 0, y: 0, w: window.innerWidth, h: window.innerHeight });
  });

  it("KRİTİK: ACİL DURDUR öğeleri testID'den VE TR / EN etiketten bulunur; öteki öğeler sayılmaz", () => {
    oge({ "data-testid": "acil-durdur-cubugu" });
    oge({ "aria-label": "Tüm bobinleri acil durdur" });
    oge({ "aria-label": "ACİL DURDUR" });
    oge({ "aria-label": "EMERGENCY STOP all coils" });
    oge({ "data-testid": "menu-control", "aria-label": "Seans" });
    expect(webOlcucu.acilDurdurlar()).toHaveLength(4);
    expect(acilDurdurEtiketiMi("Seansı durdur")).toBe(false);
  });

  it("hedef dokunuşu belge düzeyinde yakalanır (öğe önce kendi işini yapar); bırakınca dinlemez; 'bas' öğeyi tıklar", () => {
    jest.useFakeTimers();
    try {
      const el = oge({ "data-testid": "hedef" });
      const ic = document.createElement("span");
      el.appendChild(ic);
      const f = jest.fn();
      const birak = webOlcucu.dokunusDinle("hedef", f);
      ic.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      expect(f).not.toHaveBeenCalled(); // aynı tıklamada değil — öğenin kendi işinden SONRA
      jest.runOnlyPendingTimers();
      expect(f).toHaveBeenCalledTimes(1);
      document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      jest.runOnlyPendingTimers();
      expect(f).toHaveBeenCalledTimes(1);
      birak();
      ic.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      jest.runOnlyPendingTimers();
      expect(f).toHaveBeenCalledTimes(1);
      const tik = jest.fn();
      el.addEventListener("click", tik);
      expect(webOlcucu.bas("hedef")).toBe(true);
      expect(tik).toHaveBeenCalledTimes(1);
      expect(webOlcucu.bas("yok")).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("INC-A-62 (6) açık pencere (RN-web Modal: aria-modal) + kaydırma", () => {
  it("pencere yoksa null; açıkken hedefin pencerede olup olmadığı ve görünen düğmeleri verir; iç içe pencerede ÜSTTEKİ", () => {
    expect(webOlcucu.pencere("hedef")).toBeNull();
    expect(pencereAcikMi()).toBe(false);
    const p = oge({ "aria-modal": "true" });
    const dugme = oge({ role: "button", "data-testid": "onayla" }, { left: 5, top: 6, width: 90, height: 44 });
    const gizli = oge({ role: "button" }, { left: 0, top: 0, width: 0, height: 0 });
    p.append(dugme, gizli);
    oge({ "data-testid": "disarida" });
    expect(pencereAcikMi()).toBe(true);
    expect(webOlcucu.pencere("onayla")).toEqual({ hedefIcinde: true, dugmeler: [{ x: 5, y: 6, w: 90, h: 44 }] });
    expect(webOlcucu.pencere("disarida")!.hedefIcinde).toBe(false);
    expect(webOlcucu.pencere(null)!.hedefIcinde).toBe(false);
    oge({ "aria-modal": "true" }); // üstte ikinci pencere
    expect(webOlcucu.pencere("onayla")).toEqual({ hedefIcinde: false, dugmeler: [] });
  });

  it("KRİTİK: kaydir öğeyi KAYAN kapsayıcısının ortasına getirir; kesen kabuğu İTMEZ (başlık şeridin altında kalmaz); öğe yoksa sessiz", () => {
    const kutu = (stil: string, top: number, height: number) => {
      const e = document.createElement("div");
      e.style.cssText = stil;
      e.getBoundingClientRect = () => ({ top, height }) as DOMRect;
      return e;
    };
    const kabuk = kutu("overflow-y: hidden", 0, 768);
    const dis = kutu("overflow-y: scroll", 100, 600);
    const duz = kutu("", 0, 5000);
    const ic = kutu("overflow-y: auto", 200, 400);
    const el = oge({ "data-testid": "asagida" }, { left: 0, top: 900, width: 100, height: 40 });
    [kabuk, dis, duz, ic, el].reduce((ust, alt) => (ust.appendChild(alt), alt));
    document.body.appendChild(kabuk);
    ic.scrollTop = 50;
    webOlcucu.kaydir("asagida");
    expect([ic, duz, dis, kabuk].map((e) => e.scrollTop)).toEqual([50 + 920 - 400, 0, 920 - 400, 0]);
    expect(() => webOlcucu.kaydir("yok")).not.toThrow();
  });
});

describe("SHP-23 (1) klavye (web) + [Benim yerime yap] tıklaması", () => {
  let o: ReturnType<typeof useOgretici> = null;
  function Yakala() {
    o = useOgretici();
    return null;
  }
  beforeEach(() => {
    defteriBosalt();
    tanitimDeposu.kapat("kullanici");
    bolumKaydet("veterinarian", "masaustu", {
      id: "k",
      baslik: () => "x", ekranlar: [],
      adimlar: [
        { id: "1", ekran: null, hedef: null, metin: () => i18n.t("ogretici.serit"), beklenen: "ileri" },
        { id: "2", ekran: null, hedef: "hedef-web", metin: () => i18n.t("ogretici.cik"), beklenen: "hedef" },
        { id: "3", ekran: null, hedef: null, metin: () => i18n.t("ogretici.atla"), beklenen: "ileri" },
      ],
    });
  });

  const tus = (key: string) => act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key })));

  it("KRİTİK (INC-A-62 (6) PLT-5): pencere açıkken Esc tanıtımı KAPATMAZ (yalnız pencereyi); pencere kapanınca kapatır", async () => {
    render(<OgreticiProvider><Yakala /><OgreticiKatmani /></OgreticiProvider>);
    await act(async () => void o!.baslat("k"));
    const p = oge({ "aria-modal": "true" });
    await tus("Escape");
    expect(tanitimDeposu.acikMi()).toBe(true);
    p.remove();
    await tus("Escape");
    expect(tanitimDeposu.acikMi()).toBe(false);
  });

  it.each(["button", "input"])("odak bir düğme / kutudayken (%s) Enter adımı atlatmaz — o öğenin kendi işidir", async (tur) => {
    render(<OgreticiProvider><Yakala /><OgreticiKatmani /></OgreticiProvider>);
    await act(async () => void o!.baslat("k"));
    const el = tur === "button" ? oge({ role: "button", tabindex: "0" }) : document.body.appendChild(document.createElement("input"));
    (el as HTMLElement).focus();
    expect(document.activeElement).toBe(el);
    await tus("Enter");
    expect(o!.durum.adim).toBe(0);
    (el as HTMLElement).blur();
    await tus("Enter");
    expect(o!.durum.adim).toBe(1);
  });

  it("örnek metinli adımda [İleri] / Enter kutu BOŞSA örneği yazar; kullanıcının yazdığına, kutu olmayan ya da ekranda olmayan hedefe dokunmaz", async () => {
    const kutu = (id: string, deger = "") => {
      const el = document.createElement("input");
      el.setAttribute("data-testid", id);
      el.value = deger;
      document.body.appendChild(el);
      return el;
    };
    const adim = (id: string, ek: object) => ({ id, ekran: null, hedef: id, metin: () => id, beklenen: "ileri" as const, yaz: () => "Mia", ...ek });
    const [bos, dolu, yazisiz] = [kutu("bos"), kutu("dolu", "Karabaş"), kutu("yazisiz")];
    const duz = oge({ "data-testid": "duz" });
    const degisti = jest.fn();
    bos.addEventListener("input", degisti);
    bolumKaydet("veterinarian", "masaustu", {
      id: "Y", baslik: () => "Y", ekranlar: [], adimlar: [adim("bos", {}), adim("dolu", {}), adim("yazisiz", { yaz: undefined }), adim("duz", {}), adim("yok", {}), adim("hedefsiz", { hedef: null })],
    });
    const u = render(<OgreticiProvider><Yakala /><OgreticiKatmani /></OgreticiProvider>);
    await act(async () => void o!.baslat("Y"));
    await act(async () => void fireEvent.press(u.getByTestId("ogretici-ileri")));
    expect([bos.value, degisti.mock.calls.length]).toEqual(["Mia", 1]);
    for (let i = 1; i < 6; i += 1) await tus("Enter");
    expect([dolu.value, yazisiz.value, duz.textContent]).toEqual(["Karabaş", "", ""]);
    expect(o!.durum.bolum).toBeNull(); // hiçbiri adımı durdurmadı
  });

  it("Enter = sonraki (dokunuş adımında değil); Esc = tanıtımdan çık; 3 yanlıştan sonra [Benim yerime yap] öğeyi TIKLAR", async () => {
    const hedef = oge({ "data-testid": "hedef-web" });
    const u = render(
      <OgreticiProvider>
        <Yakala />
        <OgreticiKatmani />
      </OgreticiProvider>,
    );
    await act(async () => {
      o!.baslat("k");
    });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    });
    expect(o!.durum.adim).toBe(1);
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    });
    expect(o!.durum.adim).toBe(1); // dokunuş adımında Enter ilerletmez
    await act(async () => {
      o!.yanlis();
      o!.yanlis();
      o!.yanlis();
    });
    const tik = jest.fn();
    hedef.addEventListener("click", tik);
    await act(async () => {
      u.getByTestId("ogretici-benim-yerime").props.onClick?.();
      (u.getByTestId("ogretici-benim-yerime").props.onPress as (() => void) | undefined)?.();
    });
    expect(tik).toHaveBeenCalled();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(o!.durum.adim).toBe(2); // dokunuş dinleyicisi ilerletti
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    });
    expect(o!.durum.adim).toBe(2);
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(o!.durum.bolum).toBeNull();
    expect(tanitimDeposu.acikMi()).toBe(false);
  });
});
