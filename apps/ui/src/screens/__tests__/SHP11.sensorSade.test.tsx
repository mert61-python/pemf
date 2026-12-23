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
 * varken (ESP); bobinler tek satırlık durum şeridinde ("Bobin N · çalışıyor · Hz · %"); bobin kartı yalnız ölçen / uyarısı olan bobinde
 * (TD2 / TD5 / CH4 metinleri korunur). ZG-1 zaman penceresi + sürükleyerek yakınlaştırma KALIR. Başlık kabukta TEK.
 * ⚠️ MUTASYON: kabin dışı bobinler grafiğe geri verilirse, `showTemp` ölçüm şartından kurtulursa, şerit / başlık kuralı bozulursa ya da
 * Chip varsayılan rengi kalkarsa KIRMIZI.
 */
type Bobin = { id: number; connected?: boolean; running?: boolean; frequencyHz?: number; dutyCycle?: number; measuredFields?: string[]; objectTemp?: number; alanDogrulanamadi?: boolean };
let mockSnap: { coils: Bobin[] } = { coils: [] };
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnap, sensorHistory: {}, connectionQuality: "live", telemetryStale: false }),
}));
const mockGrafik: { visibleCoils: Set<number>; showMagnetic?: boolean; showTemp?: boolean }[] = [];
jest.mock("@/components/visual/RealtimeChart", () => ({
  RealtimeChart: (p: { visibleCoils: Set<number>; showMagnetic?: boolean; showTemp?: boolean }) => {
    mockGrafik.push(p);
    return null;
  },
}));

import React from "react";
import { StyleSheet, View } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import { SensorMonitorScreen } from "@/screens/SensorMonitorScreen";
import { Chip } from "@/components/ui/Chip";
import { alanDogrulanamadiMetni } from "@/utils/olculenAlan";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const son = () => mockGrafik[mockGrafik.length - 1];
async function olc(u: ReturnType<typeof render>) {
  const kutular = u.UNSAFE_getAllByType(View).filter((v) => typeof v.props.onLayout === "function");
  await act(async () => {
    for (const k of kutular) fireEvent(k, "layout", { nativeEvent: { layout: { width: 700, height: 300 } } });
  });
}
async function ekran(coils: Bobin[]) {
  mockSnap = { coils };
  const u = render(<SensorMonitorScreen />);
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

  it("Sensörler 'Zaman' çipleri varsayılan rengi kullanır (seçili 'Tümü' pasif 'Son 2 dk'dan ayrı)", async () => {
    const u = await ekran(STM());
    const z = (id: string) => (StyleSheet.flatten(u.getByTestId(id).props.style) as { backgroundColor?: string }).backgroundColor;
    expect(z("zaman-tumu")).toBeDefined();
    expect(z("zaman-tumu")).not.toBe(z("zaman-120"));
  });
});

describe("SHP-11 (b) — sıcaklık ölçülmüyorsa sıcaklık çizilmez", () => {
  it("KRİTİK: hiçbir bobin / sensör `objectTemp` ölçmüyorsa grafiğe showTemp=false, °C eksen düğmesi YOK", async () => {
    const u = await ekran(STM());
    expect(son().showTemp).toBe(false);
    expect(u.queryByText(T("sensor.sicaklik"))).toBeNull();
  });

  it("KARŞIT: bir sensör sıcaklık ölçüyorsa °C çizilir ve eksen düğmesi kapatır / açar", async () => {
    const c = STM();
    c[5] = { ...c[5], measuredFields: ["magneticMt", "objectTemp"] };
    const u = await ekran(c);
    expect(son().showTemp).toBe(true);
    await act(async () => {
      fireEvent.press(u.getByText(T("sensor.sicaklik")));
    });
    expect(son().showTemp).toBe(false);
  });
});

