// Author: mertaygn, cglrgrkn
/**
 * TG2b (tasarım s. 128–131, 158) — giriş · kayıt · şifre sıfırlama ekranının düzeni:
 *  - Eksik ve yanlış kutunun nedeni kutunun ALTINDA ve kutu kırmızı; sunucuya ulaşılamadıysa kutular suçlanmaz, uyarı düğmenin üstünde.
 *  - Geniş pencerede kabin çizimi formla yan yana ama ağaçta formdan SONRA (klavye önce kutulara gelir) ve ekran okuyucuya kapalı.
 *  - Çizim yer varsa durur: kısa ekranda ve büyük yazıda yerini kutulara bırakır.
 *  - Yüzen ACİL DURDUR belirince sayfanın sonu onun üstünde kalacak kadar yer açılır (Giriş ve Karşılama).
 */
jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null) }));
const mockSignIn = jest.fn();
const mockSignUp = jest.fn();
jest.mock("@/services/supabaseAuth", () => ({ signInUser: (...a: unknown[]) => mockSignIn(...a), signUpUser: (...a: unknown[]) => mockSignUp(...a), sendPasswordReset: jest.fn() }));
jest.mock("@/components/ui/EstopLatchBand", () => ({ EstopLatchBand: () => null }));
let mockStop: ((h: number) => void) | undefined;
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: (p: { onYukseklik?: (h: number) => void }) => { mockStop = p.onYukseklik; return null; } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/hooks/useKeyboard", () => ({ useKeyboard: () => ({ acik: false, yukseklik: 0 }), KAV_BEHAVIOR_PENCERE: undefined, KAV_BEHAVIOR_MODAL: undefined }));
let mockSize: { kind: "sahteTelefon" | "sahteMasaustu"; over?: object } = { kind: "sahteTelefon" };
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock")[mockSize.kind](mockSize.over),
}));
let mockFontScale = 1;
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({ __esModule: true, default: () => ({ width: 390, height: 844, scale: 1, fontScale: mockFontScale }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } }, donanimBelirsiz: false }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: null, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "op@klinik.com" }, logout: jest.fn() }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ dogrulanamadi: false, dogrulamaNedeni: null }) }));

import React from "react";
import { ScrollView, StyleSheet, TextInput, type ViewStyle } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { AuthScreen } from "@/screens/AuthScreen";
import { WelcomeScreen } from "@/screens/WelcomeScreen";
import { fillWrapRow } from "@/theme/layout";

type U = ReturnType<typeof render>;
type Node = ReturnType<U["getByTestId"]>;
const PHONE = { kind: "sahteTelefon" } as const;
const WIDE = { kind: "sahteMasaustu", over: { width: 1707, height: 960 } } as const;
const press = (u: U, label: string) => act(async () => { laterPress(); fireEvent.press(u.getAllByRole("button", { name: label }).at(-1)!); });
const type = (u: U, label: string, v: string) => act(async () => void fireEvent.changeText(u.getByLabelText(label), v));
const invalid = (u: U) => u.UNSAFE_getAllByType(TextInput).filter((i) => i.props["aria-invalid"]).map((i) => i.props.accessibilityLabel);
/** Kutunun kendi alanında yazan hata (kutu ile hata aynı parçanın içinde). */
const errorUnder = (u: U, label: string): string | undefined => u.getByLabelText(label).props.accessibilityHint;
const hidden = { includeHiddenElements: true };

beforeEach(() => {
  mockSize = PHONE;
  mockFontScale = 1;
  mockSignIn.mockReset().mockResolvedValue({ ok: true });
  mockSignUp.mockReset().mockResolvedValue({ ok: true });
});
afterEach(() => jest.restoreAllMocks());

it("KRİTİK: iki kutu da boşken basınca iki neden kendi kutusunun altında yazar, istek gitmez", async () => {
  const u = render(<AuthScreen />);
  await press(u, "Giriş Yap");
  expect([errorUnder(u, "E-posta adresi"), errorUnder(u, "Şifre")]).toEqual(["E-posta adresinizi yazın.", "Şifrenizi girin."]);
  expect(invalid(u)).toEqual(["E-posta adresi", "Şifre"]);
  expect(mockSignIn).not.toHaveBeenCalled();
});

it("yalnız şifre boşsa yalnız o kutu işaretlenir", async () => {
  const u = render(<AuthScreen />);
  await type(u, "E-posta adresi", "a@ornek.com");
  await press(u, "Giriş Yap");
  expect(invalid(u)).toEqual(["Şifre"]);
});

