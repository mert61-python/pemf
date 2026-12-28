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
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { TextInput } from "react-native";
import {
  AD_KLINIK_ATLANDI_ANAHTARI, IlkGirisAdKlinik, adKlinikAtlandiMi, adKlinikSorulsunMu, adiBol,
} from "@/components/domain/IlkGirisAdKlinik";

/** Aynı düğmeye 0,4 sn içinde ikinci basış çift dokunuş sayılır; adımlar arasında o süre geçer. */
let shift = 0;
const realNow = Date.now.bind(Date);
const later = () => { shift += 500; };
/** Kart tek satır açılır; form «Yaz» ile gelir (tasarım s. 79). */
function openForm(kart: React.ReactElement) {
  const u = render(kart);
  fireEvent.press(u.getByTestId("ilk-giris-ac"));
  return u;
}
const t = (k: string) => i18n.t(k as never) as unknown as string;
beforeEach(async () => {
  jest.spyOn(Date, "now").mockImplementation(() => realNow() + shift);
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
    const u = openForm(<IlkGirisAdKlinik kip="veterinarian" profil={{}} onBitti={bitti} />);
    expect(u.queryByText(t("ayarlar.ilkGiris.baslik"))).toBeTruthy();
    fireEvent.changeText(u.getByLabelText(t("ayarlar.ilkGiris.adEtiketi")), "Ada  Nur Demir");
    fireEvent.changeText(u.getByLabelText(t("ayarlar.ilkGiris.klinikEtiketi")), " Pati Klinik ");
    later();
    await act(async () => { fireEvent.press(u.getByTestId("ilk-giris-kaydet")); });
    expect(mockGuncelle).toHaveBeenCalledWith({ first_name: "Ada Nur", last_name: "Demir", full_name: "Ada Nur Demir", clinic_name: "Pati Klinik" });
    expect(bitti).toHaveBeenCalledTimes(1);
  });

  it("KRİTİK: ad BOŞKEN sunucuya gidilmez, neden söylenir, kart açık kalır", async () => {
    const bitti = jest.fn();
    const u = openForm(<IlkGirisAdKlinik kip="veterinarian" onBitti={bitti} />);
    later();
    await act(async () => { fireEvent.press(u.getByTestId("ilk-giris-kaydet")); });
    expect(mockGuncelle).not.toHaveBeenCalled();
    expect(u.getByTestId("ilk-giris-hata")).toHaveTextContent(t("ayarlar.ilkGiris.adBos"));
    expect(bitti).not.toHaveBeenCalled();
  });

  it("KRİTİK (BG74): 'Adınızı yazın' uyarısı ad yazılınca kalkar; ad yine boşken Kaydet'e basılırsa geri gelir", async () => {
    const u = openForm(<IlkGirisAdKlinik kip="researcher" onBitti={jest.fn()} />);
    const kutu = u.getByLabelText(t("ayarlar.ilkGiris.adEtiketi"));
    const kaydet = () => { later(); return act(async () => void fireEvent.press(u.getByTestId("ilk-giris-kaydet"))); };
    await kaydet();
    expect(u.queryAllByTestId("ilk-giris-hata")).toHaveLength(1);
    fireEvent.changeText(kutu, "Ada");
    expect(u.queryAllByTestId("ilk-giris-hata")).toHaveLength(0);
    fireEvent.changeText(kutu, " ");
    await kaydet();
    expect(u.queryAllByTestId("ilk-giris-hata")).toHaveLength(1);
    expect(mockGuncelle).not.toHaveBeenCalled();
  });

  it("kayıt başarısızsa sunucunun (eşlenmiş) iletisi ya da genel 'güncellenemedi' söylenir; kart KAPANMAZ", async () => {
    const bitti = jest.fn();
    mockGuncelle.mockResolvedValueOnce({ ok: false, error: "Sunucuya ulaşılamadı." }).mockResolvedValueOnce({ ok: false });
    const u = openForm(<IlkGirisAdKlinik kip="veterinarian" profil={{ full_name: "Ada Demir" }} onBitti={bitti} />);
    fireEvent.changeText(u.getByLabelText(t("ayarlar.ilkGiris.klinikEtiketi")), "Pati"); // yazılacak alan var (INC-E-34 (3))
    later();
    await act(async () => { fireEvent.press(u.getByTestId("ilk-giris-kaydet")); });
    expect(u.getByTestId("ilk-giris-hata")).toHaveTextContent("Sunucuya ulaşılamadı.");
    later();
    await act(async () => { fireEvent.press(u.getByTestId("ilk-giris-kaydet")); });
    expect(u.getByTestId("ilk-giris-hata")).toHaveTextContent(t("ayarlar.hesap.guncellenemedi"));
    expect(bitti).not.toHaveBeenCalled();
  });

  it("araştırma: kurum alanı + institution yazılır; mevcut değerler kutularda; klavyede 'Bitti' kaydeder; boş kurum yazılmaz", async () => {
    const bitti = jest.fn();
    const u = openForm(<IlkGirisAdKlinik kip="researcher" profil={{ first_name: "Ada", last_name: "Demir", institution: "İKÇÜ" }} onBitti={bitti} />);
    expect(u.queryByText(t("ayarlar.ilkGiris.baslikArastirma"))).toBeTruthy();
    const kurum = u.getByLabelText(t("ayarlar.ilkGiris.kurumEtiketi"));
    expect(kurum.props.value).toBe("İKÇÜ");
    expect(u.getByLabelText(t("ayarlar.ilkGiris.adEtiketi")).props.value).toBe("Ada Demir");
    await act(async () => { fireEvent(kurum, "submitEditing"); });
    // INC-E-34 (3): ad ön doldurulanla aynı → ad alanları yazılmaz (ayrık ad / soyad korunur)
    expect(mockGuncelle).toHaveBeenLastCalledWith({ institution: "İKÇÜ" });
    fireEvent.changeText(u.getByLabelText(t("ayarlar.ilkGiris.adEtiketi")), "Ada Nur Demir");
    fireEvent.changeText(kurum, "  ");
    later();
    await act(async () => { fireEvent.press(u.getByTestId("ilk-giris-kaydet")); });
    expect(mockGuncelle).toHaveBeenLastCalledWith({ first_name: "Ada Nur", last_name: "Demir", full_name: "Ada Nur Demir" }); // boş kurum yazılmaz
  });

  it("KRİTİK: 'Şimdi değil' kalıcı işareti yazar ve kartı kapatır (sunucuya gidilmez); işaret yazılamasa da kapanır", async () => {
    const bitti = jest.fn();
    const u = openForm(<IlkGirisAdKlinik kip="veterinarian" onBitti={bitti} />);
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
    const u = openForm(<IlkGirisAdKlinik kip="veterinarian" profil={{ full_name: "Ada" }} onBitti={jest.fn()} />);
    fireEvent.changeText(u.getByLabelText(t("ayarlar.ilkGiris.klinikEtiketi")), "Pati");
    later();
    await act(async () => { fireEvent.press(u.getByTestId("ilk-giris-kaydet")); });
    expect(u.queryByText(t("ayarlar.kaydediliyor"))).toBeTruthy();
    expect(u.getByTestId("ilk-giris-atla").props.accessibilityState?.disabled ?? u.getByTestId("ilk-giris-atla").props.disabled).toBeTruthy();
    await act(async () => { coz({ ok: true }); });
  });
});

