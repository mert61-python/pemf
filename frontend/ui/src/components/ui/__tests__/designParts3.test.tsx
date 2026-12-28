// Author: mertaygn, cglrgrkn
/**
 * TG2b — kapalı düğmenin nedeni, aç / kapa anahtarı, uyarı şeridi, ekran kabı ve "Başlatmadan önce" özeti (tasarım s. 5, 20–23, 144–145).
 */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Omit<Responsive, "shellKind">> & { shellKind?: string } } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));

import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import i18n from "i18next";
import { SessionSummaryPanel } from "@/components/domain/SessionSummaryPanel";
import { ChevronDown, Lock } from "lucide-react-native";
import { LockReason } from "@/components/ui/LockReason";
import { Notice } from "@/components/ui/Notice";
import { Page } from "@/components/ui/Page";
import { Toggle } from "@/components/ui/Toggle";
import { colors } from "@/theme/tokens";
import { decimalText } from "@/utils/driveInputs";

const desktop = { width: 1707, height: 960, shellKind: "sidebar" as const, contentWidth: 1400 };
const phone = { width: 390, height: 844, shellKind: "bottomNav" as const, contentWidth: 366 };
beforeEach(() => { mockWindow.now = desktop; });
const flat = (style: unknown) => (StyleSheet.flatten(style as object) ?? {}) as Record<string, unknown>;
const order = () => screen.getAllByTestId(/^(main|aside)$/).map((n) => n.props.testID);

