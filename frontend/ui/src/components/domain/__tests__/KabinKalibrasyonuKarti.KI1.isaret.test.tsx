/**
 * KI1 (istem 83 · sahip kararı Y381) — kabin konumu kabinin SABİT işaretlerinden (iki yeşil halka + taban klipsleri) KENDİLİĞİNDEN:
 * normal ekranda cetvel kutuları / köşe / iki konum / lens / Hesapla / Doğrula / "kalibre etmeden devam" YOK; yerine durum ("Kabin
 * işaretleri: n / N görünüyor · konum hazır" ya da "konum hazır değil — <sunucunun EYLEM metni>"), "İşaretleri denetle" ve işaretli
 * kare. Eski elle akış yalnız "Elle kalibrasyon" açılınca. Bütün nedenler / eylemler SUNUCUDAN. TR + EN. Sahte yalnız ağ sınırında.
 */
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import i18n from "i18next";

jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  KAMERA_TIMEOUT_MS: 120000,
  AI_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
const mockPost = jest.fn();

import { KabinKalibrasyonuKarti } from "@/components/domain/KabinKalibrasyonuKarti";

/** UX-094 / UX-095 (G5b-3b): kabin HAZIRKEN "İşaretleri denetle" / "Doğrula" günlük kartta değil "Kabin servisi"nde — günlükte yoksa servisi açar. */
const servisteBul = (e: { queryByTestId: (id: string) => unknown; getByTestId: (id: string) => any }, id: string) => {
  if (!e.queryByTestId(id)) fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  return e.getByTestId(id);
};
import { EN, TR } from "@/i18n/__tests__/kaynakMetni";

const doldur = (m: string, p: Record<string, string | number>) => Object.entries(p).reduce((s, [k, v]) => s.split(`{{${k}}}`).join(String(v)), m);

const ISARET = { gecerli: true, neden: null, eylem: null, gorunen: 8, toplam: 9, rmsPx: 5.1, zaman: "2026-12-03T22:00:00", sonOynama: null };
const HAZIR = { var: true, gecerli: true, kaynak: "isaret", tarih: "2026-12-03T22:00:00+0300", isaret: ISARET, olculenLensTabanCm: 38.8, tabanYukseltmesiCm: 0 };
const YOK = {
  var: false,
  gecerli: false,
  kaynak: null,
  hataMetni: "SUNUCU: konum hazır değil",
  isaret: { ...ISARET, gecerli: false, neden: "isaret_yok", eylem: "SUNUCU: kameranın önünü kontrol edin", gorunen: 0 },
};

