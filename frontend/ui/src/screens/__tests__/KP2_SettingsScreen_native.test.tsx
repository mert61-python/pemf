/**
 * KP-2 · src/screens/SettingsScreen.tsx (YEREL / telefon yolu, Platform.OS = "ios") · sözleşmeler:
 *  - açılışta kayıtlı sunucu adresi (AsyncStorage) REST tabanına uygulanır ve alanda görünür;
 *  - "Bağlantıyı Test Et": PEMF kimliği (service === "PEMF-Vet") doğrulanan adres taban + kalıcı adres olur, WS yeniden bağlanır;
 *    kimliksiz host (router) → "PEMF cihazı bulunamadı", taban DEĞİŞMEZ; biçimi bozuk adres → "Geçersiz adres", ayar BOZULMAZ;
 *  - "Ağı Yeniden Tara": keşif merdiveni kayıtlı adresi doğrularsa şema/port ayıklanmış IP gösterilir + WS yeniden bağlanır;
 *    hiçbir basamakta cihaz yoksa "Ağda PEMF cihazı bulunamadı";
 *  - "Cihaza Bağlan" (eşleştirme kodu): bulut çözümü + kimlik + jeton takası başarılı → taban tünel adresine geçer, "bağlandı";
 *  - kopyalama (pano yok): değer "elle kopyalayın" metniyle yerel uyarı penceresinde;
 *  - "Ayarları Kaydet": kimliği doğrulanan ama biçimi geçersiz adres → "Geçersiz sunucu adresi — kaydedilmedi", /settings/ GİTMEZ;
 *  - profil düzenleme: TÜM alanlar yüklenir, yalnız DEĞİŞEN alan yazılır (INC-D-73) → gizli profil alanları kaydederken KORUNUR (veri
 *    kaybı yok; Supabase user_metadata'yı birleştirir), form açıkken profil geç gelirse dokunulmamış alanlar dolar, ad/soyad boşsa Supabase'e
 *    GİDİLMEZ, Supabase hatası kullanıcıya eşlenmiş metinle söylenir, İptal formu kapatır.
 * GERÇEK: SettingsScreen, apiClient, config, discovery (checkHealth / discoverBackend), pairing (cihazaBaglan / eslesmeMesaji),
 *         deviceRegistry, duzHttpKapisi, supabaseAuth (updateProfile → mapError).
 * SAHTE (en alt kat / ekran dışı): fetch, Supabase istemcisi (`createClient` → rpc / auth.updateUser), yerel mDNS modülü
 *   (react-native-zeroconf: jest'te yerel modül yok → kurucu atar), Alert, Platform.OS, ekranın bağlamları (kip, oturum, canlı veri).
 */
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
const mockKip = { isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ setUserMode: jest.fn(), ...mockKip }),
}));
const mockOturum: { session: unknown } = { session: null };
jest.mock("@/context/AuthContext", () => ({ useAuth: () => mockOturum }));
const mockReconnect = jest.fn();
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ reconnect: mockReconnect, wsConnected: false, snapshot: {} }) }));
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => async () => true }));
const mockUpdateUser = jest.fn();
const mockRpc = jest.fn();
jest.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: {
      updateUser: (...a: unknown[]) => mockUpdateUser(...a),
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
    },
    rpc: (...a: unknown[]) => mockRpc(...a),
  }),
}));
// Yerel ağ bilgisi (platform katı): telefon 192.168.1.23 ile Wi-Fi'de. Gerçek modül jest'te yerel köprüsüz kendi iç durumunda
// işlenmeyen ret üretiyor (ölçüldü: "Cannot read properties of undefined (reading 'isInternetReachable')").
jest.mock("@react-native-community/netinfo", () => ({
  __esModule: true,
  default: { fetch: async () => ({ type: "wifi", details: { ipAddress: "192.168.1.23" } }) },
}));
jest.mock("react-native-zeroconf", () => ({
  __esModule: true,
  default: function Zeroconf() {
    throw new Error("RNZeroconf yerel modülü yok (jest)");
  },
}));

import React from "react";
import { Alert, Platform, StyleSheet } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";
import i18n from "i18next";

import { acikFormVarMi } from "@/tutorial/openForm";
import { SettingsScreen } from "@/screens/SettingsScreen";
import type { AyarBolumu } from "@/config/access";
import { serviceConfig, updateServiceConfig } from "@/services/config";

const t = (k: string, o?: Record<string, unknown>) => i18n.t(k, o as never) as unknown as string;
const PEMF = (deviceId: string) => ({ service: "PEMF-Vet", status: "online", deviceId });

type Cagri = { url: string; yontem: string; govde: unknown };
let cagrilar: Cagri[];
/** URL → [durum, gövde]; tanımsızsa 404. */
let yanitlar: Record<string, [number, unknown]>;

function sahteYanit(veri: unknown, durum = 200) {
  const govde = JSON.stringify(veri);
  return {
    ok: durum >= 200 && durum < 300,
    status: durum,
    headers: { get: () => "application/json" },
    text: async () => govde,
    json: async () => JSON.parse(govde),
  };
}

