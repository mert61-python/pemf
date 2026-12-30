// Author: mertaygn, cglrgrkn
/** Giriş / kayıt ekranı testlerinin ortak elleri: kutuyu etiketiyle doldurur, düğmeye adıyla basar. */
import { act, fireEvent, type render } from "@testing-library/react-native";
import i18n from "i18next";
import { laterPress } from "@/components/ui/__tests__/laterPress";

export type Rendered = ReturnType<typeof render>;
export const T = (key: string, options?: object): string => (i18n.t as unknown as (key: string, options?: object) => string)(key, options);
export const field = (u: Rendered, key: string) => u.getByLabelText(T(key));
export const type = (u: Rendered, key: string, value: string) => act(async () => void fireEvent.changeText(field(u, key), value));
export const press = (u: Rendered, name: string) => act(async () => { laterPress(); fireEvent.press(u.getAllByRole("button", { name }).at(-1)!); });
export const openRegister = (u: Rendered) => press(u, T("giris.gecis.kayitOl"));
