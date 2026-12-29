// Author: mertaygn, cglrgrkn
/**
 * SHP-2 (sahip 21-12, telefon ekranı): ertelenmiş güncellemenin bandı ("Telefon sürümü eski: 2.4.1 → 2.4.2") yalnız bilgi veriyordu;
 * güncellemek için uygulamayı kapatıp açmak gerekiyordu. İstenen: bandın altında "Güncelle" → `mobileUpdate.ts` indirme / kurulum
 * akışı (MobileUpdateBanner ile AYNI ilerleme + hata yolu — ortak kanca `useApkUpdate`).
 *
 * KALIR (pazarlık edilemez): donanım çalışırken bant YOK · güncelleme ZORUNLU DEĞİL (kapat düğmesi durur) · internet yoksa SESSİZ ·
 * kurulum seans sürerken AÇILMAZ (kancanın seans kapısı). Çift bant YOK: "Güncelle" kurulum ertelemesini kaldırır ama kapı ertelemesi
 * (`atlandiMi`) sürer → MobileUpdateBanner susar, ilerlemeyi bu bant gösterir.
 */
import React from "react";
import { StyleSheet } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

let mockSnapshot: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnapshot, haveRealData: true }),
}));
jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
}));
jest.mock("expo-constants", () => ({ default: { expoConfig: { version: "2.4.1" } } }));

let mockSeans: unknown = { is_active: false };
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(async () => mockSeans) }));

let mockIndir: (s: unknown, ilerleme: (o: number) => void) => Promise<unknown> = async () => ({ ok: true, dosyaUri: "file:///a.apk" });
let mockKurulum = "acildi";
const mockKurulumuBaslat = jest.fn(async () => mockKurulum);
const mockErtelemeKaldir = jest.fn();
jest.mock("@/services/mobileUpdate", () => ({
  guncellemeVarMi: jest.fn(async () => ({ varMi: true, surum: { version: "2.4.2", versionCode: 47, url: "u", sha256: "s", size: 128_000_000 } })),
  atlandiMi: jest.fn(() => true),
  mevcutVersionCode: jest.fn(() => 46),
  apkIndir: (s: unknown, i: (o: number) => void) => mockIndir(s, i),
  kurulumuBaslat: (...a: unknown[]) => mockKurulumuBaslat(...(a as [])),
  kurulumErtelendiMi: jest.fn(() => false),
  kurulumErtelemesiniKaldir: (...a: unknown[]) => mockErtelemeKaldir(...(a as [])),
}));

import { VersionGapBanner } from "@/components/domain/VersionGapBanner";

function kur(seans = false) {
  mockSnapshot = { activeTreatment: { isActive: seans } };
  return render(<VersionGapBanner />);
}

/**
 * İlk çizim beklemesi. Dosyanın İLK testi modülleri soğuk yükler; yükte (işlemci %90+, JEST_ISCI 1) bandın görünmesi varsayılan
 * 1 sn'yi aştı (R243 G3-2 ölçümü: 3,2 sn; tek başına 0,5 sn). Bekleme yalnız "bant göründü mü"dür; davranış beklentileri DEĞİŞMEZ.
 */
const ILK_CIZIM = { timeout: 10_000 };

beforeEach(() => {
  mockSeans = { is_active: false };
  mockKurulum = "acildi";
  mockIndir = async () => ({ ok: true, dosyaUri: "file:///a.apk" });
  mockKurulumuBaslat.mockClear();
  mockErtelemeKaldir.mockClear();
});

