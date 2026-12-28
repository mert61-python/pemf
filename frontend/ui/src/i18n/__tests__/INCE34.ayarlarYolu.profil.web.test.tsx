/**
 * @jest-environment jsdom
 */
/**
 * INC-E-37 (7) (Y685, erken inceleme E-G5b-5b E5b-5 (a) / DG-1 / SERIT-ICI-1) — `INCE34.ayarlarYolu` katalog kapısı kart adının o BÖLÜMDE
 * ve o PROFİLDE çizilip çizilmediğine bakmıyordu: ayarlar.json'da herhangi bir `.baslik` olması yetiyordu. "Ayarlar → Telefonlar → Kabin
 * kamerası" yeşil geçerdi; INC-E-35'in ev sahibinde gizlediği "Uzaktan Erişim Bağlantısı" başlığını anan eşleştirme rehberi de yeşildi.
 * Bu kapı Ayarlar'ı GERÇEKTEN çizer (dört profil × iki yer: cihazın kendi ekranı / tarayıcıdan uzaktan) ve her bölümde görünen kart
 * başlıklarını toplar. Katalogdaki her "Ayarlar → Bölüm → Kart" yolu için: bölüm en az bir yerde çizilir; kart, o bölümün çizildiği HER
 * profilde / yerde görünür (yol profili bilmez — ev sahibinde görünmeyen başlığı anan yol ev sahibini çıkmaza sokar). TR çizilir, EN yollar
 * aynı anahtarlarla eşlenir (bölüm `ayarlar.bolum.*`, kart `ayarlar.*.baslik`).
 * GERÇEK: SettingsScreen, AyarBolumListesi, access.ts, apiClient, i18n. Sahte: fetch, bağlamlar, backend konumu.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
let mockKip: { isExpert: boolean; isResearcher: boolean; userMode?: string | null } = { isExpert: false, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ setUserMode: jest.fn(), ...mockKip }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "sahip@ornek.com", profile: { first_name: "Ece" } } }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ reconnect: jest.fn(), wsConnected: true, snapshot: { espEtkin: true } }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigateTo: jest.fn(), selectedPatient: null, setSelectedPatient: jest.fn(), kontrolHafizasi: { current: {} } }),
}));
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => async () => true }));
jest.mock("@/services/discovery", () => ({ checkHealth: jest.fn(), discoverBackend: jest.fn() }));
jest.mock("@/services/supabaseAuth", () => ({ updateProfile: jest.fn() }));
jest.mock("@/services/pairing", () => ({ cihazaBaglan: jest.fn(), eslesmeMesaji: jest.fn() }));
let mockYerel = true; // backend bu makinede mi (cihazın kendi ekranı)
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => mockYerel }));
// Dijital ikiz kamerası kartı (Servis) yalnız ikiz paketi kuruluyken — kapı paketli kurulumun kartını da görsün.
jest.mock("@/services/ikizKoprusu", () => ({ ...jest.requireActual("@/services/ikizKoprusu"), ikizPaketiVarMi: async () => true }));
jest.mock("expo-linear-gradient", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return { LinearGradient: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children) };
});

import React from "react";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { serviceConfig } from "@/services/config";
import { Sahne } from "../../context/__tests__/operatorAparati";
import { bilgisayarPenceresi, bolumKimlikleri } from "../../screens/__tests__/ayarlarAparati";
import RETENTION from "../../screens/__tests__/__fixtures__/retentionOnaysizBekleyen.F235.json";
import { ayarlarAdlari, BEKLEYEN, degerler, type Dil, yollar } from "./ayarlarYolu";

const KIPLER: Record<string, typeof mockKip> = {
  veteriner: { isExpert: true, isResearcher: false },
  arastirma: { isExpert: false, isResearcher: true },
  evSahibi: { isExpert: false, isResearcher: false },
  profilsiz: { isExpert: false, isResearcher: false, userMode: null },
};
const YERLER: Record<string, boolean> = { cihazEkrani: true, tarayici: false };

/** Bir çizim: `<kip>/<yer>` → bölüm anahtarı (`bolum.*`) → o bölümde görünen kart başlığı anahtarları. */
type Cizim = { ad: string; bolumler: Map<string, Set<string>> };

