// Author: mertaygn, cglrgrkn
/**
 * UX-066 (+UX-096 birleşik) + UX-097 — Y562 karar 7: "Kurtarma bandı telefonda tek satır 'Bilgisayarda bekleyen güvenlik işi var',
 * kaydırmayla gider, klavyede gizli; bilgisayarda bant AYNEN, dili sade."
 * ÖLÇÜLEN (istem 134): her ekranın üstünde sarı bant, yol "C:\Users\…\KURTARMA-KODU.txt" bantta; telefonda 270 px (%33), içerik
 * kaydırıcısının DIŞINDA, klavye açılınca belirti / hasta formu kutusu görünmüyordu (UX-097); Kontrol / Teşhis düğmelerini örtüyordu.
 * SÖZLEŞME:
 *  1. GÜVENLİK UYARISI KALIR (backend `warn` iken; seans / bobin sürerken gizli — D5.08 aynen; kalıcı kapatma YOK).
 *  2. Cihazın kendi ekranı (bilgisayar): yalnız açılış ekranında (`visible`; tasarım s. 10); sade dil, yol bantta DEĞİL — yalnız "Göster"
 *     penceresinde; satırda [Sonra hatırlat] [Göster], «Kaydettim» pencerede (s. 74) — "Sonra hatırlat" yalnız bu açılış için gizler (yeniden açılışta bant geri gelir).
 *  3. Telefon / LAN ekranı: tek satır; dokununca açıklama + "Kaydettim"; HER PROFİLDE (Y562 karar 7 (a) — INC-A-3); klavye açıkken
 *     satır gizli (UX-097) ama açık doğrulama penceresi SÖKÜLMEZ (INC-A-3 / A-PLT-2); satır metni kırpılmaz (A-PLT-7).
 */
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(), apiPost: jest.fn() }));
let mockEkranda = true;
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => mockEkranda }));
jest.mock("@/utils/kurtarmaBaski", () => ({ kurtarmaKodunuYazdir: jest.fn(() => true) }));
let mockWs: boolean | undefined;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {}, wsConnected: mockWs }) }));

import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { colors } from "@/theme/tokens";
import { apiGet } from "@/services/apiClient";
import { RecoveryCodeBanner } from "@/components/domain/RecoveryCodeBanner";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { dilSec } from "@/i18n";

const mockGet = apiGet as jest.Mock;
const depo = { setItem: async () => undefined };
const YOL = "C:\\ProgramData\\PEMF_System\\KURTARMA-KODU.txt";

/** Pencere genişliği: geniş ekranda "Sonra hatırlat" yazıyla, telefonda X ile. */
const wide = (width: number) =>
  jest.spyOn(jest.requireActual("react-native"), "useWindowDimensions").mockReturnValue({ width, height: 900, scale: 1, fontScale: 1 });

beforeEach(() => {
  wide(1440);
  mockWs = undefined;
  mockGet.mockReset();
  mockGet.mockImplementation(async (y: string) =>
    y === "/system/recovery-code" ? { kod: "ABCDE-FGHIJ-KLMNO-PQRST-UVWXY-Z2345", usbSuruculeri: [] } : { warn: true, codeFilePath: YOL });
  mockEkranda = true;
});
afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => { await dilSec("tr", depo); });
});

