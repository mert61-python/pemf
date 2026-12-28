// Author: mertaygn, cglrgrkn
/**
 * BG18 + BG36 (gerçek kullanıcı denemesi, Y771 (7)) — hayvan sahibi klinik bilgisi olmadan hesap açar; düğme gönderemiyorsa nedeni yazar:
 * kayıtta düğmenin üstünde sürekli, giriş / sıfırlamada basınca. Eskiden düğme sönüktü, basınca hiçbir şey olmuyordu.
 */
jest.mock("@supabase/supabase-js", () => {
  const auth = {
    signUp: jest.fn(async (_p: unknown) => ({ data: { session: { access_token: "a" } }, error: null })),
    signInWithPassword: jest.fn(async (_p: unknown) => ({ error: null })),
    resetPasswordForEmail: jest.fn(async (..._a: unknown[]) => ({ error: null })),
    onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })),
  };
  return { createClient: () => ({ auth }), __auth: auth };
});
jest.mock("@/components/ui/EstopMandalBandi", () => ({ EstopMandalBandi: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/domain/DilSecici", () => ({ DilSecici: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { AuthScreen } from "@/screens/AuthScreen";
import { laterPress } from "@/components/ui/__tests__/laterPress";

const mockAuth = (jest.requireMock("@supabase/supabase-js") as { __auth: Record<"signUp" | "signInWithPassword" | "resetPasswordForEmail", jest.Mock> }).__auth;
type U = ReturnType<typeof render>;
const alan = (u: U, k: string) => u.getByLabelText(i18n.t(k as never) as unknown as string);
const yaz = (u: U, k: string, v: string) => act(async () => void fireEvent.changeText(alan(u, k), v));
const metneBas = (u: U, k: string) => act(async () => { laterPress(); fireEvent.press(u.getAllByText(i18n.t(k as never) as unknown as string).at(-1)!); });
const neden = (u: U) => u.queryByTestId("giris-eksik")?.props.children ?? null;

beforeEach(() => Object.values(mockAuth).forEach((f) => f.mockClear()));
afterEach(async () => {
  __bayrakTestiAyarla(null);
  await i18n.changeLanguage("tr");
});

it.each(["tr", "en"])("KRİTİK (%s): kayıtta düğmenin üstünde hep İLK eksik yazar; klinik adı, şehir, ilçe boşken hesap açılır", async (dil) => {
  __bayrakTestiAyarla(true);
  await i18n.changeLanguage(dil);
  const t = (k: string) => i18n.t(k as never) as unknown as string;
  const u = render(<AuthScreen />);
  await metneBas(u, "giris.gecis.kayitOl");
  const gorulen = [neden(u)];
  for (const [k, v] of [["ad", "Ayşe"], ["soyad", "Kaya"], ["eposta", "ayse@"], ["eposta", "ayse@ornek.com"], ["sifre", "kisa"], ["sifre", "Parola123"], ["sifreTekrar", "Parola"]]) {
    await yaz(u, `giris.alan.${k}`, v);
    gorulen.push(neden(u));
    if (k === "sifre") expect(u.queryByTestId("giris-sifre-farkli")).toBeNull(); // tekrar kutusu boşken "eşleşmiyor" denmez
  }
  expect(gorulen).toEqual(["adSoyadEksik", "adSoyadEksik", "epostaYaz", "gecersizEposta", "sifreKurallari", "sifreKurallari", "sifreTekrarYaz", "sifrelerEslesmiyor"].map((k) => t(`giris.hata.${k}`)));
  expect(u.getByTestId("giris-sifre-farkli").props.children).toBe(t("giris.hata.sifrelerEslesmiyor"));
  await metneBas(u, "giris.hesapOlustur");
  expect(mockAuth.signUp).not.toHaveBeenCalled();
  await yaz(u, "giris.alan.sifreTekrar", "Parola123");
  expect([neden(u), u.queryByTestId("giris-sifre-farkli")]).toEqual([null, null]);
  await metneBas(u, "giris.hesapOlustur");
  expect(mockAuth.signUp).toHaveBeenCalledTimes(1);
  expect(mockAuth.signUp.mock.calls[0][0]).toMatchObject({ options: { data: { first_name: "Ayşe", clinic_name: "", city: "", district: "" } } });
});

it.each([
  ["giriş, her şey boş", null, "giris.girisYap", "E-posta adresinizi yazın."],
  ["şifre sıfırlama, e-posta boş", "giris.sifremiUnuttum", "giris.sifirlama.gonder", "E-posta adresinizi yazın."],
])("KRİTİK: %s — düğmeye basınca neden yazar, istek gitmez; yazmaya başlayınca kalkar", async (_ad, once, dugme, beklenen) => {
  const u = render(<AuthScreen />);
  if (once) await metneBas(u, once);
  expect(u.queryByText(beklenen)).toBeNull(); // basmadan önce azarlamaz
  await metneBas(u, dugme);
  expect(u.queryAllByText(beklenen)).toHaveLength(1);
  expect([mockAuth.signInWithPassword.mock.calls.length, mockAuth.resetPasswordForEmail.mock.calls.length]).toEqual([0, 0]);
  await yaz(u, "giris.alan.eposta", "a");
  expect(u.queryByText(beklenen)).toBeNull();
});

it("KARŞIT: istek sürerken düğme basılmaz (çift hesap yok)", async () => {
  let bitir: (v: { error: null }) => void = () => undefined;
  mockAuth.signInWithPassword.mockImplementationOnce(() => new Promise((c) => { bitir = c; }));
  const u = render(<AuthScreen />);
  await yaz(u, "giris.alan.eposta", "a@ornek.com");
  await yaz(u, "giris.alan.sifre", "Parola123");
  await metneBas(u, "giris.girisYap");
  expect(u.getAllByRole("button").some((d) => d.props.accessibilityState?.disabled === true)).toBe(true);
  await act(async () => bitir({ error: null }));
  expect(u.getAllByRole("button").some((d) => d.props.accessibilityState?.disabled === true)).toBe(false);
});

it.each(["tr", "en"])("BG18 (%s): telefonda kesilen ünvan ipucu kısadır", (dil) => {
  expect(i18n.getFixedT(dil)("giris.alan.unvan").length).toBeLessThanOrEqual(22);
});
