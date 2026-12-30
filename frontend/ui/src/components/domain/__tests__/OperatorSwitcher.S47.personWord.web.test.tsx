/**
 * @jest-environment jsdom
 */
/**
 * 2.4.5 #47 · Çip «Operatör seçin» diyordu, uygulamanın kalanı «hekim». Söz profile göredir: klinikte hekim, araştırmada araştırmacı, evde
 * kişi; profili verilmeyen yerde (seans notu penceresi) etkin profil. GERÇEK: AuthProvider, OperatorProvider, OperatorSwitcher, katalog.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/services/supabaseAuth", () => require("../../../context/__tests__/operatorRig").supabaseSahte("dr.a@klinik.com"));

import React from "react";
import i18n from "i18next";
import { AuthProvider } from "@/context/AuthContext";
import { OperatorProvider } from "@/context/OperatorContext";
import { OperatorSwitcher, type Kip } from "@/components/domain/OperatorSwitcher";
import { setActiveProfile } from "@/services/activeProfile";
import { eklemeKimlikIstemiMetni, kimlikIstemiMetni, personTerm, silmeKimlikIstemiMetni } from "@/utils/patientScope";
import { Sahne, aktifOperator, cipEtiketi, pinleSec, sahteSunucu } from "../../../context/__tests__/operatorRig";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const B = { email: "dr.b@klinik.com", display_name: "Dr B" };
let s: Sahne;
let verify: [number, unknown] | undefined;
beforeEach(() => { s = new Sahne(); verify = undefined; });
afterEach(async () => { setActiveProfile(null); await s.sok(); });

async function draw(kip?: Kip) {
  const server = sahteSunucu([], (yol) => (yol === "/operators" ? [200, { ok: true, data: [B] }] : yol === "/operators/verify" ? verify : undefined));
  global.fetch = server.fetchSahte as unknown as typeof fetch;
  await s.ciz(<AuthProvider><OperatorProvider><OperatorSwitcher kip={kip} /></OperatorProvider></AuthProvider>);
  await s.bosalt(10);
}

it.each([
  ["veterinarian", undefined, "hekim", "Hekim seçin"],
  ["researcher", undefined, "araştırmacı", "Araştırmacı seçin"],
  ["pet_owner", undefined, "kişi", "Kişi seçin"],
  [undefined, null, "hekim", "Hekim seçin"],
  [undefined, "researcher", "araştırmacı", "Araştırmacı seçin"],
] as const)("çip: kip %s, etkin profil %s → «%s»", async (kip, profile, word, chip) => {
  setActiveProfile(profile ?? null);
  await draw(kip);
  expect(s.metin()).toContain(chip);
  expect(cipEtiketi().toLocaleLowerCase("tr")).toBe(`${word} seç`);
  verify = [423, {}];
  await pinleSec(s, "Dr B", "123456");
  expect(s.metin()).toContain(T("hesap.operator.cokHataliKilitli", { tekil: word }));
  verify = [200, { ok: true, operator_token: "J" }];
  await pinleSec(s, "Dr B");
  expect(cipEtiketi()).toBe(T("hesap.operator.aktifOperatorEtiketi", { tekil: word, display_name: "Dr B" }));
  expect(aktifOperator()).toBe("Dr B");
});

it.each([["researcher", "araştırmacı"], ["pet_owner", "kişi"], ["veterinarian", "hekim"], [null, "hekim"]])("kimlik istemleri (%s): «%s», hiçbirinde «operatör» yok", (profile, word) => {
  setActiveProfile(profile);
  expect(personTerm().one).toBe(word);
  for (const text of [personTerm().select, kimlikIstemiMetni(), eklemeKimlikIstemiMetni(), silmeKimlikIstemiMetni()]) {
    expect(text.toLocaleLowerCase("tr")).toContain(`${word} seçin`);
    expect(text).not.toMatch(/operatör/i);
  }
});
