// Author: mertaygn, cglrgrkn
/**
 * AI Pro paneli, web (sunucu kamerası):
 *  BG56 — alan kalibrasyonu yokken sunucu nedeni ve çözümü yazıyor, panel "tekrar deneniyor" deyip bekletiyordu → sunucunun cümlesi şeritte.
 *  BG68 — X'ten sonra «Öneriyi göster» ~5 sn geç çıkıyordu → hemen; ret sonrası ekranda iz yoktu → "Öneri reddedildi …".
 *  BG73 — yeni hazırlık ilk ölçüme dek önceki hazırlığın iletisini gösteriyordu → "ilk ölçüm bekleniyor"; model kartı yanıt gelmeden "okunamadı" diyordu.
 *  BG75 — "Bulundu" beş kutuluk tek sırada "✓ B…" oluyordu → kutular alt satıra geçer.
 *  TG 12 — kamera kutusu ilk ölçülen genişlikte kalıyordu → her yerleşimde yeniden ölçülür.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockDurum: Record<string, unknown> = {};
let mockAiVision: Record<string, unknown> | undefined;
let mockOneri: "var" | "yok" | { durum: number; detay?: string } = "var";
let mockRet: unknown = { status: "success", gerekceKaydedildi: true };
let mockHazirlik: () => Promise<unknown> = async () => ({ moduller: [] });
/** Doluysa sıradaki durum yoklaması bu söz çözülene dek askıda kalır (yola hazırlıktan ÖNCE çıkmış yanıt). */
let mockAskidaDurum: Promise<unknown> | null = null;
type Secenek = { onHttpError?: (durum: number, detay?: string) => void };
const mockPost = jest.fn(async (yol: string, _g?: unknown, _v?: unknown, o?: Secenek): Promise<unknown> => {
  if (yol === "/ai/pro/propose") {
    if (mockOneri === "yok") return null;
    if (mockOneri !== "var") { o?.onHttpError?.(mockOneri.durum, mockOneri.detay); return null; }
    return {
      proposalId: "p-1",
      specs: { organ_id: 11, duration_minutes: 20, coil_ids: [1, 2, 3, 4, 5, 6, 7], D: [0.2, 0, 0, 0, 0, 0, 0], P: [0, 0, 0, 0, 0, 0, 0],
        e_field: 0, model: "petri", target_label: "Kuyu C6", odak: { kip: "KUYUCUK", doz_mT: 0.6, beklenen_mT: 0.6, tavan_mT: 1.2, pay_yuzde: 5, kuyular: [] } },
      meta: {},
      expiresAt: 0,
    };
  }
  if (yol === "/ai/pro/reject") return mockRet;
  return { status: "success" };
});
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) => {
    if (yol === "/ai/hazirlik") return mockHazirlik();
    if (mockAskidaDurum) { const s = mockAskidaDurum; mockAskidaDurum = null; return s; }
    return mockDurum;
  }),
  apiPost: (...a: unknown[]) => (mockPost as unknown as (...b: unknown[]) => unknown)(...a),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:9/api" },
  getClientInstanceId: jest.fn(async () => "web-id"),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: mockAiVision, aiVisionFresh: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";

import i18n from "@/i18n";
import { platformAlert } from "@/services/apiClient";

import { AiProPanel } from "../AiProPanel";

const BOS = { active: false, localized: false, model: "petri" };
const LOKAL = { ...BOS, localized: true, hazirlikActive: true };
const BEKLENIYOR = "Hazırlık başladı, ilk ölçüm bekleniyor…";
const NEDEN = "Alan kalibrasyonu yok. Kalibrasyonu yapılmış bilgisayardan Dışa aktar ile alın, burada İçe aktar ile yükleyin.";

