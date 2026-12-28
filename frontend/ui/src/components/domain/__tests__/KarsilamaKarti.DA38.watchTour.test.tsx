// Author: mertaygn, cglrgrkn
/**
 * DA-38 (UX-071) — boş Ana Ekran'ın karşılama kartında "Tanıtımı izle": profilin ilk bölümünü açar. Bölüm yoksa ve tanıtım sürerken yok;
 * gerçek cihaz çalışırken soluktur, dokununca nedenini söyler. GERÇEK: kart + OgreticiProvider + tanıtım deposu.
 */
let mockGercek: { snapshot: Record<string, unknown>; donanimBelirsiz: boolean };
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockGercek }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: jest.fn(), setSelectedPatient: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => ({ isCompact: false, height: 800 }) }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api" } }));
const mockTost = jest.fn();
jest.mock("@/services/toastBridge", () => ({ emitToast: (...a: unknown[]) => mockTost(...a) }));

import React from "react";
import { StyleSheet } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { KarsilamaKarti } from "@/components/domain/AnaEkranKartlari";
import { bolumKaydet, defteriBosalt } from "@/ogretici/kayit";
import { OgreticiProvider, useOgretici } from "@/ogretici/OgreticiContext";
import { tanitimDeposu } from "@/ogretici/tanitimKarti";
import { colors } from "@/theme/tokens";

let o: ReturnType<typeof useOgretici> = null;
const Yakala = () => ((o = useOgretici()), null);
const Agac = () => (
  <OgreticiProvider>
    <KarsilamaKarti arastirma={false} onEkle={jest.fn()} onBaslat={jest.fn()} />
    <Yakala />
  </OgreticiProvider>
);
const ciz = async () => {
  const u = render(<Agac />);
  await act(async () => {});
  return u;
};
type Cizim = Awaited<ReturnType<typeof ciz>>;
let saat = 1_000_000;
/** Ortak düğme 400 ms içindeki ikinci basışı yutar → basışlar arasında saat ilerler. */
const bas = (u: Cizim) => act(async () => (void (saat += 1000), void fireEvent.press(u.getByTestId("ana-karsilama-tanitim"))));
/** Engel varken düğme öne çıkmaz (sarı değil); açılabiliyorken vurgu rengindedir. */
const sakin = (u: Cizim) => (StyleSheet.flatten(u.getByText("Tanıtımı izle").props.style) as { color?: string }).color !== colors.accent;

beforeAll(() => void tanitimDeposu.seridiBagla());
beforeEach(() => {
  jest.spyOn(Date, "now").mockImplementation(() => saat);
  mockGercek = { snapshot: {}, donanimBelirsiz: false };
  mockTost.mockClear();
  defteriBosalt();
  for (const id of ["v1", "v2"])
    bolumKaydet("veterinarian", "masaustu", { id, baslik: () => id, ekranlar: ["dashboard"], adimlar: [{ id: `${id}.1`, ekran: null, hedef: null, metin: () => "x", beklenen: "ileri" }] });
});
afterEach(() => act(() => tanitimDeposu.kapat("kullanici")));

it("KRİTİK: profilin İLK bölümünü açar; tanıtım sürerken düğme yok", async () => {
  const u = await ciz();
  expect([u.queryAllByText("Tanıtımı izle").length, sakin(u)]).toEqual([1, false]);
  await bas(u);
  expect([o!.durum.bolum?.id, u.queryAllByTestId("ana-karsilama-tanitim").length, mockTost.mock.calls]).toEqual(["v1", 0, []]);
});

it("KRİTİK SIRA: gerçek cihaz çalışmaya başlayınca öne çıkmaz; dokununca tanıtım açılmaz, nedeni söylenir; cihaz durunca açılır", async () => {
  const u = await ciz();
  mockGercek = { snapshot: { activeTreatment: { isActive: true } }, donanimBelirsiz: false };
  u.rerender(<Agac />);
  expect([sakin(u), u.getByTestId("ana-karsilama-tanitim").props.accessibilityHint]).toEqual([true, "Seans bitince açılır"]);
  await bas(u);
  expect([o!.durum.bolum, mockTost.mock.calls]).toEqual([null, [["Seans bitince açılır", "info"]]]);
  mockGercek = { snapshot: {}, donanimBelirsiz: false };
  u.rerender(<Agac />);
  await bas(u);
  expect(o!.durum.bolum?.id).toBe("v1");
});

it("bölümü olmayan profilde / sağlayıcı yokken düğme yok, kart yerinde", async () => {
  defteriBosalt();
  const u = await ciz();
  expect(u.queryAllByTestId("ana-karsilama-tanitim")).toHaveLength(0);
  const y = render(<KarsilamaKarti arastirma onEkle={jest.fn()} onBaslat={jest.fn()} />);
  expect([y.queryAllByTestId("ana-karsilama-tanitim").length, y.toJSON() !== null]).toEqual([0, true]);
});
