// Author: mertaygn, cglrgrkn
/**
 * KK1 g (istem 65, YG2 B11): Y308 sensör konumu girildiyse alan haritasında sensör İŞARETİ (en yakın yatay kesit; "Sensör" kesit
 * düğmesi) + o noktadaki MODEL değeri + MLX ölçümü + fark % (ölçüm yoksa yalnız model). Konum çerçevesi sunucuda TEK yerden çevrilir
 * (`sensor_konumu.kabin_noktasi`); burada harita mm → ekran hücresi `kesit` ile AYNI yönlerde (+X önden bakanın SOLU → sütun 0, +Z
 * arka → satır 0) — bilinen noktalarla. Konum yoksa EYLEM metni ("Kabin sensörü › Sensör konumu"); eski "yeri bilinmediği için
 * haritaya işlenmez" metni YOK. Kamera kalibrasyonu yoksa (konumMm null) "yerleştirilemiyor" + eylem. TR + EN.
 */
import i18n from "i18next";

const mockCtx: { snapshot: Record<string, unknown>; alanHaritasi: unknown; alanAbone: jest.Mock } = {
  snapshot: {},
  alanHaritasi: null,
  alanAbone: jest.fn(),
};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCtx }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { AlanHaritasiKarti } from "@/components/domain/AlanHaritasiKarti";
import { farkYuzde, haritayiCoz, sensorYeri, type AlanHaritasiVerisi } from "@/services/alanHaritasi";

const t = (k: string, o?: Record<string, unknown>): string => (i18n.t as unknown as (a: string, b?: object) => string)(k, o);

/** nx=3, ny=3, nz=2 (GA testiyle aynı ızgara): kök [-20, -170, -10], adım 20. */
function harita(ek: Record<string, unknown> = {}) {
  const kod: number[] = [];
  for (let ix = 0; ix < 3; ix++) for (let iy = 0; iy < 3; iy++) for (let iz = 0; iz < 2; iz++) kod.push(10 * ix + 3 * iy + iz);
  return {
    surum: 1,
    durum: "tamam",
    zaman: 1,
    modelTahmini: true,
    kalibrasyon: "k1",
    izgara: { kok: [-20, -170, -10], adim: 20, boyut: [3, 3, 2], cerceve: "kabin", camIc: [70, 350, 40] },
    deger: Buffer.from(kod).toString("base64"),
    olcek: 0.01,
    yok: 255,
    enYuksek: { mT: 0.27, konum: [20, -130, 10] },
    bobinler: [{ bobin: 1, frekans: 100, duty: 0.5, faz: 0 }],
    uyarilar: [] as string[],
    ...ek,
  };
}
const SENSOR = { konumCm: [26, 11.5, 3], konumMm: [20, -150, 10], mT: 0.5 };
const mlxBobin = (mT: number) => ({ coils: [{ id: 1, magneticMt: mT, measuredFields: ["magneticMt"] }] });

function ac(u: ReturnType<typeof render>) {
  fireEvent(u.getByTestId("alan-haritasi-ac"), "valueChange", true);
}
function cizdir(u: ReturnType<typeof render>, genislik = 300) {
  fireEvent(u.getByTestId("alan-haritasi-svg-kutu"), "layout", { nativeEvent: { layout: { width: genislik, height: 10, x: 0, y: 0 } } });
}