const orijinalOS = Platform.OS;
let alertCasus: jest.SpyInstance;
beforeAll(() => {
  Object.defineProperty(Platform, "OS", { configurable: true, get: () => "ios" });
});
afterAll(() => {
  Object.defineProperty(Platform, "OS", { configurable: true, get: () => orijinalOS });
});

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  updateServiceConfig("http://127.0.0.1:8000");
  serviceConfig.apiToken = "";
  mockKip.isExpert = true;
  mockKip.isResearcher = false;
  mockOturum.session = null;
  mockUpdateUser.mockResolvedValue({ data: {}, error: null });
  mockRpc.mockResolvedValue({ data: [], error: null });
  alertCasus = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  cagrilar = [];
  yanitlar = {
    "http://127.0.0.1:8000/api/health": [200, { ...PEMF("yerel-cihaz"), pairingCode: "KP2KOD", deviceId: "cihaz-kp2-0001", cloudRegistry: "ok" }],
  };
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const u = String(url).split("?")[0];
    cagrilar.push({ url: u, yontem: (init?.method || "GET").toUpperCase(), govde: init?.body ? JSON.parse(String(init.body)) : null });
    const y = yanitlar[u];
    return y ? sahteYanit(y[1], y[0]) : sahteYanit({ detail: "Not Found" }, 404);
  });
});

afterEach(async () => {
  alertCasus.mockRestore();
  updateServiceConfig("http://127.0.0.1:8000");
  serviceConfig.apiToken = "";
  await AsyncStorage.clear();
});

// B5 (E:G5b-5): Ayarlar bölümlü — bağlantı testleri "baglanti", profil düzenleme "hesap" bölümünde (derin bağlantı `baslangicBolumu`).
let bolum: AyarBolumu = "baglanti";
beforeEach(() => { bolum = "baglanti"; });
async function ciz() {
  const u = render(<SettingsScreen baslangicBolumu={bolum} />);
  await act(async () => {});
  await act(async () => {});
  // SHP-7 (E:G5b-5): telefonda elle adres + "Bağlantıyı Test Et" + kaydet KATLI "Gelişmiş" altında — bu dosyanın sınadığı kollar için açılır
  // (katlı açılış ayrıca `SettingsBaglanti.SHP7` testinde).
  const g = u.queryByTestId("baglanti-gelismis");
  if (g) fireEvent.press(g);
  return u;
}
const toastlar = () => mockToast.mock.calls.map((c) => [String(c[0]), c[1]] as [string, unknown]);
const MANUEL = () => t("ayarlar.baglanti.manuelEtiketi");

describe("açılış — kayıtlı sunucu adresi", () => {
  test("kayıtlı @pemf_server_address yerelde REST tabanına uygulanır ve manuel alanda görünür", async () => {
    await AsyncStorage.setItem("@pemf_server_address", "192.168.1.60");
    yanitlar["http://192.168.1.60:8000/api/health"] = [200, PEMF("d60")];
    const u = await ciz();
    expect(serviceConfig.apiBaseUrl).toBe("http://192.168.1.60:8000/api");
    expect(u.getByLabelText(MANUEL()).props.value).toBe("192.168.1.60");
  });

  test("yalnız eski @pemf_server_ip anahtarı varsa o okunur ve uygulanır", async () => {
    await AsyncStorage.setItem("@pemf_server_ip", "10.0.0.7");
    const u = await ciz();
    expect(serviceConfig.apiBaseUrl).toBe("http://10.0.0.7:8000/api");
    expect(u.getByLabelText(MANUEL()).props.value).toBe("10.0.0.7");
  });
});

describe("Bağlantıyı Test Et (yerel) — yalnız PEMF kimliği doğrulanan adres taban olur", () => {
  async function testEt(adres: string) {
    const u = await ciz();
    fireEvent.changeText(u.getByLabelText(MANUEL()), adres);
    await act(async () => { fireEvent.press(u.getByText(t("ayarlar.baglanti.testEt"))); });
    await act(async () => {});
    return u;
  }

  test("PEMF-Vet yanıtı → taban + kalıcı adres + WS yeniden bağlanır, 'Bağlantı başarılı', 'Bağlı' rozeti", async () => {
    yanitlar["http://192.168.1.70:8000/api/health"] = [200, PEMF("d70")];
    const u = await testEt("192.168.1.70");
    await waitFor(() => expect(toastlar()).toEqual([[t("ayarlar.baglanti.basarili"), "success"]]));
    expect(serviceConfig.apiBaseUrl).toBe("http://192.168.1.70:8000/api");
    expect(await AsyncStorage.getItem("@pemf_server_address")).toBe("192.168.1.70");
    expect(mockReconnect).toHaveBeenCalledTimes(1);
    expect(u.getByText(t("ayarlar.baglanti.durumBagli"))).toBeTruthy();
  });

  // KP-7 B (işlev ölçüsü): kalıcı adres YAZILAMAZSA (depo arızası) bağlantı yine kurulur — taban + WS bu oturumda yeni cihazda,
  // 'Bağlantı başarılı' (yalnız bir sonraki açılışta adres hatırlanmaz).
  test("kalıcı adres yazılamasa da bağlantı kurulur: taban + WS yeni cihazda, 'Bağlantı başarılı'", async () => {
    yanitlar["http://192.168.1.71:8000/api/health"] = [200, PEMF("d71")];
    // ⚠️ AsyncStorage.setItem zaten bir jest.fn (depo sahtesi): `spyOn` + `mockRestore` onun ASIL uygulamasını siler ve sonraki
    // testlerin deposu bozulur (ölçüldü: "Ağı Yeniden Tara" kırmızı). Asıl uygulama saklanır, yalnız adres anahtarı reddedilir, geri konur.
    const yaz = AsyncStorage.setItem as unknown as jest.Mock;
    const gercek = yaz.getMockImplementation()!;
    yaz.mockImplementation((k: string, v: string) =>
      k === "@pemf_server_address" ? Promise.reject(new Error("depo yazılamadı")) : gercek(k, v),
    );
    try {
      await testEt("192.168.1.71");
      await waitFor(() => expect(toastlar()).toEqual([[t("ayarlar.baglanti.basarili"), "success"]]));
      expect(yaz).toHaveBeenCalledWith("@pemf_server_address", "192.168.1.71");
      expect(await AsyncStorage.getItem("@pemf_server_address")).toBeNull();
      expect(serviceConfig.apiBaseUrl).toBe("http://192.168.1.71:8000/api");
      expect(mockReconnect).toHaveBeenCalledTimes(1);
    } finally {
      yaz.mockImplementation(gercek);
    }
  });

  test("/api/health 200 ama PEMF kimliği YOK (router paneli) → 'PEMF cihazı bulunamadı', taban/kalıcı adres DEĞİŞMEZ", async () => {
    yanitlar["http://192.168.1.1:8000/api/health"] = [200, { status: "online" }];
    const u = await testEt("192.168.1.1");
    await waitFor(() => expect(toastlar()).toEqual([[t("ayarlar.baglanti.cihazYok"), "error"]]));
    expect(serviceConfig.apiBaseUrl).toBe("http://127.0.0.1:8000/api");
    expect(await AsyncStorage.getItem("@pemf_server_address")).toBeNull();
    expect(mockReconnect).not.toHaveBeenCalled();
    expect(u.getByText(t("ayarlar.baglanti.durumBaglanamadi"))).toBeTruthy();
  });

  test("kimlik doğrulansa da biçimi geçersiz adres ('/' içerir) → 'Geçersiz adres biçimi', ayar BOZULMAZ, kalıcı yazım yok", async () => {
    yanitlar["http://192.168.1.1/kotu:8000/api/health"] = [200, PEMF("dX")];
    await testEt("192.168.1.1/kotu");
    await waitFor(() => expect(toastlar()).toEqual([[t("ayarlar.baglanti.gecersizAdres"), "error"]]));
    expect(serviceConfig.apiBaseUrl).toBe("http://127.0.0.1:8000/api");
    expect(await AsyncStorage.getItem("@pemf_server_address")).toBeNull();
    expect(mockReconnect).not.toHaveBeenCalled();
  });
});

