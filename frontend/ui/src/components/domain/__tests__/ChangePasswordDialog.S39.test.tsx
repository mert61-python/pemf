/**
 * 2.4.5 #39 · Şifre değiştirme penceresi: eksik kutu nedenini altında yazar, istek bir kez gider, sunucunun yanıtı doğru yere düşer,
 * öteki cihazların oturumuna ne olacağı değiştirmeden önce okunur. Sahte: yalnız `changePassword` ve bildirim.
 */
const mockChange = jest.fn();
jest.mock("@/services/accountSecurity", () => ({ changePassword: (...a: unknown[]) => mockChange(...a) }));
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/components/ui/ModalEmergencyStop", () => ({ ModalEmergencyStop: () => null }));
jest.mock("@/components/ui/ModalToast", () => ({ ModalToast: () => null }));

import { Modal } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import i18n from "i18next";
import "@/i18n";
import { ChangePasswordDialog } from "@/components/domain/ChangePasswordDialog";
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { TAP_GUARD_MS } from "@/hooks/useTapGuard";
import { acikFormVarMi } from "@/tutorial/openForm";

const t = (k: string) => i18n.t(k as never) as unknown as string;
// Her test kendi geri çağrısını alır: başarılı değişiklik pencereyi 0,5 sn sonra kapatır, bir önceki testin zamanlayıcısı buna düşmesin.
let onClose = jest.fn();
const open = () => render(<ChangePasswordDialog email="a@b.co" onClose={onClose} />);
const type = (name: "current" | "next" | "repeat", v: string) => fireEvent.changeText(screen.getByTestId(`sifre-${name}`), v);
const fill = (current = "Eski1234", next = "Yeni1234", repeat = next) => { type("current", current); type("next", next); type("repeat", repeat); };
const press = (id: string) => fireEvent.press(screen.getByTestId(id));
const submit = () => act(async () => { press("sifre-kaydet"); });
/** Android geri tuşu / Esc. */
const backKey = () => act(async () => screen.UNSAFE_getByType(Modal).props.onRequestClose());

beforeEach(() => {
  jest.clearAllMocks();
  onClose = jest.fn();
  mockChange.mockResolvedValue({ ok: true });
});

it("şifre gizlidir, düğmeyle üç kutu birden görünür; ötekilerin oturumu baştan yazar", async () => {
  await open();
  expect(screen.getByText(t("hesap.sifre.digerCihazlar"))).toBeTruthy();
  const hidden = () => ["current", "next", "repeat"].map((n) => screen.getByTestId(`sifre-${n}`).props.secureTextEntry);
  expect(hidden()).toEqual([true, true, true]);
  await fireEvent.press(screen.getByText(t("hesap.sifre.goster")));
  expect(hidden()).toEqual([false, false, false]);
  await fireEvent.press(screen.getByText(t("hesap.sifre.gizle")));
  expect(hidden()).toEqual([true, true, true]);
});

it("KRİTİK (göz R1-20): üç kutu dolana dek düğme kapalı, dolunca açık", async () => {
  await open();
  const off = () => screen.getByTestId("sifre-kaydet").props.accessibilityState.disabled;
  const seen = [off()];
  for (const [name, v] of [["current", "Eski1234"], ["next", "Yeni1234"], ["repeat", "Yeni1234"]] as const) { await type(name, v); seen.push(off()); }
  expect(seen).toEqual([true, true, true, false]);
});

it("KRİTİK (göz R2-28): yeni şifre eskisinin aynısıysa bu yazarken söylenir; değişince uyarı gider", async () => {
  await open();
  await type("next", "Eski1234");
  expect(screen.queryByText(t("hesap.sifre.hata.ayniSifre"))).toBeNull();
  await type("current", "Eski1234");
  expect(screen.getByText(t("hesap.sifre.hata.ayniSifre"))).toBeTruthy();
  await type("repeat", "Eski1234");
  expect(screen.getByTestId("sifre-kaydet").props.accessibilityState.disabled).toBe(true); // PC 18: uyarı dururken düğme açık değil
  await type("next", "Eski12345");
  expect(screen.queryByText(t("hesap.sifre.hata.ayniSifre"))).toBeNull();
});

it("KRİTİK: eskisiyle aynı şifre klavyenin 'Git' tuşuyla da gönderilemez (tuş pasif düğmeyi atlar)", async () => {
  await open();
  await fill("Eski1234", "Eski1234");
  await act(async () => { screen.getByTestId("sifre-repeat").props.onSubmitEditing(); });
  expect(mockChange).not.toHaveBeenCalled();
  expect(screen.getByText(t("hesap.sifre.hata.ayniSifre"))).toBeTruthy();
});

