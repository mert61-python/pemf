// Author: mertaygn, cglrgrkn
/**
 * G8.1 — İLK AÇILIŞ SIRASI TEK YERDE (`PemfApp.IlkAcilisSirasi`): UX-020 ilk giriş "Adınız · Kliniğiniz" (E:G5b-5 bileşeni) → SHP-23 tanıtım
 * önerisi. GEÇ GELEN VERİ (INC-A-46 · Y686): karar hesap profilinden HER çizimde — çevrimdışı oturumda profil BİLİNMEZ (sorulmaz), sonradan
 * gelince yeniden hesaplanır; eksik profil kartı açar, tamamlanmış profil kapatır. Ev sahibine sorulmaz; "Şimdi değil" bir daha sormaz.
 */
let mockSession: { email: string; profile?: Record<string, string> } | null = null;
let mockMod: string | null = "veterinarian";
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: mockSession }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMod }) }));
let mockCanli: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCanli }));
jest.mock("@/ogretici/TanitimOnerisi", () => {
  const { Text } = jest.requireActual("react-native");
  return { TanitimOnerisi: () => <Text testID="sahte-oneri">öneri</Text> };
});
const mockGuncelle = jest.fn(async (_m: unknown) => ({ ok: true }));
jest.mock("@/services/supabaseAuth", () => ({ updateProfile: (m: unknown) => mockGuncelle(m) }));

import React from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, render } from "@testing-library/react-native";
import { IlkAcilisSirasi } from "@/PemfApp";
import { AD_KLINIK_ATLANDI_ANAHTARI } from "@/components/domain/IlkGirisAdKlinik";
import { tanitimDeposu } from "@/ogretici/tanitimKarti";

const EKSIK = { first_name: "", last_name: "", full_name: "", clinic_name: "" };
const TAM = { first_name: "Ada", last_name: "Demir", full_name: "Ada Demir", clinic_name: "Pati Klinik" };
const BOSTA = { activeTreatment: { isActive: false }, coils: [] };
const ciz = async () => {
  const u = render(<IlkAcilisSirasi />);
  await act(async () => {});
  return u;
};
const kart = (u: ReturnType<typeof render>) => u.queryByTestId("ilk-giris");
/** Form satırın altında «Yaz» ile açılır (tasarım s. 79). */
const yaz = (u: ReturnType<typeof render>) => fireEvent.press(u.getByTestId("ilk-giris-ac"));

beforeEach(async () => {
  await AsyncStorage.clear();
  mockSession = { email: "ada@k.com", profile: EKSIK };
  mockMod = "veterinarian";
  mockGuncelle.mockClear();
  mockCanli = { snapshot: BOSTA, gercekSnapshot: BOSTA, donanimBelirsiz: false };
});

describe("G8.1 ilk açılış sırası (UX-020 → SHP-23)", () => {
  it("KRİTİK SIRA: profil eksikse ÖNCE ad / klinik kartı, öneri YOK; kart bitince (Şimdi değil) öneri gelir", async () => {
    const u = await ciz();
    expect(kart(u)).not.toBeNull();
    expect(u.queryByTestId("sahte-oneri")).toBeNull();
    await act(async () => {
      fireEvent.press(u.getByTestId("ilk-giris-atla"));
    });
    expect(kart(u)).toBeNull();
    expect(u.queryByTestId("sahte-oneri")).not.toBeNull();
    expect(await AsyncStorage.getItem(AD_KLINIK_ATLANDI_ANAHTARI)).toBe("1");
  });

  it("'Şimdi değil' daha önce denmişse kart YOK, doğrudan öneri", async () => {
    await AsyncStorage.setItem(AD_KLINIK_ATLANDI_ANAHTARI, "1");
    const u = await ciz();
    expect(kart(u)).toBeNull();
    expect(u.queryByTestId("sahte-oneri")).not.toBeNull();
  });

  it("KRİTİK (GEÇ GELEN VERİ): çevrimdışı oturumda profil bilinmez → sorulmaz; eksik profil SONRADAN gelince kart açılır, ön doldurma yenilenir", async () => {
    mockSession = { email: "ada@k.com" }; // profile: undefined (çevrimdışı devir)
    const u = await ciz();
    expect(kart(u)).toBeNull();
    mockSession = { email: "ada@k.com", profile: { ...EKSIK, full_name: "Ada Demir" } };
    u.rerender(<IlkAcilisSirasi />);
    await act(async () => {});
    expect(kart(u)).not.toBeNull();
    yaz(u);
    expect(u.getByLabelText("Adınız ve soyadınız").props.value).toBe("Ada Demir");
    mockSession = { email: "ada@k.com", profile: TAM }; // profil tamamlandı (başka cihazda / Ayarlar) → kart kapanır
    u.rerender(<IlkAcilisSirasi />);
    expect(kart(u)).toBeNull();
    expect(u.queryByTestId("sahte-oneri")).not.toBeNull();
  });

  it("KARŞIT: profil tamsa kart yok; ev sahibine HİÇ sorulmaz; profil seçilmeden hiçbir şey; atlama okunurken bekler", async () => {
    mockSession = { email: "ada@k.com", profile: TAM };
    expect(kart(await ciz())).toBeNull();
    mockSession = { email: "s@ev.com", profile: EKSIK };
    mockMod = "pet_owner";
    expect(kart(await ciz())).toBeNull();
    mockMod = null;
    const bos = await ciz();
    expect(bos.toJSON()).toBeNull();
    mockMod = "veterinarian";
    let coz!: (v: string | null) => void;
    const oku = jest.spyOn(AsyncStorage, "getItem").mockImplementationOnce(() => new Promise((r) => (coz = r)));
    const bekleyen = render(<IlkAcilisSirasi />);
    expect(bekleyen.toJSON()).toBeNull(); // "Şimdi değil" okunmadan ne kart ne öneri
    bekleyen.unmount();
    await act(async () => coz(null));
    oku.mockRestore();
  });

  it("kart kaydedince (değişiklik yoksa sunucuya gitmeden) kapanır ve öneri gelir", async () => {
    mockSession = { email: "ada@k.com", profile: { ...EKSIK, full_name: "Ada Demir" } };
    const u = await ciz();
    yaz(u);
    fireEvent.changeText(u.getByLabelText("Kliniğinizin adı"), "Pati");
    await act(async () => {
      fireEvent.press(u.getByTestId("ilk-giris-kaydet"));
    });
    expect(mockGuncelle).toHaveBeenCalledWith({ clinic_name: "Pati" }); // ad değişmedi → ad YAZILMAZ
    expect(kart(u)).toBeNull();
    expect(u.queryByTestId("sahte-oneri")).not.toBeNull();
  });
});

