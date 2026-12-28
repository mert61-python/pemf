// Author: mertaygn, cglrgrkn
/**
 * INC-D-81 (1) (Y731 · Y221, D:G6c) — bildirim izni kartının düğmeleri telefonun KENDİ penceresini ("İzin ver") ya da ayarlarını
 * ("Ayarları aç") açar; o pencere uygulamanın ACİL DURDUR'unu ÖRTER ve uygulama onu kapatamaz. Bu yüzden bobinler sürülürken ya da
 * durumları bilinmezken düğme YOK: Seans ekranında kart hiç çizilmez, Ayarlar'da nedeni yazılır. Tanıtımda kart iki yerde de yok.
 */
let mockCanli: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCanli }));
let mockModul = false;
jest.mock("@/services/moduller", () => ({ useModulSuruyor: () => mockModul }));
/** Düğmenin çizildiği HER an (etiketiyle): `rerender` dönmeden kalkan ama bir çizim geciken düğmeyi de görür. */
const mockDugmeCizimi: string[] = [];
jest.mock("@/components/ui/Button", () => {
  const { Button } = jest.requireActual("@/components/ui/Button");
  const { createElement } = jest.requireActual("react");
  return { Button: (p: { label: string }) => { mockDugmeCizimi.push(p.label); return createElement(Button, p); } };
});

import React from "react";
import { act, render } from "@testing-library/react-native";
import i18n from "i18next";
import { BildirimIzinKarti } from "@/components/bildirim/BildirimIzinKarti";
import { yerelTeyitsizDuyur } from "@/services/acilDurdurNedenleri";
import type { ExpoBildirimModulu } from "@/services/bildirimKoprusu";
import trBildirim from "@/i18n/tr/bildirim.json";
import enBildirim from "@/i18n/en/bildirim.json";

const mod = (durum: Record<string, unknown>) => ({ getPermissionsAsync: async () => durum }) as unknown as ExpoBildirimModulu;
const SORULMADI = mod({ granted: false, status: "undetermined", canAskAgain: true });
const REDDEDILDI = mod({ status: "denied", canAskAgain: false });
const bosta = () => ({
  wsConnected: true, haveRealData: true, donanimBelirsiz: false,
  snapshot: { stm: "online", activeTreatment: { isActive: false }, coils: [{ id: 1, running: false }] },
});
const SURUS: [string, () => void][] = [
  ["seans sürüyor", () => { mockCanli.snapshot = { ...bosta().snapshot, activeTreatment: { isActive: true } }; }],
  ["kayıtsız bobin çalışıyor", () => { mockCanli.snapshot = { ...bosta().snapshot, coils: [{ id: 3, running: true }] }; }],
  ["kartın durumu belirsiz", () => { mockCanli.donanimBelirsiz = true; }],
  ["durdurma teyitsiz", () => { mockCanli.snapshot = { ...bosta().snapshot, estopTeyit: { teyitli: false, calisiyordu: true } }; }],
  ["geliştirici modülü sürüyor", () => { mockModul = true; }],
  // DA-25 (INC-D-83 DG-3 / GUV-2): çubuk "teyitsiz" diye ekrandayken izin penceresi onun üstüne açılıyordu.
  ["bu telefondaki basış doğrulanamadı", () => { act(() => yerelTeyitsizDuyur(CUBUK, true)); }],
];
const CUBUK = {};
const DUGMELER = () => [i18n.t("bildirim.izin.dugme"), i18n.t("ai.izin.ayarlariAc")];

async function ciz(m: ExpoBildirimModulu, seansEkrani: boolean) {
  const u = render(<BildirimIzinKarti mod={m} seansEkrani={seansEkrani} />);
  await act(async () => undefined);
  return u;
}
const dugmeSayisi = (u: Awaited<ReturnType<typeof ciz>>) => DUGMELER().filter((d) => u.queryByText(d) !== null).length;

afterEach(() => { act(() => yerelTeyitsizDuyur(CUBUK, false)); });
beforeEach(() => {
  mockCanli = bosta();
  mockModul = false;
});

