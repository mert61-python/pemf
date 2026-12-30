/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * INC-E-33 (Y679, erken inceleme E-G5b-5-1 · YÜKSEK) — "Yedek al / geri yükle" penceresi (SHP-8 c, RN Modal) kendi açtığı parola penceresinin
 * (BackupPassphraseDialog) ve geri yüklemenin SİLER onayının (ApprovalDialogProvider, uygulama kökünde) ÜSTÜNDE kalıyordu → şifreli yedek /
 * geri yükleme ürünün asıl yolunda fiilen kilitli. Düzenek (react-native-web 0.21.2): her Modal portal div'ini İLK ÇİZİMDE `document.body`
 * sonuna ekler (görünmezken de); kapsayıcılar `position:fixed; z-index:9999` → eşit z-index'te DOM SIRASI kazanır. Ayarlar derin bağlantısız
 * açılır ("Hesap"): parola penceresi + onay sağlayıcısı önce, taşıma penceresi "Yedek" bölümüne geçince SONRA eklenir → en üstte o kalır.
 * Eski testlerin hepsi `baslangicBolumu="yedek"` ile açtığı (taşıma Modal'ı parola penceresinden ÖNCE kurulur) ve onayı sahtelediği için
 * görmüyordu (sahte yeşil). Bu dosya ASIL yolu izler: kök sağlayıcı önce, Ayarlar sonra (`app/_layout.tsx`), "Hesap" → "Yedek" → pencere.
 * "En üst katman" = body'nin doğrudan çocukları içinde içeriği olan SON düğüm (görünmez Modal'ın portal div'i boştur). jsdom `animationend`
 * üretmez → solarak kapanan ("fade") pencerenin bitişini tarayıcıdaki gibi olayla tamamlarız (`animasyonlariBitir`).
 * GERÇEK: SettingsScreen, BackupPassphraseDialog, ApprovalDialogProvider + onay köprüsü, apiClient, config, i18n. Sahte: fetch, bağlamlar.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
// ScrollableModalCard (onay penceresi) çentik payı okur; gerçek modül RN-web altında TurboModule arar (ApprovalDialog.YH_A4 deseni).
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ setUserMode: jest.fn(), isExpert: true, isResearcher: false, userMode: "veterinarian" }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: null }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ reconnect: jest.fn(), wsConnected: true, snapshot: {} }) }));
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => (f: unknown) => f }));
jest.mock("@/services/discovery", () => ({ checkHealth: jest.fn(), discoverBackend: jest.fn() }));
jest.mock("@/services/supabaseAuth", () => ({ updateProfile: jest.fn() }));
jest.mock("@/services/pairing", () => ({ cihazaBaglan: jest.fn(), eslesmeMesaji: jest.fn() }));
jest.mock("expo-linear-gradient", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return { LinearGradient: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children) };
});

import React, { act } from "react";
import i18n from "i18next";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { serviceConfig } from "@/services/config";
import { setToastHandler } from "@/services/toastBridge";
import { Sahne } from "../../context/__tests__/operatorRig";
import { bilgisayarPenceresi, tasimaPenceresiniAc } from "./settingsRig";

beforeEach(bilgisayarPenceresi);

const t = (k: string) => i18n.t(k as never) as unknown as string;
const PAROLA = "klinik-yedek-2026-ekran";
const mockHata = jest.fn();

type Bekleyen = { yol: string; coz: (r: unknown) => void };
let bekleyenler: Bekleyen[];
let s: Sahne;

function sahteYanit(veri: unknown, durum = 200) {
  const govde = JSON.stringify(veri);
  return { ok: durum >= 200 && durum < 300, status: durum, headers: { get: () => "application/json" },
    text: async () => govde, json: async () => JSON.parse(govde) };
}

beforeEach(() => {
  mockToast.mockReset();
  mockHata.mockReset();
  setToastHandler((m: string, tur?: string) => mockHata(m, tur));
  bekleyenler = [];
  (global as unknown as { fetch: unknown }).fetch = jest.fn((url: string, init?: RequestInit) => {
    const yol = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "").replace(/^\/api/, "");
    if ((init?.method || "GET").toUpperCase() !== "POST") return Promise.resolve(sahteYanit({}));
    // taşıma istekleri testin elinde bekler: "Hazırlanıyor…" anı ölçülür, sonra yanıt verilir
    return new Promise((coz) => bekleyenler.push({ yol, coz }));
  });
  s = new Sahne();
});
afterEach(async () => {
  await s.sok();
  setToastHandler(null);
});