it("KRITIK SHP-2: ertelenmiş güncelleme bandında 'Güncelle' VAR → indirir, ilerlemeyi gösterir, kurulumu açar", async () => {
  let ilerle: (o: number) => void = () => {};
  let bitir: (v: unknown) => void = () => {};
  mockIndir = (_s, i) => {
    ilerle = i;
    return new Promise((coz) => (bitir = coz));
  };
  const { queryByText, queryByLabelText } = kur();
  await waitFor(() => expect(queryByText("Güncelle")).not.toBeNull(), ILK_CIZIM);
  const dugme = queryByText("Güncelle")!;
  expect(queryByText(/2\.4\.1.*2\.4\.2/)).not.toBeNull();
  await act(async () => {
    fireEvent.press(dugme);
    await Promise.resolve();
  });
  expect(mockErtelemeKaldir).toHaveBeenCalledWith(47);
  const saat = jest.spyOn(Date, "now").mockReturnValue(1_000_000);
  await act(async () => ilerle(0.5));
  // İndirme sürerken: yüzde + MB görünür; "Güncelle" ve kapat (X) gizli (MobileUpdateBanner ile aynı).
  expect(queryByText(/İndiriliyor… %50 · 64 \/ 128 MB$/)).not.toBeNull();
  // 5 sn sonra hız ölçülür → kalan süre de yazılır (MobileUpdateBanner ile aynı ETA).
  saat.mockReturnValue(1_005_000);
  await act(async () => ilerle(0.6));
  expect(queryByText(/İndiriliyor… %60 · 77 \/ 128 MB · \S/)).not.toBeNull();
  saat.mockRestore();
  expect(queryByText("Güncelle")).toBeNull();
  expect(queryByLabelText("Sürüm bildirimini kapat")).toBeNull();
  await act(async () => {
    bitir({ ok: true, dosyaUri: "file:///a.apk" });
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(mockKurulumuBaslat).toHaveBeenCalledWith("file:///a.apk");
  expect(queryByText(/Kurulum başlatıldı/)).not.toBeNull();
  // Kurulum bir kez açıldıysa ikinci dokunuş yeniden İNDİRMEZ — düğme "Kur" der.
  expect(queryByText("Kur")).not.toBeNull();
  expect(queryByLabelText("Sürüm bildirimini kapat")).toBeTruthy();
});

it("KRITIK INC-C-13: 'Güncelle' dokunma hedefi tabanlı (≥ 44 px, varsayılan jest cihazı) — ölçek: VersionGapBanner.INCC19.scale (320 dp)", async () => {
  // Kaynak kapısı `frontend/ui/tests/test_touch_target_gate.py` yalnız `styles.X` adını çözer; bu test tabanı ÇİZİLEN düğmede ölçer
  // (stil nesnesinin adından bağımsız). Taban kalkarsa ikisi birlikte kırmızı.
  const { findByLabelText } = kur();
  const dugme = await findByLabelText("Sürüm 2.4.2 güncellemesini indir ve kur", {}, ILK_CIZIM);
  // Taban hiç yoksa (minHeight undefined) da ASSERT ile düşer (matcher hatası değil).
  const { minHeight } = StyleSheet.flatten(dugme.props.style);
  expect(typeof minHeight === "number" ? minHeight : 0).toBeGreaterThanOrEqual(44);
});

it("KRITIK SHP-2: indirme eksik kalırsa HATA yolu (MobileUpdateBanner ile aynı metin) — 'Güncelle' yeniden denemeye açık", async () => {
  mockIndir = async () => ({ ok: false, hata: "boyut" });
  const { queryByText } = kur();
  await waitFor(() => expect(queryByText("Güncelle")).not.toBeNull(), ILK_CIZIM);
  const dugme = queryByText("Güncelle")!;
  await act(async () => {
    fireEvent.press(dugme);
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(queryByText("İndirme eksik kaldı. Bağlantınızı kontrol edip tekrar deneyin.")).not.toBeNull();
  expect(queryByText("Güncelle")).not.toBeNull();
  expect(mockKurulumuBaslat).not.toHaveBeenCalled();
});

it("KRITIK SHP-2: indirildi ama cihazda seans sürüyor → kurulum AÇILMAZ, bant nedenini söyler", async () => {
  mockSeans = { is_active: true };
  const { queryByText } = kur();
  await waitFor(() => expect(queryByText("Güncelle")).not.toBeNull(), ILK_CIZIM);
  const dugme = queryByText("Güncelle")!;
  await act(async () => {
    fireEvent.press(dugme);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(mockKurulumuBaslat).not.toHaveBeenCalled();
  expect(queryByText(/cihazda seans sürüyor ya da bobin çalışıyor/)).not.toBeNull();
});

it("SHP-2 KALIR: donanım çalışırken 'Güncelle'li bant da GÖSTERİLMEZ", async () => {
  const { toJSON, queryByText } = kur(true);
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(queryByText("Güncelle")).toBeNull();
  expect(toJSON()).toBeNull();
});
