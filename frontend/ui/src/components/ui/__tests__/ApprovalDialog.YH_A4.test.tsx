// Author: mertaygn, cglrgrkn
/**
 * YH-A4 (Tezgâh-2 listesi 4) — web'de onay / uyarı pencereleri UYGULAMANIN İÇİNDE açılır.
 * ==========================================================================
 * ÖLÇÜLEN KUSUR (tezgâh 13 Kasım 2026): masaüstü uygulama penceresinde Sürüş Kipi ve ACİL DURDUR mandalı "Sıfırla" onayı tarayıcının
 * YERLİ penceresiyle açılıyordu — başlık "127.0.0.1:8000 şunu diyor:", uygulamanın dili / görünümü yok. `platformConfirm` /
 * `platformAlert` web'de `window.confirm` / `window.alert` çağırıyordu.
 * Kilitlenen: sağlayıcı takılıyken web'de yerli pencere AÇILMAZ; başlık / gövde / düğme etiketi uygulama içi pencerede; Onay → true,
 * İptal / Esc → false; sorular SIRAYLA; uyarı tek düğme ("Kapat"). KARŞIT: sağlayıcısız ağaçta eski yerli pencere (sessiz "evet" YOK);
 * sağlayıcı sökülünce bekleyen soru false. Telefon (native) `Alert.alert` yolu DEĞİŞMEDİ (KP3-service-paths "native onay").
 * ⚠️ MUTASYON: apiClient'ta köprü çağrısı silinirse / pencere onay-vazgeç değerlerini karıştırırsa KIRMIZI.
 */
import { Modal, Platform } from "react-native";
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import i18n from "i18next";
import { platformAlert, platformConfirm } from "@/services/apiClient";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { setOnayIsleyici } from "@/services/okBridge";

const asilOS = Platform.OS;
let yerliOnay: jest.Mock;
let yerliUyari: jest.Mock;
/** Az önce açılan soru ve yerine geçen pencere ilk 400 ms basış almaz (H4T4, 2.4.5): süre dolar. */
const settle = () => { const now = Date.now() + 400; jest.spyOn(Date, "now").mockImplementation(() => now); };

beforeEach(() => {
  (Platform as { OS: string }).OS = "web";
  yerliOnay = jest.fn(() => true);
  yerliUyari = jest.fn();
  (window as unknown as { confirm: unknown }).confirm = yerliOnay;
  (window as unknown as { alert: unknown }).alert = yerliUyari;
});
afterEach(() => {
  jest.restoreAllMocks();
  (Platform as { OS: string }).OS = asilOS;
  setOnayIsleyici(null);
});

const agac = () => render(<ApprovalDialogProvider><></></ApprovalDialogProvider>);

it("KRİTİK: web'de platformConfirm YERLİ pencere açmaz; uygulama içi pencere başlık / gövde / etiket gösterir, Onay → true", async () => {
  agac();
  let sonuc: Promise<boolean>;
  await act(async () => {
    sonuc = platformConfirm("Tek yönlü sürüş", "Bobinler tek yönlü sürülecek.", "Tek yönlü yap");
  });
  expect(yerliOnay).not.toHaveBeenCalled();
  expect(screen.getByTestId("onay-penceresi-baslik").props.children).toBe("Tek yönlü sürüş");
  expect(screen.getByTestId("onay-penceresi-govde").props.children).toBe("Bobinler tek yönlü sürülecek.");
  expect(screen.getByText("Tek yönlü yap")).toBeTruthy();
  expect(screen.getByText(i18n.t("ortak.iptal"))).toBeTruthy();
  settle();
  await act(async () => fireEvent.press(screen.getByTestId("onay-penceresi-onay")));
  await expect(sonuc!).resolves.toBe(true);
  expect(screen.queryByTestId("onay-penceresi")).toBeNull();
});

it("KRİTİK: İptal → false; Esc / geri (onRequestClose) → false — vazgeçmek hiçbir zaman 'evet' sayılmaz", async () => {
  agac();
  let a: Promise<boolean>;
  await act(async () => {
    a = platformConfirm("Sıfırla", "Mandal sıfırlansın mı?");
  });
  expect(screen.getByText(i18n.t("ortak.onayla"))).toBeTruthy(); // etiket verilmezse varsayılan "Onayla"
  settle();
  await act(async () => fireEvent.press(screen.getByTestId("onay-penceresi-vazgec")));
  await expect(a!).resolves.toBe(false);
  let b: Promise<boolean>;
  await act(async () => {
    b = platformConfirm("Sil", "Kayıt silinsin mi?", "Sil");
  });
  settle();
  await act(async () => screen.UNSAFE_getByType(Modal).props.onRequestClose());
  await expect(b!).resolves.toBe(false);
  expect(yerliOnay).not.toHaveBeenCalled();
});

