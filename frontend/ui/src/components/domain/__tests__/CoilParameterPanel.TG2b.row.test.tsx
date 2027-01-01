// Author: mertaygn, cglrgrkn
/** Bobin tablosunun satırı (tasarım s. 24, 25, 144): üç yerleşim, gizli değerin yazılması, "Toplu Başlat" seansında kutu yerine kartın değerleri. */
const mockPost = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiPost: (...a: unknown[]) => mockPost(...a) }));

import i18n from "i18next";
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet, View } from "react-native";
import { Play, RefreshCw } from "lucide-react-native";
import { wideWindow } from "@/screens/__tests__/controlScreenKit";
import { CoilColumnsHeader, CoilParameterPanel } from "@/components/domain/CoilParameterPanel";
import { colors } from "@/theme/tokens";
import { anyCoil } from "./coilLabel";

const coil = {
  coilId: 3, connected: true, running: false, objectTemp: 0, frequencyHz: 0, dutyCycle: 0, magneticMt: 0, currentA: 0,
  stm32Driven: true, stmConnected: true, defaultFreq: 100, defaultDuty: 25, defaultPhase: 0, defaultDuration: 20,
};
const RUNNING = { running: true, frequencyHz: 100, dutyCycle: 25, dutyEtkin: 24.9, fazDerece: 90 };
const draw = (props: Partial<React.ComponentProps<typeof CoilParameterPanel>> = {}) => render(<CoilParameterPanel {...coil} {...props} />);
const height = (node: { props: { style?: unknown } }) => (StyleSheet.flatten(node.props.style as never) as { minHeight?: number }).minHeight ?? 0;

beforeEach(() => mockPost.mockReset().mockResolvedValue({ status: "success" }));

describe("telefonda satır", () => {
  it("kapalı başlar, değerleri tek yazıda söyler; dokununca kutular açılır, yeniden dokununca kapanır", () => {
    const u = draw({ layout: "compact" });
    expect(u.getByText("100 Hz · 20 dk")).toBeTruthy();
    expect(u.queryByLabelText(anyCoil("Frekans (Hz)"))).toBeNull();
    const toggle = u.getByLabelText("Bobin 3, 100 Hz · 20 dk");
    expect(height(toggle)).toBeGreaterThanOrEqual(44);
    fireEvent.press(toggle);
    expect(u.getByLabelText(anyCoil("Frekans (Hz)")).props.value).toBe("100");
    expect(toggle.props.accessibilityState.expanded).toBe(true);
    fireEvent.press(toggle);
    expect(u.queryByLabelText(anyCoil("Frekans (Hz)"))).toBeNull();
  });

  it("KRİTİK: kapalı satırdan başlatılan bobin yazdığı değerlerle sürülür; olmaz değer kutuyu açar ve nedeni yazar", async () => {
    const u = draw({ layout: "compact" });
    await act(async () => { fireEvent.press(u.getByLabelText(anyCoil("Bobini başlat"))); });
    expect(mockPost).toHaveBeenLastCalledWith("/coil/3/control", { freq: 100, duty: 25, phase: 0, duration: 1200, start: true }, null);
    u.unmount();
    mockPost.mockClear();
    const y = draw({ layout: "compact", defaultDuration: 0.5 });
    await act(async () => { fireEvent.press(y.getByLabelText(anyCoil("Bobini başlat"))); });
    expect(mockPost).not.toHaveBeenCalled();
    expect(y.getByLabelText(anyCoil("Süre (dk)"))).toBeTruthy();
    expect(y.getByText("Süre en az 1 dakika olmalı ve tam sayı yazılmalı. Bobin başlamadı.")).toBeTruthy();
  });

  it("boş kutuda sürülecek değer yazar; durum yalnız çalışırken ya da bağlı değilken satırda", () => {
    const u = draw({ layout: "compact", baslangicAl: () => ({ freq: "", duty: "", phase: "", duration: "" }) });
    expect(u.getByText("100 Hz · - dk")).toBeTruthy();
    expect(u.getByText("duty %25 · faz 0°")).toBeTruthy();
    expect(u.queryByText("Hazır")).toBeNull();
    u.rerender(<CoilParameterPanel {...coil} {...RUNNING} layout="compact" />);
    expect(u.getByText("Aktif")).toBeTruthy();
    u.rerender(<CoilParameterPanel {...coil} connected={false} layout="compact" />);
    expect(u.getByText("Bobin bağlı değil")).toBeTruthy();
  });
});

