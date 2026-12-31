// Author: mertaygn, cglrgrkn
/**
 * TG2a — ortak parçaların sözleşmesi (tasarım s. 5): kap, panel, liste satırı, değer satırı, rozet, sekme, şerit, çip. Görünüş için değil,
 * ekranların GÜVENDİĞİ davranış için: ayrı basış hedefleri, seçili hâlin renk dışında da belli olması, yer daralınca kesilmek yerine sarması.
 */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Responsive> } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));

import { StyleSheet, Text, View } from "react-native";
import { fireEvent, render, screen, within } from "@testing-library/react-native";
import { ChevronDown, ChevronRight } from "lucide-react-native";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { CloseButton } from "@/components/ui/CloseButton";
import { List, ListDivider, ListGroupHeader, ListRow, ListSkeleton } from "@/components/ui/ListRow";
import { Notice } from "@/components/ui/Notice";
import { Page } from "@/components/ui/Page";
import { Panel, Section } from "@/components/ui/Panel";
import { Tabs } from "@/components/ui/Tabs";
import { ValueRow } from "@/components/ui/ValueRow";
import { columnRule } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { setWindow } from "../../domain/__tests__/windowSize";

const desktop = { width: 1707, height: 960, shellKind: "sidebar" as const, contentWidth: 1427 };
beforeEach(() => { mockWindow.now = desktop; });
const flat = (style: unknown) => (StyleSheet.flatten(style as object) ?? {}) as Record<string, unknown>;
const Icon = (p: { color?: string; size?: number; name: string }) => <View testID={p.name} {...(p as object)} />;

describe("Page", () => {
  const order = () => screen.getAllByText(/^(ana|yan)$/).map((t) => t.props.children);
  const tree = (extra = {}) => <Page testID="page" side={<Text>yan</Text>} {...extra}><Text>ana</Text></Page>;

  it("KRİTİK: yer varken yan sütun 440 px ve yanda; 820 px'in altında alta iner, tam genişlik olur", () => {
    const u = render(tree());
    expect(flat(screen.getByTestId("page").props.style)).toMatchObject({ flexDirection: "row", maxWidth: 1640, alignSelf: "center" });
    expect(flat(screen.getByTestId("page-side").props.style).width).toBe(440);
    mockWindow.now = { ...desktop, contentWidth: 819 };
    u.rerender(tree());
    expect(flat(screen.getByTestId("page").props.style).flexDirection).toBeUndefined();
    expect(flat(screen.getByTestId("page-side").props.style).width).toBeUndefined();
    expect(order()).toEqual(["ana", "yan"]);
  });
  it("`sideFirst` yalnız tek sütunda öne alır; yan yanayken sağda kalır", () => {
    const u = render(tree({ sideFirst: true }));
    expect(order()).toEqual(["ana", "yan"]);
    mockWindow.now = { ...desktop, contentWidth: 400 };
    u.rerender(tree({ sideFirst: true }));
    expect(order()).toEqual(["yan", "ana"]);
  });
  it("KRİTİK: `header` iki sütunun da üstünde tam genişlikte durur (sütunlar onun altından başlar); tek sütunda önce o okunur", () => {
    const header = <Text>ana üst</Text>;
    const all = () => screen.getAllByText(/^(ana üst|ana|yan)$/).map((x) => x.props.children);
    const u = render(tree({ header }));
    expect(flat(screen.getByTestId("page").props.style)).toMatchObject({ maxWidth: 1640, alignSelf: "center" });
    expect(flat(screen.getByTestId("page").props.style).flexDirection).toBeUndefined();
    expect(flat(screen.getByTestId("page-columns").props.style)).toMatchObject({ flexDirection: "row", gap: 20 });
    expect(within(screen.getByTestId("page-columns")).queryByText("ana üst")).toBeNull();
    expect(flat(screen.getByTestId("page-side").props.style).width).toBe(440);
    expect(all()).toEqual(["ana üst", "ana", "yan"]);
    mockWindow.now = { ...desktop, contentWidth: 400 };
    u.rerender(tree({ header, sideFirst: true }));
    expect(flat(screen.getByTestId("page-columns").props.style).flexDirection).toBeUndefined();
    expect(all()).toEqual(["ana üst", "yan", "ana"]);
    u.rerender(<Page header={header} side={<Text>yan</Text>}><Text>ana</Text></Page>); // kimliksiz de çizilir
    expect(all()).toEqual(["ana üst", "ana", "yan"]);
    u.rerender(<Page header={header}><Text>ana</Text></Page>);
    expect(all()).toEqual(["ana üst", "ana"]);
  });
  it("KRİTİK: alçak pencerede (yan telefon, 880 × 600) yan sütun yalnız isteyen ekranda ve en az 600 px içerikte yanda durur", () => {
    const at = (extra: object, contentWidth: number, height: number) => {
      mockWindow.now = { ...desktop, contentWidth, height };
      const u = render(tree(extra));
      const row = flat(screen.getByTestId("page").props.style).flexDirection === "row";
      u.unmount();
      return row;
    };
    const low = { columnsWhenLow: true };
    expect([at(low, 712, 600), at(low, 712, 390), at(low, 600, 639)]).toEqual([true, true, true]);
    expect([at({}, 712, 600), at(low, 599, 600), at(low, 712, 640)]).toEqual([false, false, false]);
    expect([at({}, 820, 900), at(low, 820, 390)]).toEqual([true, true]);
  });
  it("geniş ama alçak pencere (1280 × 520) GENİŞ yerleşimdir: alçak pencereye özel kısaltma yalnız dar içerikte uygulanır", () => {
    expect(columnRule({ contentWidth: 1072, height: 520 })).toEqual({ wide: true, low: false });
    expect(columnRule({ contentWidth: 712, height: 520 })).toEqual({ wide: false, low: true });
  });
  it("form / ayar sayfası soldan başlar ve 900 px'i geçmez; kimliksiz de çizilir", () => {
    const u = render(<Page width="reading" testID="page"><Text>ana</Text></Page>);
    expect(flat(screen.getByTestId("page").props.style)).toMatchObject({ maxWidth: 900, alignSelf: "flex-start" });
    u.rerender(<Page side={<Text>yan</Text>}><Text>ana</Text></Page>);
    expect(order()).toEqual(["ana", "yan"]);
  });
});

