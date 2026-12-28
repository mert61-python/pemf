// Author: mertaygn, cglrgrkn
/**
 * SHP-4 (sahip 21-12, ÖNCELİKLİ: "bu şifre ne Allah aşkına, hiç kullanıcı dostu değil, veteriner bununla mı uğraşacak"): cihaz Wi-Fi
 * parolası Ana Ekran › Sistem Durumu'nda SÜREKLİ yazılı duruyordu (16 karakter rastgele). Artık: (3) satır yerine "Telefonu bu Wi-Fi'ye
 * bağla" düğmesi — parola düğmeye basılmadan GÖRÜNMEZ; basınca (1) KAREKOD ("telefonun kamerasıyla okutun"; yalnız cihazın kendi ekranına
 * açık uç `/gateway/hotspot-karekod`, `backend/server/tests/test_SHP4_…`) + (2) elle yazmak için OKUNUR parola. Telefon zaten bağlıysa (uygulama telefonda
 * ve cihaza bağlı) gerek olmadığını söyler. GEÇ GELEN VERİ: parola sonraki yoklamada gelir ya da değişir (2.4.2 parolasının göçü) →
 * düğme o an çizilir, açık kutunun karekodu YENİDEN alınır. Hotspot kapalıyken düğme yok. Düğme ≥ 44 px. TR + EN.
 */
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { StyleSheet, type ViewStyle } from "react-native";
import i18n from "i18next";
import { touch } from "@/theme/tokens";

let mockOS = "web";
let mockWs = true;
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  Object.defineProperty(RN.Platform, "OS", { get: () => mockOS, configurable: true });
  return RN;
});
const mockGet = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockGet(...a) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { mqtt: "devre_disi", gateway: "online", stm: "online", espEtkin: false }, wsConnected: mockWs }),
}));

import { GatewayStatusPanel } from "@/components/domain/GatewayStatusPanel";

const TEMEL = { mqttConnected: false, brokerRunning: false, bridgeConnected: false, networkOnline: true, hotspotActive: true };
const P1 = "kedi-limon-bulut-elma-defne-47";
const P2 = "bakkal-resim-prizma-orak-fidan-22";
const CIHAZ = (parola: string | null) => ({ ...TEMEL, hotspotSsid: parola ? "PEMF-Gateway" : null, hotspotParola: parola, hotspotParolaBekliyor: !parola });
const KAREKOD = (n: number) => ({ karekod: `data:image/png;base64,KAREKOD${n}` });
const DUGME = "sistem-durumu-wifi-bagla";
const PAROLA_ID = "sistem-durumu-hotspot-parola";
const KAREKOD_ID = "sistem-durumu-wifi-karekod";
const TELEFON_ID = "sistem-durumu-wifi-telefon-bagli";

/** `/gateway/status` → durumlar sırayla (sonuncusu kalır); `/gateway/hotspot-karekod` → karekodlar sırayla. */
function kur(durumlar: unknown[], karekodlar: unknown[] = [KAREKOD(1)]) {
  let d = 0;
  let k = 0;
  mockGet.mockReset().mockImplementation((yol: string) => {
    if (yol === "/gateway/hotspot-karekod") return Promise.resolve(karekodlar[Math.min(k++, karekodlar.length - 1)]);
    return Promise.resolve(durumlar[Math.min(d++, durumlar.length - 1)]);
  });
}
const karekodCagrisi = () => mockGet.mock.calls.filter((c) => c[0] === "/gateway/hotspot-karekod");