it("iki soru SIRAYLA gösterilir — ikinci, birincinin yanıtını ezmez", async () => {
  agac();
  let a: Promise<boolean>;
  let b: Promise<boolean>;
  await act(async () => {
    a = platformConfirm("Birinci", "1");
    b = platformConfirm("İkinci", "2");
  });
  expect(screen.getByTestId("onay-penceresi-baslik").props.children).toBe("Birinci");
  settle();
  await act(async () => fireEvent.press(screen.getByTestId("onay-penceresi-vazgec")));
  await expect(a!).resolves.toBe(false);
  expect(screen.getByTestId("onay-penceresi-baslik").props.children).toBe("İkinci");
  settle();
  await act(async () => fireEvent.press(screen.getByTestId("onay-penceresi-onay")));
  await expect(b!).resolves.toBe(true);
});

it("web'de platformAlert uygulama içi TEK düğmeli pencere ('Kapat'); yerli uyarı yok", async () => {
  agac();
  await act(async () => platformAlert("Durdurulamadı", "Kartı denetleyin."));
  expect(yerliUyari).not.toHaveBeenCalled();
  expect(screen.getByTestId("onay-penceresi-baslik").props.children).toBe("Durdurulamadı");
  expect(screen.queryByTestId("onay-penceresi-vazgec")).toBeNull();
  expect(screen.getByText(i18n.t("ortak.kapat"))).toBeTruthy();
  await act(async () => fireEvent.press(screen.getByTestId("onay-penceresi-onay")));
  expect(screen.queryByTestId("onay-penceresi")).toBeNull();
});

it("KRİTİK (YH-B1 kapı bulgusu): KISA EKRANDA gövde KAYDIRILIR, eylem satırı (Vazgeç / Onay) kaydırma alanının DIŞINDA sabit", async () => {
  // test_modal_scrollable_gate sözleşmesi: yatay telefonda / uzun metinde düğmeye ulaşılabilmeli (ScrollableModalCard).
  agac();
  await act(async () => {
    void platformConfirm("Uzun onay", "Bobin bilgisi satırı.\n".repeat(120), "Evet");
  });
  const kaydirma = screen.queryByTestId("onay-penceresi-kart-govde");
  expect(kaydirma).not.toBeNull(); // gövde kaydırma alanında (ScrollableModalCard gövdesi = ScrollView)
  expect(within(kaydirma!).queryByTestId("onay-penceresi-govde")).not.toBeNull();
  expect(within(kaydirma!).queryByTestId("onay-penceresi-onay")).toBeNull(); // eylem satırı kaydırma alanının DIŞINDA
  expect(within(kaydirma!).queryByTestId("onay-penceresi-vazgec")).toBeNull();
  expect(within(kaydirma!).queryByTestId("onay-penceresi-baslik")).toBeNull(); // başlık da sabit
  expect(screen.getByTestId("onay-penceresi-onay")).toBeTruthy();
});

it("KARŞIT: sağlayıcı YOKKEN eski yerli pencereye düşer (sessiz 'evet' YOK) — yerli yanıt aynen döner", async () => {
  yerliOnay.mockReturnValueOnce(false);
  await expect(platformConfirm("Sil", "Emin misiniz?")).resolves.toBe(false);
  expect(yerliOnay).toHaveBeenCalledWith("Sil\n\nEmin misiniz?");
  platformAlert("Başlık", "Gövde");
  expect(yerliUyari).toHaveBeenCalledWith("Başlık\nGövde");
});

it("sağlayıcı SÖKÜLÜNCE bekleyen soru false ile çözülür (askıda söz kalmaz) ve köprü boşalır", async () => {
  const r = agac();
  let a: Promise<boolean>;
  await act(async () => {
    a = platformConfirm("Sil", "Emin misiniz?");
  });
  r.unmount();
  await expect(a!).resolves.toBe(false);
  await expect(platformConfirm("Yeniden", "?")).resolves.toBe(true); // köprü boş → yerli pencere (sahte: true)
  expect(yerliOnay).toHaveBeenCalledTimes(1);
});

// Kök düzen testi → ApprovalDialog.YH_A4.rootLayout.test.tsx (YH-B1: dış kayıtta önbelleğe alınan güvenli alan modülü yalıtılmış taklidi gölgeler).

it("UX-112: onaydaki İptal ≥ 44 px dokunma hedefi — GENİŞLİK de (telefonda ~45 px'lik dar İptal ölçüldü)", async () => {
  const { StyleSheet } = jest.requireActual("react-native");
  agac();
  let a: Promise<boolean>;
  await act(async () => {
    a = platformConfirm("Kilidi aç", "Bobinler başlatılmaz.");
  });
  const { touch } = jest.requireActual("@/theme/tokens");
  const stil = StyleSheet.flatten(screen.getByTestId("onay-penceresi-vazgec").props.style);
  // `touch.min` = max(44, rs(44)) her ölçekte ≥ 44; `touch.sm` (40) küçük telefonda 44'ün altına iner → taban touch.min'e göre
  expect(stil.minWidth ?? 0).toBeGreaterThanOrEqual(Math.max(44, touch.min));
  expect(stil.minHeight ?? 0).toBeGreaterThanOrEqual(Math.max(44, touch.min));
  settle();
  await act(async () => fireEvent.press(screen.getByTestId("onay-penceresi-vazgec")));
  await expect(a!).resolves.toBe(false);
});
