// Author: mertaygn, cglrgrkn
/**
 * DA-26 (INC-D-82 K-d62) — telefon bildirimine dokununca ilgili ekran açılır (önce yalnız uygulama öne geliyordu; `dokunmaDinle`nin çağıranı yoktu).
 * GERÇEK: useBildirimDokunma, dokunmaDinle, AppNavProvider, access. Sahte: telefonun bildirim modülü.
 */
import React from "react";
import { act, renderHook } from "@testing-library/react-native";
import { AppNavProvider, useAppNav } from "@/context/AppNavContext";
import type { UserMode } from "@/context/UserModeContext";
import { useBildirimDokunma } from "@/hooks/useBildirimDokunma";
import { tanitimDeposu, type TanitimDili } from "@/ogretici/tanitimKarti";
import { __koprusuSifirla, type ExpoBildirimModulu } from "@/services/bildirimKoprusu";

let dokun: (hedef: string) => void;
let sayac = 0;
const birak = jest.fn();
const yanit = (hedef: string) => ({ notification: { date: ++sayac, request: { identifier: "pemf-x", content: { data: { hedef } } } } });
const modul = (bekleyen: unknown = null) => ({
  addNotificationResponseReceivedListener: (fn: (y: unknown) => void) => {
    dokun = (h) => act(() => fn(yanit(h)));
    return { remove: birak };
  },
  getLastNotificationResponse: () => bekleyen,
}) as unknown as ExpoBildirimModulu;

function kur(profil: UserMode, mod: ExpoBildirimModulu | null = modul()) {
  const git = jest.fn();
  const acildi = jest.fn();
  const h = renderHook(() => {
    useBildirimDokunma(profil, acildi, mod);
    return useAppNav();
  }, { wrapper: ({ children }) => <AppNavProvider navigateTo={git} profil={profil}>{children}</AppNavProvider> });
  return { git, acildi, h };
}

beforeEach(() => { __koprusuSifirla(); birak.mockClear(); });

it("seans / güvenlik haberi → Seans; yeni eşleşme → Ayarlar'ın bağlantı bölümü; analiz hazır → Geçmiş'te yapay zekâ kayıtları", () => {
  const { git, acildi, h } = kur("veterinarian");
  expect(git).not.toHaveBeenCalled();
  dokun("kontrol");
  expect(git.mock.calls).toEqual([["control"]]);
  expect([h.result.current.ayarBolumuIstegiOku!(), h.result.current.gecmisIstegiOku!()]).toEqual([null, null]);
  dokun("eslesme");
  expect([h.result.current.ayarBolumuIstegiOku!(), h.result.current.gecmisIstegiOku!()]).toEqual(["baglanti", null]);
  dokun("gecmis");
  expect(h.result.current.gecmisIstegiOku!()).toBe("yapayZeka");
  dokun("gecmis"); // aynı hedefe ikinci dokunuş da açar
  expect(git.mock.calls).toEqual([["control"], ["settings"], ["gecmis"], ["gecmis"]]);
  expect(acildi.mock.calls).toEqual(git.mock.calls);
  h.unmount();
  expect(birak).toHaveBeenCalledTimes(1);
});

it("KRİTİK: ev sahibinde Seans ekranı AÇILMAZ (profil izolasyonu); kendi geçmişi açılır", () => {
  const { git, acildi } = kur("pet_owner");
  dokun("kontrol");
  expect(git).not.toHaveBeenCalled();
  expect(acildi).not.toHaveBeenCalled();
  dokun("gecmis");
  expect(git.mock.calls).toEqual([["gecmis"]]);
});

it("KRİTİK (sıra): uygulama kapalıyken dokunulan bildirim, profil seçilip gezinme kurulunca açılır", () => {
  expect(kur("veterinarian", modul(yanit("gecmis"))).git.mock.calls).toEqual([["gecmis"]]);
});

it("KRİTİK (sıra): tanıtım açıkken ders bozulmaz; tanıtım kapanınca hedef açılır", () => {
  const { git } = kur("veterinarian");
  const birakSerit = tanitimDeposu.seridiBagla();
  act(() => { expect(tanitimDeposu.ac(null, { ornekHastaAdi: "Pamuk", ornekTur: "Kedi", ornekIrk: "", ornekSahip: "" } as TanitimDili)).toBeNull(); });
  dokun("kontrol");
  expect(git).not.toHaveBeenCalled();
  act(() => birakSerit());
  expect(git.mock.calls).toEqual([["control"]]);
});

it("bildirim gösterilemeyen kurulumda (web) sessizdir", () => {
  expect(kur("veterinarian", null).git).not.toHaveBeenCalled();
});
