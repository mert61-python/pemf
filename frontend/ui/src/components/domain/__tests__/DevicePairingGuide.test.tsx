// Author: mertaygn, cglrgrkn
/**
 * CİHAZA BAĞLANMA REHBERİ — İKİ YOL DA SUNULUR.
 *
 * Rehber, kullanıcının hangi durumda olduğunu TAHMİN ETMEZ (ilk tasarım tahmin ediyordu ve
 * yanlış sinyale dayandığı için sahada hiç açılmadı — bkz. AppShell notu). Bu yüzden İKİSİ de
 * aynı ekranda bulunmalı:
 *   • "Yeniden Dene" → aynı ağdaki geçici kopma; kod GEREKMEZ.
 *   • Kod girişi     → farklı ağ (mobil veri / başka Wi-Fi).
 * Biri kaybolursa kullanıcı yine çıkmaza girer; bu testler ikisini de kilitler.
 */
const mockCihazaBaglan = jest.fn();
const mockMesaj = jest.fn((..._a: unknown[]) => "mesaj");
let mockWsBagli = false;
jest.mock("@/services/pairing", () => ({
  cihazaBaglan: (...a: unknown[]) => mockCihazaBaglan(...a),
  eslesmeMesaji: (...a: unknown[]) => mockMesaj(...a),
  KOD_MAX_UZUNLUK: 8,
}));
const mockReconnect = jest.fn();
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: {}, reconnect: mockReconnect, wsConnected: mockWsBagli }),
}));
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
// Rehber açılınca SEBEBİ araştırır (2026-08-14). Tanı ağ isteği yapar → testte enjekte edilir.
const mockTani = jest.fn();
jest.mock("@/services/netDiag", () => ({
  agTanisiYap: () => mockTani(),
  hazirlikSaatiniSifirla: jest.fn(), // INC-E-13: bağlantı kurulunca rehber "hazırlanıyor" saatini sıfırlar (ayrı süit: INCE13)
  taniMesaji: (t: { durum: string }) =>
    t.durum === "bilinmiyor" ? null : { baslik: "SEBEP-BASLIK", metin: "SEBEP-METIN" },
}));

import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import { laterPress } from "@/components/ui/__tests__/laterPress";
import { DevicePairingGuide } from "@/components/domain/DevicePairingGuide";

// ⚠️ `await`: rehber açılışta tanıyı ASENKRON çalıştırır. Akıtmazsak `setTani` test gövdesinden
// SONRA düşer ve her testte act() uyarısı üretir — gürültü gerçek uyarıları görünmez yapar.
const setup = async (onClose = jest.fn()) => {
  const u = render(<DevicePairingGuide visible onClose={onClose} />);
  await act(async () => {});
  return { onClose, ...u };
};

beforeEach(() => {
  jest.clearAllMocks();
  mockWsBagli = false; // rehber ÇEVRİMDIŞIYKEN açılır (AppShell bağlantı şeridi)
  mockTani.mockResolvedValue({ durum: "bilinmiyor" }); // varsayılan: sebep bilinmiyor → kutu YOK
});

