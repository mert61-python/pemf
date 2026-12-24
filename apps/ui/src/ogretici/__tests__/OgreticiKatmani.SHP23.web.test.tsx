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
import { act, render } from "@testing-library/react-native";
import { OgreticiProvider, useOgretici } from "@/ogretici/OgreticiContext";
import { OgreticiKatmani, acilDurdurEtiketiMi, webOlcucu } from "@/ogretici/OgreticiKatmani";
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
      baslik: "x",
      adimlar: [
        { id: "1", ekran: null, hedef: null, metin: () => i18n.t("ogretici.serit"), beklenen: "ileri" },
        { id: "2", ekran: null, hedef: "hedef-web", metin: () => i18n.t("ogretici.cik"), beklenen: "hedef" },
        { id: "3", ekran: null, hedef: null, metin: () => i18n.t("ogretici.atla"), beklenen: "ileri" },
      ],
    });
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
