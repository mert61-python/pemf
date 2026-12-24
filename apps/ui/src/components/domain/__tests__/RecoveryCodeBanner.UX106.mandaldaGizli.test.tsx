// Author: mertaygn, cglrgrkn
/**
 * UX-106 (B3 · A:G5b-2 Kontrol yerleşimi kolu) — ACİL DURDUR'dan sonra ekranın yarısı iki uyarıyla doluyordu: mandal bandı (D) + kurtarma kodu
 * bandı (270 px). KURAL: ACİL DURDUR mandalı kuruluyken (`snapshot.estopMandali.aktif`) kurtarma kodu bandı / telefon satırı ÇİZİLMEZ; mandal
 * kalkınca geri gelir (veri geç gelir). Mandal bandı, [Kilidi aç] ve Sıfırla onayı D'nin — AYNEN. Not çekmecesi mandalda zaten açılmaz (G1).
 */
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(), apiPost: jest.fn() }));
let mockEkranda = true;
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => mockEkranda }));
jest.mock("@/utils/kurtarmaBaski", () => ({ kurtarmaKodunuYazdir: jest.fn(() => true) }));
let mockSnap: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: mockSnap }) }));

import { act, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { apiGet } from "@/services/apiClient";
import { RecoveryCodeBanner } from "@/components/domain/RecoveryCodeBanner";

const mockGet = apiGet as jest.Mock;
const MANDAL = { estopMandali: { aktif: true } };

beforeEach(() => {
  mockSnap = {};
  mockEkranda = true;
  mockGet.mockReset();
  mockGet.mockResolvedValue({ warn: true, codeFilePath: "KURTARMA-KODU.txt" });
});

describe.each([true, false])("UX-106 — mandal kuruluyken kurtarma bandı yok (cihaz ekranı=%s)", (ekranda) => {
  const bant = (u: ReturnType<typeof render>) =>
    ekranda ? u.queryByText(i18n.t("bant.kurtarma.baslik")) : u.queryByTestId("kurtarma-telefon-satiri");

  it("KRİTİK SIRA: bant görünür → ACİL DURDUR mandalı kurulur → bant YOK → mandal kalkar → bant geri", async () => {
    mockEkranda = ekranda;
    const u = render(<RecoveryCodeBanner />);
    await act(async () => {});
    expect(bant(u)).not.toBeNull();
    mockSnap = MANDAL;
    u.rerender(<RecoveryCodeBanner />);
    await act(async () => {});
    expect(bant(u)).toBeNull();
    mockSnap = { estopMandali: { aktif: false } };
    u.rerender(<RecoveryCodeBanner />);
    await act(async () => {});
    expect(bant(u)).not.toBeNull();
  });
});
