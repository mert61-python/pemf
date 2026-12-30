// Author: mertaygn, cglrgrkn
/** UX-102 / TEL-2: izin kutusu bileşeni — tür metinleri, web'de ayar düğmesi yok, openSettings hatası yutulur.
 *  INC-B-11 (istem 136B G5-AI3, erken inceleme B-G5AI-02): web kolu ikiye ayrıldı — masaüstü uygulaması (WebView2, backend BU makinede)
 *  "Telefon ayarları" / "adres çubuğu" DEMEZ (ikisi de orada yok) → Windows gizlilik ayarı; tarayıcı (LAN) → kilit simgesi ipucu. */
let mockYerel = true;
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => mockYerel }));
const mockMikrofonOku = jest.fn(async (): Promise<unknown> => ({ granted: false }));
jest.mock("expo-audio", () => ({ getRecordingPermissionsAsync: () => mockMikrofonOku() }));
import React from "react";
import { Linking, Platform } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { PermitBox, IzinNedeni } from "@/components/domain/PermitBox";

afterEach(() => { jest.restoreAllMocks(); mockYerel = true; });

describe("PermitBox", () => {
  it("tür yoksa hiçbir şey çizmez", () => {
    const u = render(<PermitBox red={null} onKapat={jest.fn()} />);
    expect(u.queryByTestId("izin-kutusu")).toBeNull();
  });

  it("kamera: metin + ayarlar; openSettings reddederse ÇÖKMEZ", async () => {
    const ayar = jest.spyOn(Linking, "openSettings").mockRejectedValue(new Error("yok"));
    const kapat = jest.fn();
    const u = render(<PermitBox red={{ tur: "kamera" }} onKapat={kapat} />);
    expect(u.queryByText(/^Kamera izni verilmedi/)).not.toBeNull();
    await act(async () => { fireEvent.press(u.getByText("Telefon ayarlarını aç")); });
    expect(ayar).toHaveBeenCalled();
    fireEvent.press(u.getByText("Kapat"));
    expect(kapat).toHaveBeenCalledTimes(1);
  });

  it("web — tarayıcı (backend başka makinede): ayar düğmesi YOK, kilit simgesi ipucu VAR, 'Telefon ayarları' YOK", () => {
    jest.replaceProperty(Platform, "OS", "web");
    mockYerel = false;
    const u = render(<PermitBox red={{ tur: "mikrofon" }} onKapat={jest.fn()} />);
    expect(u.queryByText("Telefon ayarlarını aç")).toBeNull();
    expect(u.queryByText(/adres çubuğundaki kilit simgesinden/)).not.toBeNull();
    expect(u.queryByText("Mikrofon izni verilmedi — kayıt alınamaz.")).not.toBeNull();
    expect(u.queryByText(/Telefon ayarlarından/)).toBeNull();
    expect(u.queryByText(/Windows/)).toBeNull();
  });

  it.each([
    ["kamera", "Kamera izni verilmedi — canlı görüntü alınamaz.", /Gizlilik ve güvenlik › Kamera'da kamera erişimini/],
    ["mikrofon", "Mikrofon izni verilmedi — kayıt alınamaz.", /Gizlilik ve güvenlik › Mikrofon'da mikrofon erişimini/],
  ] as const)("INC-B-11 + INC-B-13 web — backend BU makinede, %s: telefon yönergesi YOK; Windows gizlilik yönergesi VAR, ALTINDA tarayıcı (localhost) kilit ipucu da VAR", (tur, ana, ipucu) => {
    jest.replaceProperty(Platform, "OS", "web");
    const u = render(<PermitBox red={{ tur }} onKapat={jest.fn()} />);
    expect(u.queryByText(ana)).not.toBeNull();
    expect(u.queryByText(ipucu)).not.toBeNull();
    expect(u.queryByText(/yeniden açın/)).not.toBeNull();
    expect(u.queryByText(/Telefon ayarlar/)).toBeNull();
    // INC-B-13: aynı makinede TARAYICIDA açılan localhost (başlatıcının tarayıcıya düşüş yolu) masaüstü kabuğundan ayırt edilemez —
    // site izni engelinde tek çıkış yolu olan kilit simgesi ipucu kaybolmaz.
    expect(u.queryByText("Tarayıcıda: adres çubuğundaki kilit simgesinden izni açıp sayfayı yenileyin.")).not.toBeNull();
  });

  it("INC-B-11 telefon: telefon metni + [Telefon ayarlarını aç] AYNEN; masaüstü / tarayıcı ipucu YOK", () => {
    const u = render(<PermitBox red={{ tur: "mikrofon" }} onKapat={jest.fn()} />);
    expect(u.queryByText("Mikrofon izni verilmedi — kayıt alınamaz. Telefon ayarlarından bu uygulamaya mikrofon izni verin.")).not.toBeNull();
    expect(u.queryByText("Telefon ayarlarını aç")).not.toBeNull();
    expect(u.queryByText(/Windows|adres çubuğu/)).toBeNull();
  });

  it("KRİTİK SIRA (K-b22 #18): mikrofon nedeni durum okunana dek ve izin VERİLMİŞKEN yok; izin yoksa ya da okunamıyorsa var", async () => {
    let coz!: (v: unknown) => void;
    mockMikrofonOku.mockImplementationOnce(() => new Promise((r) => { coz = r; }));
    const u = render(<IzinNedeni tur="mikrofon" />);
    expect(u.queryByTestId("izin-nedeni-mikrofon")).toBeNull();
    await act(async () => { coz({ granted: true }); });
    expect(u.queryByTestId("izin-nedeni-mikrofon")).toBeNull();
    for (const oku of [async () => ({ granted: false }), async () => { throw new Error("desteklenmiyor"); }]) {
      mockMikrofonOku.mockImplementationOnce(oku);
      const v = render(<IzinNedeni tur="mikrofon" />);
      await act(async () => {});
      expect(v.queryByText(/mikrofon izni istenir/)).not.toBeNull();
      v.unmount();
    }
  });

  it("mikrofon durumu ekran kapandıktan SONRA gelirse yazılmaz; kamera nedeni hemen çizilir (izni çağıran bilir)", async () => {
    let coz!: (v: unknown) => void;
    mockMikrofonOku.mockImplementationOnce(() => new Promise((r) => { coz = r; }));
    const hata = jest.spyOn(console, "error").mockImplementation(() => undefined);
    render(<IzinNedeni tur="mikrofon" />).unmount();
    await act(async () => { coz({ granted: false }); });
    expect(hata).not.toHaveBeenCalled();
    expect(render(<IzinNedeni tur="kamera" />).queryByText(/kamera izni istenir/)).not.toBeNull();
  });
});