// Çizimler beforeAll'da → sahte fetch de ORADA kurulur (beforeEach çizimden SONRA koşar: kartlar verisiz çizilirdi).
function sahteFetchKur(): void {
  (global as unknown as { fetch: unknown }).fetch = jest.fn((url: string) => {
    const yol = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "").replace(/^\/api/, "").split("?")[0];
    // Veriye bağlı kartlar da çizilsin (yoksa kapı onları "görünmüyor" sanardı): saklama kartı yalnız karar beklerken — GERÇEK fikstür (1 bekleyen kayıt, DS-10).
    // Bilinmeyen uç 404 (boş `{}` her veri kapısını açıp fikstürü yük taşımaz kılardı — mutant "retention_yok" hayatta kalıyordu).
    const veri = yol === "/health" ? { status: "ok", pairingCode: "AB12CD34", deviceId: "cihaz-kimligi-1", cloudRegistry: "ok" }
      : yol === "/auth/eslesmis-cihazlar" ? { cihazlar: [] } : yol === "/settings/retention" ? RETENTION.govde : null;
    const metin = JSON.stringify(veri ?? { detail: "Not Found" });
    const durum = veri ? 200 : 404;
    return Promise.resolve({ ok: !!veri, status: durum, headers: { get: () => "application/json" }, text: async () => metin, json: async () => JSON.parse(metin) });
  });
}

async function ciz(kip: string, yer: string): Promise<Cizim> {
  const { bolumler: bolumAdlari, kartlar } = ayarlarAdlari("tr");
  mockKip = KIPLER[kip];
  mockYerel = YERLER[yer];
  serviceConfig.apiBaseUrl = "http://127.0.0.1:18080";
  bilgisayarPenceresi();
  const s = new Sahne();
  const kartlari = (b: string) => {
    const icerik = document.querySelector(`[data-testid="ayar-bolumu-${b}"]`)?.textContent ?? "";
    return new Set(kartlar.filter(([, ad]) => icerik.includes(ad)).map(([k]) => k));
  };
  try {
    await s.ciz(<SettingsScreen />);
    await s.bosalt(10);
    const bolumler = new Map<string, Set<string>>();
    // "Hayvanlarım" içerik değil — Hayvanlarım ekranına GEÇİŞ (UX-057); yol tarif edilecek kart taşımaz
    for (const id of bolumKimlikleri().filter((x) => x !== "ayar-bolum-hayvanlarim")) {
      const etiket = (document.querySelector(`[data-testid="${id}"]`)?.textContent ?? "").trim();
      const bolumAnahtari = bolumAdlari.find(([, ad]) => ad === etiket)?.[0];
      if (!bolumAnahtari) throw new Error(`bölüm etiketi katalogda yok: "${etiket}" (${kip}/${yer})`);
      await s.testIdTikla(id);
      await s.bosalt(5);
      bolumler.set(bolumAnahtari, kartlari(id.replace(/^ayar-bolum-/, "")));
    }
    // "Dil" ve "Hakkında" bilgisayarda sekme değil, yanda hep görünür (tasarım s. 63)
    for (const b of ["dil", "hakkinda"]) if (document.querySelector(`[data-testid="ayar-bolumu-${b}"]`)) bolumler.set(`bolum.${b}`, kartlari(b));
    return { ad: `${kip}/${yer}`, bolumler };
  } finally {
    await s.sok();
  }
}

let CIZIMLER: Cizim[] = [];
beforeAll(async () => {
  sahteFetchKur();
  for (const kip of Object.keys(KIPLER)) for (const yer of Object.keys(YERLER)) CIZIMLER.push(await ciz(kip, yer));
}, 120_000);
afterAll(() => { CIZIMLER = []; });

/** Metindeki her yolun GÖRÜNÜRLÜK hatası: bölüm hiçbir yerde çizilmiyor ya da kart, bölümün çizildiği bir profilde / yerde yok. */
function gorunurlukHatalari(metin: string, dil: Dil): string[] {
  const hatalar: string[] = [];
  for (const y of yollar(metin, dil)) {
    if (y.hata || !y.bolumAnahtari) continue; // katalog hatası INCE34'te; `{{bolum}}` çalışma anında dolar
    const yerler = CIZIMLER.filter((c) => c.bolumler.has(y.bolumAnahtari as string));
    if (!yerler.length) {
      hatalar.push(`"${y.bolum}" hiçbir profilde / yerde çizilmiyor`);
      continue;
    }
    if (!y.kartAnahtari) continue;
    for (const c of yerler) {
      if (!c.bolumler.get(y.bolumAnahtari as string)?.has(y.kartAnahtari)) hatalar.push(`${c.ad}: "${y.bolum}" bölümünde "${y.kart}" görünmüyor`);
    }
  }
  return hatalar;
}

