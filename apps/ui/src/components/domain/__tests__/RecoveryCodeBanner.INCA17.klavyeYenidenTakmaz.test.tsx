// Author: mertaygn, cglrgrkn
/**
 * INC-A-17 (Y596 · erken inceleme A:G5-K2 AG5K2-DG-2 + G5K2-INCA3-1 + A-G5K2-PLT-1, ORTA) — INC-A-3 etkisizdi: telefon / LAN ekranında
 * klavye açılınca bileşenin KÖK öğesi `View` (satır + pencere) ↔ çıplak `RecoveryCodeModal` arasında değişiyordu → React pencereyi SÖKÜP
 * YENİDEN takıyordu: yazılan kurtarma kodu grubu SİLİNİYOR, sunucudan YENİ soru (grup) isteniyor, odak gidiyordu — klavye her açılışta
 * (yani yazmaya başlar başlamaz) doğrulama penceresi sıfırlanıyordu.
 * KURAL: pencere iki dalda da AYNI konumda (satır yalnız klavye kapalıyken); klavye açılıp kapanınca yazılan değer ve soru KORUNUR.
 */
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(), apiPost: jest.fn() }));
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => false }));
jest.mock("@/utils/kurtarmaBaski", () => ({ kurtarmaKodunuYazdir: jest.fn(() => true) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {} }) }));

import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { apiGet } from "@/services/apiClient";
import { RecoveryCodeBanner } from "@/components/domain/RecoveryCodeBanner";

const mockGet = apiGet as jest.Mock;
const sorular = () => mockGet.mock.calls.filter((c) => c[0] === "/system/recovery-challenge").length;

beforeEach(() => {
  mockGet.mockReset();
  mockGet.mockImplementation(async (y: string) =>
    y === "/system/recovery-challenge" ? { grup: 3 } : { warn: true, codeFilePath: "KURTARMA-KODU.txt" });
});

describe("INC-A-17 — klavye açılıp kapanınca doğrulama penceresi yeniden takılmaz", () => {
  it("KRİTİK: yazılan grup ve soru korunur; sunucudan ikinci soru İSTENMEZ; satır klavyede gizli, klavye kapanınca geri", async () => {
    const u = render(<RecoveryCodeBanner />);
    await act(async () => {});
    fireEvent.press(u.getByText(i18n.t("bant.kurtarma.telefonSatiri")));
    fireEvent.press(u.getByText(i18n.t("bant.kurtarma.kaydettim")));
    await act(async () => {});
    expect(sorular()).toBe(1);
    const giris = () => u.getByLabelText(i18n.t("bant.kurtarma.dogrulaSoru", { grup: 3 }));
    fireEvent.changeText(giris(), "AB12C");
    // Klavye AÇILDI (kabuk `klavyeAcik` verir) — satır gizlenir, pencere aynı kalır.
    u.rerender(<RecoveryCodeBanner klavyeAcik />);
    await act(async () => {});
    expect(u.queryByTestId("kurtarma-telefon-satiri")).toBeNull();
    expect(giris().props.value).toBe("AB12C");
    expect(sorular()).toBe(1);
    // Klavye KAPANDI — satır geri gelir, yazılan değer yine yerinde.
    u.rerender(<RecoveryCodeBanner klavyeAcik={false} />);
    await act(async () => {});
    expect(u.queryByTestId("kurtarma-telefon-satiri")).not.toBeNull();
    expect(giris().props.value).toBe("AB12C");
    expect(sorular()).toBe(1);
  });
});
