// Author: mertaygn, cglrgrkn
/**
 * Seans'ın hasta satırı (onaylı tasarım s. 20–22, 140, 144): seçilmemişken tek satır, seçiliyken ad · tür · kilo · yaş; liste, ekran isterse
 * ACİL DURDUR'un ALTINDA açılır. GERÇEK: PatientGate + seçici. SAHTE: ağ, bağlamlar.
 */
const mockNav = { selectedPatient: null as null | Record<string, string>, setSelectedPatient: jest.fn(), navigateTo: jest.fn() };
const mockMode = { isExpert: true, isResearcher: false };
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => mockNav }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockMode }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "vet@klinik.com" }) }));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => ({
    total: 2,
    data: [{ id: "1", name: "Boncuk", species: "Kedi", breed: "Tekir", owner: "Örnek Sahip" }, { id: "2", name: "Maviş", species: "", breed: null }],
  })),
}));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { StyleSheet, Text, View } from "react-native";
import { FlaskConical, Grid3x3 } from "lucide-react-native";
import i18n from "i18next";
import { PatientGate } from "../PatientGate";
import { PatientPickerOutlet } from "../PatientPickerOutlet";

const WIDE = { width: 1280, height: 800, scale: 1, fontScale: 1 };
const PHONE = { width: 390, height: 844, scale: 1, fontScale: 1 };
const LARGE_TEXT = { ...PHONE, width: 360, fontScale: 2 };
const windowSize = (size: typeof WIDE) =>
  jest.spyOn(jest.requireActual<typeof import("react-native")>("react-native"), "useWindowDimensions").mockReturnValue(size);
const HINT = () => i18n.t("hasta.sozluk.klinik.uyari");

/** Seans ekranının düzeni: ACİL DURDUR, altında açılan liste. */
const Screen = ({ running = false }: { running?: boolean }) => (
  <PatientGate soft pickerInContent seansSuruyor={running}>
    <View testID="stop" />
    <View testID="under-stop"><PatientPickerOutlet /></View>
  </PatientGate>
);
const open = async (u: ReturnType<typeof render>) => {
  await act(async () => { fireEvent.press(u.getByRole("button", { name: mockNav.selectedPatient ? /Değiştir/ : "Hasta seçin" })); });
};
const inside = (u: ReturnType<typeof render>, id: string) => u.getByTestId(id).findAll((n: { props: { testID?: string } }) => n.props.testID === "hasta-secici-liste").length > 0;

beforeEach(() => {
  mockNav.selectedPatient = null;
  mockNav.setSelectedPatient.mockClear();
  mockMode.isExpert = true;
  mockMode.isResearcher = false;
});

describe("hasta seçilmemişken", () => {
  it("genişte açıklama ve 'Hasta Ekle' satırda; telefonda tek sıra, ekleme açılan listenin altında", async () => {
    windowSize(WIDE);
    const wide = render(<Screen />);
    expect(wide.queryByText(HINT())).not.toBeNull();
    expect(wide.queryByTestId("kapi-ekle")).not.toBeNull();
    wide.unmount();

    windowSize(PHONE);
    const phone = render(<Screen />);
    expect(phone.queryByText(HINT())).toBeNull();
    expect(phone.queryByTestId("kapi-ekle")).toBeNull();
    await open(phone);
    expect(phone.queryByLabelText("Hasta Ekle — Hastalar ekranına git")).not.toBeNull();
  });

  it("telefonda da YALNIZ Seans satırı kısalır: içeriği gizleyen kapıda açıklama ve ekleme durur", () => {
    windowSize(PHONE);
    const u = render(<PatientGate><Text>İÇERİK</Text></PatientGate>);
    expect(u.queryByText(HINT())).not.toBeNull();
    expect(u.queryByTestId("kapi-ekle")).not.toBeNull();
  });

  it("KRİTİK (yazı büyütülmüş telefon): 'seçin' ve 'Ekle' alt alta durur, birbirinin üstüne binmez; normal yazıda yan yana", () => {
    const direction = (size: typeof WIDE) => {
      windowSize(size);
      const u = render(<PatientGate><Text>İÇERİK</Text></PatientGate>);
      let row = u.getByTestId("kapi-ekle").parent;
      while (row && StyleSheet.flatten(row.props.style)?.width !== "100%") row = row.parent;
      const found = [StyleSheet.flatten(row!.props.style).flexDirection, StyleSheet.flatten(u.getByRole("button", { name: "Hasta seçin" }).props.style).flex];
      u.unmount();
      return found;
    };
    expect([direction(PHONE), direction(LARGE_TEXT)]).toEqual([["row", 1], ["column", undefined]]);
  });

  it("KRİTİK: liste ACİL DURDUR'un altında açılır; seans sürerken kapıyla birlikte içeriğin altında", async () => {
    windowSize(WIDE);
    const u = render(<Screen />);
    await open(u);
    expect(inside(u, "under-stop")).toBe(true);
    expect(inside(u, "hasta-kapisi")).toBe(false);
    u.rerender(<Screen running />);
    await act(async () => {});
    expect(inside(u, "under-stop")).toBe(false);
    expect(inside(u, "hasta-kapisi")).toBe(true);
  });

  it("satırda tür · ırk ve sahip; yazılmamış alan boş ayraç bırakmaz", async () => {
    windowSize(WIDE);
    const u = render(<Screen />);
    await open(u);
    expect(u.queryByText("Kedi · Tekir")).not.toBeNull();
    expect(u.queryByText("Sahip: Örnek Sahip")).not.toBeNull();
    expect(u.getByLabelText("Seç: Maviş")).toHaveTextContent("Maviş");
  });

  it("KRİTİK (göz R2-30): sahip / grup genişte satırın sağında, telefonda adın altında tam genişlikte", async () => {
    const owner = async (size: typeof WIDE) => {
      windowSize(size);
      const u = render(<Screen />);
      await open(u);
      const text = u.getByText("Sahip: Örnek Sahip");
      const got = [StyleSheet.flatten(text.props.style).maxWidth, text.parent?.parent === u.getByText("Boncuk").parent?.parent];
      u.unmount();
      return got;
    };
    expect(await owner(WIDE)).toEqual(["45%", false]);
    expect(await owner(PHONE)).toEqual([undefined, true]);
  });
});

