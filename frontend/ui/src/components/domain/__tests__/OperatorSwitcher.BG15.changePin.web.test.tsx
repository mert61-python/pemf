/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * BG15 — PIN değiştirmenin yolu «Bu cihaza kaydol»un içinde saklıydı; telefonda görünen ad kutusu boş geliyordu. Oturumdaki hesap cihazda
 * kayıtlıysa pencerede ayrı bir «PIN'i Değiştir» yolu var: şimdiki PIN baştan sorulur, ad dolu gelir. Liste sonradan gelebilir.
 * 2.4.5 #43 — şimdiki PIN yanlışken «zaten kayıtlı, mevcut PIN'inizi girin» yazıyordu (girilmişti); ikinci kutunun adı da yalnız «PIN»di.
 * GERÇEK: AuthProvider, OperatorProvider, OperatorSwitcher, apiClient. SAHTE: fetch, Supabase istemcisi.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/services/supabaseAuth", () => require("../../../context/__tests__/operatorRig").supabaseSahte("dr.a@klinik.com"));

import React from "react";
import i18n from "i18next";
import { AuthProvider } from "@/context/AuthContext";
import { OperatorProvider } from "@/context/OperatorContext";
import { OperatorSwitcher } from "@/components/domain/OperatorSwitcher";
import { Sahne, cipEtiketi, sahteSunucu, type Istek } from "../../../context/__tests__/operatorRig";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const B = { email: "dr.b@klinik.com", display_name: "Dr B" };
let s: Sahne;
let calls: Istek[];
let list: unknown[];
let enrollReply: [number, unknown] | undefined;
beforeEach(() => { s = new Sahne(); enrollReply = undefined; });
afterEach(async () => { await s.sok(); });

async function open(operators: unknown[]) {
  list = operators;
  const server = sahteSunucu([], (yol) => (yol === "/operators" ? [200, { ok: true, data: list }] : yol === "/operators/enroll" ? enrollReply : undefined));
  calls = server.kayit;
  global.fetch = server.fetchSahte as unknown as typeof fetch;
  await s.ciz(<AuthProvider><OperatorProvider><OperatorSwitcher kip="veterinarian" /></OperatorProvider></AuthProvider>);
  await s.bosalt(10);
  await s.tikla(cipEtiketi());
  await s.bosalt(10);
}
const value = (key: string) => (s.etiket(T(key)) as HTMLInputElement).value;

it("KRİTİK: kayıtlı hesapta «PIN'i Değiştir» ayrı yol; ad dolu, şimdiki PIN baştan istenir ve gönderilir", async () => {
  await open([B, { email: "Dr.A@klinik.com", display_name: "Dr. Ayşe" }]);
  expect(s.varMi(T("hesap.operator.buCihazaKaydol"))).toBe(false);
  await s.tikla(T("hesap.operator.pinDegistirEtiketi"));
  expect(s.metin()).toContain(T("hesap.operator.pinDegistirAciklama", { email: "dr.a@klinik.com" }));
  expect(s.metin()).not.toContain(T("hesap.operator.buCihazaKaydol"));
  expect(value("hesap.operator.gorunenAd")).toBe("Dr. Ayşe");
  await s.yaz(T("hesap.operator.mevcutPin"), "111111");
  expect(s.varMi(T("hesap.operator.pin"))).toBe(false); // hangi PIN olduğu kutunun adında yazar
  await s.yaz(T("hesap.operator.yeniPin"), "222222");
  await s.tikla(T("hesap.operator.pinDegistirEtiketi"));
  await s.bosalt(10);
  expect(calls.filter((c) => c.yol === "/operators/enroll").map((c) => c.govde)).toEqual([
    { email: "dr.a@klinik.com", display_name: "Dr. Ayşe", pin: "222222", eski_pin: "111111" },
  ]);
});

it("kayıtlı olmayan hesapta yol «Bu cihaza kaydol» olarak kalır; şimdiki PIN sorulmaz", async () => {
  await open([B]);
  expect(s.varMi(T("hesap.operator.pinDegistirEtiketi"))).toBe(false);
  await s.tikla(T("hesap.operator.buCihazaKaydol"));
  expect(s.varMi(T("hesap.operator.mevcutPin"))).toBe(false);
  expect(value("hesap.operator.gorunenAd")).toBe("");
});

it("KRİTİK #43: şimdiki PIN yanlışsa «Mevcut PIN hatalı» yazar; yeni PIN durur, doğrusu yazılınca değişir", async () => {
  await open([{ email: "dr.a@klinik.com", display_name: "Dr. Ayşe" }]);
  await s.tikla(T("hesap.operator.pinDegistirEtiketi"));
  await s.yaz(T("hesap.operator.mevcutPin"), "999999");
  await s.yaz(T("hesap.operator.yeniPin"), "222222");
  enrollReply = [401, { detail: "wrong" }];
  await s.tikla(T("hesap.operator.pinDegistirEtiketi"));
  await s.bosalt(10);
  expect(s.metin()).toContain(T("hesap.operator.mevcutPinHatali"));
  expect(s.metin()).not.toContain(T("hesap.operator.zatenKayitli"));
  expect(value("hesap.operator.mevcutPin")).toBe("");
  expect(value("hesap.operator.yeniPin")).toBe("222222");
});

it("#43 KARŞIT: hesabın kayıtlı olduğu henüz bilinmiyorken (liste gelmeden) ilk yanıt PIN'i İSTER, «hatalı» demez", async () => {
  await open([]);
  await s.tikla(T("hesap.operator.buCihazaKaydol"));
  await s.yaz(T("hesap.operator.gorunenAd"), "Dr. Ayşe");
  await s.yaz(T("hesap.operator.pin"), "222222");
  enrollReply = [401, { detail: "registered" }];
  await s.tikla(T("hesap.operator.kaydol"));
  await s.bosalt(10);
  expect(s.metin()).toContain(T("hesap.operator.zatenKayitli"));
  expect(s.metin()).not.toContain(T("hesap.operator.mevcutPinHatali"));
  expect(value("hesap.operator.yeniPin")).toBe("222222");
});