describe("SHP-11 (c) — tek sensör: ana grafik kabin sensörü, bobinler durum şeridinde", () => {
  it("KRİTİK: gerçek STM kurulumunda grafik YALNIZ kabin sensörü (kanal 6); bobin çipi YOK", async () => {
    const u = await ekran(STM());
    expect([...son().visibleCoils]).toEqual([6]);
    for (let id = 1; id <= 8; id++) expect(u.queryAllByLabelText(T("sensor.grafikGosterGizle", { id }))).toHaveLength(0);
    expect(u.queryAllByLabelText(T("sensor.kabinGrafikGosterGizle"))).toHaveLength(0); // INC-D-10: kabin çipinin kendi etiketi
  });

  it("KRİTİK: durum şeridi her görünür bobini TEK satırda söyler — çalışan: Hz + %, boşta: hazır, bağlı değil", async () => {
    const u = await ekran(STM());
    expect(u.getByTestId("sensor-bobin-serit")).toBeTruthy();
    expect(u.getByTestId("sensor-serit-1").props.children).toBe(
      `${T("kontrol.bobin.baslik", { id: 1 })} · ${T("sensor.serit.calisiyor")} · 50 Hz · ${T("ai.ortak.yuzde", { deger: 25 })}`,
    );
    expect(u.getByTestId("sensor-serit-3").props.children).toBe(`${T("kontrol.bobin.baslik", { id: 3 })} · ${T("sensor.serit.hazir")}`);
    expect(u.getByTestId("sensor-serit-7").props.children).toBe(`${T("kontrol.bobin.baslik", { id: 7 })} · ${T("sensor.serit.bagliDegil")}`);
  });

  it("çalışan ama frekans / duty bildirmeyen bobin: yalnız 'çalışıyor' (uydurma '0 Hz' / '%0' YOK)", async () => {
    const c = STM();
    c[1] = { ...c[1], frequencyHz: 0, dutyCycle: 0 };
    const u = await ekran(c);
    expect(u.getByTestId("sensor-serit-2").props.children).toBe(`${T("kontrol.bobin.baslik", { id: 2 })} · ${T("sensor.serit.calisiyor")}`);
  });

  it("KRİTİK: ölçmeyen bobinin boş kartı ('Bağlı değil' / '—' kalabalığı) ÇİZİLMEZ", async () => {
    const u = await ekran(STM());
    expect(u.queryByText(T("sensor.bagliDegil"))).toBeNull();
    expect(u.queryAllByText(T("kontrol.bobin.frekans"))).toHaveLength(0);
  });

  it("KARŞIT (ESP): kabin dışında alan ölçen bobin varsa çipler (kabin + o bobin) çizilir, grafik ikisini gösterir, çip kapatır", async () => {
    const c = [...STM(), { id: 8, connected: true, running: false, measuredFields: ["magneticMt", "objectTemp"], objectTemp: 30 }];
    const u = await ekran(c);
    expect([...son().visibleCoils].sort()).toEqual([6, 8]);
    expect(u.getByLabelText(T("sensor.grafikGosterGizle", { id: 8 }))).toBeTruthy();
    expect(u.getByLabelText(T("sensor.kabinGrafikGosterGizle"))).toBeTruthy(); // INC-D-10 (Y306): kanal 6 = kabin sensörü, "Bobin 6" değil
    expect(u.queryByLabelText(T("sensor.grafikGosterGizle", { id: 1 }))).toBeNull();
    await act(async () => {
      fireEvent.press(u.getByLabelText(T("sensor.grafikGosterGizle", { id: 8 })));
    });
    expect([...son().visibleCoils]).toEqual([6]);
    // Ölçen bobinin kartı (sıcaklık değeriyle) KALIR.
    expect(u.getByText("30.0 °C")).toBeTruthy();
  });

  it("KARŞIT (TD2): alan doğrulanamayan bobinin kartı ve nedeni KALIR — ölçüm listesi boş olsa da (uyarı şeride gömülmez)", async () => {
    const c = STM();
    c[0] = { ...c[0], measuredFields: [], alanDogrulanamadi: true };
    const u = await ekran(c);
    expect(u.queryAllByText(T("kontrol.bobin.frekans"))).toHaveLength(1);
    expect(u.queryAllByText(alanDogrulanamadiMetni())).toHaveLength(1);
  });
});

describe("SHP-11 (d) — başlık kabukta TEK", () => {
  it("KRİTİK: ekranın kendi başlığı, açıklaması ve 'Anlık Değerler' başlığı YOK; bağlantı rozeti ve zaman penceresi KALIR", async () => {
    const u = await ekran(STM());
    expect(u.queryByText("📡 Sensör Monitörü")).toBeNull();
    expect(u.queryByText("Gerçek zamanlı manyetik alan ve sıcaklık izleme")).toBeNull();
    expect(u.queryByText("Anlık Değerler")).toBeNull();
    expect(u.getByText(T("sensor.rozetCanli"))).toBeTruthy();
    expect(u.getByTestId("zaman-tumu")).toBeTruthy();
    expect(u.getByTestId("kabin-sensoru-karti")).toBeTruthy();
  });
});
