// Author: mertaygn, cglrgrkn
/**
 * KURTARMA KODU BANDI (2026-08-09 denetimi, ENGEL).
 *
 * Hasta kayıtları bu MAKİNEYE bağlı bir anahtarla şifreli. Kurtarma kodu makine dışına
 * kopyalanmazsa disk arızasında off-site yedekler bile SONSUZA DEK açılamaz. Kod üretiliyor
 * ve dosyaya yazılıyordu ama operatöre YALNIZCA log'dan söyleniyordu — yani hiç söylenmiyordu.
 *
 * Kilitlenen davranışlar:
 *   - backend `warn:true` derse bant GÖRÜNÜR ve KALICI kapatma YOKTUR (onaya kadar kalıcı; UX-066 "Sonra hatırlat" yalnız bu açılış),
 *   - onaydan sonra SUSAR,
 *   - ⚠️ SEANS SÜRERKEN gösterilmez (hasta üzerindeyken ekranı bölme),
 *   - kod YALNIZ cihazın kendi ekranında, "Göster" penceresinde (GY-B1; sunucu da yalnız loopback'e verir),
 *   - "Kaydettim" yalnız kodun gösterildiği pencerede (tasarım s. 74),
 *   - UX-066 (22-12): başlık sade ("Kayıtlarınızın yedek anahtarını saklayın"), dosya yolu bantta DEĞİL "Göster" penceresinde;
 *     telefon / LAN ekranında tek satır (RecoveryCodeBanner.UX066.sadeBant.test.tsx),
 *   - "Kaydettim" DOĞRULANIR: sorulan grup yanlışsa bant KALIR (GY-B2).
 */
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(), apiPost: jest.fn() }));
let mockEkranda = true; // GY-B1: backend bu makinede mi (cihazın kendi ekranı)
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => mockEkranda }));
jest.mock("@/utils/kurtarmaBaski", () => ({ kurtarmaKodunuYazdir: jest.fn(() => true) }));

const mockSnapshot: { activeTreatment?: { isActive: boolean }; coils?: { id: number; running: boolean }[] } = {};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnapshot }),
}));

import { render, waitFor, act, fireEvent } from "@testing-library/react-native";
import { apiGet, apiPost } from "@/services/apiClient";
import { RecoveryCodeBanner } from "@/components/domain/RecoveryCodeBanner";

const mockGet = apiGet as jest.Mock;
const mockPost = apiPost as jest.Mock;

beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset();
  mockEkranda = true;
  delete mockSnapshot.activeTreatment;
  delete mockSnapshot.coils;
});

it("KRİTİK: backend uyarı isterse bant GÖRÜNÜR", async () => {
  mockGet.mockResolvedValue({ warn: true, codeFilePath: "C:\\ProgramData\\PEMF\\KURTARMA-KODU.txt" });
  const { getByText, queryByText } = render(<RecoveryCodeBanner />);
  await act(async () => {}); // soğuk ilk çizim (yüklü makinede waitFor'un 1 sn'si yetmiyordu) — ölçüt aynı
  await waitFor(() => expect(getByText(/yedek anahtarını saklayın/)).toBeTruthy());
  expect(queryByText(/KURTARMA-KODU\.txt/)).toBeNull();   // UX-066: yol bantta değil, "Göster" penceresinde (sade dil)
});

it("uyarı gerekmiyorsa HİÇ çizilmez", async () => {
  mockGet.mockResolvedValue({ warn: false });
  const { queryByText } = render(<RecoveryCodeBanner />);
  await act(async () => {});
  expect(queryByText(/yedek anahtarını saklayın/)).toBeNull();
});

it("KRİTİK — HASTA GÜVENLİĞİ: SEANS SÜRERKEN gösterilmez", async () => {
  mockSnapshot.activeTreatment = { isActive: true };
  mockGet.mockResolvedValue({ warn: true });
  const { queryByText } = render(<RecoveryCodeBanner />);
  await act(async () => {});
  expect(queryByText(/yedek anahtarını saklayın/)).toBeNull();
});

it("KRİTİK D5.08: SEANSSIZ ama BOBİN ÇALIŞIRKEN de gösterilmez (tek ölçü useDonanimCalisiyor)", async () => {
  // AI Pro / bobin paneli / başka istemci bobini seans kaydı açmadan sürer: isActive false, bobin enerjili.
  mockSnapshot.activeTreatment = { isActive: false };
  mockSnapshot.coils = [{ id: 1, running: true }];
  mockGet.mockResolvedValue({ warn: true });
  const { queryByText } = render(<RecoveryCodeBanner />);
  await act(async () => {});
  expect(queryByText(/yedek anahtarını saklayın/)).toBeNull();
});

it("KARŞIT D5.08: bobin DURURKEN (running:false) bant görünür", async () => {
  mockSnapshot.activeTreatment = { isActive: false };
  mockSnapshot.coils = [{ id: 1, running: false }];
  mockGet.mockResolvedValue({ warn: true });
  const { getByText } = render(<RecoveryCodeBanner />);
  await waitFor(() => expect(getByText(/yedek anahtarını saklayın/)).toBeTruthy());
});

// INC-A-3 (A-G5K-5): UX-066 "Sonra hatırlat" eklenince bu kapı yalnız /kapat/ etiketini aradığından etiketsiz yeni düğmeyle sessizce yeşil
// kalıyordu. Sözleşme açıkça: KALICI kapatma YOK; TEK erteleme düğmesi var ve erişilebilir adı "bu açılışta" (yeniden açılışta geri gelir).
it("KRİTİK: KALICI kapatma YOK — tek erteleme 'Sonra hatırlat' yalnız BU açılış (ertelemenin bedeli tüm klinik geçmişi)", async () => {
  mockGet.mockResolvedValue({ warn: true });
  const { getByText, queryByLabelText, getAllByRole } = render(<RecoveryCodeBanner />);
  await waitFor(() => expect(getByText(/yedek anahtarını saklayın/)).toBeTruthy());
  expect(queryByLabelText(/kapat/i)).toBeNull();
  const ertele = getAllByRole("button").filter((b) => /sonra|later/i.test(String(b.props.accessibilityLabel ?? "")));
  expect(ertele).toHaveLength(1);
  expect(String(ertele[0].props.accessibilityLabel)).toMatch(/bu açılışta/);
});

