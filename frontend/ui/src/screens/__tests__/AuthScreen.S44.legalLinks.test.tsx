// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #44 — sitedeki kayıt formu neyin kabul edildiğini söylüyordu, uygulamadaki söylemiyordu: üç yasal metin kayıt formunda bağlantıyla
 * açılır. Girişte ve şifre sıfırlamada yazmaz.
 */
jest.mock("@/services/supabaseAuth", () => ({ signInUser: jest.fn(), signUpUser: jest.fn(), sendPasswordReset: jest.fn() }));
jest.mock("@/components/ui/EstopLatchBand", () => ({ EstopLatchBand: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/domain/LangPicker", () => ({ LangPicker: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import fs from "fs";
import path from "path";
import React from "react";
import { Linking } from "react-native";
import { render } from "@testing-library/react-native";
import i18n from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { AuthScreen } from "@/screens/AuthScreen";
import { openRegister, press, T } from "./authScreenRig";

const SITE = "https://pemf-vet-web.vercel.app";
const PAGES = ["kvkk", "kullanim-sartlari", "gizlilik"];
const web = (file: string) => fs.readFileSync(path.resolve(__dirname, "../../../../web", file), "utf8");
const catalog = (lang: string) => JSON.parse(web(`src/i18n/${lang}/account.json`)).kayit as Record<string, string>;

afterEach(async () => {
  jest.restoreAllMocks();
  __bayrakTestiAyarla(null);
  await i18n.changeLanguage("tr");
});

it.each(["tr", "en"])("KRİTİK (%s): kayıt formu üç yasal metni sitedeki adıyla sayar; her biri sitedeki sayfasını açar", async (lang) => {
  __bayrakTestiAyarla(true);
  await i18n.changeLanguage(lang);
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
  open.mockClear();
  const names = catalog(lang);
  const u = render(<AuthScreen />);
  expect(u.queryByTestId("kayit-yasal")).toBeNull();
  await openRegister(u);
  expect(u.getByTestId("kayit-yasal")).toBeTruthy();
  expect(u.getByText(T("giris.yasal.once"))).toBeTruthy();
  for (const name of [names.kvkk, names.kullanimSartlari, names.gizlilik]) await press(u, name);
  expect(open.mock.calls.map(([url]) => url)).toEqual(PAGES.map((page) => `${SITE}/${page}`));
});

it("adresler sitede var: üç sayfa da sitenin yönlendirmesinde", () => {
  const app = web("src/App.tsx") + web("src/pages/Legal.tsx") + web("src/config.ts");
  expect(PAGES.filter((page) => !app.includes(page))).toEqual([]);
  expect(web("index.html")).toContain(`href="${SITE}/"`);
});

it("tarayıcı açılamazsa form çökmez", async () => {
  jest.spyOn(Linking, "openURL").mockRejectedValue(new Error("tarayıcı yok"));
  const u = render(<AuthScreen />);
  await openRegister(u);
  await press(u, T("giris.yasal.kvkk"));
  expect(u.getByTestId("kayit-yasal")).toBeTruthy();
});

it("şifre sıfırlamada yazmaz", async () => {
  const u = render(<AuthScreen />);
  await press(u, T("giris.sifremiUnuttum"));
  expect(u.queryByTestId("kayit-yasal")).toBeNull();
});