describe("Kapalı düğmenin nedeni", () => {
  it("tamamlayan yeri açıyorsa basılabilir bir satırdır (≥ 44); açmıyorsa düğme gibi okunmaz", () => {
    const open = jest.fn();
    const u = render(<LockReason testID="why" text="Önce hasta seçin." onPress={open} />);
    fireEvent.press(screen.getByRole("button"));
    expect([open.mock.calls.length, (flat(screen.getByTestId("why").props.style).minHeight as number) >= 44]).toEqual([1, true]);
    u.rerender(<LockReason testID="why" text="Süre tam dakika olmalı." />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Süre tam dakika olmalı.")).toBeTruthy();
  });
  it("uzun neden sarar, kilit simgesi EZİLMEZ (320 px'te 17 yerine 4 px çiziliyor, kilit nokta gibi görünüyordu)", () => {
    render(<LockReason text={"Satırlar kilitli — ".repeat(12)} onPress={() => undefined} />);
    for (const icon of [Lock, ChevronDown]) expect(flat(screen.UNSAFE_getByType(icon).props.style)).toMatchObject({ flexShrink: 0 });
  });
});

describe("Anahtar", () => {
  it("adı ve durumu okunur, basınca yeni değeri verir; topuz iki durumda da izinden ayrılır; kapalıyken basılmaz", () => {
    const change = jest.fn();
    const u = render(<Toggle testID="t" value={false} onChange={change} label="Çift yönlü" />);
    const sw = () => screen.getByTestId("t");
    fireEvent(sw(), "valueChange", true);
    expect([change.mock.calls, sw().props.accessibilityLabel, sw().props.value, sw().props.thumbTintColor]).toEqual([[[true]], "Çift yönlü", false, colors.text]);
    u.rerender(<Toggle testID="t" value onChange={change} label="Çift yönlü" disabled />);
    expect([sw().props.value, sw().props.thumbTintColor, sw().props.disabled]).toEqual([true, colors.onAccent, true]);
  });
});

it("uyarı şeridi: yazı boşsa yalnız başlık çizilir, altında boş satır kalmaz", () => {
  render(<Notice title="Seans tamamlandı." text="" />);
  expect(screen.UNSAFE_getAllByType(Text)).toHaveLength(1);
});

it("uyarı şeridi: başlığın altındaki açıklama yalnız bilgi şeridinde ikincildir; uyarıda tam okunur renkte ve boyda kalır", () => {
  const style = () => { const s = flat(screen.getByText("Açıklama").props.style); return [s.color, s.fontSize]; };
  const u = render(<Notice title="Ad" text="Açıklama" />);
  const [quiet, small] = style();
  expect(quiet).toBe(colors.textSecondary);
  u.rerender(<Notice title="Ad" text="Açıklama" tone="warn" />);
  expect(style()[0]).toBe(colors.text);
  expect(style()[1] as number).toBeGreaterThan(small as number);
  u.rerender(<Notice text="Açıklama" />);
  expect(style()[0]).toBe(colors.text);
});

describe("Ekran kabı", () => {
  function Form() {
    const [name, setName] = useState("");
    return <TextInput testID="main" value={name} onChangeText={setName} />;
  }
  const page = (side: boolean, first = false) => <Page side={side ? <View testID="aside" /> : undefined} sideFirst={first}><Form /></Page>;

  it("KRİTİK: yan sütun gelip gidince ve pencere daralınca içerik yeniden kurulmaz: yazılan kaybolmaz", () => {
    const u = render(page(true));
    fireEvent.changeText(screen.getByTestId("main"), "Pamuk");
    for (const [w, side] of [[desktop, false], [phone, true], [desktop, true], [phone, false]] as const) {
      mockWindow.now = w;
      u.rerender(page(side));
      expect([w.width, side, screen.getByTestId("main").props.value]).toEqual([w.width, side, "Pamuk"]);
    }
  });

  it("yer yoksa yan sütun alta iner; açılan form gibi öncelikliyse üste", () => {
    mockWindow.now = phone;
    const u = render(page(true));
    expect(order()).toEqual(["main", "aside"]);
    u.rerender(page(true, true));
    expect(order()).toEqual(["aside", "main"]);
    mockWindow.now = desktop;
    u.rerender(page(true, true));
    expect(order()).toEqual(["main", "aside"]);
  });

  it("KRİTİK: sekmeler telefonda üste alınan sütunun da ÜSTÜNDE kalır, sekme değişince yeniden kurulmaz; bilgisayarda içeriğin başında", () => {
    const tree = (side: boolean) => <Page head={<Form />} side={side ? <View testID="aside" /> : undefined} sideFirst><View testID="main" /></Page>;
    const all = () => screen.getAllByTestId(/^(tabs|main|aside)$/).map((n) => n.props.testID);
    function Form() {
      const [name, setName] = useState("");
      return <TextInput testID="tabs" value={name} onChangeText={setName} />;
    }
    for (const [w, together] of [[phone, ["tabs", "aside", "main"]], [desktop, ["tabs", "main", "aside"]]] as const) {
      mockWindow.now = w;
      const u = render(tree(true));
      expect(all()).toEqual(together);
      fireEvent.changeText(screen.getByTestId("tabs"), "x");
      u.rerender(tree(false));
      expect([all(), screen.getByTestId("tabs").props.value]).toEqual([["tabs", "main"], "x"]);
      u.unmount();
    }
  });
});

describe("Başlatmadan önce", () => {
  const cabin = { connected: [1, 2, 7], content: "plate" as const };
  const value = (id: string) => screen.getByTestId(`kontrol-ozet-${id}`);

  it("KRİTİK: eksik olan 'seçilmedi' yazar, yarım doz özetlenmez; seçim gelince aynı satır dolar", () => {
    const u = render(<SessionSummaryPanel cabin={cabin} subjectLabel="Hasta" subject="" target="" dose="" coils={[]} footer={<Text>Seansı Başlat</Text>} />);
    for (const id of ["hasta", "hedef", "bobin"]) expect(value(id)).toHaveTextContent(/seçilmedi$/);
    expect(value("doz")).toHaveTextContent(/—$/);
    expect(screen.getByText("Seansı Başlat")).toBeTruthy();
    mockWindow.now = phone;
    u.rerender(<SessionSummaryPanel cabin={cabin} subjectLabel="Örnek" subject="Örnek 01" target="Kırık" dose="15 Hz · %40 · 20 dk" coils={[1, 2, 7]} />);
    expect(value("hasta")).toHaveTextContent("ÖrnekÖrnek 01");
    expect(value("hedef")).toHaveTextContent(/Kırık$/);
    expect(value("doz")).toHaveTextContent(/15 Hz · %40 · 20 dk$/);
    expect(value("bobin")).not.toHaveTextContent(/seçilmedi/);
    expect(screen.queryByText("Seansı Başlat")).toBeNull();
  });
});

it("kutudaki ondalık ayraç dile uyar: Türkçede virgül, İngilizcede nokta", async () => {
  expect([decimalText("1.25"), decimalText("10")]).toEqual(["1,25", "10"]);
  await i18n.changeLanguage("en");
  expect(decimalText("1.25")).toBe("1.25");
  await i18n.changeLanguage("tr");
});
