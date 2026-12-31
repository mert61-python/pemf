// Author: mertaygn, cglrgrkn
/** Modüllerin ortak düzeni (tasarım s. 43–59, 145): düğmelerin yeri, sonucun yeri, boş alan, ipuçları, sıradaki adım. */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Responsive> } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));
jest.mock("@/hooks/useStageHeight", () => ({ useGaleriYuksekligi: () => 500 }));

import { StyleSheet, Text } from "react-native";
import { fireEvent, render, screen, within } from "@testing-library/react-native";
import { ArrowRight, Image as ImageIcon } from "lucide-react-native";
import { EmptyStage, ModuleWorkspace, NextStepPanel, TipsPanel } from "@/components/ai/ModuleWorkspace";
import { colors } from "@/theme/tokens";

type Node = ReturnType<typeof screen.getByTestId>;

const desktop = { width: 1440, height: 900, shellKind: "sidebar" as const, contentWidth: 1150 };
const phone = { width: 390, height: 844, shellKind: "bottom" as const, contentWidth: 358 };
beforeEach(() => { mockWindow.now = desktop; });
const flat = (style: unknown) => StyleSheet.flatten(style as object) as Record<string, unknown>;

const pick = jest.fn();
/** Ekrandaki yazılar, yukarıdan aşağıya. */
const order = () => screen.root.findAll((n: Node) => n.type === ("Text" as never)).map((n: Node) => [n.props.children].flat().join(""));
const workspace = (ek: Partial<Parameters<typeof ModuleWorkspace>[0]> = {}) => (
  <ModuleWorkspace
    testID="modul"
    description="Yüzdeki ağrı ifadesini ölçer."
    actions={[{ label: "Dosya seç", variant: "secondary", onPress: pick }, false, null, undefined, { label: "Değerlendir", accessibilityLabel: "Yüz — Değerlendir" }]}
    controls={<Text>seçenekler</Text>}
    footer={<Text>ısı haritası onayı</Text>}
    below={<Text>öteki panel</Text>}
    side={<Text>sonuç</Text>}
    {...ek}
  >
    <Text>görüntü</Text>
  </ModuleWorkspace>
);

it("geniş ekran: düğmeler açıklamanın yanında, görüntüden önce; sonuç sağ sütunda", () => {
  render(workspace());
  expect(order()).toEqual(["Yüzdeki ağrı ifadesini ölçer.", "Dosya seç", "Değerlendir", "seçenekler", "görüntü", "ısı haritası onayı", "öteki panel", "sonuç"]);
  expect(flat(screen.getByTestId("modul").props.style).flexDirection).toBe("row");
  // Dört düğmeli modülde satır kabından taşmaz (640–720 px pencerede "Değerlendir" ekranın dışında kalıyordu).
  const line = screen.root.findAll((n: Node) => n.type === ("View" as never) && flat(n.props.style)?.flexWrap === "wrap" && flat(n.props.style)?.maxWidth === "100%");
  expect(line.map((n: Node) => flat(n.props.style).flexShrink)).toEqual([1]);
  fireEvent.press(screen.getByRole("button", { name: "Dosya seç" }));
  expect(pick).toHaveBeenCalledTimes(1);
});

it("telefon: düğmeler görüntünün altında, sığanlar yan yana ve satırı doldurur; sonuç gelince (`resultFirst`) en üste çıkar", () => {
  mockWindow.now = phone;
  const u = render(workspace());
  expect(order()).toEqual(["Yüzdeki ağrı ifadesini ölçer.", "seçenekler", "görüntü", "Dosya seç", "Değerlendir", "ısı haritası onayı", "öteki panel", "sonuç"]);
  expect(flat(screen.getByRole("button", { name: "Yüz — Değerlendir" }).props.style).alignSelf).toBe("stretch");
  const cells = screen.root.findAll((n: Node) => n.type === ("View" as never) && flat(n.props.style)?.flexBasis === "auto").map((n: Node) => flat(n.props.style));
  expect(cells.map((c: Record<string, unknown>) => [c.flexGrow, c.flexShrink])).toEqual([[1, 1], [1, 1]]); // tabanı yazının kendisi: büyütülmüş yazıda alt alta iner
  expect(new Set(screen.getAllByRole("button").map((b: Node) => flat(b.props.style).minHeight)).size).toBe(1); // sarı ile çerçeveli aynı boyda
  u.rerender(workspace({ resultFirst: true }));
  expect(order()[0]).toBe("sonuç");
});

it("`actionsBelow`: geniş ekranda da düğmeler görüntünün altında; açıklama yoksa başlık şeridi çizilmez", () => {
  render(workspace({ actionsBelow: true, description: undefined, controls: undefined, footer: undefined, below: undefined }));
  expect(order()).toEqual(["görüntü", "Dosya seç", "Değerlendir", "sonuç"]);
  // Taban yazının kendisi: sığmayan düğme alt satıra iner (1120 px pencerede "Sesi değerlen…" diye kesiliyordu).
  const cells = screen.root.findAll((n: Node) => n.type === ("View" as never) && flat(n.props.style)?.flexBasis === "auto").map((n: Node) => flat(n.props.style));
  expect(cells.map((c: Record<string, unknown>) => [c.flexGrow, c.flexShrink])).toEqual([[1, 1], [1, 1]]);
  expect(screen.getAllByRole("button").map((x: Node) => flat(x.props.style).flex)).toEqual([undefined, undefined]);
});