beforeEach(async () => {
  jest.useFakeTimers();
  mockDurum = { ...BOS };
  mockAiVision = undefined;
  mockOneri = "var";
  mockRet = { status: "success", gerekceKaydedildi: true };
  mockAskidaDurum = null;
  mockHazirlik = async () => ({ moduller: [{ modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] });
  mockPost.mockClear();
  (platformAlert as jest.Mock).mockClear();
  await act(async () => { await i18n.changeLanguage("tr"); });
});
afterEach(() => jest.useRealTimers());

const ilerle = async (ms: number, adim = 1000) => {
  for (let t = 0; t < ms; t += adim) await act(async () => { jest.advanceTimersByTime(adim); await Promise.resolve(); });
};
const metin = (u: ReturnType<typeof render>) => JSON.stringify(u.toJSON());
const serit = (u: ReturnType<typeof render>) => String(u.getByTestId("aipro-hazirlik-metni").props.children ?? "") || metin(u);
const cagrilar = (yol: string) => mockPost.mock.calls.filter((k) => k[0] === yol);

async function hazirla() {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByLabelText(/Petri Kuyu/)); });
  return u;
}
const baslat = async (u: ReturnType<typeof render>) => act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom deneyi başlat")); });
const durdur = async (u: ReturnType<typeof render>) => act(async () => { fireEvent.press(u.getByTestId("ai-pro-hazirlik-durdur")); });

describe("BG56 — öneri verilmeyince sunucunun nedeni", () => {
  it("KRİTİK: neden + çözüm şeritte yazar, 'tekrar deneniyor' tek başına kalmaz; neden kalkınca öneri açılır", async () => {
    const u = await hazirla();
    mockOneri = { durum: 409, detay: NEDEN };
    await baslat(u);
    mockDurum = { ...LOKAL };
    await ilerle(3000);
    expect(metin(u)).toContain(`Öneri alınamadı: ${NEDEN}`);
    expect(metin(u)).not.toContain("tekrar deneniyor");
    mockOneri = "var"; // kalibrasyon içe aktarıldı
    await ilerle(12000);
    expect(u.getByTestId("odak-ozeti")).toBeTruthy();
    expect(metin(u)).not.toContain("Öneri alınamadı");
  });

  it("KRİTİK (EN): neden İngilizce kalıpla", async () => {
    const u = await hazirla();
    mockOneri = { durum: 409, detay: "No field calibration." };
    await baslat(u);
    await act(async () => { await i18n.changeLanguage("en"); });
    mockDurum = { ...LOKAL };
    await ilerle(3000);
    expect(metin(u)).toContain("The recommendation could not be obtained: No field calibration.");
  });

  it.each([["yanıt hiç gelmedi", "yok"], ["sunucu neden yazmadı", { durum: 500 }]] as const)("KARŞIT: %s → genel ileti", async (_ad, oneri) => {
    const u = await hazirla();
    mockOneri = oneri;
    await baslat(u);
    mockDurum = { ...LOKAL };
    await ilerle(3000);
    expect(metin(u)).toContain("Öneri alınamadı — konumlandırma sürüyor, tekrar deneniyor.");
  });
});