/** Kök sağlayıcı ÖNCE (uygulama açılışı), Ayarlar SONRA (gezinme) — `app/_layout.tsx` sırası. */
function Uygulama() {
  const [ayarlar, setAyarlar] = React.useState(false);
  React.useEffect(() => { setAyarlar(true); }, []);
  return <ApprovalDialogProvider>{ayarlar ? <SettingsScreen /> : null}</ApprovalDialogProvider>;
}

/** Ürünün asıl yolu: Ayarlar "Hesap"ta açılır → "Yedek ve veri saklama" → "Yedek al / geri yükle". */
async function pencereyiAsilYoldanAc() {
  serviceConfig.apiBaseUrl = "http://127.0.0.1:18080"; // cihazın kendi ekranı (dosyayı backend yazar, D2.E01)
  await s.ciz(<Uygulama />);
  await s.bosalt(10);
  expect(document.querySelector('[data-testid="ayar-bolumu-hesap"]')).not.toBeNull(); // ARA: derin bağlantısız açılış
  await s.testIdTikla("ayar-bolum-yedek");
  await s.bosalt(5);
  await tasimaPenceresiniAc(s);
}

/** Ekranda görünen EN ÜST katman (eşit z-index'te DOM sırası): içeriği olan son body çocuğu. */
function ustKatman(): Element {
  const dolu = Array.from(document.body.children).filter((c) => c.childElementCount > 0);
  return dolu[dolu.length - 1];
}
const ustte = (secici: string) => !!ustKatman().querySelector(secici);
const tasimaGorunur = () => !!document.querySelector('[data-testid="veri-tasima-govde"]');

/** Tarayıcıda "fade" penceresi 250 ms sonra `animationend` ile kalkar; jsdom olayı üretmez → portal içeriklerine gönderilir. */
async function animasyonlariBitir() {
  await act(async () => {
    for (const k of Array.from(document.body.children)) {
      const a = k === s.kap ? null : k.firstElementChild;
      if (!a) continue;
      for (const ad of ["animationend", "webkitAnimationEnd"]) a.dispatchEvent(new Event(ad, { bubbles: true }));
    }
  });
  await s.bosalt();
}

async function dosyaSecVeParolaIste() {
  const gercekOlustur = document.createElement.bind(document);
  let girdi: HTMLInputElement | null = null;
  const casus = jest.spyOn(document, "createElement").mockImplementation(((ad: string, sec?: ElementCreationOptions) => {
    const el = gercekOlustur(ad, sec);
    if (ad === "input") { girdi = el as HTMLInputElement; jest.spyOn(girdi, "click").mockImplementation(() => {}); }
    return el;
  }) as typeof document.createElement);
  try {
    await s.tikla(t("ayarlar.veriTasima.geriYukleEtiketi"));
  } finally {
    casus.mockRestore();
  }
  const dosya = { name: "yedek.pemfbak", arrayBuffer: async () => new Uint8Array([80, 69, 77, 70]).buffer };
  Object.defineProperty(girdi!, "files", { value: [dosya] });
  void (girdi as unknown as { onchange: () => Promise<void> }).onchange();
  await s.bosalt(5);
}