it("klavyenin 'Git' tuşuyla boş gönderilirse her kutunun altında ne yazılacağı söylenir, istek gitmez; yazınca hatalar silinir", async () => {
  await open();
  const go = () => act(async () => { screen.getByTestId("sifre-repeat").props.onSubmitEditing(); });
  await go();
  for (const k of ["hesap.sifre.hata.mevcutYaz", "giris.hata.sifreKurallari", "giris.hata.sifreTekrarYaz"]) expect(screen.getByText(t(k))).toBeTruthy();
  expect(mockChange).not.toHaveBeenCalled();
  await type("current", "x");
  expect(screen.queryByText(t("hesap.sifre.hata.mevcutYaz"))).toBeNull();
});

it.each([
  ["kurala uymayan yeni şifre", ["Eski1234", "kisa", "kisa"], "giris.hata.sifreKurallari"],
  ["tekrar farklı", ["Eski1234", "Yeni1234", "Yeni12345"], "giris.hata.sifrelerEslesmiyor"],
] as const)("%s: istek gitmez, nedeni yazar", async (_ad, [a, b, c], key) => {
  await open();
  await act(async () => { fill(a, b, c); });
  await submit();
  expect(screen.getByText(t(key))).toBeTruthy();
  expect(mockChange).not.toHaveBeenCalled();
});

it("#Z1: mevcut şifre yazıldığı gibi gider; boşlukla başlayan / biten yeni şifre sessizce kesilmez, nedeni yazar", async () => {
  await open();
  for (const next of [" Yeni1234", "Yeni1234 "]) {
    await act(async () => { fill(" Eski1234 ", next, next); });
    laterPress();
    await submit();
    expect(screen.getByText(t("giris.hata.sifreBosluk"))).toBeTruthy();
    expect(screen.getByTestId("sifre-next").props.value).toBe(next);
  }
  expect(mockChange).not.toHaveBeenCalled();
  await act(async () => { fill(" Eski1234 ", "Yeni1234", "Yeni1234"); });
  laterPress();
  await submit();
  expect(mockChange).toHaveBeenCalledWith("a@b.co", " Eski1234 ", "Yeni1234");
});

it("değişti: bildirim çıkar; pencere çift basışın ikincisi altına düşmesin diye 0,5 sn sonra kapanır", async () => {
  jest.useFakeTimers();
  try {
    await open();
    await act(async () => { fill(); });
    await submit();
    expect(mockToast).toHaveBeenCalledWith(t("hesap.sifre.degisti"), "success");
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => { jest.advanceTimersByTime(TAP_GUARD_MS); });
    expect(onClose).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});

it("istek sürerken: klavyenin 'Git' tuşu ikinci istek göndermez, pencere kapanmaz", async () => {
  let finish!: (r: unknown) => void;
  mockChange.mockReturnValue(new Promise((r) => { finish = r; }));
  await open();
  await act(async () => { fill(); });
  const submitEditing = screen.getByTestId("sifre-repeat").props.onSubmitEditing;
  await act(async () => { submitEditing(); });
  await act(async () => { submitEditing(); });
  expect(mockChange).toHaveBeenCalledTimes(1);
  await press("sifre-vazgec");
  await backKey();
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => { finish({ ok: false }); });
  await press("sifre-vazgec");
  expect(onClose).toHaveBeenCalledTimes(1);
  await backKey();
  expect(onClose).toHaveBeenCalledTimes(2);
});

it("mevcut şifre yanlış: hata o kutunun altında, yazılanlar durur, yeniden denenir", async () => {
  mockChange.mockResolvedValueOnce({ ok: false, field: "current", error: "MEVCUT-HATALI" });
  await open();
  await act(async () => { fill(); });
  await submit();
  await waitFor(() => expect(screen.getByText("MEVCUT-HATALI")).toBeTruthy());
  expect(screen.queryByTestId("sifre-hata")).toBeNull();
  expect(screen.getByTestId("sifre-next").props.value).toBe("Yeni1234");
  laterPress(); // yeniden deneme bilinçli ikinci basıştır
  await submit();
  expect(mockChange).toHaveBeenCalledTimes(2);
});

it("internet yok: nedeni düğmenin üstünde yazar, pencere açık kalır", async () => {
  mockChange.mockResolvedValueOnce({ ok: false, error: t("giris.hata.sunucuyaUlasilamadi") });
  await open();
  await act(async () => { fill(); });
  await submit();
  await waitFor(() => expect(screen.getByTestId("sifre-hata")).toBeTruthy());
  expect(screen.getByText(t("giris.hata.sunucuyaUlasilamadi"))).toBeTruthy();
  expect(onClose).not.toHaveBeenCalled();
});

it("klavyede 'İleri' sıradaki kutuya geçer; açık form tanıtımla sorulmadan silinmez", async () => {
  await open();
  expect(acikFormVarMi()).toBe(true);
  await act(async () => {
    screen.getByTestId("sifre-current").props.onSubmitEditing();
    screen.getByTestId("sifre-next").props.onSubmitEditing();
  });
  expect(mockChange).not.toHaveBeenCalled();
});