describe("Ağı Yeniden Tara (yerel) — gerçek keşif merdiveni", () => {
  test("kayıtlı adres doğrulanınca şema/port ayıklanmış IP gösterilir, 'cihaz bulundu' + WS yeniden bağlanır", async () => {
    await AsyncStorage.setItem("@pemf_server_address", "http://192.168.1.80:8000");
    yanitlar["http://192.168.1.80:8000/api/health"] = [200, PEMF("d80")];
    const u = await ciz();
    await act(async () => { fireEvent.press(u.getByText(t("ayarlar.baglanti.yenidenTara"))); });
    await waitFor(() => expect(mockReconnect).toHaveBeenCalledTimes(1));
    expect(toastlar()).toEqual([
      [t("ayarlar.baglanti.taraniyor"), "info"],
      [t("ayarlar.baglanti.bulundu", { adres: "192.168.1.80" }), "success"],
    ]);
    expect(u.getByLabelText(MANUEL()).props.value).toBe("192.168.1.80");
    expect(u.getByText(t("ayarlar.baglanti.durumBagli"))).toBeTruthy();
  });

  test("hiçbir basamakta (kayıtlı / mDNS / uzak / alt ağ) PEMF yok → 'Ağda PEMF cihazı bulunamadı' (info), 'Bağlanamadı'", async () => {
    delete yanitlar["http://127.0.0.1:8000/api/health"];
    const u = await ciz();
    await act(async () => { fireEvent.press(u.getByText(t("ayarlar.baglanti.yenidenTara"))); });
    await waitFor(() => expect(toastlar()).toHaveLength(2), { timeout: 15000 });
    expect(toastlar()[1]).toEqual([t("ayarlar.baglanti.agdaYok"), "info"]);
    expect(mockReconnect).not.toHaveBeenCalled();
    expect(u.getByText(t("ayarlar.baglanti.durumBaglanamadi"))).toBeTruthy();
    // alt ağ taraması gerçekten koştu (son çare basamağı) ama hiçbir adres uygulanmadı
    expect(cagrilar.some((c) => /^http:\/\/192\.168\.1\.\d+:8000\/api\/health$/.test(c.url))).toBe(true);
    expect(serviceConfig.apiBaseUrl).toBe("http://127.0.0.1:8000/api");
  });
});

