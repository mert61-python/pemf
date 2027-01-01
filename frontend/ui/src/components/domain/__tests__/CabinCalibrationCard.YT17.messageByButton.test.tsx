// Author: mertaygn, cglrgrkn
/**
 * YT-17 (2.4.5 büyük deneme): «Örnek tabanı › Uygula»ya basılınca «kaydedildi» iletisi kartın en dibinde, fantom bölümünün altında çıkıyordu;
 * 1366 × 768'de ekranın altında kalıyor, düğme çalışmıyor gibi görünüyordu. SÖZLEŞME: ileti (başarı ya da hata) basılan düğmenin bölümünde,
 * düğmenin hemen üstünde / altında çizilir ve TEKTİR. O bölüm artık ekranda değilse kaybolmaz, kartın genel yerinde (örnek ayarlarının üstünde) kalır.
 * Aynı denemenin ikinci bulgusu: Servis'teki «Kalibre et»in kamera hatası, sihirbaz «Kapat»ılınca arkadaki kartta yeniden çıkıyordu (düğmenin
 * sonucu gibi). Pencere açılınca ve kapanınca önceki ileti silinir; sihirbazın adımı yalnız kendi iletisini gösterir.
 */
import { act, fireEvent, render, within } from "@testing-library/react-native";

jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  KAMERA_TIMEOUT_MS: 120000,
  AI_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
const mockPost = jest.fn();

import { CabinCalibrationCard, ISARET_KARE_TAZE_MS } from "@/components/domain/CabinCalibrationCard";
import { ScrollToProvider } from "@/context/ScrollToContext";

const ISARET = { gecerli: true, neden: null, eylem: null, gorunen: 9, toplam: 9, rmsPx: 5.1, zaman: "2027-01-01T05:00:00", sonOynama: null, kalite: null };
const HAZIR = {
  var: true, gecerli: true, kaynak: "isaret", tarih: "2027-01-01T05:00:00+0300", isaret: ISARET, olculenLensTabanCm: 38.4, tabanYukseltmesiCm: 0,
  gorusAlani: { on: 4, arka: 2.5, sol: 0, sag: 0 }, fantom: { kalinlikCm: 3, tumorDerinligiCm: 1, boyCm: [10, 8] },
};
const ORTULU = { ...HAZIR, isaret: { ...ISARET, gecerli: false, neden: "isaret_az", eylem: "SUNUCU: işaretler kapalı", gorunen: 2 } };
const MESAJ = "kabin-kalibrasyonu-mesaj";
const KARE = { image_base64: "QUJD", kareBoyutu: [1920, 1080] };
type Secenek = { onHttpError?: (s: number, d: string | undefined, g: unknown) => void };

let dusen: string | null = null;
beforeEach(() => {
  jest.useFakeTimers();
  dusen = null;
  mockGet.mockReset().mockResolvedValue(HAZIR);
  mockPost.mockReset().mockImplementation(async (yol: string, _b: unknown, _t: unknown, s: Secenek) => {
    if (dusen && yol.endsWith(dusen)) {
      s.onHttpError?.(422, "SUNUCU: kaydedilmedi", null);
      return null;
    }
    if (yol.endsWith("/taban")) return { durum: { ...HAZIR, tabanYukseltmesiCm: 2 } };
    if (yol.endsWith("/fantom")) return { durum: HAZIR };
    if (yol.endsWith("/isaret")) return { isaret: { gecerli: true, yazildi: true, eylem: null }, ...KARE, durum: HAZIR };
    return null;
  });
});
afterEach(() => jest.useRealTimers());

type Ekran = ReturnType<typeof render>;
async function kart(durum: unknown = HAZIR, ayarlarAcik = true) {
  mockGet.mockResolvedValue(durum);
  const e = render(<CabinCalibrationCard model="fantom" />);
  await act(async () => {});
  fireEvent(e.getByTestId("kabin-kalibrasyonu"), "layout", { nativeEvent: { layout: { width: 600, height: 900, x: 0, y: 0 } } });
  if (ayarlarAcik) fireEvent.press(e.getByTestId("kabin-kalibrasyonu-numune-ac"));
  return e;
}
const bas = (e: Ekran, ad: string) =>
  act(async () => {
    jest.advanceTimersByTime(1000); // düğme art arda basışı yok sayar
    fireEvent.press(e.getByTestId(`kabin-kalibrasyonu-${ad}`));
  });
/** Ekrandaki sıra (yukarıdan aşağı); yoksa -1. */
const yer = (e: Ekran, ad: string) => JSON.stringify(e.toJSON()).indexOf(`"testID":"kabin-kalibrasyonu-${ad}"`);
const sirali = (e: Ekran, ...adlar: string[]) => {
  const y = adlar.map((a) => yer(e, a));
  expect(y).not.toContain(-1);
  expect(y).toEqual([...y].sort((a, b) => a - b));
};

