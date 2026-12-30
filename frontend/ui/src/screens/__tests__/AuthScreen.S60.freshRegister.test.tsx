// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #60 (telefon) — «Kayıt ol» formu ortasından açılıyordu (giriş ekranının kaydırdığı yerde kalıyordu) ve giriş için yazılan şifreyi
 * taşıyordu. Kip değişince sayfa başa döner, şifre silinir ve yeniden gizlenir; e-posta kalır.
 */
jest.mock("@/services/supabaseAuth", () => ({ signInUser: jest.fn(), signUpUser: jest.fn(), sendPasswordReset: jest.fn(async () => ({ ok: true })) }));
jest.mock("@/components/ui/EstopLatchBand", () => ({ EstopLatchBand: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/domain/LangPicker", () => ({ LangPicker: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import React from "react";
import { ScrollView } from "react-native";
import { render } from "@testing-library/react-native";
import { AuthScreen } from "@/screens/AuthScreen";
import { field, openRegister, press, T, type, type Rendered } from "./authScreenRig";

const scrollTo = (ScrollView as unknown as { prototype: { scrollTo: jest.Mock } }).prototype.scrollTo;
const password = (u: Rendered) => { const p = field(u, "giris.alan.sifre").props; return [p.value, p.secureTextEntry]; };

beforeEach(() => scrollTo.mockClear());

async function filledLogin(): Promise<Rendered> {
  const u = render(<AuthScreen />);
  await type(u, "giris.alan.eposta", "ayse@klinik.com");
  await type(u, "giris.alan.sifre", "EskiSifre1");
  await press(u, T("giris.alan.sifreGoster"));
  expect(password(u)).toEqual(["EskiSifre1", false]);
  expect(scrollTo).not.toHaveBeenCalled(); // yazarken sayfa kaymaz
  return u;
}

it("KRİTİK: «Kayıt ol» formu en baştan açılır; girişte yazılan şifre boş ve gizli, e-posta durur", async () => {
  const u = await filledLogin();
  await openRegister(u);
  expect(scrollTo.mock.calls).toEqual([[{ y: 0, animated: false }]]);
  expect(password(u)).toEqual(["", true]);
  expect(field(u, "giris.alan.eposta").props.value).toBe("ayse@klinik.com");
});

it("kayıttan girişe dönünce de öyle: kayıt için yazılan şifre girişe taşınmaz", async () => {
  const u = render(<AuthScreen />);
  await openRegister(u);
  await type(u, "giris.alan.sifre", "Parola123");
  scrollTo.mockClear();
  await press(u, T("giris.gecis.girisYap"));
  expect(scrollTo).toHaveBeenCalledTimes(1);
  expect(password(u)).toEqual(["", true]);
});

it("şifre sıfırlama gönderilince girişe baştan dönülür, bilgi satırı kalır", async () => {
  const u = await filledLogin();
  await press(u, T("giris.sifremiUnuttum"));
  scrollTo.mockClear();
  await press(u, T("giris.sifirlama.gonder"));
  expect(scrollTo).toHaveBeenCalledTimes(1);
  expect(password(u)).toEqual(["", true]);
  expect(u.getByText(T("giris.sifirlama.gonderildi"))).toBeTruthy();
});