describe("hasta seçiliyken", () => {
  const BONCUK = { id: "1", name: "Boncuk", species: "Kedi", owner: "Örnek Sahip", weight: "5.1", age: "9" };

  it("genişte ad · tür · kilo · yaş, telefonda ad · tür; sahip ikisinde de", () => {
    mockNav.selectedPatient = BONCUK;
    windowSize(WIDE);
    const wide = render(<Screen />);
    expect(wide.queryByText("Boncuk · Kedi · 5,1 kg · 9 yaş")).not.toBeNull();
    expect(wide.getByTestId("hasta-seridi-sahip")).toHaveTextContent("Sahip: Örnek Sahip");
    wide.unmount();
    windowSize(PHONE);
    const phone = render(<Screen />);
    // Göz R2-30: telefonda sahip / grup adın ALTINDA; yanında dururken ad ve numara üç satıra bölünüyordu.
    expect(phone.getByRole("button", { name: /Değiştir/ })).toHaveTextContent("Boncuk · Kedi Sahip: Örnek Sahip");
    expect(StyleSheet.flatten(phone.getByTestId("hasta-seridi-sahip").props.style).maxWidth).toBeUndefined();
  });

  it("KRİTİK (yazı büyütülmüş telefon): sahip adın altına iner, ad ortadan bölünmez", () => {
    mockNav.selectedPatient = BONCUK;
    windowSize(LARGE_TEXT);
    const u = render(<Screen />);
    expect(u.getByRole("button", { name: /Değiştir/ })).toHaveTextContent("Boncuk · Kedi Sahip: Örnek Sahip");
    expect(StyleSheet.flatten(u.getByTestId("hasta-seridi-sahip").props.style).maxWidth).toBeUndefined();
  });

  it("yalnız adı bilinen hastada ayraç yazılmaz; satır listeyi ACİL DURDUR'un altında açar ve kapatır", async () => {
    mockNav.selectedPatient = { id: "1", name: "Boncuk" };
    windowSize(WIDE);
    const u = render(<Screen />);
    const bar = () => u.getByRole("button", { name: /Değiştir/ });
    expect(bar()).toHaveTextContent("Boncuk");
    expect(bar().props.accessibilityState.expanded).toBe(false);
    await open(u);
    expect(inside(u, "under-stop")).toBe(true);
    expect(bar().props.accessibilityState.expanded).toBe(true);
    fireEvent.press(bar());
    expect(inside(u, "under-stop")).toBe(false);
  });

  it("araştırmada hayvan simgesi yerine deney simgesi", () => {
    mockMode.isExpert = false;
    mockMode.isResearcher = true;
    windowSize(WIDE);
    const bos = render(<Screen />);
    expect(bos.UNSAFE_queryByType(FlaskConical)).not.toBeNull();
    bos.unmount();
    mockNav.selectedPatient = { id: "9", name: "Plaka 3", species: "petri" };
    const u = render(<Screen />);
    expect(u.UNSAFE_queryByType(Grid3x3)).not.toBeNull();
  });
});
