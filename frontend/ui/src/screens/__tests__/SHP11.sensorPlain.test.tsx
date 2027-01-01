// Author: mertaygn, cglrgrkn
/**
 * SHP-11 (SAHİP ONAYLI Y551; sahip 21-12 "burası da bir garip, incele") — Sensörler ekranı sade ve dürüst.
 * ====================================================================================================================
 * ÖLÇÜLEN KUSUR (ekran turu `ZINCIR/R242/ekran_turu_2112/`):
 *  (a) "Zaman" çipleri koyu zeminde SİYAH yazı, çerçevesiz, seçili belli değil — ortak `Chip`'te varsayılan renk yoktu;
 *  (b) sıcaklık ölçen sensör yokken grafik 0,0 °C kesikli çizgisi + −1…1 °C ekseni çiziyordu (ölçülmeyen değer, Y6);
 *  (c) gerçekte TEK sensör var (kabin sensörü MLX, kanal 6, Y306): 7 bobin çipi + 7 "Bağlı değil" / "—" kartı boş kalabalıktı;
 *  (d) dört başlık (kabuk "Cihaz Durumu" + alt başlık · ekranın "Sensör Monitörü" + açıklaması) ve "Anlık Değerler".
 * SÖZLEŞME: ana grafik kabin sensörü (tek çizgi); bobin çipleri + sıcaklık YALNIZ kabin dışında ölçen bobin / sıcaklık ölçen sensör
 * varken (ESP); bobinler tek tabloda ("Bobin N · çalışıyor · Hz · %"); ölçülen değer ve uyarı (TD2 / TD5 / CH4) o bobinin satırında.
 * TG2b (tasarım s. 61): büyüklük başına bir grafik — alan ve sıcaklık aynı eksende değil. ZG-1 zaman penceresi + sürükleyerek yakınlaştırma KALIR. Başlık kabukta TEK.
 * ⚠️ MUTASYON: kabin dışı bobinler grafiğe geri verilirse, `showTemp` ölçüm şartından kurtulursa, şerit / başlık kuralı bozulursa ya da
 * Chip varsayılan rengi kalkarsa KIRMIZI.
 */
type Bobin = { id: number; connected?: boolean; running?: boolean; frequencyHz?: number; dutyCycle?: number; measuredFields?: string[]; objectTemp?: number; alanDogrulanamadi?: boolean };
let mockSnap: { coils: Bobin[] } = { coils: [] };
let mockHistory: Record<number, object[]> = {};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnap, sensorHistory: mockHistory, connectionQuality: "live", telemetryStale: false }),
}));
type Grafik = { visibleCoils: Set<number>; field: string; emptyHint?: string };
const mockGrafik: Grafik[] = [];
jest.mock("@/components/visual/RealtimeChart", () => ({ RealtimeChart: (p: Grafik) => { mockGrafik.push(p); return null; } }));

import React from "react";
import { StyleSheet, View } from "react-native";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import { SensorMonitorScreen } from "@/screens/SensorMonitorScreen";
import { Chip } from "@/components/ui/Chip";
import { alanDogrulanamadiMetni } from "@/utils/fieldRead";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
/** O büyüklüğün son çizilen grafiği; ekranda yoksa null. */
let gosterim: ReturnType<typeof render>;
const grafik = (field: string) => (gosterim.queryAllByTestId(`sensor-chart-${field}`).length ? mockGrafik.filter((g) => g.field === field).at(-1)! : null);
const satir = (u: ReturnType<typeof render>, id: number) => within(u.getByTestId(`sensor-serit-${id}`));
async function olc(u: ReturnType<typeof render>) {
  const kutular = u.UNSAFE_getAllByType(View).filter((v) => typeof v.props.onLayout === "function");
  await act(async () => {
    for (const k of kutular) fireEvent(k, "layout", { nativeEvent: { layout: { width: 700, height: 300 } } });
  });
}
async function ekran(coils: Bobin[]) {
  mockSnap = { coils };
  const u = render(<SensorMonitorScreen />);
  gosterim = u;
  await olc(u);
  return u;
}