it.each([
  ["e-posta / şifre uyuşmadı → iki kutu da işaretli, neden şifre kutusunun altında (s. 129)", { ok: false, error: "E-posta veya şifre hatalı.", wrongCredentials: true }, "E-posta veya şifre hatalı.", ["E-posta adresi", "Şifre"]],
  ["sunucuya ulaşılamadı → kutular suçlanmaz", { ok: false, error: "Sunucuya ulaşılamadı." }, "Sunucuya ulaşılamadı.", []],
  ["nedeni bilinmiyor → genel ileti", { ok: false }, "Giriş başarısız.", []],
])("KRİTİK: %s", async (_name, answer, text, boxes) => {
  mockSignIn.mockResolvedValue(answer);
  const u = render(<AuthScreen />);
  await type(u, "E-posta adresi", "a@ornek.com");
  await type(u, "Şifre", "Parola123");
  await press(u, "Giriş Yap");
  expect(u.getAllByText(text)).toHaveLength(1);
  expect(invalid(u)).toEqual(boxes);
  await type(u, "E-posta adresi", "b@ornek.com");
  expect(u.queryAllByText(text)).toHaveLength(0);
});

it("geniş pencere: ürünün adı ve kabini formun yanında; ağaçta formdan sonra, ekran okuyucuya kapalı, numarasız", async () => {
  mockSize = WIDE;
  const u = render(<AuthScreen />);
  const all = u.UNSAFE_root.findAll((n: Node) => typeof n.type === "string");
  const at = (match: (n: Node) => boolean) => all.findIndex(match);
  expect(at((n) => n.props.testID === "giris-kabin")).toBeGreaterThan(at((n) => n.props.accessibilityLabel === "Şifre"));
  expect(u.queryAllByTestId("giris-kabin")).toHaveLength(0);
  expect(u.getAllByTestId("giris-kabin", hidden)).toHaveLength(1);
  expect(u.getAllByTestId(/^cabin-coil-/, hidden)).toHaveLength(7);
  expect(u.UNSAFE_root.findAll((n: Node) => n.props.textAnchor === "middle")).toHaveLength(0);
  expect(u.getByText("Hayvanlar için manyetik alan seans cihazı ve yapay zekâ ön değerlendirmesi")).toBeTruthy();
});

it.each([
  ["uzun ekran", { height: 844 }, 1, 1],
  ["kısa ekran", { height: 640 }, 1, 0],
  ["büyük yazı", { height: 844 }, 1.3, 0],
])("telefonda kabin çizimi — %s", (_name, over, fontScale, count) => {
  mockSize = { ...PHONE, over };
  mockFontScale = fontScale;
  const u = render(<AuthScreen />);
  expect(u.queryAllByTestId("giris-kabin", hidden)).toHaveLength(count);
  expect(u.getByText("Manyetik Alan Seans Sistemi")).toBeTruthy();
});

it("2.4.5 KRİTİK: telefonda şifre sıfırlarken ve hesap eklerken çizim yok — form ilk ekranda; girişe dönünce yine var", async () => {
  const u = render(<AuthScreen />);
  await press(u, "Şifremi unuttum?");
  expect(u.queryAllByTestId("giris-kabin", hidden)).toHaveLength(0);
  expect(u.getByText("Manyetik Alan Seans Sistemi")).toBeTruthy();
  await press(u, "Giriş'e dön");
  expect(u.getAllByTestId("giris-kabin", hidden)).toHaveLength(1);
  const adding = render(<AuthScreen hesapEkleme onVazgec={jest.fn()} />);
  expect(adding.queryAllByTestId("giris-kabin", hidden)).toHaveLength(0);
});

it.each([["telefon", PHONE], ["geniş pencere", WIDE]])("kayıt (%s): ad ve soyad boşken tek cümle, iki kutu kırmızı; yalnız soyad eksikse onun altında", async (_name, size) => {
  mockSize = size;
  const u = render(<AuthScreen />);
  await press(u, "Kayıt ol");
  expect(u.getAllByText("Hesap Oluştur")).toHaveLength(2); // başlık + düğme
  expect(u.queryAllByTestId("giris-kabin", hidden)).toHaveLength(0); // yer iki sütunlu panelin
  await press(u, "Hesap Oluştur");
  expect(u.getAllByText("Lütfen ad ve soyad alanlarını doldurun.")).toHaveLength(1);
  expect(invalid(u)).toEqual(["Ad", "Soyad", "E-posta adresi", "Şifre", "Şifre tekrar"]);
  await type(u, "Ad", "Ayşe");
  expect(invalid(u)).toEqual([]);
  await press(u, "Hesap Oluştur");
  expect(errorUnder(u, "Soyad")).toBe("Lütfen ad ve soyad alanlarını doldurun.");
  expect(invalid(u)).toEqual(["Soyad", "E-posta adresi", "Şifre", "Şifre tekrar"]);
  expect(mockSignUp).not.toHaveBeenCalled();
});