it("açıklama şeridi yalnız düğme taşırken yüksektir: telefonda altında boşluk kalmaz", () => {
  const strip = () => flat((screen.getByText("Yüzdeki ağrı ifadesini ölçer.").parent!.parent as Node).props.style).minHeight;
  const u = render(workspace());
  expect(strip()).toBe(76);
  mockWindow.now = phone;
  u.rerender(workspace({ footer: undefined }));
  expect(strip()).toBeUndefined();
});

it("yalnız düğme varsa şerit yine çizilir; hiç düğme yoksa yalnız açıklama", () => {
  const u = render(workspace({ description: undefined }));
  expect(order().slice(0, 4)).toEqual(["", "Dosya seç", "Değerlendir", "seçenekler"]);
  u.rerender(workspace({ actions: undefined }));
  expect(order().slice(0, 2)).toEqual(["Yüzdeki ağrı ifadesini ölçer.", "seçenekler"]);
  expect(screen.queryAllByRole("button")).toHaveLength(0);
});

it("birden çok alt şerit ayrı satırlarda durur; çizilmeyen yer tutmaz", () => {
  render(workspace({ footer: [<Text key="a">onay</Text>, null, <Text key="b">ölçü</Text>] }));
  const strips = screen.root.findAll((n: Node) => n.type === ("View" as never) && flat(n.props.style)?.borderTopWidth === 1);
  expect(strips.map((s: Node) => within(s).getAllByText(/./).map((x) => x.props.children))).toEqual([["onay"], ["ölçü"]]);
});

describe("boş alan", () => {
  const stage = () => screen.getByTestId("bos");
  it("gelecek görüntünün yüksekliğini tutar; başlık ipucundan önce", () => {
    render(<EmptyStage testID="bos" icon={ImageIcon} title="Fotoğraf seçilmedi" hint="Bir dosya seçin." />);
    expect(flat(stage().props.style).minHeight).toBe(450);
    expect(order()).toEqual(["Fotoğraf seçilmedi", "Bir dosya seçin."]);
  });
  it("KRİTİK: telefonda yazısı kadardır, ekranın yarısını tutmaz: altındaki kamera düğmeleri kaydırmadan görünür (2.4.5)", () => {
    mockWindow.now = phone;
    render(<EmptyStage testID="bos" icon={ImageIcon} title="Fotoğraf seçilmedi" hint="Bir dosya seçin." />);
    const { minHeight, height, flexGrow, aspectRatio } = flat(stage().props.style);
    expect([minHeight, height, flexGrow, aspectRatio]).toEqual([undefined, undefined, undefined, undefined]);
  });
  it("telefonda düğmeleri içinde olan alan (Kedim) yüksekliğini korur: büyük düğme ekranın ortasında", () => {
    mockWindow.now = phone;
    render(<EmptyStage testID="bos" icon={ImageIcon} hint="Seçince değerlendirme başlar."><Text>Kamerayı aç</Text></EmptyStage>);
    expect(flat(stage().props.style).minHeight).toBe(360);
  });
  it.each([["geniş ekranda yan yana", desktop, "row"], ["telefonda alt alta", phone, "column"]])("başlıksız: düğmeler (%s) ipucundan önce", (_ad, size, direction) => {
    mockWindow.now = size;
    render(<EmptyStage testID="bos" icon={ImageIcon} hint="Seçince değerlendirme başlar."><Text>Kamerayı aç</Text></EmptyStage>);
    expect(order()).toEqual(["Kamerayı aç", "Seçince değerlendirme başlar."]);
    expect(flat(screen.getByText("Kamerayı aç").parent?.parent?.props.style).flexDirection).toBe(direction);
  });
});

it("ipuçları: başlık ekran okuyucuya başlıktır, maddeler sırasıyla", () => {
  render(<TipsPanel testID="ipuclari" title="Fotoğraf ipuçları" items={["Tam karşıdan çekin", "Tek kedi olsun"]} />);
  expect(screen.getByRole("header").props.children).toBe("Fotoğraf ipuçları");
  expect(order()).toEqual(["Fotoğraf ipuçları", "Tam karşıdan çekin", "Tek kedi olsun"]);
});

it("sıradaki adım: vurgu renginde ok ile tek cümle", () => {
  render(<NextStepPanel testID="siradaki" title="Sıradaki adım" text="Fotoğraf hazır." />);
  expect(order()).toEqual(["Sıradaki adım", "Fotoğraf hazır."]);
  expect(screen.UNSAFE_getByType(ArrowRight).props.color).toBe(colors.accent);
});
