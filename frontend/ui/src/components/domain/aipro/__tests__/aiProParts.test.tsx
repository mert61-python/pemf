// Author: mertaygn, cglrgrkn
/** AI Pro panelinin küçük parçaları: adım çizgisi, seçenek düğmeleri, hazırlık satırları, bobin satırları, biten seansın özeti, küçük model düğmesi. */
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react-native";
import { Check, ChevronDown, CircleDashed, Lock, TriangleAlert } from "lucide-react-native";
import { StyleSheet } from "react-native";
import { textOf } from "@/components/ui/__tests__/textOf";
import { setActiveProfile } from "@/services/activeProfile";
import { AiProSteps } from "../AiProSteps";
import { ChoiceGrid } from "../ChoiceGrid";
import { type AiProCoil, CoilRows } from "../CoilRows";
import { type AiProRun, useLastRun } from "../lastRun";
import { ModelChoiceCards } from "../ModelChoiceCards";
import { PreparationChecks } from "../PreparationChecks";

it("adım çizgisi: ekran okuyucu hangi adımda olunduğunu tek cümlede duyar", () => {
  const u = render(<AiProSteps current={2} />);
  expect(u.getByTestId("ai-pro-adimlar").props.accessibilityLabel).toBe("AI Pro adımları: 2 / 4, Hazırlık");
  expect(u.getByTestId("ai-pro-adimlar-1-done")).toBeTruthy();
  expect(u.getByTestId("ai-pro-adimlar-4-next")).toBeTruthy();
});

it.each([["researcher", "Deney"], ["veterinarian", "Seans"]] as const)("son adım profilin sözüyle (Y861 · %s → %s)", (mode, last) => {
  setActiveProfile(mode);
  const u = render(<AiProSteps current={4} />);
  expect(u.getByTestId("ai-pro-adimlar").props.accessibilityLabel).toBe(`AI Pro adımları: 4 / 4, ${last}`);
  setActiveProfile(null);
});

describe("ChoiceGrid", () => {
  const items = [{ key: 76, label: "76", accessibilityLabel: "76 Hz", testID: "f76" }, { key: 100, label: "100" }];

  it("tek seçim: seçili olan işaretli, basılan anahtarıyla bildirilir; adı verilmezse etiketi okunur", () => {
    const change = jest.fn();
    render(<ChoiceGrid items={items} value={100} onChange={change} columns={2} accessibilityLabel="Frekans" />);
    const state = () => screen.getAllByRole("radio").map((r) => [r.props.accessibilityLabel, r.props.accessibilityState.checked]);
    expect(state()).toEqual([["76 Hz", false], ["100", true]]);
    fireEvent.press(screen.getByTestId("f76"));
    expect(change).toHaveBeenCalledWith(76);
  });

  it("iş yapan seçim `button`dur; kapalıyken basılmaz ve kapalı okunur", () => {
    const change = jest.fn();
    render(<ChoiceGrid items={items} value={76} onChange={change} columns={2} role="button" disabled />);
    const [first, second] = screen.getAllByRole("button");
    expect(first.props.accessibilityState).toMatchObject({ selected: true, disabled: true });
    expect(second.props.accessibilityState).toMatchObject({ selected: false, disabled: true });
    fireEvent.press(second);
    expect(change).not.toHaveBeenCalled();
  });
});

