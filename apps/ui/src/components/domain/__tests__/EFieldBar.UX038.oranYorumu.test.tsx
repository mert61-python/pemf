// Author: mertaygn, cglrgrkn
/**
 * UX-038 (istem 136B G5-AI; AYRI commit, mercek B): AI Pro sürüşünde E-alanı çubuğu "Tümör 0,0835 · Sağlıklı 0,0962 V/m" —
 * sağlıklı yüksek ama yorum yok; altta "Σduty=1,75" (anlamsız iç sayı). SONRA: iki değer de varsa yorum satırı
 * "Hedef / çevre = 0,87 (odak yok)" / "(hedefte yoğun)" (≥ 1,10). Değerler / çubuklar AYNEN. Σduty gizleme kolu KRİTİK metin
 * (`kontrol.efield.ozet`, yalnız D) → KRİTİK-ADAY; özet o anahtarla AYNEN kalır (ayrı anahtar kritik listeden kaçırırdı);
 * çevre 0 ya da yoksa (Tüm petri) yorum YAZILMAZ (bölme / uydurma yok).
 */
import React from "react";
import { act, render } from "@testing-library/react-native";

const mockLive: { snapshot: any } = { snapshot: null };
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => mockLive,
}));

import { EFieldBar } from "../EFieldBar";

const efield = (over: Partial<Record<string, number>> = {}) => ({
  healthy: 0.02,
  cancer: 0.05,
  avg: 0.035,
  activeCoils: 5,
  achievedB_T: 0.0025,
  dutySum: 1.5,
  ts: Date.now() / 1000,
  ...over,
});

afterEach(() => {
  mockLive.snapshot = null;
});

import i18n from "i18next";

const temel = { activeCoils: 5, dutySum: 1.75, achievedB_T: 0.0025, ts: Date.now() / 1000 };
const yorum = (u: any) => u.queryByTestId("efield-oran");

afterEach(async () => { await act(async () => { await i18n.changeLanguage("tr"); }); });

describe("UX-038 · E-alanı oran yorumu (özet KRİTİK anahtarla)", () => {
  it("tümör 0,0835 / sağlıklı 0,0962 → 'Hedef / çevre = 0,87 (odak yok)'; özet KRİTİK `kontrol.efield.ozet` (D değiştirene dek AYNEN)", () => {
    mockLive.snapshot = { eField: { ...temel, cancer: 0.0835, healthy: 0.0962 } };
    const u = render(<EFieldBar />);
    expect(yorum(u)?.props.children).toBe("Hedef / çevre = 0,87 (odak yok)");
    expect(u.queryByText("5 bobin · B=2,50 mT · Σduty=1,75")).not.toBeNull();
  });

  it("oran ≥ 1,10 → '(hedefte yoğun)'; sınır 1,10 dahil, 1,09 değil", () => {
    mockLive.snapshot = { eField: { ...temel, cancer: 0.11, healthy: 0.1 } };
    expect(yorum(render(<EFieldBar />))?.props.children).toBe("Hedef / çevre = 1,10 (hedefte yoğun)");
    mockLive.snapshot = { eField: { ...temel, cancer: 0.109, healthy: 0.1, ts: Date.now() / 1000 + 1 } };
    expect(yorum(render(<EFieldBar />))?.props.children).toBe("Hedef / çevre = 1,09 (odak yok)");
  });

  it("çevre 0 ya da yok → yorum YAZILMAZ", () => {
    mockLive.snapshot = { eField: { ...temel, cancer: 0.1, healthy: 0 } };
    expect(yorum(render(<EFieldBar />))).toBeNull();
    mockLive.snapshot = { eField: { ...temel, cancer: 0.1, healthy: Number.NaN } };
    expect(yorum(render(<EFieldBar />))).toBeNull();
  });

  it("İngilizce", async () => {
    await act(async () => { await i18n.changeLanguage("en"); });
    mockLive.snapshot = { eField: { ...temel, cancer: 0.0835, healthy: 0.0962 } };
    const u = render(<EFieldBar />);
    expect(yorum(u)?.props.children).toBe("Target / surroundings = 0.87 (no focus)");
    expect(u.queryByText("5 coils · B=2.50 mT · Σduty=1.75")).not.toBeNull();
  });
});