beforeEach(() => {
  mockGet.mockReset().mockResolvedValue(HAZIR);
  mockPost.mockReset();
});
afterEach(async () => {
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

it("KRİTİK: normal ekranda ÖLÇÜ İSTENMEZ — cetvel / Kalibre et / Doğrula / Devam yok; işaret durumu + İşaretleri denetle var", async () => {
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  expect((await e.findByTestId("kabin-kalibrasyonu-isaret-durum")).props.children).toBe(
    doldur(TR["ai.kalibrasyon.isaret.durumHazir"], { n: 8, toplam: 9 }),
  );
  // G5b-3b (UX-094 / UX-095): kabin hazırken günlük kartta ölçü / düğme YOK — İşaretleri denetle, Doğrula, açıklama "Kabin servisi"nde
  for (const id of ["baslat", "devam-et", "sol-0", "lens-sol", "hesapla", "durum", "elle", "isaret-denetle", "dogrula-baslat"]) {
    expect(e.queryByTestId(`kabin-kalibrasyonu-${id}`)).toBeNull();
  }
  expect(e.queryByText(TR["ai.kalibrasyon.isaret.aciklama"])).toBeNull();
  expect(servisteBul(e, "kabin-kalibrasyonu-dogrula-baslat")).toBeTruthy();
  expect(e.queryByTestId("kabin-kalibrasyonu-isaret-denetle")).not.toBeNull();
  expect(e.getByText(TR["ai.kalibrasyon.isaret.aciklama"])).toBeTruthy();
  fireEvent.press(e.getByTestId("kabin-servisi-kapat"));
  // KA KP15: örnek tabanı (sahibin ayarı) "Örnek ayarları" katında — kapalı, başlıkta özet; açılınca erişilir
  expect(e.queryByTestId("kabin-kalibrasyonu-taban")).toBeNull();
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-numune-ac"));
  expect(e.getByTestId("kabin-kalibrasyonu-taban")).toBeTruthy();
  expect(mockPost).not.toHaveBeenCalled(); // açılışta kamera açılmaz
});

it("KRİTİK: İşaretleri denetle → sunucu (KAMERA süresi) → işaretli kare + 'kaydedildi' · sonra 'güncel' · konum yoksa EYLEM", async () => {
  mockGet.mockResolvedValue(YOK);
  let cevap: unknown = {
    isaret: { gecerli: true, yazildi: true, eylem: null },
    image_base64: "QUJD",
    kareBoyutu: [1280, 720],
    durum: HAZIR,
  };
  let bitir: () => void = () => undefined;
  mockPost.mockImplementation(
    (yol: string) =>
      new Promise((coz) => {
        bitir = () => coz(yol === "/ai/pro/kalibrasyon/isaret" ? cevap : null);
      }),
  );
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  expect((await e.findByTestId("kabin-kalibrasyonu-isaret-durum")).props.children).toBe(
    doldur(TR["ai.kalibrasyon.isaret.durumHazirDegil"], { n: 0, toplam: 9, eylem: "SUNUCU: kameranın önünü kontrol edin" }),
  );
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac")); // KA KP15: elle kalibrasyon durum satırı "Gelişmiş" katında
  expect(e.getByTestId("kabin-kalibrasyonu-durum").props.children).toBe("SUNUCU: konum hazır değil");
  fireEvent.press(servisteBul(e, "kabin-kalibrasyonu-isaret-denetle"));
  expect(await e.findByTestId("kabin-kalibrasyonu-isaret-araniyor")).toBeTruthy();
  expect(servisteBul(e, "kabin-kalibrasyonu-isaret-denetle").props.accessibilityState?.disabled).toBe(true);
  expect(mockPost.mock.calls[0][0]).toBe("/ai/pro/kalibrasyon/isaret");
  expect(mockPost.mock.calls[0][3].timeoutMs).toBe(120000);
  await act(async () => bitir());
  const kare = await e.findByTestId("kabin-kalibrasyonu-isaret-kare");
  expect(kare.props.source.uri).toBe("data:image/jpeg;base64,QUJD");
  expect(e.getByTestId("kabin-kalibrasyonu-mesaj").props.children).toBe(TR["ai.kalibrasyon.isaret.yazildi"]);
  expect(e.getByTestId("kabin-kalibrasyonu-isaret-durum").props.children).toBe(doldur(TR["ai.kalibrasyon.isaret.durumHazir"], { n: 8, toplam: 9 }));
  expect(e.queryByTestId("kabin-kalibrasyonu-durum")).toBeNull(); // işaret kaynağında eski durum satırı yok
  // ikinci denetim: aynı poz → güncel; görüntüsüz yanıt → kare kalkar
  cevap = { isaret: { gecerli: true, yazildi: false, eylem: null }, image_base64: null, kareBoyutu: null, durum: HAZIR };
  laterPress();
  fireEvent.press(servisteBul(e, "kabin-kalibrasyonu-isaret-denetle"));
  await act(async () => bitir());
  await waitFor(() => expect(e.getByTestId("kabin-kalibrasyonu-mesaj").props.children).toBe(TR["ai.kalibrasyon.isaret.guncel"]));
  expect(e.queryByTestId("kabin-kalibrasyonu-isaret-kare")).toBeNull();
  // bulunamadı: sunucunun EYLEM metni; eylemsiz yanıt → genel hata metni
  cevap = { isaret: { gecerli: false, yazildi: false, eylem: "SUNUCU: halkalar kapalı" }, image_base64: null, kareBoyutu: null, durum: YOK };
  laterPress();
  fireEvent.press(servisteBul(e, "kabin-kalibrasyonu-isaret-denetle"));
  await act(async () => bitir());
  await waitFor(() => expect(e.getByTestId("kabin-kalibrasyonu-mesaj").props.children).toBe("SUNUCU: halkalar kapalı"));
  cevap = { isaret: { gecerli: false, yazildi: false, eylem: null }, image_base64: "QUJD", kareBoyutu: null, durum: YOK };
  laterPress();
  fireEvent.press(servisteBul(e, "kabin-kalibrasyonu-isaret-denetle"));
  await act(async () => bitir());
  await waitFor(() => expect(e.getByTestId("kabin-kalibrasyonu-mesaj").props.children).toBe(TR["ai.kalibrasyon.hata"]));
  // ağ hatası (null) → durum değişmez
  cevap = null;
  laterPress();
  fireEvent.press(servisteBul(e, "kabin-kalibrasyonu-isaret-denetle"));
  await act(async () => bitir());
  await waitFor(() => expect(servisteBul(e, "kabin-kalibrasyonu-isaret-denetle").props.accessibilityState?.disabled).toBe(false));
});

it("durum satırları: denetlenmedi · elle kalibrasyon kaynağı · kamera oynamış · durum yokken satır yok", async () => {
  mockGet.mockResolvedValueOnce({ ...YOK, isaret: { ...YOK.isaret, gorunen: null, toplam: null } });
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  // INC-B-24 (b): kabin kurulmamışken günlük kartta işaret satırı YOK (tek yönerge "Kabini hazırla"); satır sihirbazın işaret adımında
  await waitFor(() => expect(e.queryByTestId("kabin-kurulum-gerekli")).not.toBeNull());
  expect(e.queryByTestId("kabin-kalibrasyonu-isaret-durum")).toBeNull();
  e.unmount();
  mockGet.mockResolvedValueOnce({ var: true, gecerli: true, kaynak: "elle", tarih: "2026-11-13T14:45:00", konumSayisi: 2, izdusumHatasiPx: 1.2, isaret: { ...ISARET, gorunen: null, toplam: null } });
  const e2 = render(<KabinKalibrasyonuKarti model="petri" />);
  fireEvent.press(await e2.findByTestId("kabin-kalibrasyonu-gelismis-ac")); // UX-039 + UX-082: kaynak / son oynama "Gelişmiş" katında
  expect((await e2.findByTestId("kabin-kalibrasyonu-elle-kaynak")).props.children).toBe(
    doldur(TR["ai.kalibrasyon.isaret.elleKalibrasyon"], { tarih: "13.11.2026 14:45" }), // INC-D-4 tek tarih biçimi
  );
  expect(e2.getByTestId("kabin-kalibrasyonu-isaret-durum").props.children).toBe(TR["ai.kalibrasyon.isaret.durumBilinmiyor"]);
  e2.unmount();
  mockGet.mockResolvedValueOnce({ var: true, gecerli: true, kaynak: "elle", isaret: null });
  const e7 = render(<KabinKalibrasyonuKarti model="petri" />);
  fireEvent.press(await e7.findByTestId("kabin-kalibrasyonu-gelismis-ac")); // UX-039 + UX-082: kaynak / son oynama "Gelişmiş" katında
  expect((await e7.findByTestId("kabin-kalibrasyonu-elle-kaynak")).props.children).toBe(doldur(TR["ai.kalibrasyon.isaret.elleKalibrasyon"], { tarih: "—" }));
  e7.unmount();
  // KA KP15: "son oynama" notu yalnız son 24 saatteyse (yerel saat damgası, sunucunun biçimi)
  const yakin = new Date(Date.now() - 3600 * 1000);
  const iki = (n: number) => String(n).padStart(2, "0");
  const damga = `${yakin.getFullYear()}-${iki(yakin.getMonth() + 1)}-${iki(yakin.getDate())}T${iki(yakin.getHours())}:${iki(yakin.getMinutes())}:00`;
  mockGet.mockResolvedValueOnce({ ...HAZIR, isaret: { ...ISARET, sonOynama: { tarih: damga, fark_mm: 4.25 } } });
  const e3 = render(<KabinKalibrasyonuKarti model="petri" />);
  fireEvent.press(await e3.findByTestId("kabin-kalibrasyonu-gelismis-ac")); // UX-039 + UX-082: kaynak / son oynama "Gelişmiş" katında
  expect((await e3.findByTestId("kabin-kalibrasyonu-oynadi")).props.children).toBe(
    doldur(TR["ai.kalibrasyon.isaret.oynadi"], { tarih: `${iki(yakin.getDate())}.${iki(yakin.getMonth() + 1)}.${yakin.getFullYear()} ${iki(yakin.getHours())}:${iki(yakin.getMinutes())}`, mm: "4,3" }), // INC-D-4
  );
  e3.unmount();
  mockGet.mockResolvedValueOnce({ ...HAZIR, isaret: { ...ISARET, sonOynama: { tarih: damga } } });
  const e5 = render(<KabinKalibrasyonuKarti model="petri" />);
  fireEvent.press(await e5.findByTestId("kabin-kalibrasyonu-gelismis-ac")); // UX-039 + UX-082: kaynak / son oynama "Gelişmiş" katında
  expect((await e5.findByTestId("kabin-kalibrasyonu-oynadi")).props.children).toBe(
    doldur(TR["ai.kalibrasyon.isaret.oynadi"], { tarih: `${iki(yakin.getDate())}.${iki(yakin.getMonth() + 1)}.${yakin.getFullYear()} ${iki(yakin.getHours())}:${iki(yakin.getMinutes())}`, mm: "0,0" }), // INC-D-4
  );
  e5.unmount();
  mockGet.mockResolvedValueOnce({ ...HAZIR, isaret: { ...ISARET, sonOynama: {} } }); // zamanı bilinmeyen oynama: son 24 saat kanıtlanamaz
  const e8 = render(<KabinKalibrasyonuKarti model="petri" />);
  await e8.findByTestId("kabin-kalibrasyonu-isaret-durum");
  fireEvent.press(await e8.findByTestId("kabin-kalibrasyonu-gelismis-ac")); // UX-039 + UX-082: kaynak / son oynama "Gelişmiş" katında
  expect(e8.queryByTestId("kabin-kalibrasyonu-oynadi")).toBeNull();
  e8.unmount();
  mockGet.mockResolvedValueOnce({ var: false, gecerli: false, kaynak: null, isaret: { ...ISARET, gecerli: false, eylem: null } });
  const e6 = render(<KabinKalibrasyonuKarti model="petri" />);
  await waitFor(() =>
    expect(e6.getByTestId("kabin-kalibrasyonu-isaret-durum").props.children).toBe(
      doldur(TR["ai.kalibrasyon.isaret.durumHazirDegil"], { n: 8, toplam: 9, eylem: TR["ai.kalibrasyon.isaret.konumHesaplanmadi"] }),
    ),
  );
  e6.unmount();
  mockGet.mockResolvedValueOnce(null);
  const e4 = render(<KabinKalibrasyonuKarti model="petri" />);
  await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(8)); // KA KP15: + zamanı bilinmeyen oynama ekranı
  expect(e4.queryByTestId("kabin-kalibrasyonu-isaret-durum")).toBeNull();
});

it("KRİTİK: son denetimde işaretler KAPALI ama kayıtlı poz geçerli → 'son geçerli konum kullanılıyor' (KA KP11 sarı; sürüş açık) · elle kalibrasyonda da", async () => {
  mockGet.mockResolvedValueOnce({ ...HAZIR, isaret: { ...ISARET, gecerli: false, neden: "isaret_az", eylem: "SUNUCU: kapalı", gorunen: 2 } });
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await waitFor(() =>
    expect(e.getByTestId("kabin-kalibrasyonu-isaret-durum").props.children).toBe(
      doldur(TR["ai.kalibrasyon.isaret.durumSonGecerli"], { n: 2, toplam: 9, neden: "SUNUCU: kapalı" }),
    ),
  );
  e.unmount();
  mockGet.mockResolvedValueOnce({ var: true, gecerli: true, kaynak: "elle", tarih: "2026-11-13T14:45:00", isaret: { ...ISARET, gecerli: false, gorunen: 3 } });
  const e2 = render(<KabinKalibrasyonuKarti model="petri" />);
  await waitFor(() =>
    expect(e2.getByTestId("kabin-kalibrasyonu-isaret-durum").props.children).toBe(
      doldur(TR["ai.kalibrasyon.isaret.durumSonGecerli"], { n: 3, toplam: 9, neden: "" }),
    ),
  );
  fireEvent.press(await e2.findByTestId("kabin-kalibrasyonu-gelismis-ac")); // UX-039 + UX-082: kaynak / son oynama "Gelişmiş" katında
  expect(e2.getByTestId("kabin-kalibrasyonu-elle-kaynak")).toBeTruthy();
});

it("Elle kalibrasyon bölümü aç / kapa · kilitliyken kart katlı (UX-081: İşaretleri denetle YOK) · EN", async () => {
  await act(async () => {
    await i18n.changeLanguage("en");
  });
  const k = render(<KabinKalibrasyonuKarti model="petri" kilitli />);
  await k.findByTestId("kabin-kalibrasyonu-isaret-durum");
  expect(k.getByTestId("kabin-kalibrasyonu-isaret-durum").props.children).toBe(doldur(EN["ai.kalibrasyon.isaret.durumHazir"], { n: 8, toplam: 9 }));
  expect(k.queryByTestId("kabin-kalibrasyonu-isaret-denetle")).toBeNull();
  expect(k.queryByTestId("kabin-kalibrasyonu-gelismis-ac")).toBeNull();
  k.unmount();
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await e.findByTestId("kabin-kalibrasyonu-isaret-durum");
  expect(e.queryByText(EN["ai.kalibrasyon.isaret.elleAc"])).toBeNull(); // elle kalibrasyon "Kabin servisi"nde (G5b-3b)
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  expect(e.getByText(EN["ai.kalibrasyon.isaret.aciklama"])).toBeTruthy();
  expect(e.getByText(EN["ai.kalibrasyon.isaret.elleAc"])).toBeTruthy();
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-elle-ac"));
  expect(e.getByTestId("kabin-kalibrasyonu-elle")).toBeTruthy();
  expect(e.getByText(EN["ai.kalibrasyon.isaret.elleAciklama"])).toBeTruthy();
  expect(e.getByText(EN["ai.kalibrasyon.isaret.elleKapat"])).toBeTruthy();
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-elle-ac"));
  expect(e.queryByTestId("kabin-kalibrasyonu-elle")).toBeNull();
  expect(mockPost).not.toHaveBeenCalled();
});

describe("DA-12 (INC-M-3 (2)) — '9 / 9 görünüyor' ile 'işaretler bulunamadı' birlikte çıkmaz", () => {
  const SUNUCU = "Kabin konumu hazır değil — kabin işaretleri bulunamadı.";
  const durumu = (gorunen: number, ek: object = {}) => ({
    var: false, gecerli: false, kaynak: null, hata: null, hataMetni: SUNUCU,
    isaret: { ...ISARET, gecerli: null, eylem: null, gorunen }, ...ek,
  });
  const satir = async (d: object) => {
    mockGet.mockResolvedValue(d);
    const e = render(<KabinKalibrasyonuKarti model="petri" />);
    const isaret = String((await e.findByTestId("kabin-kalibrasyonu-isaret-durum")).props.children);
    fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
    const servis = String(e.getByTestId("kabin-kalibrasyonu-durum").props.children);
    e.unmount();
    return { isaret, servis };
  };

  it("KRİTİK: işaretler görünüyor, konum kayıtlı değil → iki satır da 'konum henüz hesaplanmadı' + ne yapılacağı", async () => {
    const s = await satir(durumu(9));
    expect(s.isaret).toBe("Kabin işaretleri: 9 / 9 görünüyor · konum hazır değil — konum henüz hesaplanmadı. 'İşaretleri denetle'ye basın.");
    expect(s.servis).toBe("konum henüz hesaplanmadı. 'İşaretleri denetle'ye basın.");
    expect((await satir(durumu(1))).isaret).not.toContain("bulunamadı");
  });

  it("KARŞIT: hiç işaret görünmüyorsa ya da kalibrasyon dosyası bozuksa sunucunun nedeni AYNEN", async () => {
    expect(await satir(durumu(0))).toEqual({ isaret: expect.stringContaining(SUNUCU), servis: SUNUCU });
    const bozuk = "Kalibrasyon dosyası okunamadı.";
    expect(await satir(durumu(9, { hata: "bozuk", hataMetni: bozuk }))).toEqual({ isaret: expect.stringContaining(bozuk), servis: bozuk });
  });
});