// INC-E-34 (3) (Y679, erken inceleme E-G5b-5-3 / G5b5-D6 · PUI-5 / BK-2 · PUI-7 a)
describe("IlkGirisAdKlinik — INC-E-34 (3)", () => {
  it("KRİTİK E-G5b-5-3: ad DEĞİŞMEDİYSE ad alanları YAZILMAZ — Ayarlar'da ayrı girilmiş birleşik soyad ('Kaya Demir') bozulmaz", async () => {
    const bitti = jest.fn();
    const u = openForm(<IlkGirisAdKlinik kip="veterinarian" profil={{ first_name: "Ayşe", last_name: "Kaya Demir", full_name: "Ayşe Kaya Demir" }} onBitti={bitti} />);
    expect(u.getByLabelText(t("ayarlar.ilkGiris.adEtiketi")).props.value).toBe("Ayşe Kaya Demir"); // ARA: ön dolu
    fireEvent.changeText(u.getByLabelText(t("ayarlar.ilkGiris.klinikEtiketi")), "Pati");
    later();
    await act(async () => { fireEvent.press(u.getByTestId("ilk-giris-kaydet")); });
    expect(mockGuncelle.mock.calls).toEqual([[{ clinic_name: "Pati" }]]);
    expect(bitti).toHaveBeenCalledTimes(1);
  });

  it("ad DEĞİŞTİYSE bölünüp yazılır (fazla boşluk değişiklik sayılmaz)", async () => {
    const u = openForm(<IlkGirisAdKlinik kip="veterinarian" profil={{ full_name: "Ada Demir" }} onBitti={jest.fn()} />);
    const ad = u.getByLabelText(t("ayarlar.ilkGiris.adEtiketi"));
    fireEvent.changeText(ad, "  Ada   Demir ");
    fireEvent.changeText(u.getByLabelText(t("ayarlar.ilkGiris.klinikEtiketi")), "Pati");
    later();
    await act(async () => { fireEvent.press(u.getByTestId("ilk-giris-kaydet")); });
    expect(mockGuncelle).toHaveBeenLastCalledWith({ clinic_name: "Pati" });
    fireEvent.changeText(ad, "Ada Nur Demir");
    later();
    await act(async () => { fireEvent.press(u.getByTestId("ilk-giris-kaydet")); });
    expect(mockGuncelle).toHaveBeenLastCalledWith({ first_name: "Ada Nur", last_name: "Demir", full_name: "Ada Nur Demir", clinic_name: "Pati" });
  });

  it("yazılacak değişiklik YOKSA (ad aynı, kurum boş) sunucuya gidilmez, kart kapanır", async () => {
    const bitti = jest.fn();
    const u = openForm(<IlkGirisAdKlinik kip="veterinarian" profil={{ full_name: "Ada Demir" }} onBitti={bitti} />);
    later();
    await act(async () => { fireEvent.press(u.getByTestId("ilk-giris-kaydet")); });
    expect(mockGuncelle).not.toHaveBeenCalled();
    expect(bitti).toHaveBeenCalledTimes(1);
  });

  it("açıklama Ayarlar'daki GERÇEK bölüm adını söyler: veteriner 'Hesap ve klinik', araştırma 'Hesap ve kurum' (TR + EN)", async () => {
    const metin = (kip: "veterinarian" | "researcher") => {
      const u = openForm(<IlkGirisAdKlinik kip={kip} onBitti={jest.fn()} />);
      const m = u.toJSON() ? JSON.stringify(u.toJSON()) : "";
      u.unmount();
      return m;
    };
    try {
      for (const dil of ["tr", "en"] as const) {
        if (dil === "en") __bayrakTestiAyarla(true);
        await i18n.changeLanguage(dil);
        expect([dil, metin("veterinarian").includes(`› ${t("ayarlar.bolum.hesapKlinik")}`)]).toEqual([dil, true]);
        expect([dil, metin("researcher").includes(`› ${t("ayarlar.bolum.hesapKurum")}`)]).toEqual([dil, true]);
      }
      expect(t("ayarlar.bolum.hesapKlinik")).toBe("Account and clinic"); // ARA: EN gerçekten açıldı
    } finally {
      __bayrakTestiAyarla(null);
      await i18n.changeLanguage("tr");
    }
  });

  it("PUI-7 a: ad kutusunda 'İleri' odağı klinik / kurum kutusuna geçirir (klavye kapanmaz)", () => {
    const u = openForm(<IlkGirisAdKlinik kip="researcher" onBitti={jest.fn()} />);
    // bileşik TextInput örnekleri (sahte `focus` ORTAK jest.fn — `mock.contexts` HANGİ kutunun odaklandığını söyler; G5H.form deseni)
    const [ad, kurum] = u.UNSAFE_getAllByType(TextInput);
    expect([ad.props.accessibilityLabel, kurum.props.accessibilityLabel]).toEqual([t("ayarlar.ilkGiris.adEtiketi"), t("ayarlar.ilkGiris.kurumEtiketi")]);
    expect(ad.props.submitBehavior).toBe("submit");
    const odak = (kurum.instance as { focus: jest.Mock }).focus;
    odak.mockClear();
    fireEvent(ad, "submitEditing");
    expect([odak.mock.contexts.length, odak.mock.contexts[0] === kurum.instance]).toEqual([1, true]);
    expect(mockGuncelle).not.toHaveBeenCalled(); // ara kutu kaydetmez
  });
});