describe("eşleştirme rehberi", () => {
  it("KRITIK: 'Yeniden Dene' YOLU vardır ve keşfi tetikler", async () => {
    const u = await setup();
    fireEvent.press(u.getByText("Yeniden Dene"));
    expect(mockReconnect).toHaveBeenCalled();
    expect(u.onClose).toHaveBeenCalled(); // sonucu görebilmek için kapanır
  });

  it("KRITIK: KOD girişi yolu vardır", async () => {
    const u = await setup();
    expect(u.getByLabelText("Eşleştirme kodu")).toBeTruthy();
    expect(u.getByText("Bağlan")).toBeTruthy();
  });

  it("kodun cihazda NEREDE olduğunu söyler", async () => {
    const u = await setup();
    // INC-E-37 (1): HER profilde görünen bölüm (ev sahibinin cihaz ekranında "Uzaktan Erişim Bağlantısı" başlığı yok — INC-E-35)
    expect(u.getByText(/Ayarlar → Telefonlar/)).toBeTruthy();
    expect(u.queryByText(/Uzaktan Erişim Bağlantısı/)).toBeNull();
  });

  it("kod boşken bağlanma denenmez", async () => {
    const u = await setup();
    fireEvent.press(u.getByText("Bağlan"));
    expect(mockCihazaBaglan).not.toHaveBeenCalled();
  });

  it("başarılı eşleşmede yeniden bağlanır ve kapanır", async () => {
    mockCihazaBaglan.mockResolvedValue({ durum: "ok", url: "https://x", deviceId: "1" });
    const u = await setup();
    fireEvent.changeText(u.getByLabelText("Eşleştirme kodu"), "MVPDDN");
    fireEvent.press(u.getByText("Bağlan"));
    await waitFor(() => expect(mockReconnect).toHaveBeenCalled());
    expect(u.onClose).toHaveBeenCalled();
  });

  it("başarısız eşleşmede KAPANMAZ (kullanıcı düzeltebilsin)", async () => {
    mockCihazaBaglan.mockResolvedValue({ durum: "adres_yok" });
    const u = await setup();
    fireEvent.changeText(u.getByLabelText("Eşleştirme kodu"), "MVPDDN");
    fireEvent.press(u.getByText("Bağlan"));
    await waitFor(() => expect(u.getByText("mesaj")).toBeTruthy());
    expect(u.onClose).not.toHaveBeenCalled();
  });

  it("KRİTİK (B1): neden kutunun ALTINDA yazar, balon çıkmaz; yeni kod yazılınca silinir, bağlanınca yalnız başarı söylenir", async () => {
    mockToast.mockClear();
    mockCihazaBaglan.mockResolvedValue({ durum: "kod_gecersiz" });
    const u = await setup();
    const box = () => u.getByLabelText("Eşleştirme kodu");
    const shown = () => [u.queryAllByTestId("eslesme-rehberi-hata").length, box().props["aria-invalid"] === true];
    fireEvent.changeText(box(), "YANLIS");
    fireEvent.press(u.getByText("Bağlan"));
    await waitFor(() => expect(shown()).toEqual([1, true]));
    expect(mockToast).not.toHaveBeenCalled();
    fireEvent.changeText(box(), "MVPDDN");
    expect(shown()).toEqual([0, false]);
    mockCihazaBaglan.mockResolvedValue({ durum: "ok", url: "https://x", deviceId: "1" });
    laterPress();
    fireEvent.press(u.getByText("Bağlan"));
    await waitFor(() => expect(u.onClose).toHaveBeenCalled());
    expect(mockToast.mock.calls).toEqual([["mesaj", "success"]]);
  });

  it("KRİTİK SIRA (B1): neden yazarken bağlantı kendiliğinden kurulursa neden silinir", async () => {
    mockCihazaBaglan.mockResolvedValue({ durum: "adres_yok" });
    const u = await setup();
    const shown = () => u.queryAllByTestId("eslesme-rehberi-hata").length;
    fireEvent.changeText(u.getByLabelText("Eşleştirme kodu"), "MVPDDN");
    fireEvent.press(u.getByText("Bağlan"));
    await waitFor(() => expect(shown()).toBe(1));
    mockWsBagli = true;
    u.rerender(<DevicePairingGuide visible onClose={u.onClose} />);
    await act(async () => {});
    expect(shown()).toBe(0);
  });

  it("kod BÜYÜK HARFE çevrilir (kullanıcı küçük yazsa da)", async () => {
    const u = await setup();
    const alan = u.getByLabelText("Eşleştirme kodu");
    fireEvent.changeText(alan, "mvpddn");
    expect(alan.props.value).toBe("MVPDDN");
  });

  // ── SEBEP KUTUSU (2026-08-14 saha bildirimi: modemde istemci izolasyonu) ────────────────
  // Cihaz çalışıyor, aynı ağ, mDNS yayında, güvenlik duvarı açık — ama bağlanmıyor. Ekran
  // yalnız "cihaz bulunamadı" diyordu; sebebi bulmak ürünü YAZAN kişinin bir saatini aldı.

  it("KRITIK: sebep teşhis edilebiliyorsa AÇIKLAMA gösterilir", async () => {
    mockTani.mockResolvedValue({ durum: "izolasyon", cihazIp: "192.168.1.44" });
    const u = await setup();
    expect(await waitFor(() => u.getByTestId("tani-kutusu"))).toBeTruthy();
    expect(u.getByText("SEBEP-BASLIK")).toBeTruthy();
  });

  it("KRITIK: sebep BİLİNMİYORSA hiçbir şey uydurulmaz", async () => {
    // Yanlış teşhis, teşhissizlikten kötüdür: kullanıcıyı modem ayarlarında boşuna gezdirir.
    const u = await setup();
    await waitFor(() => expect(u.queryByTestId("tani-kutusu")).toBeNull());
    await waitFor(() => expect(u.queryByTestId("tani-kutusu")).toBeNull());
  });

  it("tanı ÇÖKERSE rehber yine de çalışır (kod girişi kaybolmaz)", async () => {
    mockTani.mockRejectedValue(new Error("ağ yok"));
    const u = await setup();
    await waitFor(() => expect(u.getByText("Bağlan")).toBeTruthy());
    expect(u.queryByTestId("tani-kutusu")).toBeNull();
  });

  it("rehber KAPALIYKEN tanı için ağa çıkılmaz", () => {
    render(<DevicePairingGuide visible={false} onClose={jest.fn()} />);
    expect(mockTani).not.toHaveBeenCalled();
  });

  it("KRITIK: kapanınca eski teşhis silinir — yeniden açılışta BAYAT sebep gösterilmez", async () => {
    mockTani.mockResolvedValue({ durum: "izolasyon", cihazIp: "192.168.1.44" });
    const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
    await act(async () => {});
    expect(u.getByTestId("tani-kutusu")).toBeTruthy();

    // Kullanıcı modem ayarını düzeltti ve rehberi yeniden açtı. Yeni tanı HENÜZ sonuçlanmadı:
    // bu aralıkta eski teşhis durursa kullanıcı düzelttiği sorunu hâlâ varmış gibi görür.
    mockTani.mockReturnValue(new Promise(() => {})); // hiç çözülmeyen tanı
    u.rerender(<DevicePairingGuide visible={false} onClose={jest.fn()} />);
    u.rerender(<DevicePairingGuide visible onClose={jest.fn()} />);
    await act(async () => {});
    expect(u.queryByTestId("tani-kutusu")).toBeNull();
  });
});


