// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 (telefon) — giriş ekranında telefonun geri tuşu uygulamayı kapatıyordu: kayıt formunda yazılanlar gidiyor, şifre sıfırlamadan girişe
 * dönülemiyordu. Kayıt ve sıfırlama girişe, hesap ekleme önceki hesaba döner; girişten geri yine uygulamadan çıkar.
 */
jest.mock("@/services/supabaseAuth", () => ({ signInUser: jest.fn(), signUpUser: jest.fn(), sendPasswordReset: jest.fn() }));
jest.mock("@/services/apiClient", () => ({ ...jest.requireActual("@/services/apiClient"), platformConfirm: jest.fn() }));
jest.mock("@/components/ui/EstopLatchBand", () => ({ EstopLatchBand: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/domain/LangPicker", () => ({ LangPicker: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import React from "react";
import { BackHandler, Platform } from "react-native";
import { act, render } from "@testing-library/react-native";
import { AuthScreen } from "@/screens/AuthScreen";
import { platformConfirm } from "@/services/apiClient";
import { sendPasswordReset } from "@/services/supabaseAuth";
import { field, openRegister, press, T, type, type Rendered } from "./authScreenRig";

const confirm = platformConfirm as jest.Mock;
const remove = jest.fn();
let listener: (() => boolean | null | undefined) | undefined;
const originalOs = Platform.OS;

beforeEach(() => {
  jest.clearAllMocks();
  listener = undefined;
  Object.defineProperty(Platform, "OS", { configurable: true, get: () => "android" });
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_, handler) => { listener = handler as typeof listener; return { remove }; });
});
afterEach(() => Object.defineProperty(Platform, "OS", { configurable: true, get: () => originalOs }));

/** Geri tuşu; dönen değer basışın uygulamada karşılanıp karşılanmadığı (`false` = uygulamadan çıkılır). */
const goBack = async () => { let handled: unknown; await act(async () => { handled = listener!(); }); return handled; };
const heading = (u: Rendered) => u.getAllByRole("header")[0].props.children;

it("KRİTİK: şifre sıfırlamadan ve boş kayıttan girişe döner, uygulama kapanmaz; girişten geri uygulamadan çıkar", async () => {
  const u = render(<AuthScreen />);
  expect(await goBack()).toBe(false);
  await press(u, T("giris.sifremiUnuttum"));
  expect(await goBack()).toBe(true);
  expect(heading(u)).toBe(T("giris.girisYap"));
  await openRegister(u);
  await type(u, "giris.alan.eposta", "ayse@klinik.com");
  expect(await goBack()).toBe(true);
  expect(heading(u)).toBe(T("giris.girisYap"));
  expect(field(u, "giris.alan.eposta").props.value).toBe("ayse@klinik.com");
  expect(confirm).not.toHaveBeenCalled();
  u.unmount();
  expect(remove).toHaveBeenCalledTimes(1);
});

it("KRİTİK: kayıtta yazılmış bilgi varken önce sorulur; «vazgeç» formu olduğu gibi bırakır", async () => {
  const u = render(<AuthScreen />);
  await openRegister(u);
  await type(u, "giris.alan.ad", "Ayşe");
  confirm.mockResolvedValueOnce(false);
  expect(await goBack()).toBe(true);
  expect(confirm).toHaveBeenCalledWith(T("kabuk.geri.formBaslik"), T("kabuk.geri.formGovde"), T("kabuk.geri.formOnay"), { tehlikeli: true });
  expect(field(u, "giris.alan.ad").props.value).toBe("Ayşe");
  confirm.mockResolvedValueOnce(true);
  await goBack();
  expect(heading(u)).toBe(T("giris.girisYap"));
});

it("hesap eklerken girişten geri, önceki hesaba döner", async () => {
  const back = jest.fn();
  render(<AuthScreen hesapEkleme onVazgec={back} />);
  expect(await goBack()).toBe(true);
  expect(back).toHaveBeenCalledTimes(1);
});

it("istek sürerken geri tuşu bekler: yanıt gelmeden form değişmez", async () => {
  let answer!: (v: unknown) => void;
  (sendPasswordReset as jest.Mock).mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  const u = render(<AuthScreen />);
  await type(u, "giris.alan.eposta", "ayse@klinik.com");
  await press(u, T("giris.sifremiUnuttum"));
  await press(u, T("giris.sifirlama.gonder"));
  expect(await goBack()).toBe(true);
  expect(heading(u)).toBe(T("giris.sifirlama.baslik"));
  await act(async () => answer({ ok: true }));
  expect(heading(u)).toBe(T("giris.girisYap"));
});

it("tarayıcıda dinleyici kurulmaz", () => {
  Object.defineProperty(Platform, "OS", { configurable: true, get: () => "web" });
  render(<AuthScreen />);
  expect(BackHandler.addEventListener).not.toHaveBeenCalled();
});