describe("Panel · Section · Card", () => {
  it("başlık ekran okuyucuya başlıktır; başlıksız panelde şerit, dipsizde alt şerit çizilmez; `flush` dolguyu kaldırır", () => {
    const u = render(<Panel title="Doz" icon={<Icon name="i" />} action={<Text>Tümü</Text>} footer={<Text>Kaydet</Text>} testID="p"><Text>gövde</Text></Panel>);
    expect(screen.getByRole("header").props.children).toBe("Doz");
    expect(screen.getByTestId("i").props.color).toBe(colors.textSecondary);
    expect(screen.getByTestId("p").children).toHaveLength(3);
    const padding = () => flat(screen.getByText("gövde").parent?.parent?.props.style).padding;
    expect(padding()).toBe(20);
    u.rerender(<Panel flush testID="p"><Text>gövde</Text></Panel>);
    expect(screen.queryByRole("header")).toBeNull();
    expect(screen.getByTestId("p").children).toHaveLength(1);
    expect(padding()).toBeUndefined();
    expect(flat(screen.getByTestId("p").props.style).overflow).toBe("hidden");
  });
  it("başlık şeridi telefonda 50, bilgisayarda 56 px", () => {
    const height = () => { const u = render(<Panel title="Doz" testID="p"><Text>x</Text></Panel>); const h = flat((u.getByTestId("p").children[0] as { props: { style?: unknown } }).props.style).minHeight; u.unmount(); return h; };
    expect(height()).toBe(56);
    mockWindow.now = { width: 384, height: 823, shellKind: "bottom", contentWidth: 356 };
    expect(height()).toBe(50);
  });
  it("GK6 YENİ-A13: rozetli başlık iki satıra inince üst ve alt çizgiye yapışmaz; tek satırlık başlığın boyu aynı", () => {
    for (const [w, bar] of [[desktop, 56], [{ width: 384, height: 823, shellKind: "bottom" as const, contentWidth: 356 }, 50]] as const) {
      mockWindow.now = w;
      const u = render(<Panel title="Dokunmadan ölçülen sıcaklık (°C)" action={<Text>CANLI</Text>} testID="p"><Text>x</Text></Panel>);
      const header = flat((u.getByTestId("p").children[0] as { props: { style?: unknown } }).props.style);
      const title = flat(screen.getByRole("header").props.style);
      const action = flat(screen.getByText("CANLI").parent?.parent?.props.style);
      expect(action.alignContent).toBe("center"); // kendini üste yaslayan rozet (alignSelf) de ortada durur
      const edge = Number(header.paddingVertical);
      expect(edge + Number(title.paddingVertical)).toBeGreaterThanOrEqual(12); // yazı ile çizgi arası (4 px idi)
      expect([header.minHeight, header.rowGap, Number(action.minHeight) + 2 * edge + Number(header.borderBottomWidth)]).toEqual([bar, 0, bar]); // rozetin satırı da şerit boyunda
      u.unmount();
    }
  });
  it("GK6 YENİ-C4: boşluksuz uzun başlık panelin eninde bölünür (Geçmiş özetinde hasta adı yatay kaydırma çubuğu çıkarıyordu)", () => {
    render(<Panel title={"Abcdefghij".repeat(11)}><Text>x</Text></Panel>);
    const title = screen.getByRole("header");
    expect([flat(title.props.style).minWidth, title.props.numberOfLines]).toEqual([0, undefined]);
  });
  it("sağda açılan form: `onClose` verilen panelin başlığında X vardır ve kapatır", () => {
    const onClose = jest.fn();
    const u = render(<Panel title="Hasta Düzenle" onClose={onClose} testID="p"><Text>x</Text></Panel>);
    fireEvent.press(screen.getByTestId("p-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
    u.rerender(<Panel onClose={onClose}><Text>x</Text></Panel>);
    fireEvent.press(screen.getByLabelText("Kapat"));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
  it("bölüm ÇERÇEVESİZDİR (panel içinde kart olmaz); açıklaması ve sağ işi varsa çizilir", () => {
    const u = render(<Section title="Bobinler" hint="3. bobin sensörün altında" action={<Text>Tümü</Text>} testID="s"><Text>x</Text></Section>);
    const s = flat(screen.getByTestId("s").props.style);
    expect([s.borderWidth, s.backgroundColor]).toEqual([undefined, undefined]);
    expect(screen.getByText("3. bobin sensörün altında")).toBeTruthy();
    u.rerender(<Section title="Bobinler" />);
    expect(screen.queryByText("3. bobin sensörün altında")).toBeNull();
  });
  it("kart düzdür: panel rengi, tek renk çizgi, gölge yok; çağıranın yerleşim stili eklenir", () => {
    render(<Card style={{ gap: 7 }}><Text>x</Text></Card>);
    const s = flat(screen.getByText("x").parent?.parent?.props.style);
    expect(s).toEqual({ backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: 10, padding: 20, gap: 7 });
  });
});

describe("Liste satırı", () => {
  it("KRİTİK: satıra basış ile sağdaki düğme AYRI hedeftir; düğmeye basınca satır açılmaz", () => {
    const row = jest.fn(), start = jest.fn();
    render(<ListRow title="Boncuk" subtitle="Kedi · Tekir" onPress={row} testID="row" trailing={<Text onPress={start}>Seans</Text>} chevron />);
    expect(within(screen.getByTestId("row")).queryByText("Seans")).toBeNull();
    fireEvent.press(screen.getByText("Seans"));
    expect([row, start].map((f) => f.mock.calls.length)).toEqual([0, 1]);
    fireEvent.press(screen.getByText("Boncuk"));
    expect(row).toHaveBeenCalledTimes(1);
  });
  it("seçili satır yalnız renkle anlatılmaz: ekran okuyucuya bildirilir, solda çizgi vardır", () => {
    const u = render(<ListRow title="Boncuk" icon={<Icon name="i" />} onPress={() => {}} selected testID="row" />);
    const marker = () => u.UNSAFE_getAllByType(View).filter((v) => flat(v.props.style).width === 3);
    expect(screen.getByTestId("row").props.accessibilityState).toEqual({ selected: true });
    expect(marker().length).toBeGreaterThan(0);
    u.rerender(<ListRow title="Boncuk" icon={<Icon name="i" />} onPress={() => {}} testID="row" />);
    expect(screen.getByTestId("row").props.accessibilityState).toEqual({ selected: false });
    expect(marker()).toHaveLength(0);
  });
  it("ayrıntısı altında açılan satır açık / kapalı diye bildirilir, oku aşağı döner", () => {
    const u = render(<ListRow title="Boncuk" onPress={() => {}} expanded={false} chevron accessibilityHint="Ayrıntıları açar" testID="row" />);
    const arrows = () => [ChevronRight, ChevronDown].map((I) => u.UNSAFE_queryAllByType(I).length);
    const row = () => screen.getByTestId("row").props;
    expect([row().accessibilityState, row().accessibilityHint, row()["aria-current"], arrows()]).toEqual([{ expanded: false }, "Ayrıntıları açar", undefined, [1, 0]]);
    u.rerender(<ListRow title="Boncuk" onPress={() => {}} expanded chevron testID="row" />);
    expect([row().accessibilityState, row()["aria-current"], arrows()]).toEqual([{ expanded: true }, undefined, [0, 1]]);
  });
  it("basılmayan satır düğme DEĞİLDİR; `leading` yuvanın yerine geçer; ad ve alt yazı kesilmez", () => {
    render(<ListRow title="Karabaş" subtitle="Köpek" icon={<Icon name="i" />} leading={<Icon name="photo" />} meta={<Text>12 dk</Text>} testID="row" />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByTestId("i")).toBeNull();
    expect(screen.getByTestId("photo")).toBeTruthy();
    for (const ad of ["Karabaş", "Köpek"]) expect(screen.getByText(ad).props.numberOfLines).toBeUndefined();
  });
  it("uzun adlı satır basılsa da basılmasa da enini adından alır (rozet adın altına iner)", () => {
    const width = () => flat(screen.getByTestId("row").props.style);
    const u = render(<ListRow title="Uzun ad" longTitle testID="row" />);
    const still = width();
    u.rerender(<ListRow title="Uzun ad" longTitle onPress={() => {}} testID="row" />);
    expect([still.flexBasis, still.flexGrow, still.flexShrink]).toEqual([width().flexBasis, width().flexGrow, width().flexShrink]);
    u.rerender(<ListRow title="Uzun ad" testID="row" />);
    expect(width()).not.toEqual(still);
  });
  it("KRİTİK (yazı büyütülmüş telefon): tarih ya da rozet adın altına iner, ada bir harflik yer kalmaz; normal yazıda ve yalnız adda yan yana", () => {
    const drops = (fontScale: number, meta?: React.ReactNode) => {
      setWindow(360, 740, fontScale);
      const u = render(<ListRow title="Duman" subtitle="Manuel · 20 dk" meta={meta} testID="row" />);
      const wraps = screen.getByTestId("row").findAll((n: { type: unknown; props: { style?: unknown } }) => n.type === "View" && flat(n.props.style).flexWrap === "wrap").length > 0;
      u.unmount();
      return wraps;
    };
    expect([drops(1, <Text>31.12.2026 · 16:40</Text>), drops(2, <Text>31.12.2026 · 16:40</Text>), drops(2)]).toEqual([false, true, false]);
  });
  it("liste satırların ARASINA çizgi koyar (boş çocuk çizgi üretmez); gün başlığı başlıktır", () => {
    render(<List><ListGroupHeader title="Bugün" />{null}<ListRow title="a" /><ListRow title="b" /></List>);
    expect(screen.getByRole("header").props.children).toBe("Bugün");
    expect(screen.UNSAFE_getAllByType(ListDivider)).toHaveLength(2);
  });
  it("beklerken satır YERİ görünür, ekran okuyucu ne beklendiğini duyar, hiçbir şey sonsuz dönmez", () => {
    render(<ListSkeleton label="Hastalar yükleniyor" rows={4} testID="s" />);
    expect(screen.getByRole("progressbar").props.accessibilityLabel).toBe("Hastalar yükleniyor");
    expect(screen.UNSAFE_getAllByType(View).filter((v) => flat(v.props.style).width === 44).length).toBe(4);
  });
  it("satır sayısı verilmezse üç", () => {
    render(<ListSkeleton label="Yükleniyor" />);
    expect(screen.UNSAFE_getAllByType(View).filter((v) => flat(v.props.style).width === 44).length).toBe(3);
  });
});

describe("Değer satırı · rozet · şerit", () => {
  it("değer yazı, sayı ya da parça olabilir; sığmayınca alta iner", () => {
    const u = render(<ValueRow label="Frekans" value="50 Hz" testID="v" />);
    expect(flat(screen.getByTestId("v").props.style).flexWrap).toBe("wrap");
    expect(screen.getByText("50 Hz")).toBeTruthy();
    u.rerender(<ValueRow label="Seans" value={12} />);
    expect(screen.getByText("12")).toBeTruthy();
    u.rerender(<ValueRow label="Durum" value={<Badge label="Tamamlandı" tone="good" icon={<Icon name="i" />} />} />);
    expect(flat(screen.getByText("Tamamlandı").props.style).color).toBe(colors.good);
    expect(screen.getByTestId("i").props.color).toBe(colors.good);
  });
  it("sarabilen şeritte tek satır içerik dikeyde ortada durur (panel başlığı, liste satırı, uyarı)", () => {
    // Görüntüde yakalandı: `flexWrap` + `minHeight` varken `alignItems: center` tek başına yetmez, içerik üste yapışıyordu.
    render(<><Panel title="Doz" testID="p"><Text>x</Text></Panel><ListRow title="Zeytin" testID="r" /><Notice text="u" testID="n" /></>);
    const strips = screen.UNSAFE_getAllByType(View).map((v) => flat(v.props.style)).filter((s) => s.flexWrap === "wrap" && s.minHeight);
    expect(strips.length).toBeGreaterThanOrEqual(3);
    expect(strips.map((s) => s.alignContent)).toEqual(strips.map(() => "center"));
  });
  it("rozet türü verilmezse nötr", () => {
    render(<Badge label="Durduruldu" testID="b" />);
    expect(flat(screen.getByTestId("b").props.style).backgroundColor).toBe(colors.surfaceSelected);
  });
  it.each([["warn", "alert"], ["danger", "alert"], ["info", undefined], ["good", undefined]] as const)("%s şeridi: ekran okuyucuya rol %s", (tone, role) => {
    render(<Notice text="Cihaza bağlanılamıyor" tone={tone} testID="n" action={<Text>Bağlan</Text>} />);
    expect(screen.getByTestId("n").props.accessibilityRole).toBe(role);
    expect(screen.getByText("Bağlan")).toBeTruthy();
  });
  it("geniş ekranda (≥ 2200) rozet, onay imi ve X de büyür", () => {
    const sizes = () => {
      const u = render(<><Badge label="Hazır" testID="b" /><Chip label="Kusma" active onPress={() => {}} testID="c" /><CloseButton onPress={() => {}} testID="x" /></>);
      const icon = (id: string) => Math.max(...u.getByTestId(id).findAll((n: { props: unknown }) => typeof (n.props as { size?: number }).size === "number").map((n: { props: { size: number } }) => n.props.size));
      const out = [flat(u.getByTestId("b").props.style).minHeight, icon("c"), icon("x")];
      u.unmount();
      return out;
    };
    expect(sizes()).toEqual([26, 16, 22]);
    mockWindow.now = { ...desktop, width: 2560, height: 1440 };
    expect(sizes()).toEqual([36, 21, 29]);
  });
  it("uyarı ve hata şeridindeki düğmenin kenarı şeridin rengindedir; bilgi şeridinde düğmenin kendi kenarı", () => {
    const edge = (tone: "warn" | "danger" | "info" | "good") => {
      const u = render(<Notice text="u" tone={tone} action={<Button label="Bağlan" variant="secondary" testID="b" />} />);
      const c = flat(u.getByTestId("b").props.style).borderColor;
      u.unmount();
      return c;
    };
    expect([edge("warn"), edge("danger"), edge("info"), edge("good")]).toEqual([colors.warn, colors.dangerText, colors.controlLine, colors.controlLine]);
  });
  it("kapalı asıl düğmenin yazısı öteki düğmelerle aynı kalınlıkta", () => {
    const weight = (disabled: boolean) => { const u = render(<Button label="Kaydet" disabled={disabled} />); const w = flat(u.getByText("Kaydet").props.style).fontWeight; u.unmount(); return w; };
    expect([weight(false), weight(true)]).toEqual(["700", "600"]);
  });
  it("şerit türü verilmezse bilgi; kendi simgesi verilebilir", () => {
    render(<Notice text="Kayıtlar bu bilgisayarda" icon={<Icon name="i" />} />);
    expect(screen.getByTestId("i").props.color).toBe(colors.accent);
  });
});

describe("Sekme · çip", () => {
  it("seçili sekme bildirilir, basınca anahtarı gelir, uzun ad kesilmez", () => {
    const onChange = jest.fn();
    render(<Tabs value="a" onChange={onChange} items={[{ key: "a", label: "Hazır ayar (literatür)", icon: <Icon name="i" /> }, { key: "b", label: "Manuel", icon: <Icon name="j" /> }, { key: "c", label: "AI Pro" }]} />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.props.accessibilityState.selected)).toEqual([true, false, false]);
    expect([screen.getByTestId("i").props.color, screen.getByTestId("j").props.color]).toEqual([colors.accent, colors.textSecondary]);
    fireEvent.press(screen.getByText("Manuel"));
    expect(onChange).toHaveBeenCalledWith("b");
    expect(screen.getByText("Hazır ayar (literatür)").props.numberOfLines).toBeUndefined();
  });
  it("KRİTİK: yazı çok büyütülünce tek uzun sözcük ekrandan taşmaz: sekme kabını aşmaz, değer (ör. e-posta) satırında daralır", () => {
    const u = render(<Tabs value="a" onChange={() => {}} items={[{ key: "a", label: "Benim Hastalarım (4)" }]} />);
    expect(flat(screen.getByRole("tab").props.style)).toMatchObject({ maxWidth: "100%" });
    u.unmount();
    render(<ValueRow label="Hekim" value="hekim@example.invalid" />);
    expect(flat(screen.getByText("hekim@example.invalid").props.style)).toMatchObject({ flexShrink: 1, minWidth: 0 });
  });
  it("KRİTİK: kısa adlı sekmenin ('ay', 'yıl') dokunma alanı da iki yönde ≥ 44 px", () => {
    render(<Tabs value="yil" onChange={() => {}} items={[{ key: "yil", label: "yıl" }, { key: "ay", label: "ay" }]} />);
    for (const tab of screen.getAllByRole("tab")) {
      const { minWidth, minHeight } = flat(tab.props.style) as { minWidth: number; minHeight: number };
      expect(Math.min(minWidth, minHeight)).toBeGreaterThanOrEqual(44);
    }
  });
  it("KRİTİK: seçili çipte onay imi vardır (seçim yalnız renkle anlatılmaz); rengini kendi veren eski çip DEĞİŞMEZ", () => {
    const icons = () => screen.UNSAFE_root.findAll((n: { props: unknown }) => (n.props as { color?: string; size?: number })?.size === 16);
    const u = render(<Chip label="Kusma" onPress={() => {}} active testID="c" />);
    expect(icons().length).toBeGreaterThan(0);
    expect(flat(screen.getByTestId("c").props.style)).toMatchObject({ backgroundColor: colors.accentSoft, borderColor: colors.accent });
    u.rerender(<Chip label="Kusma" onPress={() => {}} testID="c" />);
    expect(icons()).toHaveLength(0);
    u.rerender(<Chip label="Kusma" onPress={() => {}} active activeStyle={{ backgroundColor: "#111111" }} style={{}} testID="c" />);
    expect(icons()).toHaveLength(0);
    expect(flat(screen.getByTestId("c").props.style).backgroundColor).toBe("#111111");
  });
});