beforeEach(() => {
  mockOS = "web";
  mockWs = true;
});
afterEach(async () => {
  jest.useRealTimers();
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

test.each([
  ["tr", "Telefonu bu Wi-Fi'ye bağla"],
  ["en", "Connect a phone to this Wi-Fi"],
])("KRİTİK SHP-4: cihaz ekranında parola SATIRI YOK, yerine düğme — parola basılmadan GÖRÜNMEZ, karekod İSTENMEZ (%s)", async (dil, dugme) => {
  await act(async () => {
    await i18n.changeLanguage(dil);
  });
  kur([CIHAZ(P1)]);
  const ekran = render(<GatewayStatusPanel />);
  await waitFor(() => expect(ekran.queryByText(dugme)).not.toBeNull());
  expect(ekran.queryByTestId(PAROLA_ID)).toBeNull();
  expect(ekran.queryByText(new RegExp(P1))).toBeNull();
  expect(karekodCagrisi()).toHaveLength(0);
  expect(ekran.getByTestId(DUGME).props.accessibilityState).toEqual({ expanded: false });
});

test.each([
  [
    "tr",
    "Telefonun kamerasıyla bu karekodu okutun; telefon ağa kendisi bağlanır.",
    `Elle yazmak için: ağ PEMF-Gateway · parola ${P1} (bu cihaza özel)`,
    "Gizle",
    "Cihaz Wi-Fi'si karekodu",
  ],
  [
    "en",
    "Scan this QR code with the phone's camera; the phone joins the network by itself.",
    `To type it by hand: network PEMF-Gateway · password ${P1} (unique to this device)`,
    "Hide",
    "Device Wi-Fi QR code",
  ],
])("KRİTİK SHP-4: düğmeye basınca KAREKOD + yönerge + elle yazmak için okunur parola; yeniden basınca gizlenir (%s)", async (dil, yonerge, elle, gizle, etiket) => {
  await act(async () => {
    await i18n.changeLanguage(dil);
  });
  kur([CIHAZ(P1)]);
  const ekran = render(<GatewayStatusPanel />);
  await waitFor(() => expect(ekran.queryByTestId(DUGME)).not.toBeNull());
  await act(async () => {
    fireEvent.press(ekran.getByTestId(DUGME));
  });
  await waitFor(() => expect(ekran.queryByTestId(KAREKOD_ID)).not.toBeNull());
  expect(karekodCagrisi()).toEqual([["/gateway/hotspot-karekod", null, { silent: true }]]);
  const resim = ekran.getByTestId(KAREKOD_ID);
  expect(resim.props.source).toEqual({ uri: "data:image/png;base64,KAREKOD1" });
  expect(resim.props.accessibilityLabel).toBe(etiket);
  expect(ekran.queryByText(yonerge)).not.toBeNull();
  expect(ekran.queryByText(elle)).not.toBeNull();
  expect(ekran.getByTestId(PAROLA_ID).props.selectable).toBe(true);
  expect(ekran.getByTestId(DUGME).props.accessibilityState).toEqual({ expanded: true });
  expect(ekran.queryByText(gizle)).not.toBeNull();
  await act(async () => {
    fireEvent.press(ekran.getByTestId(DUGME));
  });
  expect(ekran.queryByTestId(KAREKOD_ID)).toBeNull();
  expect(ekran.queryByTestId(PAROLA_ID)).toBeNull();
});

test.each([
  ["tr", "Karekod gösterilemedi — parolayı aşağıdan elle yazın."],
  ["en", "The QR code could not be shown — type the password below by hand."],
])("SHP-4: karekod alınamazsa (eski backend / hata) nedeni söyler, okunur parola YİNE görünür (%s)", async (dil, beklenen) => {
  await act(async () => {
    await i18n.changeLanguage(dil);
  });
  kur([CIHAZ(P1)], [null]);
  const ekran = render(<GatewayStatusPanel />);
  await waitFor(() => expect(ekran.queryByTestId(DUGME)).not.toBeNull());
  await act(async () => {
    fireEvent.press(ekran.getByTestId(DUGME));
  });
  await waitFor(() => expect(ekran.queryByText(beklenen)).not.toBeNull());
  expect(ekran.queryByTestId(KAREKOD_ID)).toBeNull();
  expect(ekran.queryByText(new RegExp(P1))).not.toBeNull();
});

test("KRİTİK SHP-4 GEÇ GELEN VERİ: parola sonra gelir → düğme çizilir; açıkken parola DEĞİŞİRSE (göç) karekod YENİDEN alınır, aynı kalırsa alınmaz", async () => {
  jest.useFakeTimers();
  kur([CIHAZ(null), CIHAZ(P1), CIHAZ(P2), CIHAZ(P2)], [KAREKOD(1), KAREKOD(2)]);
  const ekran = render(<GatewayStatusPanel />);
  await act(async () => {});
  expect(ekran.queryByTestId(DUGME)).toBeNull();
  const yokla = () =>
    act(async () => {
      jest.advanceTimersByTime(8000);
      await Promise.resolve();
    });
  await yokla();
  expect(ekran.queryByTestId(DUGME)).not.toBeNull();
  await act(async () => {
    fireEvent.press(ekran.getByTestId(DUGME));
  });
  await act(async () => {});
  expect(ekran.getByTestId(KAREKOD_ID).props.source).toEqual({ uri: "data:image/png;base64,KAREKOD1" });
  await yokla();
  await act(async () => {});
  expect(karekodCagrisi()).toHaveLength(2);
  expect(ekran.getByTestId(KAREKOD_ID).props.source).toEqual({ uri: "data:image/png;base64,KAREKOD2" });
  expect(ekran.queryByText(new RegExp(P2))).not.toBeNull();
  expect(ekran.queryByText(new RegExp(P1))).toBeNull();
  await yokla();
  await act(async () => {});
  expect(karekodCagrisi()).toHaveLength(2);
});

test("SHP-4 YARIŞ: ESKİ parolanın karekod yanıtı yenisinden SONRA gelirse yeni karekodun ÜSTÜNE yazılmaz", async () => {
  jest.useFakeTimers();
  let eskiyiCoz: (v: unknown) => void = () => undefined;
  const eski = new Promise((r) => {
    eskiyiCoz = r;
  });
  const durumlar = [CIHAZ(P1), CIHAZ(P2)];
  let d = 0;
  let k = 0;
  mockGet.mockReset().mockImplementation((yol: string) => {
    if (yol === "/gateway/hotspot-karekod") return k++ === 0 ? eski : Promise.resolve(KAREKOD(2));
    return Promise.resolve(durumlar[Math.min(d++, durumlar.length - 1)]);
  });
  const ekran = render(<GatewayStatusPanel />);
  await act(async () => {});
  await act(async () => {
    fireEvent.press(ekran.getByTestId(DUGME));
  });
  await act(async () => {
    jest.advanceTimersByTime(8000);
    await Promise.resolve();
  });
  await act(async () => {});
  expect(ekran.getByTestId(KAREKOD_ID).props.source).toEqual({ uri: "data:image/png;base64,KAREKOD2" });
  await act(async () => {
    eskiyiCoz(KAREKOD(1));
    await Promise.resolve();
  });
  expect(ekran.getByTestId(KAREKOD_ID).props.source).toEqual({ uri: "data:image/png;base64,KAREKOD2" });
});

test("SHP-4: hotspot KAPALIYKEN düğme ve parola YOK (bağlanılacak ağ yok)", async () => {
  kur([{ ...CIHAZ(P1), hotspotActive: false }]);
  const ekran = render(<GatewayStatusPanel />);
  await waitFor(() => expect(mockGet).toHaveBeenCalled());
  await act(async () => {});
  expect(ekran.queryByTestId(DUGME)).toBeNull();
  expect(ekran.queryByText(new RegExp(P1))).toBeNull();
});

test.each([
  ["tr", "Bu telefon cihaza zaten bağlı — Wi-Fi'ye ayrıca bağlamanız gerekmez."],
  ["en", "This phone is already connected to the device — no need to join the Wi-Fi separately."],
])("KRİTİK SHP-4: telefonda (uygulama cihaza bağlı) Wi-Fi'ye bağlanmanın GEREKMEDİĞİNİ söyler; düğme yok (%s)", async (dil, beklenen) => {
  await act(async () => {
    await i18n.changeLanguage(dil);
  });
  mockOS = "android";
  kur([{ ...TEMEL, hotspotSsid: null, hotspotParola: null, hotspotParolaBekliyor: false }]);
  const ekran = render(<GatewayStatusPanel />);
  await waitFor(() => expect(ekran.queryByText(beklenen)).not.toBeNull());
  expect(ekran.getByTestId(TELEFON_ID)).toBeTruthy();
  expect(ekran.queryByTestId(DUGME)).toBeNull();
});

test("KARŞIT SHP-4: telefon bağlı DEĞİLSE ya da tarayıcıda (LAN) 'zaten bağlı' DENMEZ", async () => {
  mockOS = "ios";
  mockWs = false;
  kur([{ ...TEMEL }]);
  const ekran = render(<GatewayStatusPanel />);
  await waitFor(() => expect(mockGet).toHaveBeenCalled());
  await act(async () => {});
  expect(ekran.queryByTestId(TELEFON_ID)).toBeNull();
  ekran.unmount();
  mockOS = "web";
  mockWs = true;
  const web = render(<GatewayStatusPanel />);
  await act(async () => {});
  expect(web.queryByTestId(TELEFON_ID)).toBeNull();
  expect(web.queryByTestId(DUGME)).toBeNull();
});

test("SHP-4: düğme dokunma hedefi ≥ touch.min (44 px) yükseklik", async () => {
  kur([CIHAZ(P1)]);
  const ekran = render(<GatewayStatusPanel />);
  await waitFor(() => expect(ekran.queryByTestId(DUGME)).not.toBeNull());
  const s = StyleSheet.flatten(ekran.getByTestId(DUGME).props.style as ViewStyle) as ViewStyle;
  expect(Number(s.minHeight)).toBeGreaterThanOrEqual(touch.min);
});

test("KRİTİK INC-E-10: 'bu karekodu okutun' yönergesi YALNIZ karekod varken — yüklenirken ve alınamadığında YOK", async () => {
  let birak: (v: unknown) => void = () => {};
  const bekleyen = new Promise((c) => {
    birak = c;
  });
  mockGet.mockReset().mockImplementation((yol: string) =>
    yol === "/gateway/hotspot-karekod" ? bekleyen : Promise.resolve(CIHAZ(P1)),
  );
  const YONERGE = i18n.t("ayarlar.sistemDurumu.wifiKarekodYonerge"); // METİNLE (test kimliğiyle değil — eski kodda kimlik yoktu)
  const ekran = render(<GatewayStatusPanel />);
  await waitFor(() => expect(ekran.queryByTestId(DUGME)).not.toBeNull());
  await act(async () => {
    fireEvent.press(ekran.getByTestId(DUGME));
  });
  expect(ekran.queryByText(YONERGE)).toBeNull(); // yükleniyor
  await act(async () => birak(null));
  expect(ekran.queryByTestId("sistem-durumu-wifi-karekod-yok")).not.toBeNull();
  expect(ekran.queryByText(YONERGE)).toBeNull(); // alınamadı → "okutun" demez
  expect(ekran.queryByTestId(PAROLA_ID)).not.toBeNull(); // elle yazma yolu yine var
});

test("KARŞIT INC-E-10: karekod gelince yönerge karekodla BİRLİKTE çizilir", async () => {
  kur([CIHAZ(P1)]);
  const ekran = render(<GatewayStatusPanel />);
  await waitFor(() => expect(ekran.queryByTestId(DUGME)).not.toBeNull());
  await act(async () => {
    fireEvent.press(ekran.getByTestId(DUGME));
  });
  await waitFor(() => expect(ekran.queryByTestId(KAREKOD_ID)).not.toBeNull());
  expect(ekran.queryByTestId("sistem-durumu-wifi-karekod-yonerge")).not.toBeNull();
});
