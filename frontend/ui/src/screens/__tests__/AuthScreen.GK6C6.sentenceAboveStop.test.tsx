// Author: mertaygn, cglrgrkn
/**
 * YENİ-C6 — seans sürerken oturum sona erince giriş ekranındaki yüzen ACİL DURDUR, sol yarıdaki ürün cümlesinin ikinci satırını örtüyordu
 * (1366 × 768). Sağdaki form çubuğa yer açıyordu, sol yarı açmıyordu.
 * SÖZLEŞME: çubuk belirince sol yarının altında onun üstünde bitecek kadar yer açılır, kabin çizimi o kadar kısalır (yazıları itmez); çubuk
 * kalkınca ikisi de geri gelir. DÜĞMEYE DOKUNULMAZ: ekran ona yer, boy ya da gizleme bilgisi vermez.
 */
jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null) }));
jest.mock("@/services/supabaseAuth", () => ({ signInUser: jest.fn(), signUpUser: jest.fn(), sendPasswordReset: jest.fn() }));
jest.mock("@/components/ui/EstopLatchBand", () => ({ EstopLatchBand: () => null }));
let mockStop: { onYukseklik?: (h: number) => void } = {};
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: (p: object) => { mockStop = p; return null; } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/hooks/useKeyboard", () => ({ useKeyboard: () => ({ acik: false, yukseklik: 0 }), KAV_BEHAVIOR_PENCERE: undefined, KAV_BEHAVIOR_MODAL: undefined }));
let mockHeight = 768;
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteMasaustu({ width: 1366, height: mockHeight }),
}));
let mockBottomInset = 0;
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: mockBottomInset, left: 0, right: 0 }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: true } }, donanimBelirsiz: false }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: null, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: null, logout: jest.fn() }) }));

import React from "react";
import { StyleSheet, type ViewStyle } from "react-native";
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

beforeEach(() => { mockHeight = 768; mockBottomInset = 0; });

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

it("KARŞIT: düğmenin yeri, boyu ve görünürlüğü giriş ekranından değiştirilmez", () => {
  render(<AuthScreen sessionEnded />);
  bar(BAR);
  expect(Object.keys(mockStop)).toEqual(["onYukseklik"]);
});
