// Author: mertaygn, cglrgrkn
/**
 * UX-020 (LİSTE-243-TAMAM, E:G5b-5 — BİLEŞEN; PemfApp'e bağlanması A:G8.1) — ilk girişte "Adınız · Kliniğinizin adı" tek ekranda, atlanabilir.
 * Kurallar: veteriner (ad + klinik) / araştırma (ad + kurum) eksikse sorulur; Ev Sahibi'ne HİÇ; "Şimdi değil" kalıcı (bir daha sorulmaz);
 * kayıt yalnız ilgili alanları yazar (öteki profil alanları silinmez); ad boşsa sunucuya gidilmez; hata kullanıcıya söylenir, kart kapanmaz.
 */
const mockGuncelle = jest.fn();
jest.mock("@/services/supabaseAuth", () => ({ updateProfile: (...a: unknown[]) => mockGuncelle(...a) }));

import React from "react";
import i18n from "i18next";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, render } from "@testing-library/react-native";
import {
  AD_KLINIK_ATLANDI_ANAHTARI, IlkGirisAdKlinik, adKlinikAtlandiMi, adKlinikSorulsunMu, adiBol,
} from "@/components/domain/IlkGirisAdKlinik";

const t = (k: string) => i18n.t(k as never) as unknown as string;
beforeEach(async () => {
  mockGuncelle.mockReset();
  mockGuncelle.mockResolvedValue({ ok: true });
  await AsyncStorage.clear();
});

describe("adKlinikSorulsunMu — kime, ne zaman", () => {
  it("KRİTİK: veteriner — ad YA DA klinik eksikse sorulur; ikisi de varsa sorulmaz; 'Şimdi değil' denmişse sorulmaz", () => {
    expect(adKlinikSorulsunMu({}, "veterinarian", false)).toBe(true);
    expect(adKlinikSorulsunMu(null, "veterinarian", false)).toBe(true);
    expect(adKlinikSorulsunMu({ first_name: "Ada" }, "veterinarian", false)).toBe(true);
    expect(adKlinikSorulsunMu({ clinic_name: "Pati" }, "veterinarian", false)).toBe(true);
    expect(adKlinikSorulsunMu({ first_name: "Ada", last_name: "Demir", clinic_name: "Pati" }, "veterinarian", false)).toBe(false);
    expect(adKlinikSorulsunMu({ full_name: "Ada Demir", clinic_name: "  " }, "veterinarian", false)).toBe(true);
    expect(adKlinikSorulsunMu({}, "veterinarian", true)).toBe(false);
  });
  it("araştırmada klinik değil KURUM aranır; Ev Sahibi'ne ve profilsize HİÇ sorulmaz", () => {
    expect(adKlinikSorulsunMu({ full_name: "Ada", clinic_name: "Pati" }, "researcher", false)).toBe(true);
    expect(adKlinikSorulsunMu({ full_name: "Ada", institution: "İKÇÜ" }, "researcher", false)).toBe(false);
    expect(adKlinikSorulsunMu({}, "pet_owner", false)).toBe(false);
    expect(adKlinikSorulsunMu({}, null, false)).toBe(false);
  });
});

describe("adKlinikAtlandiMi / adiBol", () => {
  it("işaret '1' ise atlandı; yoksa ya da okunamazsa atlanmadı (en kötü bir kez daha sorar)", async () => {
    expect(await adKlinikAtlandiMi()).toBe(false);
    await AsyncStorage.setItem(AD_KLINIK_ATLANDI_ANAHTARI, "1");
    expect(await adKlinikAtlandiMi()).toBe(true);
    // AsyncStorage jest'te zaten sahte (jest.fn) — spyOn + mockRestore uygulamasını silerdi; yalnız TEK çağrı reddedilir.
    (AsyncStorage.getItem as jest.Mock).mockRejectedValueOnce(new Error("depo yok"));
    expect(await adKlinikAtlandiMi()).toBe(false);
  });
  it("ad soyad bölünmesi: son sözcük soyad; tek sözcük yalnız ad; fazla boşluk atılır", () => {
    expect(adiBol("  Ada  Nur   Demir ")).toEqual({ first_name: "Ada Nur", last_name: "Demir" });
    expect(adiBol("Ada")).toEqual({ first_name: "Ada", last_name: "" });
    expect(adiBol("   ")).toEqual({ first_name: "", last_name: "" });
  });
});