describe.each(["compact", "stacked", "columns"] as const)("KRİTİK (GK6 YENİ-A19): durma doğrulanmadıysa (%s)", (layout) => {
  const shown = (props: Partial<React.ComponentProps<typeof CoilParameterPanel>>) => {
    const u = draw({ layout, stopUnconfirmed: true, ...props });
    return ["Doğrulanamadı", "Hazır", "Aktif", "Bobin bağlı değil"].filter((x) => u.queryByText(x) !== null);
  };
  it("duran bobin 'Doğrulanamadı' yazar (kapalı telefon satırında da), uyarı renginde; ekran okuyucu 'durdu' demez", () => {
    expect(shown({})).toEqual(["Doğrulanamadı"]);
    const text = screen.getByText("Doğrulanamadı");
    expect(StyleSheet.flatten(text.props.style).color).toBe(colors.warn);
    expect(text.props.accessibilityLabel).toBe("Durum: Doğrulanamadı, bobin çalışıyor olabilir");
    expect(text.parent?.parent?.findAllByType(View).some((v: { props: { style?: unknown } }) => (StyleSheet.flatten(v.props.style as never) as { borderColor?: string } | undefined)?.borderColor === colors.warn)).toBe(true);
  });
  it("kartın yanıtı beklenirken 'Durduruluyor…' yazar, ekran okuyucu 'durdu' demez; doğrulanamadıysa o söylenir", () => {
    const pending = { stopUnconfirmed: false, stopPending: true };
    expect(shown(pending)).toEqual([]);
    expect(screen.getByText("Durduruluyor…").props.accessibilityLabel).toBe("Durum: Durduruluyor, cihazın yanıtı bekleniyor");
    expect(shown({ ...pending, ...RUNNING })).toEqual(["Aktif"]);
    expect(shown({ ...pending, connected: false })).toContain("Bobin bağlı değil");
    expect(shown({ ...pending, stopUnconfirmed: true })).toEqual(["Doğrulanamadı"]);
  });
  it("çalışan ve bağlı olmayan bobinin yazısı aynı kalır", () => {
    expect(shown(RUNNING)).toEqual(["Aktif"]);
    expect(shown({ connected: false })).toContain("Bobin bağlı değil");
    expect(screen.queryByText("Doğrulanamadı")).toBeNull();
  });
});

it("Başlat'ın simgesi telefonda çizilmez (numara, değerler ve düğmeler tek satıra sığar), bilgisayarda çizilir", () => {
  const icons = () => render(<CoilParameterPanel {...coil} layout="compact" />).UNSAFE_queryAllByType(Play).length;
  expect(icons()).toBe(0);
  wideWindow();
  expect(icons()).toBe(1);
  jest.restoreAllMocks();
});

describe("bilgisayarda satır", () => {
  beforeEach(() => { wideWindow(); });
  afterEach(() => { jest.restoreAllMocks(); });

  it("kutuların adı sütun başlığında yazar, sesli okumada kutuda kalır; duty ve faz yalnız Gelişmiş açıkken", () => {
    const u = draw({ layout: "columns", showAdvanced: false });
    expect(u.getByLabelText(anyCoil("Frekans (Hz)"))).toBeTruthy();
    expect(u.queryByText("Frekans (Hz)")).toBeNull();
    expect(u.queryByLabelText(anyCoil("Duty (%)"))).toBeNull();
    u.rerender(<CoilParameterPanel {...coil} layout="columns" showAdvanced />);
    expect(u.getByLabelText(anyCoil("Duty (%)"))).toBeTruthy();
    expect(u.getByLabelText(anyCoil("Faz (°)"))).toBeTruthy();
  });

  it("KRİTİK: duty / faz kutusu kapalıyken üst satırdan FARKLI değer satırda yazar; aynıysa yazmaz", () => {
    const u = draw({ layout: "columns", showAdvanced: false, baslangicAl: () => ({ freq: "100", duty: "40", phase: "90", duration: "20" }) });
    expect(u.getByText("duty %40 · faz 90°")).toBeTruthy();
    u.unmount();
    expect(draw({ layout: "columns", showAdvanced: false }).queryByText(/^duty %/)).toBeNull();
  });

  it("başlık satırı: Gelişmiş kapalıyken iki, açıkken dört değer sütunu; toplu seansta değer sütunu yok", () => {
    const u = render(<CoilColumnsHeader showAdvanced={false} values />);
    const texts = () => ["Seçim", "Durum", "Frekans (Hz)", "Duty (%)", "Faz (°)", "Süre (dk)"].filter((x) => u.queryByText(x, { includeHiddenElements: true }));
    expect(texts()).toEqual(["Seçim", "Durum", "Frekans (Hz)", "Süre (dk)"]);
    u.rerender(<CoilColumnsHeader showAdvanced values />);
    expect(texts()).toHaveLength(6);
    u.rerender(<CoilColumnsHeader showAdvanced values={false} />);
    expect(texts()).toEqual(["Seçim", "Durum"]);
  });

  it("olmaz süre: kutu kırmızı, neden satırın altında bir kez", () => {
    const u = draw({ layout: "columns" });
    fireEvent.changeText(u.getByLabelText(anyCoil("Süre (dk)")), "0,5");
    expect(u.getByLabelText(anyCoil("Süre (dk)")).props["aria-invalid"]).toBe(true);
    expect(u.getAllByText("Süre en az 1 dakika olmalı ve tam sayı yazılmalı.")).toHaveLength(1);
  });

  it("numara kutusu seçer; seçim verilmezse yalnız yazıdır", () => {
    const onToggleSelected = jest.fn();
    const u = draw({ layout: "columns", onToggleSelected, selected: true, selectLabel: "Bobin 3, seçili, çevrimiçi" });
    const box = u.getByLabelText("Bobin 3, seçili, çevrimiçi");
    expect(box.props.accessibilityState.selected).toBe(true);
    expect(height(box)).toBeGreaterThanOrEqual(44);
    fireEvent.press(box);
    expect(onToggleSelected).toHaveBeenCalledWith(3);
    u.unmount();
    expect(draw({ layout: "columns" }).queryByTestId("coil-select-3")).toBeNull();
  });
});