describe("INC-A-62 (7) (DG-9) — cihaz çalışırken en üstte seans kartı kalır", () => {
  const SURUYOR: [string, Record<string, unknown>][] = [
    ["seans etkin", { snapshot: { ...BOSTA, activeTreatment: { isActive: true } } }],
    ["bobin çalışıyor", { snapshot: { ...BOSTA, coils: [{ id: 1, running: true }] } }],
    ["durum belirsiz (A-59)", { snapshot: BOSTA, donanimBelirsiz: true }],
    ["durdurma teyitsiz", { snapshot: { ...BOSTA, estopTeyit: { teyitli: false, calisiyordu: true } } }],
    ["gerçek kart sürüyor, görünen görüntü boşta", { snapshot: BOSTA, gercekSnapshot: { ...BOSTA, activeTreatment: { isActive: true } } }],
  ];
  it.each(SURUYOR)("KRİTİK: %s → ad / klinik kartı da öneri de ÇİZİLMEZ; durum geçince (geç gelen veri) kart geri gelir", async (_ad, canli) => {
    mockCanli = canli;
    const u = await ciz();
    expect(u.toJSON()).toBeNull();
    mockCanli = { snapshot: BOSTA };
    u.rerender(<IlkAcilisSirasi />);
    expect(kart(u)).not.toBeNull();
    mockSession = { email: "ada@k.com", profile: TAM };
    u.rerender(<IlkAcilisSirasi />);
    expect(u.queryByTestId("sahte-oneri")).not.toBeNull();
    mockCanli = canli;
    u.rerender(<IlkAcilisSirasi />);
    expect(u.toJSON()).toBeNull();
  });

  it("KARŞIT: ACİL DURDUR kilidi kurulu ama cihaz duruyor → kartlar çizilir (öneri kendi nedenini yazar)", async () => {
    mockCanli = { snapshot: { ...BOSTA, estopMandali: { aktif: true } } };
    expect(kart(await ciz())).not.toBeNull();
  });

  it("tanıtım açıkken ('?' ile) kart örnek ekranın üstünde durmaz; kapanınca geri gelir", async () => {
    const birak = tanitimDeposu.seridiBagla();
    const u = await ciz();
    act(() => void tanitimDeposu.ac(null));
    expect(u.toJSON()).toBeNull();
    act(() => birak());
    expect(kart(u)).not.toBeNull();
  });
});

describe("DG-13 — profil yerinde değişince (Y339) ilk giriş kartı o profile aittir", () => {
  it("KRİTİK: klinik kutusuna yazılan ad araştırmanın 'Kurumunuz' kutusuna TAŞINMAZ; veterinerde bitince araştırmada yine sorulur", async () => {
    const u = await ciz();
    yaz(u);
    fireEvent.changeText(u.getByLabelText("Kliniğinizin adı"), "Pati Klinik");
    mockMod = "researcher";
    u.rerender(<IlkAcilisSirasi />);
    expect(kart(u)).not.toBeNull();
    yaz(u);
    expect(u.queryByDisplayValue("Pati Klinik")).toBeNull();
    mockMod = "veterinarian";
    u.rerender(<IlkAcilisSirasi />);
    yaz(u);
    fireEvent.changeText(u.getByLabelText("Adınız ve soyadınız"), "Ada Demir");
    fireEvent.changeText(u.getByLabelText("Kliniğinizin adı"), "Pati Klinik");
    await act(async () => {
      fireEvent.press(u.getByTestId("ilk-giris-kaydet"));
    });
    expect(kart(u)).toBeNull(); // veterinerde bitti
    mockMod = "researcher";
    u.rerender(<IlkAcilisSirasi />);
    expect(kart(u)).not.toBeNull();
    mockMod = "veterinarian";
    u.rerender(<IlkAcilisSirasi />);
    expect(kart(u)).toBeNull();
  });
});

describe("tasarım s. 10, 79, 113 — satırlar yalnız profilin açılış ekranında", () => {
  it("KRİTİK: başka ekranda ne ad / klinik satırı ne öneri; yazılan ad ekran değişince silinmez", async () => {
    const u = await ciz();
    yaz(u);
    fireEvent.changeText(u.getByLabelText("Kliniğinizin adı"), "Pati");
    u.rerender(<IlkAcilisSirasi visible={false} />);
    expect(u.toJSON()).toBeNull();
    u.rerender(<IlkAcilisSirasi visible />);
    expect(u.getByLabelText("Kliniğinizin adı").props.value).toBe("Pati");
    mockSession = { email: "ada@k.com", profile: TAM };
    u.rerender(<IlkAcilisSirasi visible />);
    expect(u.queryByTestId("sahte-oneri")).not.toBeNull();
    u.rerender(<IlkAcilisSirasi visible={false} />);
    expect(u.toJSON()).toBeNull();
  });
});