/** GY-B2: "Göster" → "Kaydettim" → doğrulama sorusu → sorulan grubu yaz → Doğrula. */
async function dogrulamayiYap(ekran: ReturnType<typeof render>, deger: string) {
  await act(async () => { fireEvent.press(ekran.getByLabelText("Kurtarma kodunu bu ekranda göster")); });
  await act(async () => { fireEvent.press(ekran.getByLabelText(/Kurtarma kodunu makine dışına/)); });
  await waitFor(() => expect(ekran.getByText(/kodun 3\. grubunu/)).toBeTruthy());
  fireEvent.changeText(ekran.getByLabelText(/kodun 3\. grubunu/), deger);
  await act(async () => { fireEvent.press(ekran.getByLabelText("Doğrula")); });
}

it("GY-B2: DOĞRU grup yazılınca bant SUSAR ve backend'e {grup, deger} gider", async () => {
  mockGet.mockImplementation(async (yol: string) => (yol === "/system/recovery-challenge" ? { grup: 3 } : { warn: true }));
  mockPost.mockResolvedValue({ status: "success" });
  const ekran = render(<RecoveryCodeBanner />);
  await waitFor(() => expect(ekran.getByLabelText("Kurtarma kodunu bu ekranda göster")).toBeTruthy());
  await dogrulamayiYap(ekran, "KLMNO");
  expect(mockPost).toHaveBeenCalledWith("/system/recovery-ack", { grup: 3, deger: "KLMNO" }, null, expect.objectContaining({ silent: true }));
  await waitFor(() => expect(ekran.queryByText(/yedek anahtarını saklayın/)).toBeNull());
});

it("KRİTİK GY-B2: YANLIŞ grupla bant KALIR (yalnız beyanla onay YOK)", async () => {
  mockGet.mockImplementation(async (yol: string) => (yol === "/system/recovery-challenge" ? { grup: 3 } : { warn: true }));
  mockPost.mockImplementation(async (_y: string, _b: unknown, f: unknown, o: { onHttpError?: (s: number, d?: string) => void }) => {
    o.onHttpError?.(400, "Kod eşleşmedi — kaydettiğiniz kodu kontrol edin.");
    return f;
  });
  const ekran = render(<RecoveryCodeBanner />);
  await waitFor(() => expect(ekran.getByLabelText("Kurtarma kodunu bu ekranda göster")).toBeTruthy());
  await dogrulamayiYap(ekran, "ZZZZZ");
  await waitFor(() => expect(ekran.getByText(/Kod eşleşmedi/)).toBeTruthy());
  expect(ekran.getByText(/yedek anahtarını saklayın/)).toBeTruthy();
});

it("GY-B1: cihazın KENDİ ekranında 'Göster' VAR; başka ekranda YOK ve (satıra dokununca) 'cihazın kendi ekranını kullanın' der", async () => {
  mockGet.mockResolvedValue({ warn: true });
  const ekran = render(<RecoveryCodeBanner />);
  await waitFor(() => expect(ekran.getByLabelText("Kurtarma kodunu bu ekranda göster")).toBeTruthy());
  expect(ekran.queryByText(/cihazın kendi ekranını kullanın/)).toBeNull();
  mockEkranda = false;
  const uzak = render(<RecoveryCodeBanner />);
  await waitFor(() => expect(uzak.getByText(/Bilgisayarda bekleyen güvenlik işi var/)).toBeTruthy());
  fireEvent.press(uzak.getByText(/Bilgisayarda bekleyen güvenlik işi var/));
  expect(uzak.getByText(/cihazın kendi ekranını kullanın/)).toBeTruthy();
  expect(uzak.queryByLabelText("Kurtarma kodunu bu ekranda göster")).toBeNull();
});

it("GY-B1: 'Göster' pencereyi açar, 'Kapat' kapatır", async () => {
  mockGet.mockImplementation(async (yol: string) => (yol === "/system/recovery-code" ? { kod: "ABCDE-FGHIJ-KLMNO-PQRST-UVWXY-Z2345", usbSuruculeri: [] } : { warn: true }));
  const ekran = render(<RecoveryCodeBanner />);
  await waitFor(() => expect(ekran.getByLabelText("Kurtarma kodunu bu ekranda göster")).toBeTruthy());
  await act(async () => { fireEvent.press(ekran.getByLabelText("Kurtarma kodunu bu ekranda göster")); });
  await waitFor(() => expect(ekran.getByText("ABCDE-FGHIJ-KLMNO-PQRST-UVWXY-Z2345")).toBeTruthy());
  await act(async () => { fireEvent.press(ekran.getByLabelText("Kapat")); });
  expect(ekran.queryByText("ABCDE-FGHIJ-KLMNO-PQRST-UVWXY-Z2345")).toBeNull();
});

it("cihaza ulaşılamıyorsa SESSİZCE gizlenir (internetsiz klinik akışı bölünmesin)", async () => {
  mockGet.mockResolvedValue(null);
  const { queryByText } = render(<RecoveryCodeBanner />);
  await act(async () => {});
  expect(queryByText(/yedek anahtarını saklayın/)).toBeNull();
  expect(mockGet).toHaveBeenCalledWith("/system/recovery-status", null, { silent: true });
});