it("hazırlık satırları: her satırın durumu kimliğinden ve simgesinden okunur", () => {
  const items = [
    { key: "kamera", label: "Kamera açık", state: "done" as const },
    { key: "konum", label: "Kabin konumu ölçülüyor", state: "pending" as const },
    { key: "ornek", label: "Örnek görünmüyor", state: "blocked" as const },
  ];
  const u = render(<PreparationChecks items={items} testID="hazirlik" />);
  expect(u.getByTestId("hazirlik").props.accessibilityLiveRegion).toBe("polite");
  const icons = u.root.findAll((n: { type: unknown }) => [Check, CircleDashed, TriangleAlert].includes(n.type as never)).map((n: { type: unknown }) => n.type);
  expect(icons.map((i: unknown) => [Check, CircleDashed, TriangleAlert].indexOf(i as never))).toEqual([0, 1, 2]);
  for (const id of ["kamera-done", "konum-pending", "ornek-blocked"]) expect(u.getByTestId(`hazirlik-${id}`)).toBeTruthy();
  u.rerender(<PreparationChecks items={items} />);
  expect(u.queryByTestId("hazirlik-kamera-done")).toBeNull();
  expect(u.getByText("Örnek görünmüyor")).toBeTruthy();
});

describe("CoilRows", () => {
  const coil = (id: number, over: Partial<AiProCoil> = {}): AiProCoil => ({ id, freq: 100, duty: 30, phase: 90, ...over });
  const lines = () => screen.getByTestId("ai-pro-bobin-satirlari").children.map((row: Parameters<typeof textOf>[0]) => textOf(row));

  it("KRİTİK: kart sürmediyse duty / faz yazılmaz; plan değeri ayrı söylenir; operatörün durdurduğu bobin öyle yazar", () => {
    const stopped = { run: "stopped" as const };
    render(<CoilRows coils={[coil(1, { run: "running" }), coil(2, { suruldu: false, ...stopped }), coil(3, { suruldu: false, duty: 0, ...stopped }), coil(4, { planDisi: true, ...stopped }), coil(5, { duty: 0, phase: 0, ...stopped })]} />);
    const [one, two, three, four, five] = lines();
    expect(one).toBe("Bobin 1 çalışıyor %30 90°");
    expect(two).toMatch(/^Bobin 2 .*30.* — —$/);
    expect(three).toMatch(/— —$/);
    expect(three).not.toMatch(/\d{2}/);
    expect(four).toMatch(/^Bobin 4 \S.*— —$/);
    expect(four).not.toBe("Bobin 4 — —"); // neden sürülmediği yazar
    expect(five).toBe("Bobin 5 duruyor — —");
  });

  it.each([[1.3, undefined, 0], [2, "wrap", "60%"]])("yazı %s kat: sayılar sütuna sıkışıp bölünmez (büyük yazıda alt satıra iner)", (fontScale, wrap, basis) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const size = jest.spyOn(require("react-native"), "useWindowDimensions").mockReturnValue({ width: 360, height: 800, scale: 3, fontScale });
    render(<CoilRows coils={[coil(1, { run: "running" })]} />);
    const row = screen.getByTestId("ai-pro-bobin-satirlari").children[0] as unknown as { props: { style: { flexWrap?: string } } };
    const status = StyleSheet.flatten(screen.getByText("çalışıyor").props.style);
    expect([StyleSheet.flatten(row.props.style).flexWrap, status.flexBasis ?? 0]).toEqual([wrap, basis]);
    size.mockRestore();
  });

  it("biten seansta 'çalışıyor' yazmaz, sürülen değer kalır", () => {
    render(<CoilRows coils={[coil(1)]} />);
    expect(lines()).toEqual(["Bobin 1 %30 90°"]);
  });

  it("ondalıklı duty / faz en çok bir basamakla ve dilin ondalık işaretiyle yazılır", () => {
    render(<CoilRows coils={[coil(1, { duty: 18.14, phase: 210.55 }), coil(2, { duty: 7, phase: 0 })]} />);
    expect(lines()).toEqual(["Bobin 1 %18,1 210,6°", "Bobin 2 %7 0°"]);
  });
});