describe("KK1 B11 haritada sensör", () => {
  beforeEach(async () => {
    await act(async () => {
      await i18n.changeLanguage("tr");
    });
    mockCtx.snapshot = {};
    mockCtx.alanHaritasi = null;
  });

  it("KRİTİK bilinen noktalar: harita mm → ekran hücresi `kesit` yönleriyle AYNI; ızgara dışı / bozuk → null", () => {
    const h = haritayiCoz(harita() as AlanHaritasiVerisi)!;
    expect(sensorYeri(h, [20, -150, 10])).toEqual({ iy: 1, sutun: 0, satir: 0 }); // +X SOL → sütun 0, +Z arka → satır 0
    expect(sensorYeri(h, [-20, -170, -10])).toEqual({ iy: 0, sutun: 2, satir: 1 }); // sağ-ön-taban köşe
    expect(sensorYeri(h, [0, -125, 0])).toEqual({ iy: 2, sutun: 1, satir: 0.5 }); // kesir: iki satırın arası
    expect(sensorYeri(h, [30, -180, -20])).toEqual({ iy: 0, sutun: -0.5, satir: 1.5 }); // hücre kenarı dahil
    expect(sensorYeri(h, [30.1, -150, 0])).toBeNull();
    expect(sensorYeri(h, [0, -100, 0])).toBeNull();
    expect(sensorYeri(h, [0, -150, 20.1])).toBeNull();
    expect(sensorYeri(h, null)).toBeNull();
    expect(sensorYeri(h, [1, 2])).toBeNull();
    expect(sensorYeri(h, [NaN, 0, 0])).toBeNull();
    expect(farkYuzde(0.6, 0.5)).toBeCloseTo(20);
    expect(farkYuzde(0.4, 0.5)).toBeCloseTo(-20);
    expect(farkYuzde(0.4, 0)).toBeNull();
    expect(farkYuzde(NaN, 0.5)).toBeNull();
  });

  it("KRİTİK işaret: 'Sensör' kesitinde doğru hücrede; başka kesitte işaret yok + eylem; model + MLX + fark %", () => {
    mockCtx.alanHaritasi = harita({ sensor: SENSOR });
    mockCtx.snapshot = mlxBobin(0.6);
    const u = render(<AlanHaritasiKarti />);
    ac(u);
    cizdir(u);
    expect(u.queryByTestId("alan-haritasi-sensor-isaret")).toBeNull(); // varsayılan taban (iy 0); sensör iy 1
    expect(u.getByTestId("alan-haritasi-sensor-kesit").props.children).toBe(t("kontrol.alanHaritasi.sensor.baskaKesitte"));
    fireEvent.press(u.getByTestId("alan-katman-sensor"));
    const isaret = u.getByTestId("alan-haritasi-sensor-isaret");
    expect(isaret.props.cx).toBe(50); // (sütun 0 + 0,5) × hücre 100
    expect(isaret.props.cy).toBe(50);
    expect(u.queryByTestId("alan-haritasi-sensor-kesit")).toBeNull();
    expect(u.getByTestId("alan-haritasi-sensor").props.children).toBe(
      t("kontrol.alanHaritasi.sensor.karsilastirma", { konum: "26,0 / 11,5 / 3,0", model: "0,50", olcum: "0,60", fark: "20,0" }),
    );
    expect(u.queryByTestId("alan-haritasi-mlx")).toBeNull(); // eski "haritaya işlenmez" satırı YOK
    fireEvent.press(u.getByTestId("alan-katman-orta"));
    expect(u.getByTestId("alan-haritasi-sensor-isaret")).toBeTruthy(); // orta = iy 1 = sensör kesiti
  });

  it("ölçüm yoksa yalnız model; tablo dışı; kamera kalibrasyonu yoksa 'yerleştirilemiyor' (kesit düğmesi yok)", () => {
    mockCtx.alanHaritasi = harita({ sensor: SENSOR });
    const u = render(<AlanHaritasiKarti />);
    ac(u);
    cizdir(u);
    expect(u.getByTestId("alan-haritasi-sensor").props.children).toBe(
      t("kontrol.alanHaritasi.sensor.yalnizModel", { konum: "26,0 / 11,5 / 3,0", model: "0,50" }),
    );
    act(() => {
      mockCtx.alanHaritasi = harita({ sensor: { ...SENSOR, mT: null } });
    });
    u.rerender(<AlanHaritasiKarti />);
    expect(u.getByTestId("alan-haritasi-sensor").props.children).toBe(
      t("kontrol.alanHaritasi.sensor.tabloDisi", { konum: "26,0 / 11,5 / 3,0" }),
    );
    mockCtx.alanHaritasi = harita({ sensor: { konumCm: [26, 11.5, 3], konumMm: null, mT: null } });
    u.rerender(<AlanHaritasiKarti />);
    expect(u.getByTestId("alan-haritasi-sensor").props.children).toBe(t("kontrol.alanHaritasi.sensor.yerlesemedi"));
    expect(u.queryByTestId("alan-katman-sensor")).toBeNull();
    mockCtx.alanHaritasi = harita({ sensor: { konumCm: null, konumMm: [500, 0, 0], mT: 0.1 } });
    u.rerender(<AlanHaritasiKarti />);
    expect(u.queryByTestId("alan-katman-sensor")).toBeNull(); // ızgara dışı → işaret / kesit yok
    expect(u.getByTestId("alan-haritasi-sensor").props.children).toBe(t("kontrol.alanHaritasi.sensor.yalnizModel", { konum: "—", model: "0,10" }));
  });

  it("model 0 iken fark '—'; sensör kesiti seçiliyken sensör kalkarsa taban kesitine döner", () => {
    mockCtx.alanHaritasi = harita({ sensor: { ...SENSOR, mT: 0 } });
    mockCtx.snapshot = mlxBobin(0.2);
    const u = render(<AlanHaritasiKarti />);
    ac(u);
    cizdir(u);
    expect(u.getByTestId("alan-haritasi-sensor").props.children).toBe(
      t("kontrol.alanHaritasi.sensor.karsilastirma", { konum: "26,0 / 11,5 / 3,0", model: "0,00", olcum: "0,20", fark: "—" }),
    );
    fireEvent.press(u.getByTestId("alan-katman-sensor"));
    mockCtx.alanHaritasi = harita();
    u.rerender(<AlanHaritasiKarti />);
    expect(u.getByTestId("alan-haritasi-kesit").props.children).toBe(t("kontrol.alanHaritasi.kesitYuksekligi", { mm: 5 }));
  });

  it("KRİTİK konum YOKSA eylem metni (MLX varsa değeriyle); harita çizilmiyorsa (kalibrasyon yok) eylem satırı yok", () => {
    mockCtx.alanHaritasi = harita();
    const u = render(<AlanHaritasiKarti />);
    ac(u);
    expect(u.getByTestId("alan-haritasi-sensor-yok").props.children).toBe(t("kontrol.alanHaritasi.sensor.konumYok"));
    expect(t("kontrol.alanHaritasi.sensor.konumYok")).toContain("'Kabin sensörü › Sensör konumu'");
    mockCtx.snapshot = mlxBobin(0.31);
    u.rerender(<AlanHaritasiKarti />);
    expect(u.getByTestId("alan-haritasi-mlx").props.children).toBe(t("kontrol.alanHaritasi.mlx", { deger: "0,31" }));
    expect(t("kontrol.alanHaritasi.mlx", { deger: "x" })).not.toContain("haritaya işlenmez");
    expect(u.queryByTestId("alan-haritasi-sensor-yok")).toBeNull();
    mockCtx.snapshot = {};
    mockCtx.alanHaritasi = { surum: 1, durum: "kalibrasyonYok", zaman: 1, modelTahmini: true };
    u.rerender(<AlanHaritasiKarti />);
    expect(u.queryByTestId("alan-haritasi-sensor-yok")).toBeNull();
    expect(u.getByTestId("alan-haritasi-durum").props.children).toContain("'İçe aktar'");
  });

  it("İngilizce: karşılaştırma satırı EN (ondalık nokta, '%' sonda)", async () => {
    await act(async () => {
      await i18n.changeLanguage("en");
    });
    mockCtx.alanHaritasi = harita({ sensor: SENSOR });
    mockCtx.snapshot = mlxBobin(0.6);
    const u = render(<AlanHaritasiKarti />);
    ac(u);
    cizdir(u);
    expect(u.getByTestId("alan-haritasi-sensor").props.children).toBe(
      "Sensor (26.0 / 11.5 / 3.0 cm): model 0.50 mT · measured (MLX) 0.60 mT · difference 20.0%",
    );
  });
});