describe("seans sürerken", () => {
  it.each(["columns", "stacked", "compact"] as const)("KRİTİK Toplu Başlat seansı (%s): kutu ve Uygula yok, kartın değerleri okunur, Durdur çalışır", async (layout) => {
    const u = draw({ ...RUNNING, layout, disabled: true });
    expect(u.queryByLabelText(anyCoil("Frekans (Hz)"))).toBeNull();
    expect(u.queryByLabelText(anyCoil("Bobinin parametrelerini güncelle"))).toBeNull();
    expect(u.queryByTestId("coil-row-toggle-3")).toBeNull();
    for (const x of ["100", "%25", "%24,9", "90"]) expect(u.getByText(x)).toBeTruthy();
    await act(async () => { fireEvent.press(u.getByLabelText(anyCoil("Bobini durdur"))); });
    expect(mockPost.mock.calls[0][1]).toMatchObject({ start: false });
  });

  it("Bobin Ayarlarıyla Başlat seansı: kutular açık, kartın değerleri altta; kilitli Uygula nedenini sesli okumada söyler", () => {
    const u = draw({ ...RUNNING, layout: "columns", disabled: true, girisAcik: true, kilitNedeni: "NEDEN" });
    expect(u.getByLabelText(anyCoil("Frekans (Hz)")).props.editable).toBe(true);
    expect(u.getByText("%24,9")).toBeTruthy();
    const apply = u.getByLabelText(anyCoil("Bobinin parametrelerini güncelle"));
    expect(apply.props.accessibilityState.disabled).toBe(true);
    expect(apply.props.accessibilityHint).toBe("NEDEN");
  });

  it("bağlantı koparsa kutular kilitli görünür (toplu seansta da); nedeni yalnız istenen satır yazar", () => {
    const u = draw({ layout: "columns", disabled: true, connected: false, cihazBaglantisiYok: true });
    expect(u.getByLabelText(anyCoil("Frekans (Hz)")).props.editable).toBe(false);
    expect(u.getByText("Bağlı değil")).toBeTruthy();
    expect(u.getByText(/^Cihaza bağlantı yok/)).toBeTruthy();
    u.rerender(<CoilParameterPanel {...coil} layout="columns" connected={false} cihazBaglantisiYok connectionNote={false} />);
    expect(u.queryByText(/^Cihaza bağlantı yok/)).toBeNull();
  });

  it("bildirilmeyen değer kısa çizgidir, 0 uydurulmaz", () => {
    const u = draw({ ...RUNNING, frequencyHz: 0, dutyCycle: 0, dutyEtkin: null, fazDerece: null });
    expect(u.getAllByText("-")).toHaveLength(5); // Hz · duty · uygulanan · faz · mT
    expect(u.getByText("- °C")).toBeTruthy(); // adsız çizgi değil: neyin ölçülmediği birimden okunur (göz bulgusu R1-11)
    u.rerender(<CoilParameterPanel {...coil} {...RUNNING} frequencyHz={0} dutyCycle={0} dutyEtkin={null} fazDerece={null} akimOlcumu />);
    expect(u.getAllByText("-")).toHaveLength(6); // akım kanalı açık ama bu bobinde ölçülmedi
    u.rerender(<CoilParameterPanel {...coil} {...RUNNING} akimOlcumu currentA={1.2345} measuredFields={["currentA"]} />);
    expect(u.getByText(/^1[.,]23[45]$/)).toBeTruthy();
  });
});

