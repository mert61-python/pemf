// Author: mertaygn, cglrgrkn
/**
 * TG2a — giriş kutusu, kabin çizimi, bobin kutuları, sonuç paneli (tasarım s. 5, 24, 46). Öteki parçalar: `designParts.test.tsx`.
 */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Responsive> } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));

import { createRef } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { fireEvent, render, screen, within } from "@testing-library/react-native";
import Svg, { Circle, G, Text as SvgText } from "react-native-svg";
import { CabinDrawing } from "@/components/ui/CabinDrawing";
import { BACK_COILS, FRONT_COILS, WELLS } from "@/components/ui/cabinPaths";
import { CoilPicker } from "@/components/ui/CoilPicker";
import { ResultPanel, ResultPanelSkeleton, ScoreScale } from "@/components/ui/ResultPanel";
import { ExampleInput } from "@/components/ui/ExampleInput";
import { TextField } from "@/components/ui/TextField";
import { SVG_TEXT } from "@/theme/fonts";
import { colors } from "@/theme/tokens";

const desktop = { width: 1707, height: 960, shellKind: "sidebar" as const };
beforeEach(() => { mockWindow.now = desktop; });
const flat = (style: unknown) => (StyleSheet.flatten(style as object) ?? {}) as Record<string, unknown>;
const Icon = (p: { color?: string; size?: number }) => <View testID="icon" {...(p as object)} />;

describe("Giriş kutusu", () => {
  const input = () => screen.getByTestId("f");
  const box = () => flat(screen.UNSAFE_getByType(ExampleInput).parent?.props.style);

  it("KRİTİK: etiket kutunun üstünde yazar ve kutunun adıdır; birim adla birlikte okunur; öteki özellikler kutuya geçer", () => {
    const onChangeText = jest.fn();
    const ref = createRef<TextInput>();
    const u = render(<TextField testID="f" label="Süre" unit="dk" value="20" onChangeText={onChangeText} keyboardType="numeric" maxLength={3} inputRef={ref} icon={<Icon />} right={<Text>x</Text>} />);
    expect(screen.getByText("Süre")).toBeTruthy();
    expect(screen.getByLabelText("Süre (dk)")).toBe(input());
    expect([input().props.keyboardType, input().props.maxLength, screen.getByTestId("icon").props.color]).toEqual(["numeric", 3, colors.textTertiary]);
    expect(ref.current).toBeTruthy();
    expect(screen.getByText("x")).toBeTruthy();
    fireEvent.changeText(input(), "25");
    expect(onChangeText).toHaveBeenCalledWith("25");
    u.rerender(<TextField testID="f" label="Duty" hideLabel />); // sütun başlığında yazan ad yinelenmez, sesli okumada kalır
    expect([u.queryAllByText("Duty").length, u.getByTestId("f").props.accessibilityLabel]).toEqual([0, "Duty"]);
    u.rerender(<TextField testID="f" label="Hasta adı" />);
    expect(input().props.accessibilityLabel).toBe("Hasta adı");
    u.rerender(<TextField testID="f" label="Ad" accessibilityLabel="Hastanın adı" />);
    expect(input().props.accessibilityLabel).toBe("Hastanın adı");
  });

  it("KRİTİK: hata renkten başka yazıyla da söylenir, ekran okuyucuya gider ve açıklamanın yerini alır", () => {
    const u = render(<TextField testID="f" label="Süre" hint="Dakika olarak" />);
    expect([screen.getByText("Dakika olarak").props.children, input().props.accessibilityHint]).toEqual(["Dakika olarak", "Dakika olarak"]);
    expect([box().borderColor, "aria-invalid" in input().props]).toEqual([colors.controlLine, false]);
    u.rerender(<TextField testID="f" label="Süre" hint="Dakika olarak" error="Süre en az 1 dakika olmalı." />);
    expect(flat(within(screen.getByRole("alert")).getByText("Süre en az 1 dakika olmalı.").props.style).flex).toBe(1); // uzun hatada simge ezilmez
    expect(screen.queryByText("Dakika olarak")).toBeNull();
    expect([box().borderColor, input().props["aria-invalid"], input().props.accessibilityHint]).toEqual([colors.dangerLine, true, "Süre en az 1 dakika olmalı."]);
  });

  it("hatalı kutu odaktayken de kırmızı kalır (eksik kutuya kendiliğinden gidilir); odağı kalın kenar gösterir", () => {
    render(<TextField testID="f" label="Ad" error="Ad gerekli." />);
    fireEvent(input(), "focus", {});
    expect([box().borderColor, box().borderWidth]).toEqual([colors.dangerLine, 2]);
  });

  it("odak kalın sarı kenardır, yazı yerinden oynamaz; çağıranın odak işleri de çalışır", () => {
    const onFocus = jest.fn(); const onBlur = jest.fn();
    const u = render(<TextField testID="f" label="Ad" onFocus={onFocus} onBlur={onBlur} />);
    const inset = () => (box().borderWidth as number) + (box().paddingHorizontal as number);
    const before = inset();
    fireEvent(input(), "focus", {});
    expect([box().borderColor, box().borderWidth, inset(), onFocus.mock.calls.length]).toEqual([colors.accent, 2, before, 1]);
    fireEvent(input(), "blur", {});
    expect([box().borderColor, box().borderWidth, onBlur.mock.calls.length]).toEqual([colors.controlLine, 1, 1]);
    u.rerender(<TextField testID="f" label="Ad" />);
    fireEvent(input(), "focus", {});
    fireEvent(input(), "blur", {});
    expect(box().borderWidth).toBe(1);
  });

  it("en az 44 px yükseklik; çok satırlı kutu 110 px ve yazı üstten başlar; kilitli kutu gri", () => {
    const u = render(<TextField testID="f" label="Ad" />);
    expect([box().minHeight, flat(input().props.style).minHeight]).toEqual([46, 44]);
    u.rerender(<TextField testID="f" label="Not" multiline />);
    expect([box().minHeight, flat(input().props.style).textAlignVertical]).toEqual([110, "top"]);
    u.rerender(<TextField testID="f" label="Ad" editable={false} />);
    expect([box().backgroundColor, input().props.editable, flat(input().props.style).color]).toEqual([colors.surfaceAlt, false, colors.textSecondary]);
  });
});