it("kayıt: sunucunun nedeni bilinmeyen yanıtı da söylenir", async () => {
  mockSignUp.mockResolvedValue({ ok: false });
  const u = render(<AuthScreen />);
  await press(u, "Kayıt ol");
  for (const [label, v] of [["Ad", "Ayşe"], ["Soyad", "Kaya"], ["E-posta adresi", "a@ornek.com"], ["Şifre", "Parola123"], ["Şifre tekrar", "Parola123"]]) await type(u, label, v);
  await press(u, "Hesap Oluştur");
  expect(u.getByText("Kayıt başarısız.")).toBeTruthy();
});

it.each([["telefon", PHONE, "100%"], ["geniş pencere", WIDE, undefined]])("GK6 YENİ-B20 kayıt (%s): cep telefonu kutusu telefonda tam satır, örnek numara kesilmez", async (_name, size, basis) => {
  mockSize = size;
  const u = render(<AuthScreen />);
  await press(u, "Kayıt ol");
  const full: unknown[] = [];
  for (let n: Node | null = u.getByPlaceholderText("ör. 0555 000 00 00"); n; n = n.parent) if ((StyleSheet.flatten(n.props.style) as ViewStyle | undefined)?.flexBasis === "100%") full.push("100%");
  expect(full[0]).toBe(basis);
});

it("kayıt başlığı dar telefonda ortadan bölünmez: yer kalmazsa giriş bağlantısı alt satıra iner", async () => {
  const u = render(<AuthScreen />);
  await press(u, "Kayıt ol");
  const heading = u.getByRole("header", { name: "Hesap Oluştur" });
  const style = StyleSheet.flatten(heading.props.style) as ViewStyle;
  // Sıfırdan büyüyen kutu (`flex: 1`; telefonda `flexGrow` + `flexShrink` de, 2.4.5) satırı hiç sardırmaz, yazıyı böler.
  expect([style.flex, style.flexShrink]).toEqual([undefined, undefined]);
  expect(style).toMatchObject(fillWrapRow());
  let row = heading.parent;
  while (row && (StyleSheet.flatten(row.props.style) as ViewStyle | undefined)?.flexDirection !== "row") row = row.parent;
  expect((StyleSheet.flatten(row!.props.style) as ViewStyle).flexWrap).toBe("wrap");
});

it("kayıt: telefonda başlığı iki satıra inen kutu, yanındakiyle aynı hizada durur", async () => {
  const u = render(<AuthScreen />);
  await press(u, "Kayıt ol");
  let row = u.getByLabelText("Cep telefonu").parent;
  while (row && (StyleSheet.flatten(row.props.style) as ViewStyle | undefined)?.flexWrap !== "wrap") row = row.parent;
  expect((StyleSheet.flatten(row!.props.style) as ViewStyle).alignItems).toBe("flex-end");
});

it.each([["Giriş", () => <AuthScreen />], ["Karşılama", () => <WelcomeScreen />]])("KRİTİK: %s — ACİL DURDUR belirince sayfanın sonu onun üstünde kalır", (_name, element) => {
  const u = render(element());
  const bottom = () => (StyleSheet.flatten(u.UNSAFE_getAllByType(ScrollView)[0].props.contentContainerStyle) as ViewStyle).paddingBottom as number;
  const idle = bottom();
  act(() => mockStop!(61));
  expect(bottom()).toBe(idle + 61);
  act(() => mockStop!(0));
  expect(bottom()).toBe(idle);
});

it.each([["geniş pencerede", WIDE, 1], ["telefonda", PHONE, 0]])("Karşılama: açık hesap %s üst çubukta %#", (_name, size, count) => {
  mockSize = size;
  const u = render(<WelcomeScreen />);
  expect(u.queryAllByText("op@klinik.com")).toHaveLength(count);
  expect(u.getAllByRole("button", { name: "Çıkış yap" })).toHaveLength(1);
});
it("hesap ekleme: açıklama ve geri dönüş yolu üstte; dönülecek hesap yoksa düğme çizilmez", async () => {
  const back = jest.fn();
  const u = render(<AuthScreen hesapEkleme onVazgec={back} />);
  expect(u.getAllByTestId("hesap-ekleme-bandi")).toHaveLength(1);
  await press(u, "Vazgeç, önceki hesaba dön");
  expect(back).toHaveBeenCalledTimes(1);
  u.rerender(<AuthScreen hesapEkleme />);
  expect(u.getAllByTestId("hesap-ekleme-bandi")).toHaveLength(1);
  expect(u.queryAllByRole("button", { name: "Vazgeç, önceki hesaba dön" })).toHaveLength(0);
});