it.each([
  ["taban", "taban-uygula", "Taban yüksekliği kaydedildi (yükseltme 2,0 cm).", "taban-uzaklik"],
  ["fantom", "fantom-kaydet", "Fantom ayarı kaydedildi.", "fantom-en"],
])("KRİTİK YT-17 %s: kayıt iletisi kendi bölümünde, düğmenin üstünde; sunucunun hatası da orada", async (bolum, dugme, tamam, sonKutu) => {
  const e = await kart();
  for (const beklenen of [tamam, "SUNUCU: kaydedilmedi"]) {
    await bas(e, dugme);
    expect(e.getAllByTestId(MESAJ)).toHaveLength(1);
    expect(within(e.getByTestId(`kabin-kalibrasyonu-${bolum}`)).getByTestId(MESAJ).props.children).toBe(beklenen);
    sirali(e, ...(bolum === "taban" ? [bolum, "mesaj", sonKutu, dugme] : [bolum, sonKutu, "mesaj", dugme]));
    dusen = `/${bolum}`;
  }
});

it("KRİTİK YT-17: işaret denetiminin iletisi düğmenin altında, kamera karesinin ve açık örnek ayarlarının üstünde", async () => {
  const e = await kart(ORTULU);
  await bas(e, "isaret-denetle");
  expect(e.getAllByTestId(MESAJ)).toHaveLength(1);
  sirali(e, "isaret-denetle", "mesaj", "isaret-kare", "numune");
});

it("YT-17: bölüm ekrandan kalkınca ileti kaybolmaz — örnek ayarları kapanınca ve kare eskiyince genel yerde, tek", async () => {
  const e = await kart(ORTULU);
  await bas(e, "isaret-denetle");
  mockGet.mockResolvedValue(HAZIR);
  await act(async () => { jest.advanceTimersByTime(ISARET_KARE_TAZE_MS + 1); });
  expect(e.queryByTestId("kabin-kalibrasyonu-isaret-denetle")).toBeNull(); // denetim geçerli, karesi eskidi → bölüm kapandı
  expect(e.getAllByTestId(MESAJ)).toHaveLength(1);
  sirali(e, "mesaj", "numune");
  await bas(e, "taban-uygula");
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-numune-ac"));
  expect(e.queryByTestId("kabin-kalibrasyonu-taban")).toBeNull();
  expect(e.getAllByTestId(MESAJ)).toHaveLength(1);
});

it("YT-17: fantom iletisi petriye geçince genel yerde kalır", async () => {
  const e = await kart();
  await bas(e, "fantom-kaydet");
  e.rerender(<CabinCalibrationCard model="petri" />);
  expect(e.queryByTestId("kabin-kalibrasyonu-fantom")).toBeNull();
  expect(e.getAllByTestId(MESAJ)).toHaveLength(1);
});

it("YT-17: Doğrula'nın kare hatası kendi bölümünün altında, açık örnek ayarlarının üstünde", async () => {
  dusen = "/kare";
  const e = await kart({ ...HAZIR, eski: true, eskiTarih: "2027-01-01T04:00:00" });
  await bas(e, "dogrula-baslat");
  expect(e.getByTestId(MESAJ).props.children).toBe("SUNUCU: kaydedilmedi");
  sirali(e, "dogrula-baslat", "mesaj", "numune");
});

it("YT-17: yeni eyleme basılınca önceki ileti hemen kalkar ve yenisi önceki bölümde değil kendi yerinde çıkar", async () => {
  dusen = "/taban";
  const e = await kart({ ...HAZIR, eski: true, eskiTarih: "2027-01-01T04:00:00" });
  await bas(e, "taban-uygula");
  expect(within(e.getByTestId("kabin-kalibrasyonu-taban")).getByTestId(MESAJ)).toBeTruthy();
  let bitir: () => void = () => {};
  mockPost.mockImplementation((_y: string, _b: unknown, _t: unknown, s: Secenek) => new Promise((r) => {
    bitir = () => { s.onHttpError?.(503, "SUNUCU: kamera yok", null); r(null); };
  }));
  await bas(e, "dogrula-baslat");
  expect(e.queryByTestId(MESAJ)).toBeNull(); // kare alınırken eski ileti yazmaz
  await act(async () => { bitir(); });
  expect(within(e.getByTestId("kabin-kalibrasyonu-taban")).queryByTestId(MESAJ)).toBeNull();
  sirali(e, "dogrula-baslat", "mesaj", "numune");
});

