// Author: mertaygn, cglrgrkn
/**
 * YENİ-C6 — seans sürerken oturum sona erince giriş ekranındaki yüzen ACİL DURDUR, sol yarıdaki ürün cümlesinin ikinci satırını örtüyordu
 * (1366 × 768). Sağdaki form çubuğa yer açıyordu, sol yarı açmıyordu.
 * SÖZLEŞME: çubuk belirince sol yarının altında onun üstünde bitecek kadar yer açılır, kabin çizimi o kadar kısalır (yazıları itmez); çubuk
 * kalkınca ikisi de geri gelir. Çizime anlamlı yer kalmazsa hiç çizilmez (eksi genişlik web'de yok sayılır, çizim tam boy basılırdı). DÜĞMEYE DOKUNULMAZ: ekran ona yer, boy ya da gizleme bilgisi vermez.
 */
jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null) }));
jest.mock("@/services/supabaseAuth", () => ({ signInUser: jest.fn(), signUpUser: jest.fn(), sendPasswordReset: jest.fn() }));
jest.mock("@/components/ui/EstopLatchBand", () => ({ EstopLatchBand: () => null }));
let mockStop: { onYukseklik?: (h: number) => void; bottomOffset?: number } = {};
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: (p: object) => { mockStop = p; return null; } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
let mockKeyboard = { acik: false, yukseklik: 0 };
jest.mock("@/hooks/useKeyboard", () => ({ useKeyboard: () => mockKeyboard, KAV_BEHAVIOR_PENCERE: undefined }));
let mockWidth = 1366, mockHeight = 768;
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteMasaustu({ width: mockWidth, height: mockHeight }),
}));
let mockBottomInset = 0;
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: mockBottomInset, left: 0, right: 0 }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: true } }, donanimBelirsiz: false }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: null, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: null, logout: jest.fn() }) }));

import React from "react";
import { ScrollView, StyleSheet, type ViewStyle } from "react-native";
import { act, render } from "@testing-library/react-native";
import { CabinDrawing } from "@/components/ui/CabinDrawing";
import { CABIN_VIEW } from "@/components/ui/cabinPaths";
import { STOP_BAR_GAP } from "@/components/ui/stopBarPlacement";
import { AuthScreen } from "@/screens/AuthScreen";

const SENTENCE = "Hayvanlar için manyetik alan seans cihazı ve yapay zekâ ön değerlendirmesi";
/** Çizilen çubuğun yüksekliği: tek satır; iki satıra inen «teyitsiz» etiketi. */
const BAR = 57, TALL_BAR = 78;
type U = ReturnType<typeof render>;
const style = (n: { props: { style?: unknown } }) => StyleSheet.flatten(n.props.style as ViewStyle) as ViewStyle;
/** Cümlenin altında kalan yer: sol yarının alt iç boşluğu. */
const below = (u: U) => {
  let n = u.getByText(SENTENCE).parent!;
  while (style(n)?.width !== "50%") n = n.parent!;
  return Number(style(n).paddingBottom ?? style(n).paddingVertical);
};
const cabinHeight = (u: U) => (u.UNSAFE_getByType(CabinDrawing).props.maxWidth * CABIN_VIEW.height) / CABIN_VIEW.width;
const bar = (h: number) => act(() => mockStop.onYukseklik!(h));

/** Çizilen kabinlerin genişliği (çizilmediyse boş). */
const cabins = (u: U) => u.UNSAFE_queryAllByType(CabinDrawing).map((c) => Math.round(c.props.maxWidth as number));
const size = (w: number, h: number) => { mockWidth = w; mockHeight = h; };

beforeEach(() => { size(1366, 768); mockBottomInset = 0; mockKeyboard = { acik: false, yukseklik: 0 }; });

it.each([
  ["1366 × 768", 768, 0, BAR],
  ["iki satırlı etiket", 768, 0, TALL_BAR],
  ["alçak pencere", 520, 0, BAR],
  ["tablet: alt gezinme çubuğu", 768, 48, BAR],
])("KRİTİK SIRA (%s): ACİL DURDUR sonradan belirince cümle onun üstünde biter, kabin o kadar kısalır; kalkınca yer geri gelir", (_ad, height, inset, h) => {
  mockHeight = height;
  mockBottomInset = inset;
  const u = render(<AuthScreen sessionEnded />);
  const idle = [below(u), cabinHeight(u)];
  bar(h);
  expect(below(u)).toBeGreaterThanOrEqual(inset + STOP_BAR_GAP + h + 8);
  expect(idle[1] - cabinHeight(u)).toBeGreaterThanOrEqual(below(u) - idle[0] - 1);
  bar(0);
  expect([below(u), cabinHeight(u)]).toEqual(idle);
});

it.each([
  ["iki satırlı etiket", 1366, 500, 0, TALL_BAR],
  ["tablet: alt gezinme çubuğu", 1100, 540, 48, TALL_BAR],
  ["büyük yazıda çok satırlı etiket: hesap eksiye iner", 1366, 500, 0, 190],
])("KRİTİK (kısa pencere, %s): çizime yer kalmazsa çizilmez; ad ve cümle düğmenin üstünde kalır, düğme kalkınca çizim döner", (_ad, w, h, inset, stop) => {
  size(w, h);
  mockBottomInset = inset;
  const u = render(<AuthScreen sessionEnded />);
  const idle = cabins(u);
  expect(idle[0]).toBeGreaterThanOrEqual(120);
  bar(stop);
  expect(cabins(u)).toEqual([]);
  expect(u.getByText("PEMF Vet")).toBeTruthy();
  expect(below(u)).toBeGreaterThanOrEqual(inset + STOP_BAR_GAP + stop + 8);
  bar(0);
  expect(cabins(u)).toEqual(idle);
});

it.each([[1024, 480], [1024, 360]])("%i × %i: sol yarı ve kabin hiç çizilmez; düğme belirince sayfanın sonu onun üstünde biter", (w, h) => {
  size(w, h);
  const u = render(<AuthScreen sessionEnded />);
  const end = () => Number(style({ props: { style: u.UNSAFE_getAllByType(ScrollView)[0].props.contentContainerStyle } }).paddingBottom);
  const idle = end();
  for (const stop of [0, BAR, TALL_BAR]) {
    bar(stop);
    expect([u.queryByText(SENTENCE), cabins(u), end()]).toEqual([null, [], idle + stop]);
  }
  expect(u.getByText("PEMF Vet")).toBeTruthy();
});

it.each([[1366, 768, 495], [1920, 1080, 600], [2560, 1440, 809]])("KARŞIT: ACİL DURDUR yokken %i × %i görünüşü eskisi gibi", (w, h, cabin) => {
  size(w, h);
  const u = render(<AuthScreen sessionEnded />);
  expect([cabins(u), below(u)]).toEqual([[cabin], w === 2560 ? 65 : 48]);
});

it("KARŞIT: düğmenin yeri, boyu ve görünürlüğü giriş ekranından değiştirilmez; yalnız klavye açıkken onun üstüne taşınır (sahip 04-09, GE-K1)", () => {
  const u = render(<AuthScreen sessionEnded />);
  bar(BAR);
  expect([Object.keys(mockStop).sort(), mockStop.bottomOffset]).toEqual([["bottomOffset", "onYukseklik"], 0]);
  mockBottomInset = 24;
  mockKeyboard = { acik: true, yukseklik: 300 };
  u.rerender(<AuthScreen sessionEnded />);
  expect(mockStop.bottomOffset).toBe(300 - 24); // jest = iPhone: bildirilen yükseklik alt güvenli alanı sayar
});