describe("Cihaza Bağlan (eşleştirme kodu) — başarılı yol", () => {
  test("bulut çözümü + PEMF kimliği + jeton takası → taban tünele geçer, adres alanda, 'bağlandı', WS yeniden bağlanır", async () => {
    const TUNEL = "https://kp2-cihaz.trycloudflare.com";
    mockRpc.mockResolvedValue({
      data: [{ device_id: "DEV-KP2", name: "Klinik", tunnel_url: TUNEL, local_ip: null, last_seen: new Date().toISOString() }],
      error: null,
    });
    yanitlar[`${TUNEL}/api/health`] = [200, PEMF("DEV-KP2")];
    yanitlar[`${TUNEL}/api/auth/exchange`] = [200, { token: "kp2-jeton" }];
    const u = await ciz();
    fireEvent.changeText(u.getByLabelText(t("ayarlar.eslestirme.uzakBaglanEtiketi")), " abc 123 ");
    expect(u.getByLabelText(t("ayarlar.eslestirme.uzakBaglanEtiketi")).props.value).toBe("ABC123");
    await act(async () => { fireEvent.press(u.getByText(t("ayarlar.eslestirme.baglan"))); });
    await waitFor(() => expect(toastlar()).toEqual([[t("ayarlar.eslestirme.sonucOk"), "success"]]));
    expect(mockRpc).toHaveBeenCalledWith("resolve_device", { p_code: "ABC123" });
    // S-242.4: takas gövdesi kodla birlikte telefonun adını da taşır (iOS'ta Brand / Model yok → katalogdaki varsayılan ad).
    expect(cagrilar.find((c) => c.url === `${TUNEL}/api/auth/exchange`)?.govde).toEqual({
      code: "ABC123",
      ad: t("ayarlar.eslesmisCihazlar.varsayilanAd"),
    });
    expect(serviceConfig.apiBaseUrl).toBe(`${TUNEL}/api`);
    expect(serviceConfig.apiToken).toBe("kp2-jeton");
    expect(mockReconnect).toHaveBeenCalledTimes(1);
    expect(u.getByLabelText(MANUEL()).props.value).toBe(TUNEL);
    expect(u.getByText(t("ayarlar.baglanti.durumBagli"))).toBeTruthy();
    expect(u.getByText(t("ayarlar.eslestirme.baglan"))).toBeTruthy(); // "Bağlanıyor..." kilidi kalktı
  });
});

describe("kopyalama (yerel — pano kütüphanesi yok)", () => {
  // Eşleştirme kodu telefonda hiç çizilmez: sunucu kodu yalnız cihazın kendi ekranına verir (`/health` `pairingCode`).
  test("cihaz kimliği 'elle kopyalayın' metniyle yerel uyarı penceresinde gösterilir", async () => {
    const u = await ciz();
    await waitFor(() => expect(u.getByTestId("eslestirme-ayrinti")).toBeTruthy());
    fireEvent.press(u.getByTestId("eslestirme-ayrinti")); // UX-030: cihaz kimliği "Ayrıntı" altında
    expect(u.getByText(/cihaz-kp2-0001/)).toBeTruthy();
    fireEvent.press(u.getByLabelText(t("ayarlar.kopyala.etiket", { etiket: t("ayarlar.eslestirme.cihazKimligi") })));
    expect(alertCasus).toHaveBeenLastCalledWith(
      t("ayarlar.eslestirme.cihazKimligi"),
      t("ayarlar.kopyala.elle", { deger: "cihaz-kp2-0001" }),
    );
    expect(mockToast).not.toHaveBeenCalled();
  });
});