describe.each(["tr", "en"] as const)("INC-E-37 (7) (%s): Ayarlar yolunun kartı o bölümde, bölümün çizildiği HER profilde görünür", (dil) => {
  it("KRİTİK: katalogdaki her 'Ayarlar → Bölüm → Kart' yolu gerçek ekranla tutarlı (BEKLEYEN dışında)", () => {
    const bulunan: string[] = [];
    for (const [anahtar, v] of degerler(dil)) {
      if (BEKLEYEN.has(anahtar)) continue;
      for (const h of gorunurlukHatalari(v, dil)) bulunan.push(`${anahtar}: ${h}`);
    }
    expect(bulunan).toEqual([]);
  });

  it("kapı körleşmesin: kartlı yollar gerçekten sınanıyor (rehber + sunucu eşleşme iletileri)", () => {
    const kartli = degerler(dil).filter(([, v]) => yollar(v, dil).some((y) => !y.hata && y.kartAnahtari)).map(([k]) => k);
    for (const k of ["sunucu:kimlik.hata.eslesmeKaydiDolu", "sunucu:kimlik.hata.kaldirJson"]) {
      expect([k, kartli.includes(k)]).toEqual([k, true]);
    }
  });

  it("kapı körleşmesin: başka bölümün kartı, ev sahibinde gizli başlık ve hiç çizilmeyen kart ret; her profilde görünen kart kabul", () => {
    const [bas, tel, hesap] = dil === "tr" ? ["Ayarlar", "Telefonlar", "Hesap ve klinik"] : ["Settings", "Phones", "Account and clinic"];
    const ad = (k: string) => (ayarlarAdlari(dil).kartlar.find(([a]) => a === k) as [string, string])[1];
    expect(gorunurlukHatalari(`${bas} → ${tel} → ${ad("eslestirme.baslik")}`, dil)).toEqual([]);
    expect(gorunurlukHatalari(`${bas} → ${tel} → ${ad("eslesmisCihazlar.baslik")}`, dil)).toEqual([]);
    // Uzak erişim başlığı yalnız telefonda / tarayıcıda: cihazın kendi ekranında hiçbir profilde yok (SHP-7)
    expect(gorunurlukHatalari(`${bas} → ${tel} → ${ad("uzakErisim.baslik")}`, dil))
      .toEqual(Object.keys(KIPLER).map((k) => `${k}/cihazEkrani: "${tel}" bölümünde "${ad("uzakErisim.baslik")}" görünmüyor`));
    expect(gorunurlukHatalari(`${bas} → ${hesap} → ${ad("eslesmisCihazlar.baslik")}`, dil).length).toBeGreaterThan(0); // başka bölümün kartı
    expect(gorunurlukHatalari(`${bas} → ${tel} → ${ad("kabinKamerasi.baslik")}`, dil).length).toBeGreaterThan(0); // Y190: hiç çizilmez
  });
});

it("çizim körleşmesin: dört profil × iki yer çizildi; ev sahibinde 'Telefonlar' yalnız cihazın kendi ekranında", () => {
  expect(CIZIMLER.map((c) => c.ad)).toEqual([
    "veteriner/cihazEkrani", "veteriner/tarayici", "arastirma/cihazEkrani", "arastirma/tarayici",
    "evSahibi/cihazEkrani", "evSahibi/tarayici", "profilsiz/cihazEkrani", "profilsiz/tarayici",
  ]);
  const telefonlarOlan = CIZIMLER.filter((c) => c.bolumler.has("bolum.telefonlar")).map((c) => c.ad);
  expect(telefonlarOlan).toEqual(["veteriner/cihazEkrani", "arastirma/cihazEkrani", "evSahibi/cihazEkrani", "profilsiz/cihazEkrani"]);
  expect(CIZIMLER.every((c) => c.bolumler.size > 0 && [...c.bolumler.values()].some((k) => k.size > 0))).toBe(true);
});

// Veriye bağlı bir kart çizimde kaybolursa ("görünmüyor" sahte kırmızısı ya da yolun hiç sınanmaması) yakalansın: Ayarlar'ın HER kart başlığı
// en az bir çizimde görünür — Ayarlar'ın BÖLÜMLERİNDE olmayanlar dışında: rehber penceresi (kabuk) · bağlanmamış ilk giriş kartı (A:G8.1) ·
// kabin kamerası (Y190) · Sistem Bilgileri / Sistem Durumu (Ana sayfa paneli) · veri taşıma PENCERESİNİN başlığı (bölümde yalnız açma satırı,
// SHP-8 c) · uzak erişim başlığı (bağlantı kurulmadan önce yazar; bağlıyken yerini "Bağlı" alır).
const AYARLARDA_YOK = [
  "eslestirmeRehberi.baslik", "ilkGiris.baslik", "kabinKamerasi.baslik", "sistemBilgi.baslik", "sistemDurumu.baslik",
  "uzakErisim.baslik", "veriTasima.baslik",
];
it("çizim körleşmesin: Ayarlar'ın her kart başlığı en az bir profilde / yerde çizildi (veriye bağlı saklama kartı dahil)", () => {
  const gorulen = new Set(CIZIMLER.flatMap((c) => [...c.bolumler.values()].flatMap((k) => [...k])));
  const eksik = ayarlarAdlari("tr").kartlar.map(([k]) => k).filter((k) => !gorulen.has(k) && !AYARLARDA_YOK.includes(k)).sort();
  expect(eksik).toEqual([]);
  expect(AYARLARDA_YOK.filter((k) => gorulen.has(k))).toEqual([]); // liste bayatlarsa (kart Ayarlar'a girdi) kırmızı
});