it("bilgisayarda çalışan bobinin düğmesi güncelleme simgesi, duranınki başlatma simgesi taşır; telefonda düğme yalnız adıyla", () => {
  const size = wideWindow();
  try {
    const running = draw({ layout: "columns", ...RUNNING });
    expect([running.UNSAFE_queryAllByType(RefreshCw).length, running.UNSAFE_queryAllByType(Play).length]).toEqual([1, 0]);
    running.unmount();
    const idle = draw({ layout: "columns" });
    expect([idle.UNSAFE_queryAllByType(RefreshCw).length, idle.UNSAFE_queryAllByType(Play).length]).toEqual([0, 1]);
    idle.unmount();
  } finally {
    size.mockRestore();
  }
  expect(draw({ layout: "compact", ...RUNNING }).UNSAFE_queryAllByType(RefreshCw)).toHaveLength(0);
});

it("KRİTİK (2.4.5 #9): cihaz kilitliyken satırın Başlat'ı kapalı ve nedeni okunur; Durdur açık", () => {
  const start = (u: ReturnType<typeof draw>) => u.getByLabelText(anyCoil(i18n.t("kontrol.panel.baslatEtiketi"))).props;
  const locked = draw({ latchReason: "KİLİT" });
  expect([start(locked).accessibilityState.disabled, start(locked).accessibilityHint]).toEqual([true, "KİLİT"]);
  expect(locked.getByLabelText(anyCoil(i18n.t("kontrol.panel.durdurEtiketi"))).props.accessibilityState?.disabled).toBeFalsy();
  locked.unmount();
  expect(start(draw({})).accessibilityState.disabled).toBe(false);
});

describe("2.4.5 #5 — ondalık ayracı satırda da dilinki (üstteki kutu 7,83 yazarken satır 7.83 yazıyordu)", () => {
  it.each(["columns", "compact"] as const)("KRİTİK (%s): kutu, kapalı satır özeti ve gizli fark virgülle yazar", (layout) => {
    const u = draw({ layout, showAdvanced: false, defaultFreq: 7.83, defaultDuty: 12.5, baslangicAl: () => ({ freq: "7.83", duty: "33.5", phase: "0", duration: "5" }) });
    if (layout === "compact") {
      expect(u.getByText(i18n.t("kontrol.panel.ozet", { hz: "7,83", dk: "5" }))).toBeTruthy();
      fireEvent.press(u.getByTestId(`coil-row-toggle-${coil.coilId}`));
    }
    expect(u.getByText(i18n.t("kontrol.panel.ozetGelismis", { duty: "33,5", faz: "0" }))).toBeTruthy();
    expect(u.getByLabelText(anyCoil("Frekans (Hz)")).props.value).toBe("7,83");
  });
  it("KRİTİK: virgülle yazılan değer karta doğru gider; okunamayan değer yazıldığı gibi söylenir", async () => {
    const onDegerler = jest.fn();
    const u = draw({ layout: "columns", onDegerler });
    fireEvent.changeText(u.getByLabelText(anyCoil("Frekans (Hz)")), "7,83");
    expect(u.getByLabelText(anyCoil("Frekans (Hz)")).props.value).toBe("7,83");
    expect(onDegerler).toHaveBeenLastCalledWith(coil.coilId, expect.objectContaining({ freq: "7.83" })); // üst ekrana noktalı bildirilir
    await act(async () => { fireEvent.press(u.getByLabelText(anyCoil(i18n.t("kontrol.panel.baslatEtiketi")))); });
    expect(mockPost.mock.calls[0][1]).toMatchObject({ freq: 7.83, start: true });
    await act(async () => { await new Promise((done) => setTimeout(done, 420)); }); // Button aynı düğmenin ikinci basışını 400 ms yutar
    fireEvent.changeText(u.getByLabelText(anyCoil("Frekans (Hz)")), "7,8,3");
    await act(async () => { fireEvent.press(u.getByLabelText(anyCoil(i18n.t("kontrol.panel.baslatEtiketi")))); });
    expect(u.getByText(new RegExp('"7,8,3"'))).toBeTruthy();
  });
});