describe("UX-066 — bilgisayarda (cihazın kendi ekranı) bant: sade dil, yalnız açılış ekranında", () => {
  it("KRİTİK: açılış ekranında sade başlık + açıklama; YOL bantta YOK; Göster / Sonra hatırlat; «Kaydettim» satırda değil", async () => {
    const u = render(<RecoveryCodeBanner />);
    await act(async () => {});
    await waitFor(() => expect(u.queryByText("Kayıtlarınızın yedek anahtarını saklayın")).not.toBeNull());
    expect(u.queryByText(/KURTARMA-KODU\.txt/)).toBeNull();
    expect(u.queryByText("Göster")).not.toBeNull();
    expect(u.queryByText("Bilgisayar bozulursa kayıtlar yalnız bu anahtarla açılır.")).not.toBeNull();
    expect(u.queryByText("Kaydettim")).toBeNull();
    expect(u.queryByText("Sonra hatırlat")).not.toBeNull();
  });

  it("KRİTİK (BG53): ilk iş kodu görmek — «Kaydettim» ancak kodun gösterildiği pencerede ve orada asıl düğme; telefonda (kod gösterilmez) tek düğme «Kaydettim»", async () => {
    const [goster, kaydettim] = ["Kurtarma kodunu bu ekranda göster", "Kurtarma kodunu makine dışına kaydettiğimi onaylıyorum"];
    const u = render(<RecoveryCodeBanner />);
    await act(async () => {});
    expect(u.queryAllByLabelText(kaydettim)).toHaveLength(0);
    await act(async () => { fireEvent.press(u.getByLabelText(goster)); });
    expect(u.queryByText("ABCDE-FGHIJ-KLMNO-PQRST-UVWXY-Z2345")).not.toBeNull();
    expect(u.getByLabelText(kaydettim)).toHaveStyle({ backgroundColor: colors.accent });
    u.unmount();
    mockEkranda = false;
    const tel = render(<RecoveryCodeBanner />);
    await act(async () => {});
    fireEvent.press(tel.getByText("Bilgisayarda bekleyen güvenlik işi var"));
    expect(tel.queryAllByLabelText(goster)).toHaveLength(0);
    expect(tel.getByLabelText(kaydettim)).toHaveStyle({ backgroundColor: colors.accent });
  });

  it("KRİTİK (BG53): pencerenin talimatı evdeki kullanıcıya göre — kâğıt ve güvenli yer önce; kasa istemez", async () => {
    const u = render(<RecoveryCodeBanner />);
    await act(async () => {});
    await act(async () => { fireEvent.press(u.getByLabelText("Kurtarma kodunu bu ekranda göster")); });
    const talimat = u.getByText(/Bu kodu kâğıda yazıp evinizde ya da iş yerinizde güvenli bir yere koyun/).props.children as string;
    expect(talimat).not.toMatch(/kasa/);
    expect(talimat).toMatch(/yalnızca bu bilgisayarda bırakmayın/);
  });

  it("KRİTİK: açılış ekranı dışında satır YOK (Seans / Yapay zekâ düğmelerini örtmez); dönünce geri gelir; «Sonra hatırlat» ekran değişince unutulmaz", async () => {
    const satir = (u: ReturnType<typeof render>) => u.queryByText("Kayıtlarınızın yedek anahtarını saklayın");
    const u = render(<RecoveryCodeBanner visible={false} />);
    await act(async () => {});
    expect(satir(u)).toBeNull();
    u.rerender(<RecoveryCodeBanner visible />);
    await act(async () => {});
    expect(satir(u)).not.toBeNull();
    fireEvent.press(u.getByText("Sonra hatırlat"));
    u.rerender(<RecoveryCodeBanner visible={false} />);
    u.rerender(<RecoveryCodeBanner visible />);
    await act(async () => {});
    expect(satir(u)).toBeNull();
  });

  it("KRİTİK (GEÇ GELEN VERİ): uygulama cihazdan önce açıldıysa durum bağlantı kurulunca yeniden okunur ve satır çıkar", async () => {
    mockGet.mockResolvedValue(null);
    mockWs = false;
    const u = render(<RecoveryCodeBanner />);
    await act(async () => {});
    expect(u.queryByText("Kayıtlarınızın yedek anahtarını saklayın")).toBeNull();
    mockGet.mockResolvedValue({ warn: true });
    mockWs = true;
    u.rerender(<RecoveryCodeBanner />);
    await act(async () => {});
    expect(u.queryByText("Kayıtlarınızın yedek anahtarını saklayın")).not.toBeNull();
  });

  it("KRİTİK: yol yalnız 'Göster' penceresinde", async () => {
    const u = render(<RecoveryCodeBanner />);
    await waitFor(() => expect(u.queryByLabelText("Kurtarma kodunu bu ekranda göster")).not.toBeNull());
    await act(async () => { fireEvent.press(u.getByLabelText("Kurtarma kodunu bu ekranda göster")); });
    await waitFor(() => expect(u.queryByText(`Kodun bu bilgisayardaki dosyası: ${YOL}`)).not.toBeNull());
  });

  it("KRİTİK: 'Sonra hatırlat' yalnız BU açılış için gizler — yeniden açılışta bant geri gelir (kalıcı kapatma YOK)", async () => {
    const u = render(<RecoveryCodeBanner />);
    await waitFor(() => expect(u.queryByText("Sonra hatırlat")).not.toBeNull());
    fireEvent.press(u.getByText("Sonra hatırlat"));
    expect(u.queryByText("Kayıtlarınızın yedek anahtarını saklayın")).toBeNull();
    u.unmount();
    const yeni = render(<RecoveryCodeBanner />);
    await waitFor(() => expect(yeni.queryByText("Kayıtlarınızın yedek anahtarını saklayın")).not.toBeNull());
  });
});