describe("IlkGirisAdKlinik — kart", () => {
  it("KRİTİK: veteriner — ad + klinik yazılır, YALNIZ bu alanlar kaydedilir, kart kapanır", async () => {
    const bitti = jest.fn();
    const u = render(<IlkGirisAdKlinik kip="veterinarian" profil={{}} onBitti={bitti} />);
    expect(u.queryByText(t("ayarlar.ilkGiris.baslik"))).toBeTruthy();
    fireEvent.changeText(u.getByLabelText(t("ayarlar.ilkGiris.adEtiketi")), "Ada  Nur Demir");
    fireEvent.changeText(u.getByLabelText(t("ayarlar.ilkGiris.klinikEtiketi")), " Pati Klinik ");
    await act(async () => { fireEvent.press(u.getByTestId("ilk-giris-kaydet")); });
    expect(mockGuncelle).toHaveBeenCalledWith({ first_name: "Ada Nur", last_name: "Demir", full_name: "Ada Nur Demir", clinic_name: "Pati Klinik" });
    expect(bitti).toHaveBeenCalledTimes(1);
  });

  it("KRİTİK: ad BOŞKEN sunucuya gidilmez, neden söylenir, kart açık kalır", async () => {
    const bitti = jest.fn();
    const u = render(<IlkGirisAdKlinik kip="veterinarian" onBitti={bitti} />);
    await act(async () => { fireEvent.press(u.getByTestId("ilk-giris-kaydet")); });
    expect(mockGuncelle).not.toHaveBeenCalled();
    expect(u.queryByTestId("ilk-giris-hata")?.props.children).toBe(t("ayarlar.ilkGiris.adBos"));
    expect(bitti).not.toHaveBeenCalled();
  });

  it("kayıt başarısızsa sunucunun (eşlenmiş) iletisi ya da genel 'güncellenemedi' söylenir; kart KAPANMAZ", async () => {
    const bitti = jest.fn();
    mockGuncelle.mockResolvedValueOnce({ ok: false, error: "Sunucuya ulaşılamadı." }).mockResolvedValueOnce({ ok: false });
    const u = render(<IlkGirisAdKlinik kip="veterinarian" profil={{ full_name: "Ada Demir" }} onBitti={bitti} />);
    await act(async () => { fireEvent.press(u.getByTestId("ilk-giris-kaydet")); });
    expect(u.queryByTestId("ilk-giris-hata")?.props.children).toBe("Sunucuya ulaşılamadı.");
    await act(async () => { fireEvent.press(u.getByTestId("ilk-giris-kaydet")); });
    expect(u.queryByTestId("ilk-giris-hata")?.props.children).toBe(t("ayarlar.hesap.guncellenemedi"));
    expect(bitti).not.toHaveBeenCalled();
  });

  it("araştırma: kurum alanı + institution yazılır; mevcut değerler kutularda; klavyede 'Bitti' kaydeder; boş kurum yazılmaz", async () => {
    const bitti = jest.fn();
    const u = render(<IlkGirisAdKlinik kip="researcher" profil={{ first_name: "Ada", last_name: "Demir", institution: "İKÇÜ" }} onBitti={bitti} />);
    expect(u.queryByText(t("ayarlar.ilkGiris.baslikArastirma"))).toBeTruthy();
    const kurum = u.getByLabelText(t("ayarlar.ilkGiris.kurumEtiketi"));
    expect(kurum.props.value).toBe("İKÇÜ");
    expect(u.getByLabelText(t("ayarlar.ilkGiris.adEtiketi")).props.value).toBe("Ada Demir");
    await act(async () => { fireEvent(kurum, "submitEditing"); });
    expect(mockGuncelle).toHaveBeenLastCalledWith({ first_name: "Ada", last_name: "Demir", full_name: "Ada Demir", institution: "İKÇÜ" });
    fireEvent.changeText(kurum, "  ");
    await act(async () => { fireEvent.press(u.getByTestId("ilk-giris-kaydet")); });
    expect(mockGuncelle).toHaveBeenLastCalledWith({ first_name: "Ada", last_name: "Demir", full_name: "Ada Demir" });
  });

  it("KRİTİK: 'Şimdi değil' kalıcı işareti yazar ve kartı kapatır (sunucuya gidilmez); işaret yazılamasa da kapanır", async () => {
    const bitti = jest.fn();
    const u = render(<IlkGirisAdKlinik kip="veterinarian" onBitti={bitti} />);
    await act(async () => { fireEvent.press(u.getByTestId("ilk-giris-atla")); });
    expect(await AsyncStorage.getItem(AD_KLINIK_ATLANDI_ANAHTARI)).toBe("1");
    expect(bitti).toHaveBeenCalledTimes(1);
    expect(mockGuncelle).not.toHaveBeenCalled();
    (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error("dolu"));
    await act(async () => { fireEvent.press(u.getByTestId("ilk-giris-atla")); });
    expect(bitti).toHaveBeenCalledTimes(2);
  });

  it("kaydederken düğmeler kilitli ve 'Kaydediliyor…' der", async () => {
    let coz: (v: unknown) => void = () => {};
    mockGuncelle.mockReturnValueOnce(new Promise((r) => (coz = r)));
    const u = render(<IlkGirisAdKlinik kip="veterinarian" profil={{ full_name: "Ada" }} onBitti={jest.fn()} />);
    await act(async () => { fireEvent.press(u.getByTestId("ilk-giris-kaydet")); });
    expect(u.queryByText(t("ayarlar.kaydediliyor"))).toBeTruthy();
    expect(u.getByTestId("ilk-giris-atla").props.accessibilityState?.disabled ?? u.getByTestId("ilk-giris-atla").props.disabled).toBeTruthy();
    await act(async () => { coz({ ok: true }); });
  });
});