describe("Ayarları Kaydet (yerel)", () => {
  test("kimliği doğrulanan ama biçimi geçersiz adres → 'Geçersiz sunucu adresi — kaydedilmedi', /settings/ GÖNDERİLMEZ", async () => {
    yanitlar["http://192.168.1.1/kotu:8000/api/health"] = [200, PEMF("dX")];
    const u = await ciz();
    fireEvent.changeText(u.getByLabelText(MANUEL()), "192.168.1.1/kotu");
    await act(async () => { fireEvent.press(u.getByText(t("ayarlar.baglanti.adresiKaydet"))); });
    await waitFor(() => expect(u.getByText(t("ayarlar.baglanti.adresKaydedilmedi"))).toBeTruthy());
    expect(cagrilar.filter((c) => c.yontem === "POST" && /\/settings\/$/.test(c.url))).toEqual([]);
    expect(await AsyncStorage.getItem("@pemf_server_address")).toBeNull();
    expect(serviceConfig.apiBaseUrl).toBe("http://127.0.0.1:8000/api");
  });

  // SHP-7 (E:G5b-5): web'deki kaydetme kolları (durum satırı zamanlayıcısı, sunucu reddi) buraya taşındı — kaydet artık yalnız telefonda.
  const kaydetBas = async (u: Awaited<ReturnType<typeof ciz>>) => {
    await act(async () => { fireEvent.press(u.getByText(t("ayarlar.baglanti.adresiKaydet"))); });
    for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); });
  };
  // INC-E-36 (R4a-12 MET-5): düğme "Adresi kaydet" → sonuç da "Adres kaydedildi." (genel "Ayarlar başarıyla kaydedildi." değil).
  test("adres kaydı başarılıysa 'Adres kaydedildi' satırı 3 sn sonra kendiliğinden silinir", async () => {
    yanitlar["http://127.0.0.1:8000/api/settings/"] = [200, { status: "success" }];
    const u = await ciz();
    jest.useFakeTimers();
    try {
      await kaydetBas(u);
      expect(u.queryByText(t("ayarlar.baglanti.adresKaydedildi"))).toBeTruthy();
      await act(async () => { jest.advanceTimersByTime(2999); });
      expect(u.queryByText(t("ayarlar.baglanti.adresKaydedildi"))).toBeTruthy();
      await act(async () => { jest.advanceTimersByTime(1); });
      expect(u.queryByText(t("ayarlar.baglanti.adresKaydedildi"))).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  test("art arda iki başarılı kayıt: satır İKİNCİ kayıttan 3 sn sonra silinir (ilk zamanlayıcı erken silmez)", async () => {
    yanitlar["http://127.0.0.1:8000/api/settings/"] = [200, { status: "success" }];
    const u = await ciz();
    jest.useFakeTimers();
    try {
      await kaydetBas(u);
      await act(async () => { jest.advanceTimersByTime(2000); });
      await kaydetBas(u);
      expect(cagrilar.filter((k) => k.yontem === "POST" && /\/settings\/$/.test(k.url))).toHaveLength(2);
      await act(async () => { jest.advanceTimersByTime(1000); }); // ilk kaydın 3 sn'si doldu
      expect(u.queryByText(t("ayarlar.baglanti.adresKaydedildi"))).toBeTruthy();
      await act(async () => { jest.advanceTimersByTime(2000); });
      expect(u.queryByText(t("ayarlar.baglanti.adresKaydedildi"))).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  // INC-E-38 (1) (Y686, R4a-13 VG-1 / MET-4): adres kimlik sondasından geçip KALICI yazıldıktan ve bağlantı ona geçtikten SONRA giden ilgisiz
  // /settings/ POST'u sonucu belirliyordu — POST düşerse (eşleşmemiş cihaz 401, sunucu 500) adres kaydedildiği hâlde "Kaydetme hatası." deniyordu
  // (Y151). Sonuç adres adımına bağlı: adres kaydedildiyse bunu söyler, POST hatası AYRI ve eylemli; adres kalıcılaşmadıysa "Kaydetme hatası.".
  // DA-53 (INC-E-39): ekranda karşılığı olmayan `ble_gateway_mac` / `mqtt_broker` / `mqtt_port` / `server_ip` her kayıtta gidip cihazdakini eziyordu.
  test("DA-53: adres kaydı cihazın HİÇBİR ayarını değiştirmez (boş gövde) ve ekran açılışta /settings/ okumaz", async () => {
    yanitlar["http://127.0.0.1:8000/api/settings/"] = [200, { status: "success", mqtt_broker: "10.0.0.9" }];
    const u = await ciz();
    await kaydetBas(u);
    await waitFor(() => expect(u.queryByText(t("ayarlar.baglanti.adresKaydedildi"))).toBeTruthy());
    const settings = cagrilar.filter((k) => /\/settings\/$/.test(k.url));
    expect(settings.map((k) => [k.yontem, k.govde])).toEqual([["POST", {}]]);
    // Alan ve düğme aynı şeyi "cihaz adresi" diye adlandırır.
    expect(MANUEL()).toBe("Cihaz adresi");
    expect(u.getByLabelText("Cihaz adresi").props.value).toBe("127.0.0.1");
  });

  test("KRİTİK INC-E-38 (1): /settings/ reddedilirse (500) adres YİNE kaydedilmiştir — satır bunu söyler + ayarların gönderilemediğini ve ne yapılacağını", async () => {
    yanitlar["http://127.0.0.1:8000/api/settings/"] = [500, { detail: "db kilitli" }];
    const u = await ciz();
    await kaydetBas(u);
    await waitFor(() => expect(u.queryByText(t("ayarlar.baglanti.ayarlarGonderilemedi"))).toBeTruthy());
    expect(cagrilar.filter((k) => k.yontem === "POST" && /\/settings\/$/.test(k.url))).toHaveLength(1);
    expect(await AsyncStorage.getItem("@pemf_server_address")).toBe("127.0.0.1"); // adres (alandaki) GERÇEKTEN kalıcı
    expect(u.queryByText(t("ayarlar.kayitHatasi"))).toBeNull();
    expect(t("ayarlar.baglanti.ayarlarGonderilemedi")).toMatch(/^Adres kaydedildi; .*eşleştirme kodunu/);
  });

  test("INC-E-38 (1): adres KALICI yazılamadıysa (depolama hatası) POST başarılı olsa da 'Adres kaydedildi' DENMEZ — 'Kaydetme hatası.'", async () => {
    yanitlar["http://127.0.0.1:8000/api/settings/"] = [200, { status: "success" }];
    const u = await ciz();
    // ⚠️ spyOn + mockRestore depo sahtesinin ASIL uygulamasını siler (yukarıdaki KP-7 B notu) — asıl uygulama saklanır, geri konur.
    const yaz = AsyncStorage.setItem as unknown as jest.Mock;
    const gercek = yaz.getMockImplementation()!;
    yaz.mockImplementation((k: string, v: string) =>
      k === "@pemf_server_address" ? Promise.reject(new Error("disk dolu")) : gercek(k, v),
    );
    try {
      await kaydetBas(u);
      await waitFor(() => expect(u.queryByText(t("ayarlar.kayitHatasi"))).toBeTruthy());
      expect(cagrilar.filter((k) => k.yontem === "POST" && /\/settings\/$/.test(k.url))).toHaveLength(1); // POST başarılıydı
      expect(u.queryByText(t("ayarlar.baglanti.adresKaydedildi"))).toBeNull();
      expect(u.queryByText(t("ayarlar.baglanti.ayarlarGonderilemedi"))).toBeNull();
    } finally {
      yaz.mockImplementation(gercek);
    }
  });
});

// ── Profil düzenleme ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const PROFIL = {
  first_name: "Ayşe", last_name: "Kaya", title: "Vet. Hekim", phone: "05550000000",
  clinic_name: "Pati Klinik", clinic_phone: "02320000000", city: "İzmir", district: "Bornova", address: "Kazım Dirik",
  institution: "İKÇÜ", department: "Biyomühendislik", academic_title: "Dr.",
};

describe("profil düzenleme — gizli profil alanları kaydederken SİLİNMEZ", () => {
  beforeEach(() => { bolum = "hesap"; });
  /** Supabase `updateUser({ data })` user_metadata'yı BİRLEŞTİRİR: gönderilmeyen alan sunucuda aynen kalır. */
  const sunucuda = (once: Record<string, string>) => ({ ...once, ...mockUpdateUser.mock.calls[0][0].data });

  test("KRİTİK (INC-D-73 VG-1): yalnız telefon değişince yalnız telefon yazılır; öteki alanlara DOKUNULMAZ", async () => {
    mockOturum.session = { email: "ayse@klinik.com", profile: { ...PROFIL } };
    const u = await ciz();
    fireEvent.press(u.getByLabelText(t("ayarlar.hesap.duzenleEtiketi")));
    fireEvent.changeText(u.getByPlaceholderText(t("ayarlar.hesap.cepTelefonu")), "0555");
    await act(async () => { fireEvent.press(u.getByText(t("ayarlar.kaydet"))); });
    await waitFor(() => expect(mockUpdateUser).toHaveBeenCalledTimes(1));
    expect(mockUpdateUser.mock.calls[0][0]).toEqual({ data: { phone: "0555" } });
  });

  test("KRİTİK SIRA (INC-D-73 VG-1, geç gelen veri): form açıkken profil SONRADAN gelir → dokunulmamış alanlar dolar, yazılan korunur; kayıtlı bilgi boşla EZİLMEZ", async () => {
    mockOturum.session = { email: "ayse@klinik.com", profile: undefined }; // çevrimdışı açılış: profil henüz yok
    const u = await ciz();
    fireEvent.press(u.getByLabelText(t("ayarlar.hesap.duzenleEtiketi")));
    expect(u.getByPlaceholderText(t("ayarlar.hesap.klinikAdi")).props.value).toBe("");
    fireEvent.changeText(u.getByPlaceholderText(t("ayarlar.hesap.cepTelefonu")), "0555");
    mockOturum.session = { email: "ayse@klinik.com", profile: { ...PROFIL } };
    u.rerender(<SettingsScreen baslangicBolumu={bolum} />);
    await act(async () => {});
    expect(u.getByPlaceholderText(t("ayarlar.hesap.klinikAdi")).props.value).toBe("Pati Klinik");
    expect(u.getByLabelText(t("ayarlar.hesap.ad")).props.value).toBe("Ayşe");
    expect(u.getByPlaceholderText(t("ayarlar.hesap.cepTelefonu")).props.value).toBe("0555");
    await act(async () => { fireEvent.press(u.getByText(t("ayarlar.kaydet"))); });
    await waitFor(() => expect(mockUpdateUser).toHaveBeenCalledTimes(1));
    expect(mockUpdateUser.mock.calls[0][0]).toEqual({ data: { phone: "0555" } });
  });

  test("KRİTİK SIRA (INC-D-73): yalnız soyad değişir → soyad + tam ad; kaydet hiçbir şey değişmediyse ağa GİTMEZ, form kapanır", async () => {
    mockOturum.session = { email: "ayse@klinik.com", profile: { ...PROFIL } };
    const u = await ciz();
    fireEvent.press(u.getByLabelText(t("ayarlar.hesap.duzenleEtiketi")));
    await act(async () => { fireEvent.press(u.getByText(t("ayarlar.kaydet"))); });
    expect(mockUpdateUser).not.toHaveBeenCalled();
    expect(u.queryByLabelText(t("ayarlar.hesap.ad"))).toBeNull();
    fireEvent.press(u.getByLabelText(t("ayarlar.hesap.duzenleEtiketi")));
    fireEvent.changeText(u.getByLabelText(t("ayarlar.hesap.soyad")), " Demir ");
    await act(async () => { fireEvent.press(u.getByText(t("ayarlar.kaydet"))); });
    await waitFor(() => expect(mockUpdateUser).toHaveBeenCalledTimes(1));
    expect(mockUpdateUser.mock.calls[0][0]).toEqual({ data: { last_name: "Demir", full_name: "Ayşe Demir" } });
  });

  test("KRİTİK (INC-D-73): silinen alan boş yazılır (boşaltmak da değişikliktir)", async () => {
    mockOturum.session = { email: "ayse@klinik.com", profile: { ...PROFIL } };
    const u = await ciz();
    fireEvent.press(u.getByLabelText(t("ayarlar.hesap.duzenleEtiketi")));
    fireEvent.changeText(u.getByPlaceholderText(t("ayarlar.hesap.acikAdres")), "");
    await act(async () => { fireEvent.press(u.getByText(t("ayarlar.kaydet"))); });
    await waitFor(() => expect(mockUpdateUser).toHaveBeenCalledTimes(1));
    expect(mockUpdateUser.mock.calls[0][0]).toEqual({ data: { address: "" } });
  });

  test("alanlar ikişer dizilir (tasarım s. 65); açık adres tam en; 240 px'ten dar kalacaksa tek sıra", async () => {
    mockOturum.session = { email: "ayse@klinik.com", profile: { ...PROFIL } };
    const u = await ciz();
    fireEvent.press(u.getByLabelText(t("ayarlar.hesap.duzenleEtiketi")));
    const yer = (alan: string) => {
      let oge = u.getByLabelText(t(`ayarlar.hesap.${alan}`)).parent;
      while (oge && !StyleSheet.flatten(oge.props.style)?.flexBasis) oge = oge.parent;
      const { flexBasis, minWidth } = StyleSheet.flatten(oge?.props.style);
      return [flexBasis, minWidth];
    };
    expect(["ad", "soyad", "unvan", "telefon", "klinik", "sehirIl", "ilce"].map(yer)).toEqual(Array(7).fill(["45%", 240]));
    expect(yer("adres")).toEqual(["100%", 240]);
  });

  test("VETERİNER: form tüm alanlarla dolar; düzenlenenler Supabase'e gider, gizli araştırma alanları AYNEN kalır; başarı → form kapanır", async () => {
    mockOturum.session = { email: "ayse@klinik.com", profile: { ...PROFIL } };
    const u = await ciz();
    fireEvent.press(u.getByLabelText(t("ayarlar.hesap.duzenleEtiketi")));
    expect(u.getByLabelText(t("ayarlar.hesap.ad")).props.value).toBe("Ayşe");
    expect(u.getByPlaceholderText(t("ayarlar.hesap.klinikAdi")).props.value).toBe("Pati Klinik");
    expect(u.queryByPlaceholderText(t("ayarlar.hesap.kurumOrnek"))).toBeNull();
    const yaz = (yer: string, v: string) => fireEvent.changeText(u.getByPlaceholderText(yer), v);
    fireEvent.changeText(u.getByLabelText(t("ayarlar.hesap.ad")), "  Zeynep ");
    fireEvent.changeText(u.getByLabelText(t("ayarlar.hesap.soyad")), "Demir ");
    yaz(t("ayarlar.hesap.unvanOrnek"), "Uzm. Vet.");
    yaz(t("ayarlar.hesap.cepTelefonu"), "05551112233");
    yaz(t("ayarlar.hesap.klinikAdi"), "Yeni Klinik");
    fireEvent.changeText(u.getByLabelText(t("ayarlar.hesap.sehirIl")), "Ankara");
    fireEvent.changeText(u.getByLabelText(t("ayarlar.hesap.ilce")), "Çankaya");
    yaz(t("ayarlar.hesap.acikAdres"), "Atatürk Blv. 1");
    yaz(t("ayarlar.hesap.klinikAcilTelefonOrnek"), "03120000000");
    await act(async () => { fireEvent.press(u.getByText(t("ayarlar.kaydet"))); });
    await waitFor(() => expect(toastlar()).toEqual([[t("ayarlar.hesap.guncellendi"), "success"]]));
    expect(mockUpdateUser).toHaveBeenCalledTimes(1);
    expect(sunucuda(PROFIL)).toEqual({
      first_name: "Zeynep", last_name: "Demir", full_name: "Zeynep Demir", title: "Uzm. Vet.", phone: "05551112233",
      clinic_name: "Yeni Klinik", clinic_phone: "03120000000", city: "Ankara", district: "Çankaya", address: "Atatürk Blv. 1",
      institution: "İKÇÜ", department: "Biyomühendislik", academic_title: "Dr.",
    });
    expect(u.queryByLabelText(t("ayarlar.hesap.ad"))).toBeNull();
    expect(u.getByLabelText(t("ayarlar.hesap.duzenleEtiketi"))).toBeTruthy();
  });

  test("KRİTİK BG37 (Y770): EV SAHİBİ 'Veterinerinizin telefonu'nu yazar → klinik telefonu olarak kaydedilir (ağrı sonucunda aranır); klinik adı sorulmaz", async () => {
    mockKip.isExpert = false;
    mockOturum.session = { email: "sahip@ev.com", profile: { first_name: "Ayşe", last_name: "Kaya", clinic_phone: "02320000000" } };
    const u = await ciz();
    expect(u.getByText(t("ayarlar.hesap.veterinerTelefonu"))).toBeTruthy();
    expect(u.getByText("02320000000")).toBeTruthy();
    expect(u.queryByText(t("ayarlar.hesap.klinikAcilTelefon"))).toBeNull();
    fireEvent.press(u.getByLabelText(t("ayarlar.hesap.duzenleEtiketi")));
    expect(u.queryByPlaceholderText(t("ayarlar.hesap.klinikAdi"))).toBeNull();
    const kutu = u.getByLabelText(t("ayarlar.hesap.veterinerTelefonu"));
    expect(kutu.props.placeholder).toBe(t("ayarlar.hesap.klinikAcilTelefonOrnek")); // göz R2-27: örnek numara; ne işe yaradığı altında
    expect(u.getByText(t("ayarlar.hesap.veterinerTelefonuOrnek"))).toBeTruthy();
    fireEvent.changeText(kutu, "0232 555 00 11");
    await act(async () => { fireEvent.press(u.getByText(t("ayarlar.kaydet"))); });
    await waitFor(() => expect(mockUpdateUser).toHaveBeenCalledWith({ data: { clinic_phone: "0232 555 00 11" } }));
  });

  test("ARAŞTIRMA: kurum/bölüm/ünvan düzenlenir, gizli klinik alanları AYNEN korunur", async () => {
    mockKip.isExpert = false;
    mockKip.isResearcher = true;
    mockOturum.session = { email: "ayse@klinik.com", profile: { ...PROFIL } };
    const u = await ciz();
    fireEvent.press(u.getByLabelText(t("ayarlar.hesap.duzenleEtiketi")));
    expect(u.queryByPlaceholderText(t("ayarlar.hesap.klinikAdi"))).toBeNull();
    fireEvent.changeText(u.getByPlaceholderText(t("ayarlar.hesap.kurumOrnek")), "ODTÜ");
    fireEvent.changeText(u.getByPlaceholderText(t("ayarlar.hesap.bolumOrnek")), "Fizik");
    fireEvent.changeText(u.getByPlaceholderText(t("ayarlar.hesap.akademikUnvanOrnek")), "Doç. Dr.");
    await act(async () => { fireEvent.press(u.getByText(t("ayarlar.kaydet"))); });
    await waitFor(() => expect(mockUpdateUser).toHaveBeenCalledTimes(1));
    expect(sunucuda(PROFIL)).toEqual({ ...PROFIL, institution: "ODTÜ", department: "Fizik", academic_title: "Doç. Dr." });
  });

  test("ad boş (yalnız boşluk) → Supabase'e GİDİLMEZ, 'Ad ve soyad boş olamaz' (error), form açık kalır", async () => {
    mockOturum.session = { email: "ayse@klinik.com", profile: { ...PROFIL } };
    const u = await ciz();
    fireEvent.press(u.getByLabelText(t("ayarlar.hesap.duzenleEtiketi")));
    fireEvent.changeText(u.getByLabelText(t("ayarlar.hesap.soyad")), "   ");
    await act(async () => { fireEvent.press(u.getByText(t("ayarlar.kaydet"))); });
    expect(mockUpdateUser).not.toHaveBeenCalled();
    expect(within(u.getByTestId("hesap-kaydet-hata")).getByText(t("ayarlar.hesap.adSoyadBos"))).toBeTruthy();
    expect(u.getByLabelText(t("ayarlar.hesap.soyad")).props.value).toBe("   ");
    // Y05: neden formda yazar, balon çıkmaz (sonra açılan şifre penceresinin kutularını örtüyordu); kutu değişince silinir.
    expect(toastlar()).toEqual([]);
    fireEvent.changeText(u.getByLabelText(t("ayarlar.hesap.soyad")), "Kaya");
    expect(u.queryAllByTestId("hesap-kaydet-hata")).toHaveLength(0);
  });

  test("Supabase ağ hatası → eşlenmiş 'sunucuya ulaşılamadı' metni (error); eksik profil alanları forma boş gelir, yazılmaz; form AÇIK", async () => {
    mockOturum.session = { email: "ali@klinik.com", profile: { first_name: "Ali", last_name: "Veli" } };
    mockUpdateUser.mockResolvedValue({ data: null, error: { message: "Failed to fetch" } });
    const u = await ciz();
    fireEvent.press(u.getByLabelText(t("ayarlar.hesap.duzenleEtiketi")));
    expect(u.getByPlaceholderText(t("ayarlar.hesap.klinikAdi")).props.value).toBe("");
    fireEvent.changeText(u.getByLabelText(t("ayarlar.hesap.sehirIl")), "İzmir");
    await act(async () => { fireEvent.press(u.getByText(t("ayarlar.kaydet"))); });
    await waitFor(() => expect(within(u.getByTestId("hesap-kaydet-hata")).getByText(t("giris.hata.sunucuyaUlasilamadi"))).toBeTruthy());
    expect(toastlar()).toEqual([]);
    expect(mockUpdateUser.mock.calls[0][0].data).toEqual({ city: "İzmir" });
    expect(u.getByLabelText(t("ayarlar.hesap.ad")).props.value).toBe("Ali");
  });

  test("hesap servisi neden söylemeden reddederse genel 'güncellenemedi' iletisi; form AÇIK", async () => {
    mockOturum.session = { email: "ayse@klinik.com", profile: { ...PROFIL } };
    const sahte = jest.spyOn(jest.requireActual("@/services/supabaseAuth"), "updateProfile").mockResolvedValue({ ok: false } as never);
    const u = await ciz();
    fireEvent.press(u.getByLabelText(t("ayarlar.hesap.duzenleEtiketi")));
    fireEvent.changeText(u.getByLabelText(t("ayarlar.hesap.sehirIl")), "Bursa");
    await act(async () => { fireEvent.press(u.getByText(t("ayarlar.kaydet"))); });
    expect(within(u.getByTestId("hesap-kaydet-hata")).getByText(t("ayarlar.hesap.guncellenemedi"))).toBeTruthy();
    expect(u.getByLabelText(t("ayarlar.hesap.ad"))).toBeTruthy();
    // İkinci "Kaydet" eski nedeni siler; başarı iletisi bastırılmaz (hata balonu hiç çıkmadı).
    sahte.mockResolvedValue({ ok: true } as never);
    const sonra = Date.now() + 1000; // düğme aynı eylemi 400 ms içinde ikinci kez çalıştırmaz
    const saat = jest.spyOn(Date, "now").mockImplementation(() => sonra);
    await act(async () => { fireEvent.press(u.getByText(t("ayarlar.kaydet"))); });
    saat.mockRestore();
    expect(u.queryAllByTestId("hesap-kaydet-hata")).toHaveLength(0);
    expect(toastlar()).toEqual([[t("ayarlar.hesap.guncellendi"), "success"]]);
    sahte.mockRestore();
  });

  test("İptal → form kapanır, Supabase çağrılmaz, salt-okunur görünüm (eski ad) döner", async () => {
    mockOturum.session = { email: "ayse@klinik.com", profile: { ...PROFIL } };
    const u = await ciz();
    fireEvent.press(u.getByLabelText(t("ayarlar.hesap.duzenleEtiketi")));
    fireEvent.changeText(u.getByLabelText(t("ayarlar.hesap.ad")), "Değişti");
    expect(acikFormVarMi()).toBe(true); // DA-34: tanıtım bu formu sormadan kapatmaz
    fireEvent.press(u.getByText(t("ayarlar.iptal")));
    expect(acikFormVarMi()).toBe(false);
    expect(mockUpdateUser).not.toHaveBeenCalled();
    expect(u.queryByLabelText(t("ayarlar.hesap.ad"))).toBeNull();
    expect(u.queryByText("Değişti")).toBeNull();
    expect(u.getByLabelText(t("ayarlar.hesap.duzenleEtiketi"))).toBeTruthy();
  });
});