// ── Y42 (sahip, 2026-10-01): ret metni bağlama göre ───────────────────────────────────────────
describe("Y42 — rehberde kod reddi", () => {
  it("KRİTİK: bağlantı YOKKEN ret mesajı 'önceki cihaz' bağlamı OLMADAN istenir", async () => {
    mockCihazaBaglan.mockResolvedValue({ durum: "kod_reddedildi" });
    const u = await setup();
    fireEvent.changeText(u.getByLabelText("Eşleştirme kodu"), "MVPDDN");
    fireEvent.press(u.getByText("Bağlan"));
    await waitFor(() => expect(u.getByText("mesaj")).toBeTruthy());
    expect(mockMesaj).toHaveBeenCalledWith({ durum: "kod_reddedildi" }, { oncekiCihazaBagli: false });
  });

  it("KARŞIT: rehber açıkken bağlantı GELMİŞSE (WS bağlı) A-52 bağlamı geçilir", async () => {
    mockWsBagli = true;
    mockCihazaBaglan.mockResolvedValue({ durum: "kod_reddedildi" });
    const u = await setup();
    fireEvent.changeText(u.getByLabelText("Eşleştirme kodu"), "MVPDDN");
    fireEvent.press(u.getByText("Bağlan"));
    await waitFor(() => expect(u.getByText("mesaj")).toBeTruthy());
    expect(mockMesaj).toHaveBeenCalledWith({ durum: "kod_reddedildi" }, { oncekiCihazaBagli: true });
  });
});
