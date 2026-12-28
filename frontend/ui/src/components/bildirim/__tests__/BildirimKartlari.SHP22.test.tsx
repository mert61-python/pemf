// Author: mertaygn, cglrgrkn
/**
 * SHP-22 (D:G6a) — İzin kartı (izin bobinler DURURKEN, NEDENİ söylenerek; sistem penceresi YALNIZ "İzin ver"le) + Bildirimler kartı (kanal
 * anahtarları; Güvenlik kapatılınca KRİTİK uyarı TR + EN; "2 dk kala" Seans kapalıyken pasif). Ekrana bağlantı: SettingsBolumleri.SHP22.
 */
let mockHizmetVar = false;
jest.mock("../../../../modules/session-watch", () => ({ ...jest.requireActual("../../../../modules/session-watch"), sessionWatchSupported: () => mockHizmetVar }));
let mockCanli: Record<string, unknown> | null = null;
jest.mock("@/context/LiveDataContext", () => {
  const asil = jest.requireActual("@/context/LiveDataContext");
  return { ...asil, useLiveData: () => mockCanli ?? asil.useLiveData() };
});
import React from "react";
import { AppState, Linking, Text } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { BildirimIzinKarti } from "@/components/bildirim/BildirimIzinKarti";
import { BildirimlerKarti } from "@/components/bildirim/BildirimlerKarti";
import { tercihleriOku, tercihleriYaz } from "@/services/bildirimTercihleri";
import { VARSAYILAN_TERCIHLER } from "@/services/cihazBildirimi";
import type { ExpoBildirimModulu } from "@/services/bildirimKoprusu";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { dilSec } from "@/i18n";
import i18n from "i18next";
import trBildirim from "@/i18n/tr/bildirim.json";
import enBildirim from "@/i18n/en/bildirim.json";

const depo = { setItem: async () => undefined };
function mod(durum: Record<string, unknown>, istek: Record<string, unknown> = { granted: true, status: "granted" }) {
  return {
    AndroidImportance: { HIGH: 6, DEFAULT: 5, LOW: 4 },
    getPermissionsAsync: jest.fn(async () => durum),
    requestPermissionsAsync: jest.fn(async () => istek),
  } as unknown as ExpoBildirimModulu & { requestPermissionsAsync: jest.Mock };
}

// DA-24 (INC-D-83 DG-2 / GUV-1): kart bobinlerin durduğunu BİLMEDEN düğme çizmez → buradaki sınamalar bağlı, duran kartla koşar (kopuk hâl: INCD81).
beforeEach(async () => {
  mockHizmetVar = false;
  mockCanli = { wsConnected: true, haveRealData: true, snapshot: { stm: "online", coils: [] } };
  await AsyncStorage.clear();
});
afterEach(async () => {
  jest.restoreAllMocks();
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});

describe("BildirimIzinKarti", () => {
  it("KRİTİK: sorulmamışken NEDENİ söyler, sistem penceresi YALNIZ 'İzin ver'e basınca; verilince kart kalkar", async () => {
    const m = mod({ granted: false, status: "undetermined" });
    const sonuc = jest.fn();
    const u = render(<BildirimIzinKarti mod={m} onSonuc={sonuc} />);
    await act(async () => undefined);
    expect(u.getByText(i18n.t("bildirim.izin.neden"))).toBeTruthy();
    expect(i18n.t("bildirim.izin.neden")).toContain("hasta adı yer almaz");
    expect(m.requestPermissionsAsync).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(u.getByText(i18n.t("bildirim.izin.dugme")));
    });
    expect(m.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(sonuc).toHaveBeenCalledWith("verildi");
    expect(u.queryByText(i18n.t("bildirim.izin.neden"))).toBeNull();
  });

  it("reddedilmişse düğme yerine telefon ayarı yolu; verilmiş / desteklenmiyorsa hiç çizmez", async () => {
    const u = render(<BildirimIzinKarti mod={mod({ status: "denied", canAskAgain: false })} />);
    await act(async () => undefined);
    expect(u.getByTestId("bildirim-izin-reddedildi")).toBeTruthy();
    expect(u.queryByText(i18n.t("bildirim.izin.dugme"))).toBeNull();
    const v = render(<BildirimIzinKarti mod={mod({ granted: true })} />);
    await act(async () => undefined);
    expect(v.toJSON()).toBeNull();
    const w = render(<BildirimIzinKarti mod={null} />);
    await act(async () => undefined);
    expect(w.toJSON()).toBeNull();
    const x = render(<BildirimIzinKarti />);
    await act(async () => undefined);
    expect(x.toJSON()).toBeNull(); // varsayılan modül (jest: Android değil)
  });

  it("izin isteği reddedilirse kart reddedildi metnine geçer; söküldükten sonraki yanıt yazılmaz", async () => {
    const m = mod({ status: "undetermined" }, { status: "denied" });
    const u = render(<BildirimIzinKarti mod={m} />);
    await act(async () => undefined);
    await act(async () => {
      fireEvent.press(u.getByText(i18n.t("bildirim.izin.dugme")));
    });
    expect(u.getByTestId("bildirim-izin-reddedildi")).toBeTruthy();
    const s = render(<BildirimIzinKarti mod={mod({ status: "undetermined" })} />);
    s.unmount();
    await act(async () => undefined);
  });
});

