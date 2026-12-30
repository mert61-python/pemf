// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #49 — kayıt formunda bazı kutularda «opsiyonel» yazıyor, aynı bölümdeki klinik adı / şehir / ilçede yazmıyordu; zorunlu sanılıyordu.
 * Kayıtta zorunlu olmayan HER kutu «(isteğe bağlı)» der, zorunlu olanların hiçbiri demez.
 */
jest.mock("@/services/supabaseAuth", () => ({ signInUser: jest.fn(), signUpUser: jest.fn(), sendPasswordReset: jest.fn() }));
jest.mock("@/components/ui/EstopLatchBand", () => ({ EstopLatchBand: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/domain/LangPicker", () => ({ LangPicker: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import React from "react";
import { TextInput } from "react-native";
import { render } from "@testing-library/react-native";
import i18n from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { AuthScreen } from "@/screens/AuthScreen";
import { TextField } from "@/components/ui/TextField";
import { openRegister, T, type, type Rendered } from "./authScreenRig";

afterEach(async () => {
  __bayrakTestiAyarla(null);
  await i18n.changeLanguage("tr");
});

const optionals = (u: Rendered) => u.UNSAFE_getAllByType(TextField).map((f) => [f.props.label, f.props.optionalText]);

it.each([["tr", "isteğe bağlı"], ["en", "optional"]])("KRİTİK (%s): zorunlu beş kutu dışında her kutu isteğe bağlı olduğunu yazar", async (lang, word) => {
  __bayrakTestiAyarla(true);
  await i18n.changeLanguage(lang);
  const u = render(<AuthScreen />);
  await openRegister(u);
  const required = ["ad", "soyad", "eposta", "sifre", "sifreTekrar"].map((k) => T(`giris.alan.${k}`));
  const all = optionals(u);
  expect(all).toHaveLength(u.UNSAFE_getAllByType(TextInput).length);
  expect(all.filter(([, optional]) => !optional).map(([label]) => label)).toEqual(required);
  expect(new Set(all.map(([, optional]) => optional).filter(Boolean))).toEqual(new Set([word]));
  expect(u.getAllByText(` (${word})`)).toHaveLength(all.length - required.length);
});

it("sözcük bir kez yazar: ne kutunun adında ne bölüm başlığında «opsiyonel» kalır", async () => {
  const u = render(<AuthScreen />);
  await openRegister(u);
  for (const email of ["a@klinik.com", "a@uni.edu.tr"]) {
    await type(u, "giris.alan.eposta", email);
    expect(u.queryAllByText(/opsiyonel/)).toHaveLength(0);
  }
  expect(u.getByText(T("giris.klinik.kurumBaslik"))).toBeTruthy();
});