// INC-A-46 (Y686 · R4a-13 VG-2 · GEÇ GELEN VERİ): ön doldurma ve "ad değişmediyse yazma" tabanı yalnız İLK çizimdeki profilden alınıyordu.
describe("INC-A-46 — profil kart çizildikten SONRA gelir", () => {
  it("KRİTİK SIRA: profilsiz çizim → profil gelir → kutular dolar; dokunmadan Kaydet adı YAZMAZ (taban yeni profil)", async () => {
    const onBitti = jest.fn();
    const u = openForm(<IlkGirisAdKlinik kip="veterinarian" profil={null} onBitti={onBitti} />);
    expect(u.getByLabelText(t("ayarlar.ilkGiris.adEtiketi")).props.value).toBe("");
    u.rerender(<IlkGirisAdKlinik kip="veterinarian" profil={{ full_name: "Ada  Demir", clinic_name: "" }} onBitti={onBitti} />);
    expect(u.getByLabelText(t("ayarlar.ilkGiris.adEtiketi")).props.value).toBe("Ada Demir");
    fireEvent.changeText(u.getByLabelText(t("ayarlar.ilkGiris.klinikEtiketi")), "Pati");
    await act(async () => {
      fireEvent.press(u.getByTestId("ilk-giris-kaydet"));
    });
    expect(mockGuncelle).toHaveBeenCalledWith({ clinic_name: "Pati" });
  });

  it("KARŞIT: kullanıcının ELLE yazdığı ad / kurum geç gelen profille EZİLMEZ (taban yine güncellenir)", async () => {
    const onBitti = jest.fn();
    const u = openForm(<IlkGirisAdKlinik kip="researcher" profil={undefined} onBitti={onBitti} />);
    fireEvent.changeText(u.getByLabelText(t("ayarlar.ilkGiris.adEtiketi")), "Ada Nur Demir");
    fireEvent.changeText(u.getByLabelText(t("ayarlar.ilkGiris.kurumEtiketi")), "İKÇÜ");
    u.rerender(<IlkGirisAdKlinik kip="researcher" profil={{ full_name: "Eski Ad", institution: "Eski Kurum" }} onBitti={onBitti} />);
    expect(u.getByLabelText(t("ayarlar.ilkGiris.adEtiketi")).props.value).toBe("Ada Nur Demir");
    expect(u.getByLabelText(t("ayarlar.ilkGiris.kurumEtiketi")).props.value).toBe("İKÇÜ");
    await act(async () => {
      fireEvent.press(u.getByTestId("ilk-giris-kaydet"));
    });
    expect(mockGuncelle).toHaveBeenCalledWith({ first_name: "Ada Nur", last_name: "Demir", full_name: "Ada Nur Demir", institution: "İKÇÜ" });
  });
});