describe("BG73 — yeni hazırlığın ilk saniyeleri", () => {
  const ESKI = { ...BOS, hazirlikActive: true, kapiEylemKodu: "", kapiUyari: "Görüntü çok parlak — oda ışığını azaltın.", subjectDetected: true };

  it("KRİTİK: ilk ölçüme dek 'ilk ölçüm bekleniyor', önceki hazırlığın iletisi yok; ölçüm gelince gerçek durum", async () => {
    const u = await hazirla();
    await baslat(u);
    expect(metin(u)).toContain(BEKLENIYOR);
    mockDurum = { ...ESKI };
    await ilerle(3000);
    expect(metin(u)).toContain("Görüntü çok parlak");
    await durdur(u);
    mockDurum = { ...BOS, hazirlikActive: true }; // sunucu yeni hazırlıkta önbelleğini siler; ölçüm yok
    await baslat(u);
    expect(metin(u)).not.toContain("Görüntü çok parlak");
    expect(metin(u)).toContain(BEKLENIYOR);
    await ilerle(3000);
    expect(metin(u)).toContain(BEKLENIYOR);
    mockDurum = { ...BOS, hazirlikActive: true, subjectDetected: true };
    await ilerle(3000);
    expect(metin(u)).not.toContain(BEKLENIYOR);
    expect(serit(u)).toBeTruthy();
  });

  it("KRİTİK (geç gelen veri): hazırlıktan ÖNCE yola çıkmış yoklamanın yanıtı yeni hazırlığa yazılmaz", async () => {
    const u = await hazirla();
    let coz: (d: unknown) => void = () => {};
    mockAskidaDurum = new Promise((r) => { coz = r; });
    await ilerle(3000); // yoklama yola çıktı, yanıt askıda
    await baslat(u);
    await act(async () => { coz({ ...ESKI }); await Promise.resolve(); });
    expect(metin(u)).not.toContain("Görüntü çok parlak");
    expect(metin(u)).toContain(BEKLENIYOR);
  });

  it("KARŞIT: ilk kare geldiyse ya da 10 sn geçtiyse 'ilk ölçüm bekleniyor' takılı kalmaz", async () => {
    const u = await hazirla();
    await baslat(u);
    mockDurum = { ...BOS, hazirlikActive: true };
    await ilerle(3000);
    expect(metin(u)).toContain(BEKLENIYOR);
    mockAiVision = { imageBase64: "AAAA", detected: false };
    await ilerle(1000);
    expect(metin(u)).not.toContain(BEKLENIYOR);
    u.unmount();
    mockAiVision = undefined;
    mockDurum = { ...BOS };
    const u2 = await hazirla();
    await baslat(u2);
    await ilerle(11000);
    expect(metin(u2)).not.toContain(BEKLENIYOR);
  });

  it("KRİTİK: kopan kamerayla biten hazırlıktan sonra yeni hazırlık 'yeniden bağlandı' demez", async () => {
    const u = await hazirla();
    await baslat(u);
    mockDurum = { ...BOS, hazirlikActive: true, kameraKoptu: true };
    await ilerle(3000);
    expect(u.getByTestId("aipro-kamera-koptu")).toBeTruthy();
    await durdur(u);
    mockDurum = { ...BOS, hazirlikActive: true };
    await baslat(u);
    expect(u.queryByTestId("aipro-kamera-koptu")).toBeNull();
    expect(u.queryByTestId("aipro-kamera-yeniden-baglandi")).toBeNull();
  });

  it("KRİTİK: model kartı envanter gelmeden 'okunuyor' der; gelince gerçek durum, gelmezse 'okunamadı'", async () => {
    let coz: (d: unknown) => void = () => {};
    mockHazirlik = () => new Promise((r) => { coz = r; });
    const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["petri"]} kullaniciKipi="researcher" />);
    await act(async () => {});
    expect(u.getByText("Kurulum durumu okunuyor…")).toBeTruthy();
    expect(u.queryByText("Kurulum durumu okunamadı")).toBeNull();
    await act(async () => { coz({ moduller: [{ modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] }); });
    expect(u.getByText("Model kurulu")).toBeTruthy();
    u.unmount();
    mockHazirlik = async () => null;
    const u2 = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["petri"]} kullaniciKipi="researcher" />);
    await act(async () => {});
    expect(u2.getByText("Kurulum durumu okunamadı")).toBeTruthy();
  });
});

