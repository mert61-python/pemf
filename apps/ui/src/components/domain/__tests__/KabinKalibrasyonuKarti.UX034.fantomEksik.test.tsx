// Author: mertaygn, cglrgrkn
/**
 * UX-034 (istem 136B G5-AI; AYRI commit, mercek B): fantom kalınlığı girilmeden "Hazırlığı Başlat" → hazırlık 120 sn bekleyip
 * nedeni (iki kez) görünüm dışında yazıyordu, "Kabin kalibrasyonu bölümünden girin" diyordu ama alan kapalı "Örnek ayarları ▸"
 * katındaydı (+7 tık). SONRA (kart kolu): fantom modelinde geçerli kalibrasyon + kalınlık yok → uyarı satırı, "Örnek ayarları"
 * katı KENDİLİĞİNDEN açık, ebeveyne `onFantomEksik(true)` (AI Pro "Hazırlığı Başlat"ı kapatır — panel testi ayrı). Petride YOK.
 */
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

const KARE = {
  kareKimligi: "k1",
  genislik: 1920,
  yukseklik: 1080,
  image_base64: "QUJD",
  plaka: { bulundu: true, kuyuSayisi: 24, kareSayisi: 3, metin: null },
};
const yakin = () => new Date(Date.now() - 2 * 3600 * 1000).toISOString().slice(0, 19);
const ISARET = { gecerli: true, neden: null, eylem: null, gorunen: 8, toplam: 9, rmsPx: 5.1, zaman: "2026-12-03T22:00:00", sonOynama: null, kalite: null };
const HAZIR = {
  var: true, gecerli: true, kaynak: "isaret", tarih: "2026-12-03T22:00:00+0300", isaret: ISARET, olculenLensTabanCm: 38.8, tabanYukseltmesiCm: 1.5,
  kameraAdi: "FHD Camera", kameraVidPid: "VID_1BCF&PID_28C4", gorusAlani: { on: 4, arka: 2.5, sol: 0, sag: 0 }, sahneDenetimi: false,
  fantom: { kalinlikCm: 3, tumorDerinligiCm: 1, boyCm: [10, 8] },
};

beforeEach(() => {
  mockGet.mockReset().mockResolvedValue(HAZIR);
  mockPost.mockReset().mockImplementation(async (yol: string) => {
    if (yol === "/ai/pro/kalibrasyon/kare") return KARE;
    if (yol === "/ai/pro/kalibrasyon/dogrula") return { farkCm: [0.4, null, null, null], merkezFarkCm: 0.4, gecti: true, esikCm: 1 };
    if (yol === "/ai/pro/kalibrasyon/sahne-yenile") return { durum: HAZIR, kaymaPx: 3 };
    if (yol === "/ai/pro/kalibrasyon/taban") return { durum: { ...HAZIR, tabanYukseltmesiCm: 2 } };
    if (yol === "/ai/pro/kalibrasyon/fantom") return { durum: HAZIR };
    return null;
  });
});
afterEach(async () => {
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

async function ekran(model: "petri" | "fantom", onFantomEksik?: (e: boolean) => void) {
  const e = render(<KabinKalibrasyonuKarti model={model} onFantomEksik={onFantomEksik} />);
  await e.findByTestId("kabin-kalibrasyonu-isaret-durum");
  return e;
}

it("fantom + kalınlık YOK → uyarı, Örnek ayarları kendiliğinden açık (fantom kutuları erişilir), onFantomEksik(true)", async () => {
  mockGet.mockResolvedValue({ ...HAZIR, fantom: { kalinlikCm: null, tumorDerinligiCm: null, boyCm: null } });
  const bildir = jest.fn();
  const e = await ekran("fantom", bildir);
  await waitFor(() => expect(e.queryByTestId("kabin-kalibrasyonu-fantom-eksik")).not.toBeNull());
  expect(e.queryByText("⚠ Fantom kalınlığını girin — AI Pro hazırlığı kalınlık olmadan başlamaz (aşağıda, Örnek ayarları). Tümör derinliği boşsa 0 (yüzey) sayılır.")).not.toBeNull();
  expect(e.queryByTestId("kabin-kalibrasyonu-numune")).not.toBeNull();
  expect(bildir).toHaveBeenLastCalledWith(true);
});

it("fantom + kalınlık 0 da eksik sayılır", async () => {
  mockGet.mockResolvedValue({ ...HAZIR, fantom: { kalinlikCm: 0, tumorDerinligiCm: null, boyCm: null } });
  const bildir = jest.fn();
  const e = await ekran("fantom", bildir);
  await waitFor(() => expect(bildir).toHaveBeenLastCalledWith(true));
  expect(e.queryByTestId("kabin-kalibrasyonu-fantom-eksik")).not.toBeNull();
});

it("KARŞIT: fantom kalınlığı VAR → uyarı yok, kat KAPALI, onFantomEksik(false)", async () => {
  const bildir = jest.fn();
  const e = await ekran("fantom", bildir);
  await waitFor(() => expect(bildir).toHaveBeenCalled());
  expect(bildir).toHaveBeenLastCalledWith(false);
  expect(e.queryByTestId("kabin-kalibrasyonu-fantom-eksik")).toBeNull();
  expect(e.queryByTestId("kabin-kalibrasyonu-numune")).toBeNull();
});

it("KARŞIT: petri modelinde fantom ayarı aranmaz", async () => {
  mockGet.mockResolvedValue({ ...HAZIR, fantom: { kalinlikCm: null, tumorDerinligiCm: null, boyCm: null } });
  const bildir = jest.fn();
  const e = await ekran("petri", bildir);
  await waitFor(() => expect(bildir).toHaveBeenCalled());
  expect(bildir).toHaveBeenLastCalledWith(false);
  expect(e.queryByTestId("kabin-kalibrasyonu-fantom-eksik")).toBeNull();
});

it("geri çağırma verilmeden de çalışır (uyarı + açık kat)", async () => {
  mockGet.mockResolvedValue({ ...HAZIR, fantom: { kalinlikCm: null, tumorDerinligiCm: null, boyCm: null } });
  const e = await ekran("fantom");
  await waitFor(() => expect(e.queryByTestId("kabin-kalibrasyonu-fantom-eksik")).not.toBeNull());
});