describe("BildirimIzinKarti — INC-D-53 / INC-D-56", () => {
  it("ilk retten sonra telefon yeniden sordurabiliyorsa (canAskAgain) 'İzin ver' KALIR ve yeniden ister", async () => {
    const m = mod({ status: "denied", canAskAgain: true }, { status: "denied", canAskAgain: false });
    const u = render(<BildirimIzinKarti mod={m} />);
    await act(async () => undefined);
    expect(u.queryByTestId("bildirim-izin-reddedildi")).toBeNull();
    expect(u.queryByText(i18n.t("ai.izin.ayarlariAc"))).toBeNull();
    await act(async () => {
      fireEvent.press(u.getByText(i18n.t("bildirim.izin.dugme")));
    });
    expect(m.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(u.getByTestId("bildirim-izin-reddedildi")).toBeTruthy(); // ikinci ret: artık yalnız telefon ayarı
  });

  it.each(["tr", "en"] as const)("%s: ret metni telefondaki GERÇEK uygulama adını söyler; düğme telefon ayarını açar (açılamazsa çökmez)", async (d) => {
    __bayrakTestiAyarla(d === "en" ? true : null);
    await act(async () => {
      await dilSec(d, depo);
    });
    const ac = jest.spyOn(Linking, "openSettings").mockRejectedValue(new Error("yok"));
    ac.mockClear(); // RN'in kurulu sahtesi: sayaç önceki dilden kalır
    const u = render(<BildirimIzinKarti mod={mod({ status: "denied" })} />);
    await act(async () => undefined);
    const ad = (require("../../../../app.json") as { expo: { name: string } }).expo.name;
    expect(u.getByTestId("bildirim-izin-reddedildi").props.children).toContain(`› ${ad} ›`);
    await act(async () => {
      fireEvent.press(u.getByText(i18n.t("ai.izin.ayarlariAc")));
    });
    expect(ac).toHaveBeenCalledTimes(1);
  });

  it("KRİTİK (VG-2): izin telefon ayarından değişip uygulamaya dönülünce kart yeniden okur (iki yönde); arkaya geçerken okumaz", async () => {
    const dinleyiciler: ((s: string) => void)[] = [];
    jest.spyOn(AppState, "addEventListener").mockImplementation(((_o: string, fn: (s: string) => void) => {
      dinleyiciler.push(fn);
      return { remove: () => undefined };
    }) as never);
    const m = mod({ status: "denied" }) as unknown as ExpoBildirimModulu & { getPermissionsAsync: jest.Mock };
    const gec = async (s: string) => act(async () => dinleyiciler.forEach((fn) => fn(s)));
    const u = render(<BildirimIzinKarti mod={m} />);
    await act(async () => undefined);
    expect(u.getByTestId("bildirim-izin-reddedildi")).toBeTruthy();
    await gec("background");
    expect(m.getPermissionsAsync).toHaveBeenCalledTimes(1);
    m.getPermissionsAsync.mockResolvedValue({ granted: true });
    await gec("active");
    expect(m.getPermissionsAsync).toHaveBeenCalledTimes(2);
    expect(u.toJSON()).toBeNull(); // izin ayarlardan verildi → kart kalkar
    await gec("background");
    m.getPermissionsAsync.mockResolvedValue({ status: "denied" });
    await gec("active");
    expect(u.getByTestId("bildirim-izin-reddedildi")).toBeTruthy(); // izin geri alındı → kart döner
  });
});

describe("BildirimlerKarti", () => {
  it("varsayılan hepsi AÇIK; Seans kapanınca '2 dk kala' pasif; değişiklik yerel depoya yazılır", async () => {
    const u = render(<BildirimlerKarti mod="veterinarian" />);
    await act(async () => undefined);
    for (const k of ["guvenlik", "seans", "ikiDakika", "bilgi"]) expect(u.getByTestId(`bildirim-tercih-${k}`).props.value).toBe(true);
    await act(async () => {
      fireEvent(u.getByTestId("bildirim-tercih-seans"), "valueChange", false);
    });
    expect(u.getByTestId("bildirim-tercih-ikiDakika").props.disabled).toBe(true);
    expect(await tercihleriOku()).toEqual({ ...VARSAYILAN_TERCIHLER, seans: false });
    expect(u.queryByTestId("bildirim-guvenlik-kapali-uyari")).toBeNull();
  });

  it.each(["tr", "en"] as const)("KRİTİK (%s): Güvenlik kapatılınca uyarı — telefona haber gelmeyeceğini söyler", async (d) => {
    __bayrakTestiAyarla(d === "en" ? true : null);
    await act(async () => {
      await dilSec(d, depo);
    });
    const u = render(<BildirimlerKarti mod="veterinarian" />);
    await act(async () => undefined);
    await act(async () => {
      fireEvent(u.getByTestId("bildirim-tercih-guvenlik"), "valueChange", false);
    });
    const uyari = u.getByTestId("bildirim-guvenlik-kapali-uyari");
    expect(uyari.props.children).toBe(
      d === "tr"
        ? "Güvenlik bildirimleri kapalı: ACİL DURDUR uygulanırsa, durdurma doğrulanamazsa, seans kesilirse ya da kart bağlantısı koparsa bu telefona haber gelmez. Uyarılar yalnız uygulama içindeki zilde görünür."
        : "Safety notifications are off: if an EMERGENCY STOP is applied, a stop cannot be confirmed, a session is interrupted or the board connection drops, this phone will not be notified. Warnings appear only in the in-app bell.",
    );
    // INC-D-53 (PLT-7): anahtar çevrilince ekran okuyucu uyarıyı KENDİLİĞİNDEN okur (Android canlı bölge)
    expect(uyari.props.accessibilityLiveRegion).toBe("assertive");
    // INC-D-56 (VG-1): satır etiketleri kanalların GERÇEK içeriğini söyler — kesilen seans Güvenlik'tedir, Seans'ta değil
    const kesildi = d === "tr" ? "kesildi" : "interrupted";
    expect(i18n.t("bildirim.ayar.guvenlik")).toContain(kesildi);
    expect(i18n.t("bildirim.ayar.seans")).not.toContain(kesildi);
    expect(i18n.t("bildirim.ayar.seans")).toContain(d === "tr" ? "2 dk kaldı" : "2 min left");
  });

  it("tercih okunmadan önce anahtarlar pasif; söküldükten sonra okuma durum yazmaz", async () => {
    const u = render(<BildirimlerKarti mod="veterinarian" />);
    expect(u.getByTestId("bildirim-tercih-guvenlik").props.disabled).toBe(true);
    fireEvent(u.getByTestId("bildirim-tercih-bilgi"), "valueChange", false); // okunmadan: varsayılan üstüne
    u.unmount();
    await act(async () => undefined);
    expect((await tercihleriOku()).bilgi).toBe(false);
  });
});

describe("BildirimlerKarti — profil (X-G6a-3, D:G6a2)", () => {
  it("KRİTİK: ev sahibi yalnız alabileceği bildirimi (analiz hazır) görür; öteki satırlar ve güvenlik uyarısı çizilmez", async () => {
    await tercihleriYaz({ ...VARSAYILAN_TERCIHLER, guvenlik: false });
    const u = render(<BildirimlerKarti mod="pet_owner" />);
    await act(async () => undefined);
    expect(u.getByTestId("bildirim-tercih-bilgi").props.accessibilityLabel).toBe("Bilgi (analiz hazır)");
    expect(u.getByText("Bilgi (analiz hazır)")).toBeTruthy();
    for (const k of ["guvenlik", "seans", "ikiDakika"]) expect(u.queryByTestId(`bildirim-tercih-${k}`)).toBeNull();
    expect(u.queryByTestId("bildirim-guvenlik-kapali-uyari")).toBeNull();
  });

  it("uzman profili satırları yeni sürümü de söyler; kapalı olan telefon bağlantısı haberini vaat etmez (INC-D-81 (2))", async () => {
    const u = render(<BildirimlerKarti mod="researcher" />);
    await act(async () => undefined);
    expect(u.getByText("Bilgi (analiz hazır, yeni sürüm)")).toBeTruthy();
    expect(u.getByText("Seans (bitti, 2 dk kaldı, kabin sensörü)")).toBeTruthy();
  });
});

describe("INC-D-81 (3) (Y731) — haberin SINIRI söylenir: uygulama arkadayken bağlantı kapanır, bildirim gelmez", () => {
  const SINIR = {
    tr: "Uygulama açıkken seans ve bilgi haberleri yalnız uygulamadaki zilde görünür. Telefon kilitliyken, uygulama kapalıyken ya da arkadayken haber gelmeyebilir; süren seansı cihazın başında izleyin.",
    en: "While the app is open, session and information notifications appear only in the in-app bell. Notifications may not arrive while the phone is locked, or when the app is closed or in the background; watch a running session at the device.",
  };

  it.each(["tr", "en"] as const)("KRİTİK (%s): Seans ekranındaki izin kartı ve Ayarlar kartı sınırı AYNI cümleyle söyler; Ayarlar'da bir kez", async (d) => {
    __bayrakTestiAyarla(d === "en" ? true : null);
    await act(async () => {
      await dilSec(d, depo);
    });
    mockCanli = { wsConnected: true, haveRealData: true, snapshot: { stm: "online", coils: [] } };
    const izinMod = mod({ granted: false, status: "undetermined" });
    const seans = render(<BildirimIzinKarti mod={izinMod} seansEkrani />);
    await act(async () => undefined);
    expect(seans.queryAllByText(SINIR[d])).toHaveLength(1);
    expect(seans.getByText(i18n.t("bildirim.izin.neden"))).toBeTruthy(); // neden + sınır birlikte
    const ayarlar = render(<><BildirimIzinKarti mod={izinMod} /><BildirimlerKarti mod="veterinarian" /></>);
    await act(async () => undefined);
    expect(ayarlar.getByText(i18n.t("bildirim.izin.neden"))).toBeTruthy();
    expect(ayarlar.queryAllByText(SINIR[d])).toHaveLength(1);
  });

  it.each(["veterinarian", "researcher", "pet_owner"])("KRİTİK: %s — Güvenlik kapalıyken sınır cümlesi DURUR; kapalı uyarısı yalnız güvenlik haberi alabilen profilde yanında yazar", async (m) => {
    await tercihleriYaz({ ...VARSAYILAN_TERCIHLER, guvenlik: false });
    const u = render(<BildirimlerKarti mod={m} />);
    await act(async () => undefined);
    expect(u.queryAllByText(m === "pet_owner" ? i18n.t("bildirim.sinirEvSahibi") : SINIR.tr)).toHaveLength(1);
    expect(u.queryByTestId("bildirim-guvenlik-kapali-uyari") !== null).toBe(m !== "pet_owner");
  });
});

describe("DA-31 (R4a-22 MET-3) — ev sahibi yalnız 'analiz hazır' haberi alır: seans / bobin / hasta anlatılmaz", () => {
  const YASAK = { tr: /seans|bobin|hasta/i, en: /session|coil|patient/i };
  it.each(["tr", "en"] as const)("KRİTİK (%s): izin kartının üç hâli ve sınır cümlesi ev sahibinin dilinde", async (d) => {
    __bayrakTestiAyarla(d === "en" ? true : null);
    await act(async () => {
      await dilSec(d, depo);
    });
    const izinMod = mod({ granted: false, status: "undetermined" });
    const metinler: string[] = [];
    for (const [canli, anahtar] of [
      [{ wsConnected: true, haveRealData: true, snapshot: { stm: "online", coils: [] } }, "neden"],
      [{ wsConnected: true, haveRealData: true, snapshot: { stm: "online", coils: [{ id: 1, running: true }] } }, "suruste"],
      [{ wsConnected: false, haveRealData: false, snapshot: { stm: "online", coils: [] } }, "baglantiYok"],
    ] as const) {
      mockCanli = canli;
      const u = render(<><BildirimIzinKarti mod={izinMod} evSahibi /><BildirimlerKarti mod="pet_owner" /></>);
      await act(async () => undefined);
      expect(u.getByText(i18n.t(`bildirim.izin.${anahtar}EvSahibi`))).toBeTruthy();
      metinler.push(...u.UNSAFE_getAllByType(Text).map((x) => [x.props.children].flat().filter((c) => typeof c === "string").join("")));
      u.unmount();
    }
    expect(metinler.length).toBeGreaterThan(10);
    expect(metinler.filter((m) => YASAK[d].test(m))).toEqual([]);
  });

  it("KRİTİK: izin nedeni erken Durdur'u 'bitti' haberi diye vaat etmez (sunucu o durumda haber çıkarmaz)", () => {
    expect(trBildirim.izin.neden).toContain("Seansın süresi dolduğunda, seans kesildiğinde ya da ACİL DURDUR uygulandığında");
    expect(enBildirim.izin.neden).toContain("when a session reaches its set time, is interrupted or an EMERGENCY STOP is applied");
  });
});

describe("DA-30 (BLD-12, Y771) — seans sürerken telefon kilitliyken de haber: isteğe bağlı satır", () => {
  it.each(["tr", "en"] as const)("KRİTİK (%s): varsayılan KAPALI, bedeli ve koşulu yazar; açılınca Seans satırı ve sınır cümlesi genişler, kapanınca geri döner", async (d) => {
    mockHizmetVar = true;
    __bayrakTestiAyarla(d === "en" ? true : null);
    await act(async () => {
      await dilSec(d, depo);
    });
    const u = render(<BildirimlerKarti mod="veterinarian" />);
    await act(async () => undefined);
    const anahtar = () => u.getByTestId("bildirim-tercih-arkaPlan");
    expect(anahtar().props.value).toBe(false);
    const aciklama = i18n.t("bildirim.ayar.arkaPlanAciklama");
    expect(u.getByText(aciklama)).toBeTruthy();
    expect(aciklama).toContain(d === "tr" ? "pil daha hızlı azalır" : "battery drains faster");
    expect(aciklama).toContain(d === "tr" ? "Seans başlarken uygulama açık olmalı" : "The app must be open when the session starts");
    const gorunen = () => [u.getByTestId("bildirim-sinir").props.children, u.getByTestId("bildirim-tercih-seans").props.accessibilityLabel];
    expect(gorunen()).toEqual([i18n.t("bildirim.sinir"), i18n.t("bildirim.ayar.seans")]);
    await act(async () => { fireEvent(anahtar(), "valueChange", true); });
    expect(gorunen()).toEqual([i18n.t("bildirim.sinirIzlenirken"), i18n.t("bildirim.ayar.seansBaglantili")]);
    expect((await tercihleriOku()).arkaPlan).toBe(true);
    await act(async () => { fireEvent(anahtar(), "valueChange", false); });
    expect(gorunen()).toEqual([i18n.t("bildirim.sinir"), i18n.t("bildirim.ayar.seans")]);
  });

  it.each([["hizmet olmayan kurulum", false, "veterinarian"], ["ev sahibi", true, "pet_owner"]] as const)(
    "%s: satır yok; kayıtlı ayar açık olsa da kilitliyken haber VAAT EDİLMEZ", async (_ad, hizmet, mod) => {
      mockHizmetVar = hizmet;
      await tercihleriYaz({ ...VARSAYILAN_TERCIHLER, arkaPlan: true });
      const u = render(<BildirimlerKarti mod={mod} />);
      await act(async () => undefined);
      expect(u.queryByTestId("bildirim-tercih-arkaPlan")).toBeNull();
      expect(u.getByTestId("bildirim-sinir").props.children).toBe(i18n.t(mod === "pet_owner" ? "bildirim.sinirEvSahibi" : "bildirim.sinir"));
    });
});
