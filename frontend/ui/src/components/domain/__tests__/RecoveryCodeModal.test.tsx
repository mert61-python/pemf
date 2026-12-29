// Author: mertaygn, cglrgrkn
/**
 * KURTARMA KODU PENCERESİ — GY-B1 / GY-B2 (Y337 · istem 61 5b).
 *
 * Kilitlenen davranışlar:
 *   - "goster": kod sunucudan (yalnız loopback) gelir ve gösterilir; Yazdır baskı yardımcısını kod + talimatla çağırır; "PDF olarak
 *     kaydet" / "USB belleğe kaydet" kaydetme ucuna HEDEFLE gider, sonuç yolu ya da sunucunun gerekçesi gösterilir; USB yoksa ne
 *     yapılacağı söylenir; kod alınamazsa (uzak ekran) gösterilmez, eylem söylenir,
 *   - "dogrula": sunucunun sorduğu grup sorulur; 5 karakterden kısa giriş Doğrula'yı AÇMAZ; doğruysa onDogrulandi; yanlışsa gerekçe
 *     (yoksa katalog metni) + YENİ soru (eski soru tükendi); soru alınamazsa eylem söylenir,
 *   - kapanınca kod EKRANDAN gider; kip yokken hiçbir şey çizilmez.
 */
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(), apiPost: jest.fn() }));
jest.mock("@/utils/recoveryPrint", () => ({ kurtarmaKodunuYazdir: jest.fn(() => true) }));

import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { apiGet, apiPost } from "@/services/apiClient";
import { kurtarmaKodunuYazdir } from "@/utils/recoveryPrint";
import { RecoveryCodeModal } from "@/components/domain/RecoveryCodeModal";

const mockGet = apiGet as jest.Mock;
const mockPost = apiPost as jest.Mock;
const KOD = "ABCDE-FGHIJ-KLMNO-PQRST-UVWXY-Z2345";
type Hata = { onHttpError?: (s: number, d?: string) => void };

/** Aynı düğmeye 0,4 sn içinde ikinci basış çift dokunuş sayılır; adımlar arasında o süre geçer. */
let shift = 0;
const realNow = Date.now.bind(Date);
const later = () => { shift += 500; };
beforeEach(() => {
  jest.spyOn(Date, "now").mockImplementation(() => realNow() + shift);
  mockGet.mockReset();
  mockPost.mockReset();
  (kurtarmaKodunuYazdir as jest.Mock).mockClear();
});

it("kip yokken hiçbir şey çizmez ve sunucuya sormaz", () => {
  const { queryByText } = render(<RecoveryCodeModal kip={null} onKapat={jest.fn()} onDogrulandi={jest.fn()} />);
  expect(queryByText("Kurtarma kodu")).toBeNull();
  expect(mockGet).not.toHaveBeenCalled();
});

it("KRİTİK GY-B1: kod gösterilir, Yazdır kod + talimatla çağrılır, PDF / USB kaydı hedefle gider", async () => {
  mockGet.mockResolvedValue({ kod: KOD, usbSuruculeri: ["E:\\"] });
  mockPost.mockResolvedValueOnce({ yol: "C:\\Users\\x\\PEMF Vet\\Raporlar\\PEMF-Kurtarma-Kodu.pdf" });
  const kapat = jest.fn();
  const e = render(<RecoveryCodeModal kip="goster" onKapat={kapat} onDogrulandi={jest.fn()} />);
  await waitFor(() => expect(e.getByText(KOD)).toBeTruthy());
  expect(mockGet).toHaveBeenCalledWith("/system/recovery-code", null, { silent: true });
  // BG53: hayvan sahibi "parola yöneticisi"nin ne olduğunu bilmez — günlük söz.
  expect(e.getByText(/isterseniz şifrelerinizi sakladığınız yere de yazın/)).toBeTruthy();
  expect(e.queryByText(/parola yönetici/)).toBeNull();
  fireEvent.press(e.getByLabelText("Yazdır"));
  expect(kurtarmaKodunuYazdir).toHaveBeenCalledWith(KOD, "Kurtarma kodu", expect.stringContaining("şifrelerinizi sakladığınız yere"));
  later();
  await act(async () => { fireEvent.press(e.getByLabelText("PDF olarak kaydet")); });
  expect(mockPost).toHaveBeenCalledWith("/system/recovery-code/kaydet", { hedef: "raporlar" }, null, expect.objectContaining({ silent: true }));
  expect(e.getByText(/Kaydedildi: .*PEMF-Kurtarma-Kodu\.pdf/)).toBeTruthy();
  mockPost.mockImplementationOnce(async (_y: string, _b: unknown, f: unknown, o: Hata) => { o.onHttpError?.(400, "USB bellek bulunamadı"); return f; });
  await act(async () => { fireEvent.press(e.getByLabelText("USB belleğe kaydet (E:\\)")); });
  expect(mockPost).toHaveBeenLastCalledWith("/system/recovery-code/kaydet", { hedef: "E:\\" }, null, expect.anything());
  expect(e.getByText("USB bellek bulunamadı")).toBeTruthy();
  mockPost.mockResolvedValueOnce(null); // gerekçesiz düşüş
  later();
  await act(async () => { fireEvent.press(e.getByLabelText("PDF olarak kaydet")); });
  expect(e.getByText("Kaydedilemedi — yeniden deneyin.")).toBeTruthy();
  await act(async () => { fireEvent.press(e.getByLabelText("Kapat")); });
  expect(kapat).toHaveBeenCalled();
  expect(e.queryByText(KOD)).toBeNull();
});