describe("Kabin çizimi", () => {
  const coil = (no: number) => screen.UNSAFE_getAllByType(G).find((g) => g.props.testID === `cabin-coil-${no}`)!.props as Record<string, unknown>;
  const rings = (no: number) => (coil(no).children as unknown[]).length;

  it("KRİTİK: yedi bobin bir kez çizilir; durum renkten başka çizgiyle de ayrılır", () => {
    expect([...BACK_COILS, ...FRONT_COILS].map((c) => c.no).sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    render(<CabinDrawing running={[1]} connected={[1, 2, 3]} selected={[3, 4]} accessibilityLabel="3 bobin bağlı, 1'i çalışıyor" />);
    expect([coil(1).stroke, coil(1).fill, coil(1).strokeWidth, coil(1).strokeDasharray, rings(1)]).toEqual([colors.accent, colors.accent, 3.2, undefined, 4]);
    expect([coil(2).stroke, coil(2).fill, coil(2).strokeDasharray, rings(2)]).toEqual([colors.textSecondary, "none", undefined, 4]);
    expect([coil(3).stroke, coil(3).fill, coil(3).strokeWidth]).toEqual([colors.accent, "none", 2.4]);
    expect([coil(4).stroke, coil(4).strokeDasharray, rings(4)]).toEqual([colors.accent, "7 7", 1]); // seçili ama bağlı değil: kesik kalır
    expect([coil(5).stroke, coil(5).strokeDasharray, coil(5).opacity, rings(5)]).toEqual([colors.textTertiary, "7 7", 0.5, 1]);
    expect(screen.getByLabelText("3 bobin bağlı, 1'i çalışıyor").props.accessibilityRole).toBe("image");
  });

  it("KRİTİK: bağlantı koptuktan sonra çalıştığı bildirilen bobin çalışıyor görünür (sürüş gizlenmez); veri gelince yeniden çizilir", () => {
    const u = render(<CabinDrawing connected={[]} accessibilityLabel="k" />);
    expect(coil(6).strokeDasharray).toBe("7 7");
    u.rerender(<CabinDrawing connected={[]} running={[6]} accessibilityLabel="k" />);
    expect([coil(6).stroke, coil(6).strokeDasharray]).toEqual([colors.accent, undefined]);
  });

  it("içindeki: kedi, köpek, kuyu plakası, fantom ya da boş", () => {
    const u = render(<CabinDrawing connected={[]} accessibilityLabel="k" />);
    const shown = () => ["cat", "dog", "plate", "phantom"].filter((c) => screen.queryByTestId(`cabin-${c}`));
    expect(shown()).toEqual([]);
    for (const c of ["cat", "dog", "plate", "phantom"] as const) {
      u.rerender(<CabinDrawing connected={[]} content={c} accessibilityLabel="k" />);
      expect(shown()).toEqual([c]);
    }
    expect(WELLS).toHaveLength(24);
  });

  it("çizim küçülünce bobin numarası ekranda küçülmez", () => {
    render(<CabinDrawing connected={[]} accessibilityLabel="k" testID="cabin" />);
    const size = () => Number(screen.UNSAFE_getAllByType(SvgText)[0].props.fontSize);
    const onScreen = (w: number) => { fireEvent(screen.getByTestId("cabin"), "layout", { nativeEvent: { layout: { width: w } } }); return (size() * w) / 742; };
    expect(onScreen(200)).toBeCloseTo(14, 1);
    expect(onScreen(300)).toBeCloseTo(14, 1);
    expect(onScreen(1100)).toBeGreaterThan(14);
    for (const text of screen.UNSAFE_getAllByType(SvgText)) expect(text.props).toMatchObject({ ...SVG_TEXT, fontWeight: "700" }); // tarayıcıda tırnaklı yazı tipine düşmez
    onScreen(0); // ölçü 0 gelirse varsayılan genişlik kullanılır, sonsuz büyük yazı çizilmez
    expect(size()).toBeLessThan(30);
  });

  it("KRİTİK: küçük çizimde büyüyen numara rozeti görünüm kutusunun kenarında kesilmez", () => {
    render(<CabinDrawing connected={[]} accessibilityLabel="k" testID="cabin" />);
    for (const width of [160, 200, 300, 560]) {
      fireEvent(screen.getByTestId("cabin"), "layout", { nativeEvent: { layout: { width } } });
      const [x, y, w, h] = String(screen.UNSAFE_getByType(Svg).props.viewBox).split(" ").map(Number);
      const badges = screen.UNSAFE_getAllByType(Circle).map((c) => c.props as { cx: number; cy: number; r: number });
      expect(badges).toHaveLength(7);
      expect(badges.filter((b) => b.cx - b.r < x || b.cy - b.r < y || b.cx + b.r > x + w || b.cy + b.r > y + h)).toEqual([]);
    }
  });
});

describe("Bobin kutuları", () => {
  it("KRİTİK: basınca kendi numarası gelir; seçili ve bağlı olmayan ayrılır; bağlı olmayan da seçilebilir; basma alanı komşuya taşmaz", () => {
    const onToggle = jest.fn();
    const pick = (testID?: string) => (
      <CoilPicker testID={testID} coils={[{ id: 1, connected: true }, { id: 2, connected: false }, { id: 3, connected: false }]} selected={new Set([1, 3])} onToggle={onToggle} labelFor={(id) => `Bobin ${id}`} />
    );
    const u = render(pick("c"));
    const st = (id: number) => flat(screen.getByTestId(`c-${id}`).props.style);
    fireEvent.press(screen.getByLabelText("Bobin 2"));
    expect(onToggle.mock.calls).toEqual([[2]]);
    expect([st(1).borderColor, st(1).borderStyle, st(2).borderStyle, st(3).borderStyle, st(3).borderColor]).toEqual([colors.accent, undefined, "dashed", "dashed", colors.accent]);
    expect([1, 2].map((id) => screen.getByTestId(`c-${id}`).props.accessibilityState.selected)).toEqual([true, false]);
    expect([st(1).width as number >= 44, st(1).minHeight as number >= 44, screen.getByTestId("c-1").props.hitSlop]).toEqual([true, true, undefined]);
    u.rerender(pick());
    expect(screen.queryByTestId("c-1")).toBeNull();
  });
  it("KRİTİK: hangi bobinin çizileceği tek kaynaktan gelir: takılı olmayan ek yuva çizilmez, ÇALIŞAN ek yuva çizilir (`gorunurBobinler`)", () => {
    const extra = (running: boolean) => {
      const u = render(<CoilPicker testID="c" coils={[{ id: 7, connected: false }, { id: 8, connected: false, running }]} selected={new Set()} onToggle={() => {}} labelFor={String} />);
      const seen = [7, 8].map((id) => u.queryByTestId(`c-${id}`) !== null);
      u.unmount();
      return seen;
    };
    expect([extra(false), extra(true)]).toEqual([[true, false], [true, true]]);
  });
});

describe("Sonuç paneli", () => {
  const fills = () => screen.UNSAFE_getAllByType(View).map((v) => flat(v.props.style)).filter((s) => s.height === "100%" && s.backgroundColor === colors.accent).map((s) => s.width);

  it("KRİTİK: cümle, puan, ne yapılacağı ve sorumluluk notu görünür; ayrıntı kapalı gelir, basınca açılır", () => {
    render(
      <ResultPanel title="Sonuç" headline="Hafif bulgu" score={{ value: 2, max: 10, label: "FGS Skoru" }} note="Kulak örtülüyse skor yanıltıcı olabilir."
        details={{ label: "Ayrıntı", content: <Text>AU 4: 0,2</Text>, testID: "d" }} actions={<Text>Veterinere gönder</Text>} disclaimer="Karar hekime aittir." testID="r">
        <Text>Gözlemlemeye devam edin.</Text>
      </ResultPanel>,
    );
    for (const x of ["Hafif bulgu", "Gözlemlemeye devam edin.", "Kulak örtülüyse skor yanıltıcı olabilir.", "Veterinere gönder", "Karar hekime aittir."]) expect(screen.getByText(x)).toBeTruthy();
    expect(screen.getByLabelText("FGS Skoru: 2 / 10")).toBeTruthy();
    expect(screen.queryByText("AU 4: 0,2")).toBeNull();
    expect(screen.getByTestId("d").props.accessibilityState.expanded).toBe(false);
    fireEvent.press(screen.getByTestId("d"));
    expect(screen.getByText("AU 4: 0,2")).toBeTruthy();
    expect(screen.getByTestId("d").props.accessibilityState.expanded).toBe(true);
  });

  it("puansız, notsuz, ayrıntısız sonuçta yalnız cümle ve sorumluluk notu", () => {
    render(<ResultPanel title="Sonuç" headline="Bulgu yok" disclaimer="Karar hekime aittir." />);
    expect(screen.getByText("Karar hekime aittir.")).toBeTruthy();
    expect([screen.queryByRole("image"), screen.queryByRole("button")]).toEqual([null, null]);
  });

  it("KRİTİK: cetvel puanı doğru gösterir: kesirli puan yarım dolar, aralık dışı değer taşmaz, 100'lük ölçek on parça olur", () => {
    const u = render(<ScoreScale value={2} max={10} label="p" />);
    expect(fills()).toEqual(["100%", "100%", ...Array(8).fill("0%")]);
    u.rerender(<ScoreScale value={7.4} text="7,4" max={10} label="p" />);
    expect(fills().slice(6)).toEqual(["100%", "40%", "0%", "0%"]);
    expect(screen.getByText("7,4")).toBeTruthy();
    u.rerender(<ScoreScale value={-3} max={5} label="p" />);
    expect(fills()).toEqual(Array(5).fill("0%"));
    u.rerender(<ScoreScale value={250} max={100} label="p" />);
    expect(fills()).toEqual(Array(10).fill("100%"));
    u.rerender(<ScoreScale value={35} max={100} label="p" />);
    expect(fills().slice(2, 5)).toEqual(["100%", "50%", "0%"]);
  });

  it("beklerken ne beklendiği yazar ve okunur", () => {
    render(<ResultPanelSkeleton title="Sonuç" label="Değerlendiriliyor" testID="w" />);
    expect([screen.getByRole("progressbar").props.accessibilityLabel, screen.getByText("Değerlendiriliyor").props.children]).toEqual(["Değerlendiriliyor", "Değerlendiriliyor"]);
  });
});