describe("BG68 — kapatılan ve reddedilen öneri", () => {
  async function oneriAcik() {
    const u = await hazirla();
    await baslat(u);
    mockDurum = { ...LOKAL };
    await ilerle(3000);
    expect(u.getByTestId("odak-ozeti")).toBeTruthy();
    mockDurum = { ...BOS };
    return u;
  }

  it("KRİTİK: X'ten hemen sonra «Öneriyi göster» görünür; basınca taze ölçümle öneri açılır", async () => {
    const u = await oneriAcik();
    await act(async () => { fireEvent.press(u.getByLabelText("Kapat")); });
    expect(u.getByTestId("aipro-oneriyi-goster")).toBeTruthy();
    await act(async () => { fireEvent.press(u.getByTestId("aipro-oneriyi-goster")); });
    mockDurum = { ...LOKAL };
    await ilerle(3000);
    expect(cagrilar("/ai/pro/propose")).toHaveLength(2);
    expect(u.getByTestId("odak-ozeti")).toBeTruthy();
  });

  async function reddet(u: ReturnType<typeof render>) {
    await act(async () => { fireEvent.press(u.getByLabelText(i18n.t("ai.pro.onay.oneriyiReddet"))); });
    await act(async () => { fireEvent.changeText(u.getByLabelText(i18n.t("ai.pro.degerlendirme.redGerekcesi")), "konum yanlış"); });
    await act(async () => { fireEvent.press(u.getByLabelText(i18n.t("ai.pro.onay.rediOnayla"))); });
  }

  it("KRİTİK: ret sonrası 'Öneri reddedildi' yazar; yeni hazırlıkta kalkar", async () => {
    const u = await oneriAcik();
    expect(u.queryByTestId("aipro-oneri-reddedildi")).toBeNull();
    await reddet(u);
    expect(u.queryByTestId("odak-ozeti")).toBeNull();
    expect(u.getByText("Öneri reddedildi, seans başlamadı. Yeni öneri için hazırlığı yeniden başlatın.")).toBeTruthy();
    await baslat(u);
    expect(u.queryByTestId("aipro-oneri-reddedildi")).toBeNull();
    await durdur(u);
    expect(u.queryByTestId("aipro-oneri-reddedildi")).toBeNull(); // bayat ileti geri gelmez
  });

  it("KARŞIT: ret sunucuya ulaşmadıysa 'reddedildi' DENMEZ", async () => {
    mockRet = null;
    const u = await oneriAcik();
    await reddet(u);
    expect(u.queryByTestId("aipro-oneri-reddedildi")).toBeNull();
  });
});

describe("BG75 + TG 12 — dar ekran", () => {
  it("KRİTİK BG75: ölçüm kutuları alt satıra geçebilir (taban genişliği var), değer tek satıra zorlanmaz", async () => {
    mockAiVision = { imageBase64: "AAAA", detected: true, reliability: 0.9 };
    const u = await hazirla();
    mockDurum = { ...BOS, active: true, model: "petri" }; // ölçüm paneli hazırlıkta ve seansta
    await ilerle(3000);
    const deger = u.getByText("Bulundu");
    expect(deger.props.numberOfLines).toBe(2);
    type Dugum = { parent: Dugum | null; props: { style?: unknown } };
    let kutu: Record<string, unknown> | undefined;
    for (let x: Dugum | null = deger as unknown as Dugum; x && !kutu; x = x.parent) {
      const s = StyleSheet.flatten(x.props.style as never) as Record<string, unknown> | undefined;
      if (s?.alignItems === "center" && s.flexGrow === 1) kutu = s;
    }
    expect(Number(kutu?.flexBasis)).toBeGreaterThanOrEqual(80);
  });

  it("KRİTİK TG 12: genişlik değişince (telefon yan döndü) kutu yeniden hesaplanır", async () => {
    const u = await hazirla();
    await baslat(u); // telefonda görüntü kutusu hazırlıkta çizilir
    const boy = () => StyleSheet.flatten(u.getByTestId("ai-pro-kamera-kutusu").props.style).width as number;
    const olc = (width: number) => fireEvent(u.getByTestId("ai-pro-kamera-alani"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width, height: 200 } } });
    olc(320);
    const dar = boy();
    olc(700);
    expect(boy()).toBeGreaterThan(dar);
    olc(320);
    expect(boy()).toBe(dar);
  });
});
