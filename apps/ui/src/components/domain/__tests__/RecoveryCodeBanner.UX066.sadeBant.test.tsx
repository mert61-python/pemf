// Author: mertaygn, cglrgrkn
/**
 * UX-066 (+UX-096 birleşik) + UX-097 — Y562 karar 7: "Kurtarma bandı telefonda tek satır 'Bilgisayarda bekleyen güvenlik işi var ›',
 * kaydırmayla gider, klavyede gizli; bilgisayarda bant AYNEN, dili sade."
 * ÖLÇÜLEN (istem 134): her ekranın üstünde sarı bant, yol "C:\Users\…\KURTARMA-KODU.txt" bantta; telefonda 270 px (%33), içerik
 * kaydırıcısının DIŞINDA, klavye açılınca belirti / hasta formu kutusu görünmüyordu (UX-097); Kontrol / Teşhis düğmelerini örtüyordu.
 * SÖZLEŞME:
 *  1. GÜVENLİK UYARISI KALIR (backend `warn` iken; seans / bobin sürerken gizli — D5.08 aynen; kalıcı kapatma YOK).
 *  2. Cihazın kendi ekranı (bilgisayar): yalnız Ana Ekran + Ayarlar'da; sade dil, yol bantta DEĞİL — yalnız "Göster" penceresinde;
 *     [Göster] [Kaydettim] [Sonra hatırlat] — "Sonra hatırlat" yalnız bu açılış için gizler (yeniden açılışta bant geri gelir).
 *  3. Telefon / LAN ekranı: tek satır; dokununca açıklama + "Kaydettim"; ev sahibinde hiç; klavye açıkken gizli (UX-097).
 */
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(), apiPost: jest.fn() }));
let mockEkranda = true;
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => mockEkranda }));
jest.mock("@/utils/kurtarmaBaski", () => ({ kurtarmaKodunuYazdir: jest.fn(() => true) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {} }) }));

import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { apiGet } from "@/services/apiClient";
import { RecoveryCodeBanner } from "@/components/domain/RecoveryCodeBanner";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { dilSec } from "@/i18n";

const mockGet = apiGet as jest.Mock;
const depo = { setItem: async () => undefined };
const YOL = "C:\\ProgramData\\PEMF_System\\KURTARMA-KODU.txt";

beforeEach(() => {
  mockGet.mockReset();
  mockGet.mockImplementation(async (y: string) =>
    y === "/system/recovery-code" ? { kod: "ABCDE-FGHIJ-KLMNO-PQRST-UVWXY-Z2345", usbSuruculeri: [] } : { warn: true, codeFilePath: YOL });
  mockEkranda = true;
});
afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => { await dilSec("tr", depo); });
});