describe("UX-096 / UX-097 — telefon / LAN ekranında tek satır", () => {
  it("KRİTİK: tek satır; büyük bant ve yol YOK; dokununca açıklama + cihaz ekranı uyarısı + Kaydettim", async () => {
    mockEkranda = false;
    const u = render(<RecoveryCodeBanner />);
    await waitFor(() => expect(u.queryByText("Bilgisayarda bekleyen güvenlik işi var")).not.toBeNull());
    expect(u.queryByText("Kayıtlarınızın yedek anahtarını saklayın")).toBeNull();
    expect(u.queryByText(/cihazın kendi ekranını kullanın/)).toBeNull();
    expect(u.queryByText(/KURTARMA-KODU\.txt/)).toBeNull();
    fireEvent.press(u.getByText("Bilgisayarda bekleyen güvenlik işi var"));
    expect(u.queryByText(/cihazın kendi ekranını kullanın/)).not.toBeNull();
    expect(u.queryByText("Kaydettim")).not.toBeNull();
    expect(u.queryByText("Göster")).toBeNull(); // kod yalnız cihazın kendi ekranında (GY-B1)
    fireEvent.press(u.getByText("Bilgisayarda bekleyen güvenlik işi var"));
    expect(u.queryByText("Kaydettim")).toBeNull();
  });

  it("KRİTİK (tasarım s. 146): dar ekranda satırın X'i yalnız bu açılış için gizler; adı ne yaptığını söyler", async () => {
    wide(390);
    mockEkranda = false;
    const u = render(<RecoveryCodeBanner />);
    await act(async () => {});
    expect(u.queryByText("Sonra hatırlat")).toBeNull(); // yazı yerine X
    fireEvent.press(u.getByLabelText("Sonra hatırlat: bu açılışta gizler, uygulama yeniden açılınca geri gelir"));
    expect(u.queryByText("Bilgisayarda bekleyen güvenlik işi var")).toBeNull();
  });

  it("KRİTİK (UX-097): klavye açıkken telefon satırı GİZLİ (kutu + alanlar görünür kalsın)", async () => {
    mockEkranda = false;
    const u = render(<RecoveryCodeBanner klavyeAcik />);
    await act(async () => {});
    expect(u.queryByText("Bilgisayarda bekleyen güvenlik işi var")).toBeNull();
  });

  // INC-A-3 (erken inceleme A-G5K-1 dogruluk, ORTA): ev sahibinde satır HİÇ yoktu — sahibin REDDETTİĞİ seçenek (b) "ev sahibinde hiç";
  // seçilen (a) "Telefonda HER PROFİLDE tek satır". Kabuk düzeyindeki kapı: AppShell.INCA3.kurtarmaHerProfilde.
  it("KRİTİK INC-A-3 (A-PLT-2 / A-G5K-9): klavye açılınca AÇIK doğrulama penceresi SÖKÜLMEZ (yazılan grup kaybolmaz)", async () => {
    mockEkranda = false;
    const u = render(<RecoveryCodeBanner />);
    await waitFor(() => expect(u.queryByText("Bilgisayarda bekleyen güvenlik işi var")).not.toBeNull());
    fireEvent.press(u.getByText("Bilgisayarda bekleyen güvenlik işi var"));
    await act(async () => { fireEvent.press(u.getByText("Kaydettim")); });
    expect(u.queryByText("Kaydettiğinizi doğrulayın")).not.toBeNull(); // aparat: pencere açık
    await act(async () => { u.rerender(<RecoveryCodeBanner klavyeAcik />); });
    expect(u.queryByText("Kaydettiğinizi doğrulayın")).not.toBeNull();
    expect(u.queryByText("Bilgisayarda bekleyen güvenlik işi var")).toBeNull(); // satır yine gizli (UX-097)
  });

  it("INC-A-3 (A-PLT-7): satır metni tek satıra KİLİTLİ DEĞİL — büyük yazıda / İngilizcede '›' ve son sözcük kesilmez", async () => {
    mockEkranda = false;
    const u = render(<RecoveryCodeBanner />);
    await waitFor(() => expect(u.queryByText("Bilgisayarda bekleyen güvenlik işi var")).not.toBeNull());
    const n = u.getByText("Bilgisayarda bekleyen güvenlik işi var").props.numberOfLines;
    expect(n === undefined || n >= 2).toBe(true);
  });
});

describe("INC-A-3 (A-G5K-5) — 'Sonra hatırlat' erişilebilir adıyla ne yaptığını söyler (kalıcı kapatma değil)", () => {
  it("KRİTİK: ekran okuyucu etiketi 'bu açılışta gizler, yeniden açılınca geri gelir'", async () => {
    const u = render(<RecoveryCodeBanner />);
    await waitFor(() => expect(u.queryByText("Sonra hatırlat")).not.toBeNull());
    expect(u.queryByLabelText("Sonra hatırlat: bu açılışta gizler, uygulama yeniden açılınca geri gelir")).not.toBeNull();
  });
});

describe("İngilizce", () => {
  it("bant + telefon satırı İngilizce", async () => {
    __bayrakTestiAyarla(true);
    await act(async () => { await dilSec("en", depo); });
    const u = render(<RecoveryCodeBanner />);
    await waitFor(() => expect(u.queryByText("Keep a backup key for your records")).not.toBeNull());
    expect(u.queryByText("Remind me later")).not.toBeNull();
    mockEkranda = false;
    const t = render(<RecoveryCodeBanner />);
    await waitFor(() => expect(t.queryByText("A security task is waiting on the computer")).not.toBeNull());
  });
});