/** Gerçek STM kurulumu: 7 bobin, yalnız kanal 6'da kabin sensörü (MLX) alan ölçer; 1 ve 2 çalışıyor. */
const STM = (): Bobin[] =>
  [1, 2, 3, 4, 5, 6, 7].map((id) => ({
    id,
    connected: id !== 7,
    running: id <= 2,
    frequencyHz: id <= 2 ? 50 : 0,
    dutyCycle: id <= 2 ? 25 : 0,
    measuredFields: id === 6 ? ["magneticMt"] : [],
  }));

function parlaklik(hex: string): number {
  const h = hex.replace("#", "");
  const k = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const d = k.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * d[0] + 0.7152 * d[1] + 0.0722 * d[2];
}
const kontrast = (a: string, b: string) => {
  const [x, y] = [parlaklik(a), parlaklik(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

beforeEach(() => {
  mockGrafik.length = 0;
});

describe("SHP-11 (a) — Chip varsayılan rengi (stil verilmeyen çağıran)", () => {
  it("KRİTİK: pasif ve seçili çip yazısı zemininde okunur (≥ 4,5 : 1); seçili zemin pasiften AYRI; çerçeve var", () => {
    const u = render(
      <>
        <Chip testID="pasif" label="Son 2 dk" onPress={() => {}} />
        <Chip testID="secili" label="Tümü" active onPress={() => {}} />
      </>,
    );
    const zemin = (id: string) => StyleSheet.flatten(u.getByTestId(id).props.style) as { backgroundColor?: string; borderWidth?: number };
    const yazi = (m: string) => (StyleSheet.flatten(u.getByText(m).props.style) as { color?: string }).color;
    for (const [id, m] of [["pasif", "Son 2 dk"], ["secili", "Tümü"]] as const) {
      const z = zemin(id).backgroundColor;
      const c = yazi(m);
      expect(typeof z).toBe("string");
      expect(typeof c).toBe("string");
      expect(kontrast(c!, z!)).toBeGreaterThanOrEqual(4.5);
      expect(zemin(id).borderWidth ?? 0).toBeGreaterThan(0);
    }
    expect(zemin("secili").backgroundColor).not.toBe(zemin("pasif").backgroundColor);
  });

  it("KARŞIT: renk veren çağıranın görünüşü DEĞİŞMEZ (AI Geçmişi / bobin çipi gibi)", () => {
    const u = render(
      <Chip testID="c" label="Kedi" onPress={() => {}} style={{ backgroundColor: "#111111" }} textStyle={{ color: "#999999" }} />,
    );
    expect((StyleSheet.flatten(u.getByTestId("c").props.style) as { backgroundColor: string; borderWidth?: number }).backgroundColor).toBe("#111111");
    expect((StyleSheet.flatten(u.getByTestId("c").props.style) as { borderWidth?: number }).borderWidth).toBeUndefined();
    expect((StyleSheet.flatten(u.getByText("Kedi").props.style) as { color: string }).color).toBe("#999999");
  });

  it("Sensörler zaman sekmeleri: seçili 'Tümü' pasif 'Son 2 dk'dan ayrı zeminde ve seçili olduğu okunur", async () => {
    const u = await ekran(STM());
    const z = (id: string) => (StyleSheet.flatten(u.getByTestId(id).props.style) as { backgroundColor?: string }).backgroundColor;
    expect(z("zaman-tumu")).toBeDefined();
    expect(z("zaman-tumu")).not.toBe(z("zaman-120"));
    expect(["zaman-tumu", "zaman-120"].map((id) => u.getByTestId(id).props.accessibilityState.selected)).toEqual([true, false]);
  });
});

describe("SHP-11 (b) — sıcaklık ölçülmüyorsa sıcaklık çizilmez", () => {
  it("KRİTİK: hiçbir bobin / sensör `objectTemp` ölçmüyorsa sıcaklık grafiği de tabloda 'sensör yok' / '—' sütunu da YOK", async () => {
    const u = await ekran(STM());
    expect(grafik("objectTemp")).toBe(null);
    expect(u.queryAllByText(T("sensor.sicaklik"))).toHaveLength(0);
    expect(u.queryAllByText(T("sensor.sensorYok"))).toHaveLength(0);
    expect(u.queryAllByText("—")).toHaveLength(0);
  });

  it("KARŞIT: bir bobin sıcaklık ölçüyorsa kendi grafiği çizilir; tabloda ölçen değeri, ölçmeyen 'sensör yok' ile söyler", async () => {
    const c = STM();
    c[0] = { ...c[0], measuredFields: ["objectTemp"], objectTemp: 33.4 };
    const u = await ekran(c);
    expect([...grafik("objectTemp")!.visibleCoils]).toEqual([1]);
    expect([...grafik("magneticMt")!.visibleCoils]).toEqual([6]);
    expect(satir(u, 1).getAllByText("33,4 °C")).toHaveLength(1);
    expect(satir(u, 1).queryAllByText(T("sensor.sensorYok"))).toHaveLength(0);
    expect(satir(u, 2).getAllByText(T("sensor.sensorYok"))).toHaveLength(1);
    expect(satir(u, 2).getAllByText("—")).toHaveLength(1);
  });
});

describe("SHP-11 (c) — tek sensör: ana grafik kabin sensörü, bobinler durum şeridinde", () => {
  it("KRİTİK: gerçek STM kurulumunda grafik YALNIZ kabin sensörü (kanal 6); bobin çipi YOK", async () => {
    const u = await ekran(STM());
    expect([...grafik("magneticMt")!.visibleCoils]).toEqual([6]);
    for (let id = 1; id <= 8; id++) expect(u.queryAllByLabelText(T("sensor.grafikGosterGizle", { id }))).toHaveLength(0);
    expect(u.queryAllByLabelText(T("sensor.kabinGrafikGosterGizle"))).toHaveLength(0); // INC-D-10: kabin çipinin kendi etiketi
  });

  it("KRİTİK: tablo her görünür bobini TEK satırda söyler — çalışan: Hz + %, boşta: hazır, bağlı değil", async () => {
    const u = await ekran(STM());
    expect(u.getByTestId("sensor-bobin-serit")).toBeTruthy();
    const yazilar = (id: number) => u.getByTestId(`sensor-serit-${id}`).findAllByType("Text" as never).map((n: { props: { children: unknown } }) => String(n.props.children));
    expect(yazilar(1)).toEqual([T("kontrol.bobin.baslik", { id: 1 }), T("sensor.serit.calisiyor"), `50 Hz · ${T("kontrol.bobin.duty")} ${T("ai.ortak.yuzde", { deger: 25 })}`]);
    expect(yazilar(3)).toEqual([T("kontrol.bobin.baslik", { id: 3 }), T("sensor.serit.hazir")]);
    expect(yazilar(7)).toEqual([T("kontrol.bobin.baslik", { id: 7 }), T("sensor.serit.bagliDegil")]);
  });

  it("çalışan ama frekans / duty bildirmeyen bobin: yalnız 'çalışıyor' (uydurma '0 Hz' / '%0' YOK)", async () => {
    const c = STM();
    c[1] = { ...c[1], frequencyHz: 0, dutyCycle: 0 };
    const u = await ekran(c);
    expect(satir(u, 2).getAllByText(T("sensor.serit.calisiyor"))).toHaveLength(1);
    expect(satir(u, 2).queryAllByText(/Hz|%/)).toHaveLength(0);
  });

  it("KRİTİK: cihaz hiç bağlı değilken boş eksen yerine ne yapılacağı yazar; bağlantı SONRADAN gelince grafik çizilir (geç gelen veri)", async () => {
    const u = await ekran(STM().map((c) => ({ ...c, connected: false, running: false })));
    expect(u.getAllByTestId("sensor-cihaz-yok")).toHaveLength(1);
    expect(u.getAllByText(T("sensor.bos.metin"))).toHaveLength(1);
    expect([grafik("magneticMt"), u.queryAllByTestId("kabin-sensoru-karti").length]).toEqual([null, 0]);
    mockSnap = { coils: STM() };
    await act(async () => u.rerender(<SensorMonitorScreen />));
    await olc(u);
    expect(u.queryAllByTestId("sensor-cihaz-yok")).toHaveLength(0);
    expect([...grafik("magneticMt")!.visibleCoils]).toEqual([6]);
  });

  it("KARŞIT (ESP): kabin dışında alan ölçen bobin varsa çipler (kabin + o bobin) çizilir, grafik ikisini gösterir, çip kapatır", async () => {
    const c = [...STM(), { id: 8, connected: true, running: false, measuredFields: ["magneticMt", "objectTemp"], objectTemp: 30 }];
    const u = await ekran(c);
    expect([...grafik("magneticMt")!.visibleCoils].sort()).toEqual([6, 8]);
    expect([...grafik("objectTemp")!.visibleCoils]).toEqual([8]);
    expect(u.getByLabelText(T("sensor.grafikGosterGizle", { id: 8 }))).toBeTruthy();
    expect(u.getByLabelText(T("sensor.kabinGrafikGosterGizle"))).toBeTruthy(); // INC-D-10 (Y306): kanal 6 = kabin sensörü, "Bobin 6" değil
    expect(u.queryByLabelText(T("sensor.grafikGosterGizle", { id: 1 }))).toBeNull();
    await act(async () => {
      fireEvent.press(u.getByLabelText(T("sensor.grafikGosterGizle", { id: 8 })));
    });
    expect([...grafik("magneticMt")!.visibleCoils]).toEqual([6]);
    expect(grafik("objectTemp")).toBe(null); // çizecek bobin kalmadı: boş grafik durmaz
    // Ölçen bobinin değeri tabloda KALIR.
    expect(satir(u, 8).getByText("30,0 °C")).toBeTruthy();
    // Kalan son çizgi kapatılmaz: ekran boş kalmaz.
    await act(async () => {
      fireEvent.press(u.getByLabelText(T("sensor.kabinGrafikGosterGizle")));
    });
    expect([...grafik("magneticMt")!.visibleCoils]).toEqual([6]);
  });

  it("KARŞIT (TD2): alan doğrulanamayan bobinin nedeni kendi satırında YAZAR — ölçüm listesi boş olsa da", async () => {
    const c = STM();
    c[0] = { ...c[0], measuredFields: [], alanDogrulanamadi: true };
    const u = await ekran(c);
    expect(u.queryAllByText(alanDogrulanamadiMetni())).toHaveLength(1);
    expect(satir(u, 1).queryAllByText(alanDogrulanamadiMetni())).toHaveLength(1);
  });
});

describe("SHP-11 (d) — başlık kabukta TEK", () => {
  it("KRİTİK: ekranın kendi başlığı, açıklaması ve 'Anlık Değerler' başlığı YOK; bağlantı rozeti ve zaman penceresi KALIR", async () => {
    mockHistory = { 6: [1, 2].map((timestamp) => ({ timestamp, magneticMt: 0.3, objectTemp: 0 })) };
    const u = await ekran(STM());
    mockHistory = {};
    expect(u.queryByText("📡 Sensör Monitörü")).toBeNull();
    expect(u.queryByText("Gerçek zamanlı manyetik alan ve sıcaklık izleme")).toBeNull();
    expect(u.queryByText("Anlık Değerler")).toBeNull();
    expect(u.getByText(T("sensor.rozetCanli"))).toBeTruthy();
    expect(u.getByTestId("zaman-tumu")).toBeTruthy();
    expect(u.getByTestId("kabin-sensoru-karti")).toBeTruthy();
  });
});
