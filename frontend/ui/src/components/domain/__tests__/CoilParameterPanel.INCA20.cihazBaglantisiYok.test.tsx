// Author: mertaygn, cglrgrkn
/**
 * INC-A-20 (Y596 · erken inceleme A:G5-K2 A-G5K2-PLT-2, DÜŞÜK) — INC-A-5 bağlantı yokken bobin kartlarını "bağlı değil" yaptı (Başlat +
 * girişler pasif — doğru), ama 7 kartın HEPSİ "⚡ Bobin bağlı değil" diyordu: sorun uygulama ile cihaz arasındaki bağlantıydı, bobinler değil
 * (yanlış teşhis — operatör kabloları kurcalar). KURAL: bağlantı yokken bant "Cihaza bağlantı yok" der; bobin gerçekten bağlı değilken
 * "Bobin bağlı değil" AYNEN. DURDUR `connected`'dan bağımsız (DURDURMA ASLA KİLİTLENMEZ) — bu madde ona dokunmaz.
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api", apiToken: "" },
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("@/services/therapyLimits", () => ({
  clampTherapyParams: (p: Record<string, number>) => ({ values: p, warnings: [] }),
}));

import { fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { CoilParameterPanel } from "@/components/domain/CoilParameterPanel";
import { eslesmeRehberiDinle } from "@/services/eslesmeDurumu";

const bobin = {
  coilId: 1, connected: false, running: false, objectTemp: 0, frequencyHz: 0, dutyCycle: 0, magneticMt: 0, currentA: 0,
  stm32Driven: true, stmConnected: true,
};
const CIHAZ = () => i18n.t("kontrol.panel.cihazaBaglantiYok");
const BOBIN = () => i18n.t("kontrol.panel.bobinBagliDegil");

describe("INC-A-20 — bağlantı yokken bobin kartı doğru teşhis söyler", () => {
  it("KRİTİK: cihaz bağlantısı yok → 'Cihaza bağlantı yok', 'Bobin bağlı değil' YOK", () => {
    const u = render(<CoilParameterPanel {...bobin} cihazBaglantisiYok />);
    expect(CIHAZ()).toMatch(/Cihaza bağlantı yok/);
    expect(u.queryByText(CIHAZ())).not.toBeNull();
    expect(u.queryByText(BOBIN())).toBeNull();
  });

  it("KARŞIT: bağlantı varken bobin bağlı değilse 'Bobin bağlı değil' AYNEN", () => {
    const u = render(<CoilParameterPanel {...bobin} cihazBaglantisiYok={false} />);
    expect(u.queryByText(BOBIN())).not.toBeNull();
    expect(u.queryByText(CIHAZ())).toBeNull();
  });

  it("KARŞIT: bobin bağlı ve bağlantı varken bant hiç yok", () => {
    const u = render(<CoilParameterPanel {...bobin} connected />);
    expect(u.queryByText(BOBIN())).toBeNull();
    expect(u.queryByText(CIHAZ())).toBeNull();
  });
});

describe("DA-13 (K-b61) — eşleştirilmemiş telefonda doğru neden ve eşleştirme düğmesi", () => {
  const ESLES = () => i18n.t("kabuk.baglanti.eslesmemis");

  it("KRİTİK: 'cihaz açık mı' yerine eşleştirilmemiş satırı; dokununca kabuktaki rehber açılır", () => {
    const ac = jest.fn();
    const birak = eslesmeRehberiDinle(ac);
    const u = render(<CoilParameterPanel {...bobin} cihazBaglantisiYok eslesmemis />);
    expect(u.queryByText(CIHAZ())).toBeNull();
    expect(u.queryByText(ESLES())).not.toBeNull();
    fireEvent.press(u.getByTestId("bobin-eslesme-1"));
    expect(ac).toHaveBeenCalledTimes(1);
    birak();
    fireEvent.press(u.getByTestId("bobin-eslesme-1"));
    expect(ac).toHaveBeenCalledTimes(1);
  });

  it("KARŞIT: bağlantı varken bobin bağlı değilse neden AYNEN 'Bobin bağlı değil'; bobin bağlıysa satır yok", () => {
    const u = render(<CoilParameterPanel {...bobin} eslesmemis />);
    expect(u.queryByText(BOBIN())).not.toBeNull();
    u.rerender(<CoilParameterPanel {...bobin} connected cihazBaglantisiYok eslesmemis />);
    expect(u.queryByText(ESLES())).toBeNull();
  });
});