describe("useLastRun", () => {
  const empty: AiProRun = { patient: null, target: "", confidence: null, doseMt: null, position: null, elapsedSec: null, coils: [] };
  const full: AiProRun = { patient: { name: "Pamuk", species: "cat" }, target: "Tümör 2", confidence: 0.9, doseMt: 1.2, position: { x: 1, y: 2, z: 3 }, elapsedSec: 40, coils: [{ id: 1, freq: 100, duty: 30, phase: 0 }] };
  const start = (running: boolean, now: AiProRun) => renderHook(({ r, n }: { r: boolean; n: AiProRun }) => useLastRun(r, n), { initialProps: { r: running, n: now } });

  it("KRİTİK: son karede boşalan alan eldeki değeri silmez; özet ancak seans bitince çıkar", () => {
    const h = start(true, full);
    expect(h.result.current.run).toBeNull();
    h.rerender({ r: true, n: { ...empty, elapsedSec: 55 } });
    h.rerender({ r: false, n: empty });
    expect(h.result.current.run).toEqual({ ...full, elapsedSec: 55 });
    act(() => h.result.current.clear());
    expect(h.result.current.run).toBeNull();
  });

  it("yeni seans öncekinin değerini taşımaz; hiç gelmeyen alan boş kalır", () => {
    const h = start(true, full);
    h.rerender({ r: false, n: empty });
    h.rerender({ r: true, n: empty });
    expect(h.result.current.run).toBeNull();
    h.rerender({ r: true, n: empty });
    h.rerender({ r: false, n: empty });
    expect(h.result.current.run).toEqual(empty);
  });

  it("seans hiç sürmediyse özet yok", () => {
    expect(start(false, full).result.current.run).toBeNull();
  });
});

describe("küçük model düğmesi", () => {
  const ciz = (over: Partial<React.ComponentProps<typeof ModelChoiceCards>>) =>
    render(<ModelChoiceCards compact modeller={["fantom", "petri"]} secili="petri" onSec={jest.fn()} {...over} />);

  it("basınca kartlar açılır; model seçimi bu basışla değişmez", () => {
    const [expand, select] = [jest.fn(), jest.fn()];
    const u = ciz({ onExpand: expand, onSec: select, kurulum: { petri: "hazir" } });
    fireEvent.press(u.getByTestId("aipro-model-secili"));
    expect(expand).toHaveBeenCalledTimes(1);
    expect(select).not.toHaveBeenCalled();
    expect(u.UNSAFE_queryAllByType(ChevronDown)).toHaveLength(1);
    u.rerender(<ModelChoiceCards compact modeller={["petri"]} secili="petri" onSec={select} />);
    fireEvent.press(u.getByTestId("aipro-model-secili")); // işleyici verilmediyse de çökmez
    expect(select).not.toHaveBeenCalled();
  });

  it("KRİTİK: kilitliyken basış nedeni yazar, kartları açmaz; kilit kalkınca neden gider", () => {
    const expand = jest.fn();
    const props = { modeller: ["petri"] as never, secili: "petri" as const, onSec: jest.fn(), onExpand: expand, compact: true };
    const u = render(<ModelChoiceCards {...props} kilitli kilitNedeni="Önce durdurun" />);
    expect(u.queryByText("Önce durdurun")).toBeNull();
    expect(u.UNSAFE_queryAllByType(Lock)).toHaveLength(1);
    fireEvent.press(u.getByTestId("aipro-model-secili"));
    expect(u.getByTestId("aipro-model-kilit-nedeni")).toBeTruthy();
    expect(expand).not.toHaveBeenCalled();
    u.rerender(<ModelChoiceCards {...props} />);
    expect(u.queryByTestId("aipro-model-kilit-nedeni")).toBeNull();
  });

  it("dozu kapalı modelde rozet ve not kalır; model seçilmediyse hiçbir şey çizilmez", () => {
    const u = ciz({ arastirmaAcik: false });
    expect(u.getByText("AI Pro sürüşü bu cihazda kapalı — yalnız görüntüleme")).toBeTruthy();
    expect(u.toJSON()).not.toBeNull();
    u.unmount();
    expect(ciz({ secili: "" }).toJSON()).toBeNull();
  });
});