it("GY-B1: USB yoksa ne yapılacağını söyler; kod alınamazsa (uzak ekran) kodu göstermez, eylem söyler", async () => {
  mockGet.mockResolvedValueOnce({ kod: KOD });
  const e = render(<RecoveryCodeModal kip="goster" onKapat={jest.fn()} onDogrulandi={jest.fn()} />);
  await waitFor(() => expect(e.getByText(/belleği takın ve bu pencereyi yeniden açın/)).toBeTruthy());
  mockGet.mockResolvedValueOnce(null); // 403 (LAN / telefon)
  const u = render(<RecoveryCodeModal kip="goster" onKapat={jest.fn()} onDogrulandi={jest.fn()} />);
  await waitFor(() => expect(u.getByText(/cihazın kendi ekranında açın/)).toBeTruthy());
  expect(u.queryByLabelText("Yazdır")).toBeNull();
});

it("KRİTİK GY-B2: sorulan grup — kısa giriş kapalı, doğru → onDogrulandi, yanlış → gerekçe + YENİ soru", async () => {
  mockGet.mockResolvedValueOnce({ grup: 2 }).mockResolvedValueOnce({ grup: 5 });
  const dogrulandi = jest.fn();
  const e = render(<RecoveryCodeModal kip="dogrula" onKapat={jest.fn()} onDogrulandi={dogrulandi} />);
  await waitFor(() => expect(e.getByText(/kodun 2\. grubunu/)).toBeTruthy());
  expect(mockGet).toHaveBeenCalledWith("/system/recovery-challenge", null, { silent: true });
  fireEvent.changeText(e.getByLabelText(/kodun 2\. grubunu/), "FGH");
  expect(e.getByLabelText("Doğrula").props.accessibilityState?.disabled ?? e.getByLabelText("Doğrula").props.disabled).toBe(true);
  mockPost.mockResolvedValueOnce(null); // yanlış, gerekçesiz → katalog metni
  fireEvent.changeText(e.getByLabelText(/kodun 2\. grubunu/), "ZZZZZ");
  later();
  await act(async () => { fireEvent.press(e.getByLabelText("Doğrula")); });
  await waitFor(() => expect(e.getByText(/kodun 5\. grubunu/)).toBeTruthy());
  expect(e.getByText("Kod eşleşmedi — kaydettiğiniz kodu kontrol edin.")).toBeTruthy();
  expect(dogrulandi).not.toHaveBeenCalled();
  mockPost.mockResolvedValueOnce({ status: "success" });
  fireEvent.changeText(e.getByLabelText(/kodun 5\. grubunu/), "uvwxy");
  later();
  await act(async () => { fireEvent.press(e.getByLabelText("Doğrula")); });
  expect(mockPost).toHaveBeenLastCalledWith("/system/recovery-ack", { grup: 5, deger: "uvwxy" }, null, expect.anything());
  expect(dogrulandi).toHaveBeenCalledTimes(1);
});

it("GY-B2: soru alınamazsa eylem söyler, giriş alanı çizilmez", async () => {
  mockGet.mockResolvedValueOnce(null);
  const e = render(<RecoveryCodeModal kip="dogrula" onKapat={jest.fn()} onDogrulandi={jest.fn()} />);
  await waitFor(() => expect(e.getByText(/pencereyi kapatıp yeniden açın/)).toBeTruthy());
  expect(e.queryByLabelText("Doğrula")).toBeNull();
});

it("KRİTİK (tasarım s. 74): kodun gösterildiği pencerede asıl düğme «Kaydettim»; basınca doğrulama istenir, pencere kapanmaz", async () => {
  mockGet.mockResolvedValue({ kod: KOD });
  const [kapat, kaydettim] = [jest.fn(), jest.fn()];
  const e = render(<RecoveryCodeModal kip="goster" onKapat={kapat} onKaydettim={kaydettim} onDogrulandi={jest.fn()} />);
  await act(async () => {});
  fireEvent.press(e.getByText("Kaydettim"));
  expect([kaydettim.mock.calls.length, kapat.mock.calls.length]).toEqual([1, 0]);
  e.rerender(<RecoveryCodeModal kip="dogrula" onKapat={kapat} onKaydettim={kaydettim} onDogrulandi={jest.fn()} />);
  await act(async () => {});
  expect([e.queryByText(KOD), e.queryByText("Kaydettim")]).toEqual([null, null]); // kod bellekten silinir
});