it("YT-17 kurulum sihirbazı: işaret adımında ileti karenin üstünde, altlık adımında düğmenin üstünde; arkadaki kartta ikincisi yok", async () => {
  const e = await kart({ ...HAZIR, gecerli: false }, false);
  fireEvent.press(e.getByTestId("kabin-kurulum-ac"));
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  fireEvent(e.getByTestId("kabin-kurulum-isaret-govde"), "layout", { nativeEvent: { layout: { width: 600, height: 400, x: 0, y: 0 } } });
  await bas(e, "isaret-denetle");
  expect(e.getAllByTestId(MESAJ)).toHaveLength(1);
  sirali(e, "isaret-denetle", "mesaj", "isaret-kare");
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  expect(e.getByTestId("kabin-kurulum-adim-altlik")).toBeTruthy();
  expect(e.queryByTestId(MESAJ)).toBeNull(); // işaret adımının iletisi burada yazmaz
  await bas(e, "taban-uygula");
  expect(e.getAllByTestId(MESAJ)).toHaveLength(1);
  sirali(e, "taban", "mesaj", "taban-uygula");
  for (let n = 0; n < 2; n++) {
    await act(async () => { jest.advanceTimersByTime(1000); });
    fireEvent.press(e.getByTestId("kabin-kurulum-geri"));
  }
  expect(e.getByTestId("kabin-kurulum-adim-isaret")).toBeTruthy();
  expect(e.queryByTestId(MESAJ)).toBeNull(); // altlık adımının iletisi de burada
});

it("KRİTİK YT-17: Servis'teki hata, sihirbaza geçince ve «Kapat»a basınca başka yerde yeniden çıkmaz", async () => {
  dusen = "/kare";
  const e = await kart();
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-elle-ac"));
  await bas(e, "baslat");
  expect(within(e.getByTestId("kabin-servisi")).getByTestId(MESAJ).props.children).toBe("SUNUCU: kaydedilmedi"); // kendi penceresinde durur
  fireEvent.press(e.getByTestId("kabin-kurulum-yeniden"));
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  expect(e.getByTestId("kabin-kurulum-adim-isaret")).toBeTruthy();
  expect(e.queryByTestId(MESAJ)).toBeNull();
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kurulum-kapat")); });
  expect(e.queryByTestId("kabin-kurulum")).toBeNull();
  expect(e.queryByTestId(MESAJ)).toBeNull();
});

it("YT-17: karttaki ileti Servis penceresine, pencerenin iletisi kapanınca karta taşınmaz; seans başlayınca da silinir", async () => {
  const e = await kart();
  await bas(e, "taban-uygula");
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  expect(e.queryByTestId(MESAJ)).toBeNull();
  await bas(e, "devam-et"); // sahte sunucu boş döner: ileti yok
  dusen = "/sahne-yenile";
  await bas(e, "devam-et");
  expect(within(e.getByTestId("kabin-servisi")).getByTestId(MESAJ)).toBeTruthy();
  fireEvent.press(e.getByTestId("kabin-servisi-kapat"));
  expect(e.queryByTestId(MESAJ)).toBeNull();
  await bas(e, "taban-uygula");
  expect(e.getByTestId(MESAJ)).toBeTruthy();
  e.rerender(<CabinCalibrationCard model="fantom" kilitli />);
  e.rerender(<CabinCalibrationCard model="fantom" />);
  expect(e.queryByTestId(MESAJ)).toBeNull();
});

it("YT-17: ileti görünen parçanın dışındaysa sayfa ona gider — her basışta bir kez; pencere açıkken arkadaki sayfa oynamaz", async () => {
  const kaydir = jest.fn();
  const e = render(<ScrollToProvider value={kaydir}><CabinCalibrationCard model="fantom" /></ScrollToProvider>);
  await act(async () => {});
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-numune-ac"));
  expect(kaydir).not.toHaveBeenCalled();
  for (let n = 1; n <= 2; n++) {
    await bas(e, "taban-uygula"); // ikinci basışta aynı metin gelir
    expect(kaydir).toHaveBeenCalledTimes(n);
  }
  expect(kaydir).toHaveBeenLastCalledWith(expect.anything(), { ifHidden: true });
  dusen = "/sahne-yenile";
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  await bas(e, "devam-et");
  expect(e.getByTestId(MESAJ)).toBeTruthy();
  expect(kaydir).toHaveBeenCalledTimes(2);
});

it("YT-17: pencere kapandıktan SONRA gelen yanıtın iletisi kartta görünür (kaybolmaz)", async () => {
  const e = await kart();
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  let bitir: () => void = () => {};
  mockPost.mockImplementation((_y: string, _b: unknown, _t: unknown, s: Secenek) => new Promise((r) => {
    bitir = () => { s.onHttpError?.(503, "SUNUCU: geç yanıt", null); r(null); };
  }));
  await bas(e, "devam-et");
  fireEvent.press(e.getByTestId("kabin-servisi-kapat"));
  await act(async () => { bitir(); });
  expect(e.getByTestId(MESAJ).props.children).toBe("SUNUCU: geç yanıt");
  sirali(e, "mesaj", "numune");
});