describe.each([["sorulmadı", SORULMADI], ["reddedildi", REDDEDILDI]] as const)("izin %s", (_ad, m) => {
  it("sürüş yokken düğme Ayarlar'da var; Seans ekranında kalıcı rette kart HİÇ yok (DA-26: aynı kart tekrar tekrar çıkmaz)", async () => {
    expect(dugmeSayisi(await ciz(m, false))).toBe(1);
    const seans = await ciz(m, true);
    if (m === REDDEDILDI) expect(seans.toJSON()).toBeNull();
    else expect(dugmeSayisi(seans)).toBe(1);
  });

  it.each(SURUS)("KRİTİK: %s → Seans ekranında kart YOK; Ayarlar'da düğmesiz, nedeni yazılı", async (_n, kur) => {
    kur();
    expect((await ciz(m, true)).toJSON()).toBeNull();
    const a = await ciz(m, false);
    expect(dugmeSayisi(a)).toBe(0);
    expect(a.getByText(trBildirim.izin.suruste)).toBeTruthy();
    expect(a.queryByTestId("bildirim-izin-reddedildi")).toBeNull(); // "telefonun ayarlarından açın" da sürüşte söylenmez
  });

  it("KRİTİK (geç gelen veri): sürüş kart çizilmişken başlarsa düğme AYNI çizimde kalkar; bitince geri gelir", async () => {
    for (const yer of m === REDDEDILDI ? [false] : [true, false]) {
      mockCanli = bosta();
      const u = await ciz(m, yer);
      expect(mockDugmeCizimi.length).toBeGreaterThan(0); // ara doğrulama: ölçü düğmenin çizimini görüyor
      SURUS[0][1]();
      mockDugmeCizimi.length = 0;
      u.rerender(<BildirimIzinKarti mod={m} seansEkrani={yer} />);
      expect(dugmeSayisi(u)).toBe(0);
      expect(mockDugmeCizimi).toEqual([]); // DA-60 (G6c-TD-5): sürüş başladıktan sonra düğme BİR KEZ BİLE çizilmedi
      mockCanli = bosta();
      u.rerender(<BildirimIzinKarti mod={m} seansEkrani={yer} />);
      expect(dugmeSayisi(u)).toBe(1);
      expect(u.queryByText(trBildirim.izin.suruste)).toBeNull();
    }
  });

  it("KRİTİK: tanıtım açıkken kart iki ekranda da YOK (gerçek sistem penceresi örnek seansın üstüne açılmaz)", async () => {
    mockCanli.tanitimAcik = true;
    for (const yer of [true, false]) expect((await ciz(m, yer)).toJSON()).toBeNull();
  });

  it.each([["ilk gerçek veri gelmedi", { haveRealData: false }], ["bağlantı yok", { wsConnected: false }]])(
    "KRİTİK (geç gelen veri, DA-24): %s → bobinlerin durduğu bilinmiyor, Seans ekranında kart YOK; Ayarlar'da düğme YOK, nedeni yazar; bağlantı gelince düğme gelir",
    async (_n, d) => {
      Object.assign(mockCanli, d);
      expect((await ciz(m, true)).toJSON()).toBeNull();
      const a = await ciz(m, false);
      expect(dugmeSayisi(a)).toBe(0);
      expect(a.getByTestId("bildirim-izin-baglanti-yok")).toBeTruthy();
      expect(a.getByText(trBildirim.izin.baglantiYok)).toBeTruthy();
      expect(a.queryByTestId("bildirim-izin-reddedildi")).toBeNull();
      mockCanli = bosta();
      a.rerender(<BildirimIzinKarti mod={m} seansEkrani={false} />);
      expect(dugmeSayisi(a)).toBe(1);
      expect(a.queryByTestId("bildirim-izin-baglanti-yok")).toBeNull();
    },
  );

  it.each(["warning", "offline"])("DA-25 (TD-1): kart (USB) kopuk (%s), seans hiç görülmedi → Seans ekranında kart YOK; Ayarlar'da izin verilebilir", async (stm) => {
    mockCanli.snapshot = { ...bosta().snapshot, stm };
    expect((await ciz(m, true)).toJSON()).toBeNull();
    expect(dugmeSayisi(await ciz(m, false))).toBe(1); // kopuk karta ACİL DURDUR da ulaşamaz; çubuk çizilmez → örtülecek bir şey yok
  });
});

it("KRİTİK (K-5): sürüş metni iki dilde nedeni (ACİL DURDUR görünür kalmalı) ve ne zaman izin verilebileceğini söyler", () => {
  expect(trBildirim.izin.suruste).toBe(
    "Bobinler sürülürken ya da durumları bilinmezken izin istenmez — ACİL DURDUR ekranda görünür kalmalı. Bobinlerin durduğu doğrulanınca izin verebilirsiniz.",
  );
  expect(enBildirim.izin.suruste).toBe(
    "Permission is not requested while the coils are being driven or their state is unknown — EMERGENCY STOP must stay visible on screen. You can allow notifications once the coils are confirmed stopped.",
  );
  // DA-23 (PUI-3): teyitsiz durdurmada / kart kopmasında bitecek seans YOKTUR — "seans bitince" denmez.
  expect(trBildirim.izin.suruste + trBildirim.izin.baglantiYok).not.toMatch(/[Ss]eans bitince/);
  expect(enBildirim.izin.suruste).not.toContain("session ends");
});