describe("INC-E-33 — taşıma penceresi kendi alt pencerelerini ÖRTMEZ (asıl gezinme yolu)", () => {
  it("KRİTİK: 'Şifreli Yedek Oluştur' → parola penceresi EN ÜSTTE ve basılabilir; taşıma penceresi o sırada görünmez", async () => {
    await pencereyiAsilYoldanAc();
    expect(ustte('[data-testid="veri-tasima-govde"]')).toBe(true); // ARA: pencere açık ve üstte
    await s.tikla(t("ayarlar.veriTasima.disaAktarEtiketi"));
    expect({
      parolaUstte: ustte(`[aria-label="${t("ayarlar.yedekParola.parolaEtiketi")}"]`),
      tasimaGorunur: tasimaGorunur(),
    }).toEqual({ parolaUstte: true, tasimaGorunur: false });
    // basılabilir: parola yazılıp "Yedeği oluştur" → istek gider
    await s.yaz(t("ayarlar.yedekParola.parolaEtiketi"), PAROLA);
    await s.yaz(t("ayarlar.yedekParola.tekrarEtiketi"), PAROLA);
    await s.tikla(t("ayarlar.yedekParola.olusturEtiketi"));
    await animasyonlariBitir();
    expect(bekleyenler.map((b) => b.yol)).toEqual(["/data/export"]);
  });

  it("KRİTİK: geri yükleme → parola penceresi, ardından SİLER onayı EN ÜSTTE; onay basılınca istek gider", async () => {
    await pencereyiAsilYoldanAc();
    await dosyaSecVeParolaIste();
    expect(ustte(`[aria-label="${t("ayarlar.yedekParola.parolaEtiketi")}"]`)).toBe(true);
    expect(tasimaGorunur()).toBe(false);
    await s.yaz(t("ayarlar.yedekParola.parolaEtiketi"), PAROLA);
    await s.tikla(t("ayarlar.yedekParola.devamEtiketi"));
    await animasyonlariBitir();
    expect({
      onayUstte: ustte('[data-testid="onay-penceresi"]'),
      silerMetniUstte: (ustKatman().textContent || "").includes(t("ayarlar.yedek.geriYukleOnay").split("\n")[0]),
      tasimaGorunur: tasimaGorunur(),
    }).toEqual({ onayUstte: true, silerMetniUstte: true, tasimaGorunur: false });
    expect(bekleyenler).toEqual([]); // onay verilmeden istek YOK
    await s.bekle(450);
    await s.testIdTikla("onay-penceresi-onay");
    await animasyonlariBitir();
    expect(bekleyenler.map((b) => b.yol)).toEqual(["/data/import"]);
  });

  it("parola penceresinde 'Vazgeç' → taşıma penceresi geri gelir ve yine EN ÜSTTE (istek yok)", async () => {
    await pencereyiAsilYoldanAc();
    await s.tikla(t("ayarlar.veriTasima.disaAktarEtiketi"));
    await s.tikla(t("ortak.vazgec"));
    await animasyonlariBitir();
    expect(ustte('[data-testid="veri-tasima-govde"]')).toBe(true);
    expect(bekleyenler).toEqual([]);
  });

  it("geri yüklemede parola 'Vazgeç' → SİLER onayı HİÇ açılmaz, taşıma penceresi geri gelir, istek yok", async () => {
    await pencereyiAsilYoldanAc();
    await dosyaSecVeParolaIste();
    await s.tikla(t("ortak.vazgec"));
    await animasyonlariBitir();
    expect(document.querySelector('[data-testid="onay-penceresi"]')).toBeNull();
    expect(ustte('[data-testid="veri-tasima-govde"]')).toBe(true);
    expect(bekleyenler).toEqual([]);
  });

  it("SİLER onayında 'İptal' → taşıma penceresi geri gelir, geri yükleme isteği GİTMEZ", async () => {
    await pencereyiAsilYoldanAc();
    await dosyaSecVeParolaIste();
    await s.yaz(t("ayarlar.yedekParola.parolaEtiketi"), PAROLA);
    await s.tikla(t("ayarlar.yedekParola.devamEtiketi"));
    await animasyonlariBitir();
    await s.bekle(450); // geri alınamaz işin sorusu ilk 400 ms yanıt almaz (BG92)
    await s.testIdTikla("onay-penceresi-vazgec");
    await animasyonlariBitir();
    expect(ustte('[data-testid="veri-tasima-govde"]')).toBe(true);
    expect(bekleyenler).toEqual([]);
  });

  it("işlem sürerken pencere 'Hazırlanıyor…' ile açık kalır; BİTİNCE kapanır → sonuç tostu karartma perdesinin altında kalmaz (PUI-3)", async () => {
    await pencereyiAsilYoldanAc();
    await s.tikla(t("ayarlar.veriTasima.disaAktarEtiketi"));
    await s.yaz(t("ayarlar.yedekParola.parolaEtiketi"), PAROLA);
    await s.yaz(t("ayarlar.yedekParola.tekrarEtiketi"), PAROLA);
    await s.tikla(t("ayarlar.yedekParola.olusturEtiketi"));
    await animasyonlariBitir();
    expect(ustte('[data-testid="veri-tasima-govde"]')).toBe(true);
    expect(ustKatman().textContent).toContain(t("ayarlar.veriTasima.hazirlaniyor"));
    await act(async () => {
      bekleyenler[0].coz(sahteYanit({ status: "success", yol: "C:\\Yedek\\pemf.pemfbak", bayt: 1024, counts: { patients: 2 } }));
    });
    await s.bosalt(10);
    expect(tasimaGorunur()).toBe(false);
    expect(mockToast.mock.calls.map((c) => c[1])).toEqual(["success"]);
  });

  const geriYuklemeyiGonder = async () => {
    await dosyaSecVeParolaIste();
    await s.yaz(t("ayarlar.yedekParola.parolaEtiketi"), PAROLA);
    await s.tikla(t("ayarlar.yedekParola.devamEtiketi"));
    await animasyonlariBitir();
    // Yeniden denemede dosya ve parola seçilirken 400 ms'den çok geçer (yerine geçen pencere o süre basış almaz, H4T4).
    const later = Date.now() + 500;
    const clock = jest.spyOn(Date, "now").mockImplementation(() => later);
    await s.testIdTikla("onay-penceresi-onay");
    clock.mockRestore();
    await animasyonlariBitir();
  };
  const hataSatiri = () => document.querySelector('[data-testid="veri-tasima-hata"]')?.textContent ?? null;

  it("geri yükleme BİTİNCE pencere kapanır → sonuç tostu perdenin altında kalmaz", async () => {
    await pencereyiAsilYoldanAc();
    await geriYuklemeyiGonder();
    expect(ustKatman().textContent).toContain(t("ayarlar.veriTasima.yukleniyor"));
    await act(async () => { bekleyenler[0].coz(sahteYanit({ status: "success", counts: { patients: 2, history: 3 } })); });
    await s.bosalt(10);
    expect(tasimaGorunur()).toBe(false);
    expect(mockToast.mock.calls.map((c) => c[1])).toEqual(["success"]);
  });

  it("BG33: sunucu yedeği REDDEDERSE pencere açık kalır ve neden kalıcı satırda durur ('Sunucu Hatası' bildirimi çıkmaz)", async () => {
    await pencereyiAsilYoldanAc();
    await geriYuklemeyiGonder();
    await act(async () => { bekleyenler[0].coz(sahteYanit({ detail: "Yedek açılamadı: parola yanlış ya da dosya bozuk." }, 400)); });
    await s.bosalt(10);
    expect(tasimaGorunur()).toBe(true);
    expect(hataSatiri()).toBe("Geri yüklenmedi. Yedek açılamadı: parola yanlış ya da dosya bozuk. Cihazdaki kayıtlar değişmedi.");
    expect(ustKatman().textContent).not.toContain(t("ayarlar.veriTasima.yukleniyor")); // düğmeler yeniden açık
    expect(mockHata).not.toHaveBeenCalled();
    await s.ilerlet(60_000);
    expect(hataSatiri()).not.toBeNull(); // 3 sn'de kaybolmaz

    // Yeni deneme eski nedeni siler; 400 dışındaki yanıtta "kayıtlar değişmedi" DENMEZ.
    await geriYuklemeyiGonder();
    expect(hataSatiri()).toBeNull();
    await act(async () => { bekleyenler[1].coz(sahteYanit({ detail: "Geri yükleme bu cihazda sürüyor." }, 409)); });
    await s.bosalt(10);
    expect(hataSatiri()).toBe("Geri yükleme bu cihazda sürüyor.");

    // Gerekçesiz yanıt da sessiz değil; pencere yeniden açılınca eski neden görünmez.
    await geriYuklemeyiGonder();
    await act(async () => { bekleyenler[2].coz(sahteYanit({}, 500)); });
    await s.bosalt(10);
    expect((hataSatiri() ?? "").length).toBeGreaterThan(5);
    await s.testIdTikla("veri-tasima-kapat");
    await animasyonlariBitir();
    await s.testIdTikla("veri-tasima-ac");
    await animasyonlariBitir();
    expect(tasimaGorunur()).toBe(true);
    expect(hataSatiri()).toBeNull();
  });

  it("dosya OKUNAMAZSA da pencere kapanır ve neden görünür (kilit açılır — yeniden açınca düğmeler etkin)", async () => {
    await pencereyiAsilYoldanAc();
    const gercekOlustur = document.createElement.bind(document);
    let girdi: HTMLInputElement | null = null;
    const casus = jest.spyOn(document, "createElement").mockImplementation(((ad: string, sec?: ElementCreationOptions) => {
      const el = gercekOlustur(ad, sec);
      if (ad === "input") { girdi = el as HTMLInputElement; jest.spyOn(girdi, "click").mockImplementation(() => {}); }
      return el;
    }) as typeof document.createElement);
    try { await s.tikla(t("ayarlar.veriTasima.geriYukleEtiketi")); } finally { casus.mockRestore(); }
    const dosya = { name: "yedek.pemfbak", arrayBuffer: async () => { throw new DOMException("okunamadı", "NotReadableError"); } };
    Object.defineProperty(girdi!, "files", { value: [dosya] });
    void (girdi as unknown as { onchange: () => Promise<void> }).onchange();
    await s.bosalt(5);
    await s.yaz(t("ayarlar.yedekParola.parolaEtiketi"), PAROLA);
    await s.tikla(t("ayarlar.yedekParola.devamEtiketi"));
    await animasyonlariBitir();
    await s.bekle(450);
    await s.testIdTikla("onay-penceresi-onay");
    await animasyonlariBitir();
    await s.bosalt(10);
    expect(tasimaGorunur()).toBe(false);
    expect(mockToast.mock.calls.map((c) => String(c[0]))).toEqual([t("ayarlar.yedek.okunamadi")]);
    await tasimaPenceresiniAc(s);
    expect(s.etiket(t("ayarlar.veriTasima.geriYukleEtiketi")).getAttribute("aria-disabled")).not.toBe("true");
  });
});