describe("UX-066 — bilgisayarda (cihazın kendi ekranı) bant: sade dil, yalnız Ana Ekran + Ayarlar", () => {
  it("KRİTİK: Ana Ekran'da sade başlık + açıklama; YOL bantta YOK; Göster / Kaydettim / Sonra hatırlat", async () => {
    const u = render(<RecoveryCodeBanner rota="dashboard" />);
    await act(async () => {});
    await waitFor(() => expect(u.queryByText("Kayıtlarınızın yedek anahtarını saklayın")).not.toBeNull());
    expect(u.queryByText(/KURTARMA-KODU\.txt/)).toBeNull();
    expect(u.queryByText("Göster")).not.toBeNull();
    expect(u.queryByText("Kaydettim")).not.toBeNull();
    expect(u.queryByText("Sonra hatırlat")).not.toBeNull();
  });

  it.each(["control", "ai", "patients", "history"] as const)("KRİTİK: %s ekranında bant YOK (Kontrol / Teşhis düğmelerini örtmez)", async (rota) => {
    const u = render(<RecoveryCodeBanner rota={rota} />);
    await act(async () => {});
    expect(u.queryByText("Kayıtlarınızın yedek anahtarını saklayın")).toBeNull();
  });

  it("Ayarlar'da bant görünür", async () => {
    const u = render(<RecoveryCodeBanner rota="settings" />);
    await waitFor(() => expect(u.queryByText("Kayıtlarınızın yedek anahtarını saklayın")).not.toBeNull());
  });

  it("KRİTİK: yol yalnız 'Göster' penceresinde", async () => {
    const u = render(<RecoveryCodeBanner rota="dashboard" />);
    await waitFor(() => expect(u.queryByLabelText("Kurtarma kodunu bu ekranda göster")).not.toBeNull());
    await act(async () => { fireEvent.press(u.getByLabelText("Kurtarma kodunu bu ekranda göster")); });
    await waitFor(() => expect(u.queryByText(`Kodun bu bilgisayardaki dosyası: ${YOL}`)).not.toBeNull());
  });

  it("KRİTİK: 'Sonra hatırlat' yalnız BU açılış için gizler — yeniden açılışta bant geri gelir (kalıcı kapatma YOK)", async () => {
    const u = render(<RecoveryCodeBanner rota="dashboard" />);
    await waitFor(() => expect(u.queryByText("Sonra hatırlat")).not.toBeNull());
    fireEvent.press(u.getByText("Sonra hatırlat"));
    expect(u.queryByText("Kayıtlarınızın yedek anahtarını saklayın")).toBeNull();
    u.unmount();
    const yeni = render(<RecoveryCodeBanner rota="dashboard" />);
    await waitFor(() => expect(yeni.queryByText("Kayıtlarınızın yedek anahtarını saklayın")).not.toBeNull());
  });
});

describe("UX-096 / UX-097 — telefon / LAN ekranında tek satır", () => {
  it("KRİTİK: tek satır; büyük bant ve yol YOK; dokununca açıklama + cihaz ekranı uyarısı + Kaydettim", async () => {
    mockEkranda = false;
    const u = render(<RecoveryCodeBanner rota="patients" />);
    await waitFor(() => expect(u.queryByText("Bilgisayarda bekleyen güvenlik işi var ›")).not.toBeNull());
    expect(u.queryByText("Kayıtlarınızın yedek anahtarını saklayın")).toBeNull();
    expect(u.queryByText(/cihazın kendi ekranını kullanın/)).toBeNull();
    expect(u.queryByText(/KURTARMA-KODU\.txt/)).toBeNull();
    fireEvent.press(u.getByText("Bilgisayarda bekleyen güvenlik işi var ›"));
    expect(u.queryByText(/cihazın kendi ekranını kullanın/)).not.toBeNull();
    expect(u.queryByText("Kaydettim")).not.toBeNull();
    expect(u.queryByText("Göster")).toBeNull(); // kod yalnız cihazın kendi ekranında (GY-B1)
  });

  it("KRİTİK (UX-097): klavye açıkken telefon satırı GİZLİ (kutu + alanlar görünür kalsın)", async () => {
    mockEkranda = false;
    const u = render(<RecoveryCodeBanner rota="patients" klavyeAcik />);
    await act(async () => {});
    expect(u.queryByText("Bilgisayarda bekleyen güvenlik işi var ›")).toBeNull();
  });

  it("KRİTİK (UX-096): ev sahibinde telefonda HİÇ yok", async () => {
    mockEkranda = false;
    const u = render(<RecoveryCodeBanner rota="ai" evSahibi />);
    await act(async () => {});
    expect(u.queryByText("Bilgisayarda bekleyen güvenlik işi var ›")).toBeNull();
  });
});

describe("İngilizce", () => {
  it("bant + telefon satırı İngilizce", async () => {
    __bayrakTestiAyarla(true);
    await act(async () => { await dilSec("en", depo); });
    const u = render(<RecoveryCodeBanner rota="dashboard" />);
    await waitFor(() => expect(u.queryByText("Keep a backup key for your records")).not.toBeNull());
    expect(u.queryByText("Remind me later")).not.toBeNull();
    mockEkranda = false;
    const t = render(<RecoveryCodeBanner rota="dashboard" />);
    await waitFor(() => expect(t.queryByText("A security task is waiting on the computer ›")).not.toBeNull());
  });
});
