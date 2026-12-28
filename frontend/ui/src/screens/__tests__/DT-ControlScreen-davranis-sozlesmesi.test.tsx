// Author: mertaygn, cglrgrkn
/**
 * DT (istem 100 · Y440) — Kontrol ekranı: KULLANICININ YAZDIĞI DEĞER → SUNUCUYA GİDEN GÖVDE (ortak sözleşme fikstürü).
 *
 * SAHİP (05-12): "yüzde 100 testli olduğu halde kontrol tabındaki o bug nasıl oldu test yakalamıyor mu bobinlerin değerlerinin
 * karta gitmediğini". KT1'de ekran testleri kancayı (`useSessionControl`) ve `apiClient`'ı TAKLİT ediyordu → "ekran → kanca →
 * HTTP gövdesi" tek testte koşmuyordu; sunucu testleri de kendi elle yazılmış gövdesini sınıyordu (iki yarım halka).
 *
 * BURADA: ControlScreen + CoilParameterPanel + SurusKipiSecici + GERÇEK `useSessionControl` + GERÇEK `apiClient` +
 * GERÇEK `performEmergencyStop`. SAHTE: yalnız `fetch` (ağ), ağ adresi (`config`) ve ekranın bu zincirle ilgisiz kardeşleri
 * (canlı veri anlık görüntüsü = sunucudan gelen bobin listesi, oturum / hasta bağlamı, ilerleme kartı, AI Pro paneli, E-alanı).
 * Beklenen gövde fikstürde (`__fixtures__/davranis/*.json`) — pytest yarısı (`backend/server/tests/test_DT_davranis_kontrol_UCTAN_UCA.py`)
 * AYNI gövdeyi GERÇEK uca gönderip karta yazılan baytları sınar.
 */
let mockSnap: any;
let mockHasta: { id: string; name: string } = { id: "", name: "" };
let mockOperatorEposta = "";
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://192.168.1.50:8123/api", bridgeBaseUrl: "http://192.168.1.50:8123/api" },
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true,
    telemetryStale: false, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: mockOperatorEposta } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operator: "Dr. DT", operatorEmail: mockOperatorEposta }),
}));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn(), selectedPatient: mockHasta }),
}));
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({
  PatientGate: ({ children }: { children: React.ReactNode }) => children,
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { Alert } from "react-native";
import { ControlScreen } from "@/screens/ControlScreen";
import { EstopMandalBandi } from "@/components/ui/EstopMandalBandi";
import { SurusKipiSecici } from "@/components/domain/SurusKipiSecici";
import { kritikMetin } from "@/i18n/kritik";
import { setToastHandler } from "@/services/toastBridge";
import { hedefEtiketi } from "@/utils/seansDegerEtiketi";
import i18n from "i18next";
import { bas, etiketeBas, girdiyiYaz, sahteAg, T, type Girdi } from "./davranisAparati";
import { openCoilRows, targetButton } from "./controlScreenKit";

type Sozlesme = {
  girdi: Girdi & { hasta: { id: string; ad: string }; operator_eposta: string };
  istek: { yol: string; govde: Record<string, unknown> };
};
const SOZLESME = (ad: string): Sozlesme => require(`./__fixtures__/davranis/${ad}.json`);

const bobin = (id: number) => ({
  id, running: false, connected: true, stm32Driven: id <= 7, frequencyHz: 0, dutyCycle: 0,
  objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
});
const SNAP = {
  gateway: "online", mqtt: "online", stm: "online", espEtkin: false,
  patient: { name: "", species: "Kedi", breed: "", owner: "" },
  activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  notifications: [],
  coils: [1, 2, 3, 4, 5, 6, 7].map(bobin),
  system: {}, sessions: [],
};

let uyari: jest.SpyInstance;
beforeEach(() => {
  mockSnap = SNAP;
  uyari = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
});
afterEach(() => uyari.mockRestore());

async function manuelEkran(s: Sozlesme) {
  mockHasta = { id: s.girdi.hasta.id, name: s.girdi.hasta.ad };
  mockOperatorEposta = s.girdi.operator_eposta;
  const u = render(<ControlScreen />);
  await act(async () => {});
  await bas(u, "kontrol.sekme.manuel");
  // UX-006 (Y684): duty / faz "Gelişmiş ▸" katında — toplu satırın alanlarına basmadan önce kat açılır (iddialar AYNEN)
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-gelismis")); });
  openCoilRows(u); // telefonda bobin satırı kapalı gelir
  return u;
}

/** Sözleşmenin girdisini yaz, düğmeye bas → giden gövde = sözleşmenin `istek.govde`si (BİREBİR: alan adı, birim, değer). */
async function sozlesmeyiOynat(ad: string) {
  const s = SOZLESME(ad);
  const ag = sahteAg((yol) => (yol === s.istek.yol ? { govde: { status: "success" } } : undefined));
  const u = await manuelEkran(s);
  await girdiyiYaz(u, s.girdi);
  await bas(u, s.girdi.dugme);
  return { s, ag, u };
}

it("KRITIK akış 2 — 'Bobin Ayarlarıyla Başlat': 7 karttaki 7 FARKLI değer TEK istekte, sözleşme gövdesiyle BİREBİR gider", async () => {
  const { s, ag } = await sozlesmeyiOynat("bobinAyarlariylaBaslat");
  expect(ag.gonderilen(s.istek.yol)).toEqual([s.istek.govde]);
  expect(ag.postYollari().filter((y) => y.startsWith("/coil/"))).toEqual([]); // bobin bobin ayrı istek YOK
  expect(uyari).not.toHaveBeenCalled();
});

it("KRITIK akış 1 — 'Toplu Başlat': kartlarda farklı değer olsa da bütün bobinler ÜST SATIRLA, sözleşme gövdesiyle gider", async () => {
  const { s, ag } = await sozlesmeyiOynat("topluBaslat");
  expect(ag.gonderilen(s.istek.yol)).toEqual([s.istek.govde]);
  expect(uyari).not.toHaveBeenCalled();
});

it("sözleşme kendi içinde tutarlı: kullanıcının yazdığı her kart değeri gövdede o bobinin satırında (düğme 'bobin' ise)", () => {
  const s = SOZLESME("bobinAyarlariylaBaslat");
  const satir = (id: number) => (s.istek.govde.bobin_parametreleri as Record<string, number>[]).find((b) => b.coil_id === id)!;
  for (const [id, k] of Object.entries(s.girdi.kartlar ?? {})) {
    expect(satir(Number(id))).toEqual({
      coil_id: Number(id), frequency: Number(k.frekans), duty: Number(k.duty), phase: Number(k.faz), duration_minutes: Number(k.sure_dk),
    });
  }
  expect(T(s.girdi.dugme)).not.toBe(s.girdi.dugme); // düğme anahtarı katalogda var (ekranda görünen metin)
});

// ── Akış 3 · "Parametreleri Uygula" (seans sürerken; 0 Hz = o bobin DURUR) ───────────────────────────────────────────

type Uygulama = Sozlesme & {
  on_kosul: string;
  aktif_seans: Record<string, unknown>;
  istekler: { yol: string; govde: unknown }[];
  yanitlar: Record<string, unknown>;
  ekran: { baslik: string; govde: { anahtar: string; degerler: Record<string, unknown> }[] };
};

it("KRITIK akış 3 — 'Parametreleri Uygula': 0 Hz kart o bobini durdurur, ötekiler KENDİ kartıyla; ekran sunucu yanıtına göre 'durduruldu' der", async () => {
  const on = SOZLESME("bobinAyarlariylaBaslat");
  const s = SOZLESME("parametreleriUygula") as unknown as Uygulama;
  expect(s.on_kosul).toBe("bobinAyarlariylaBaslat");
  mockSnap = { ...SNAP, coils: SNAP.coils.map((c) => ({ ...c, running: true })) };
  const ag = sahteAg((yol, _g, yontem) => {
    if (yontem === "GET" && yol === "/session/active") return { govde: s.aktif_seans };
    return yol in s.yanitlar ? { govde: s.yanitlar[yol] } : undefined;
  });
  const u = await manuelEkran(on);
  await girdiyiYaz(u, on.girdi); // seans başlamadan önce kullanıcının kartlara yazdıkları (ekranda duruyor)
  await girdiyiYaz(u, s.girdi);
  await bas(u, s.girdi.dugme);
  await act(async () => {});
  const giden = ag.istekler.filter((i) => i.yontem === "POST").map((i) => ({ yol: i.yol, govde: i.govde }));
  expect(giden).toEqual(s.istekler);
  const govde = s.ekran.govde.map((g) => T(g.anahtar, g.degerler)).join("\n");
  expect(uyari).toHaveBeenLastCalledWith(T(s.ekran.baslik), govde);
  expect(uyari.mock.calls.map((c) => c[0])).not.toContain(T("kontrol.ekran.guncellenemedi"));
});

// ── Akış 10 · "Durdur" (seans sürerken) ────────────────────────────────────────────────────────────────────────────────

it("KRITIK akış 10 — 'Durdur': seans kapanır + ÇALIŞAN bütün bobinlere STOP gider; teyitli yanıtta 'onaylanamadı' uyarısı YOK", async () => {
  const on = SOZLESME("bobinAyarlariylaBaslat");
  const s = SOZLESME("durdur") as unknown as Uygulama & { ekran: { uyari_yok: string[] } };
  mockSnap = { ...SNAP, coils: SNAP.coils.map((c) => ({ ...c, running: true })) };
  const ag = sahteAg((yol, _g, yontem) => {
    if (yontem === "GET" && yol === "/session/active") return { govde: s.aktif_seans };
    return yol in s.yanitlar ? { govde: s.yanitlar[yol] } : undefined;
  });
  const u = await manuelEkran(on);
  await act(async () => {});
  await bas(u, s.girdi.dugme, 0); // üstteki seans Durdur'u (bobin kartlarındaki Durdur'lardan ÖNCE çizilir)
  await act(async () => {});
  const giden = ag.istekler.filter((i) => i.yontem === "POST").map((i) => ({ yol: i.yol, govde: i.govde }));
  expect(giden).toEqual(s.istekler);
  for (const k of s.ekran.uyari_yok) expect(uyari.mock.calls.map((c) => c[0])).not.toContain(T(k));
});

// ── Akış 11 · bobin kartından tekil Başlat / Durdur ──────────────────────────────────────────────────────────────────────

it("KRITIK akış 11 — bobin kartı: YALNIZ o bobinin ucuna KENDİ değeri gider; aynı kartın Durdur'u o bobini durdurur", async () => {
  type Tekil = Sozlesme & { girdi: { bobin: number }; baslat: { istek: { yol: string; govde: unknown }; yanit: unknown }; durdur: { istek: { yol: string; govde: unknown }; yanit: unknown } };
  const s = SOZLESME("bobinKartiTekil") as unknown as Tekil;
  const ag = sahteAg((yol, govde) => {
    if (yol !== s.baslat.istek.yol) return undefined;
    return { govde: (govde as { start?: boolean }).start ? s.baslat.yanit : s.durdur.yanit };
  });
  const u = await manuelEkran(s);
  await girdiyiYaz(u, s.girdi);
  await etiketeBas(u, "kontrol.panel.baslatEtiketi", s.girdi.bobin - 1);
  await etiketeBas(u, "kontrol.panel.durdurEtiketi", s.girdi.bobin - 1);
  const giden = ag.istekler.filter((i) => i.yontem === "POST").map((i) => ({ yol: i.yol, govde: i.govde }));
  expect(giden).toEqual([s.baslat.istek, s.durdur.istek]);
  expect(uyari).not.toHaveBeenCalled();
});

// ── Akış 4 · ACİL DURDUR (Ö.4-Y8 · A-63 · Y4) ─────────────────────────────────────────────────────────────────────────

type AcilDurdur = Uygulama & {
  girdi: { kritik_etiket: string };
  istekler: { yol: string; govde: unknown; yanit: unknown }[];
  ekran: { bildirim: string; uyari_yok: string[] };
  mandal: {
    anlik: Record<string, unknown>;
    baslat_reddi: { durum: number; detail: string };
    sifirla: { istek: { yol: string; govde: unknown }; yanit: unknown; bildirim: string };
  };
};
/** Aynı yola giden ardışık istekler sözleşmedeki SIRAYLA yanıtlanır (köprü + yetkili uç aynı yol). */
function siraliYanitlar(istekler: { yol: string; yanit: unknown }[]) {
  const kuyruk: Record<string, unknown[]> = {};
  for (const i of istekler) (kuyruk[i.yol] ??= []).push(i.yanit);
  return (yol: string) => (kuyruk[yol]?.length ? { govde: kuyruk[yol].shift() } : undefined);
}

it("KRITIK akış 4 — ACİL DURDUR: köprü + yetkili uç + stop_all + seans kapat GİDER; teyitli yanıtta 'durduruldu' bildirimi, teyitsiz uyarısı YOK", async () => {
  const on = SOZLESME("bobinAyarlariylaBaslat");
  const s = SOZLESME("acilDurdur") as unknown as AcilDurdur;
  const bildirimler: string[] = [];
  setToastHandler((m) => bildirimler.push(m));
  mockSnap = { ...SNAP, coils: SNAP.coils.map((c) => ({ ...c, running: true })) };
  const sirali = siraliYanitlar(s.istekler);
  const ag = sahteAg((yol, _g, yontem) => (yontem === "GET" && yol === "/session/active" ? { govde: s.aktif_seans } : yontem === "POST" ? sirali(yol) : undefined));
  try {
    const u = await manuelEkran(on);
    const dugmeler = u.getAllByLabelText(kritikMetin(s.girdi.kritik_etiket as never));
    await act(async () => { fireEvent.press(dugmeler[dugmeler.length - 1]); }); // Y330 yapışkan düğme
    await act(async () => {});
    const giden = ag.istekler.filter((i) => i.yontem === "POST").map((i) => ({ yol: i.yol, govde: i.govde ?? null }));
    expect(giden).toEqual(s.istekler.map((i) => ({ yol: i.yol, govde: i.govde })));
    expect(bildirimler).toContain(kritikMetin(s.ekran.bildirim as never));
    for (const k of s.ekran.uyari_yok) expect(uyari.mock.calls.map((c) => c[0])).not.toContain(kritikMetin(k as never));
  } finally {
    setToastHandler(null);
  }
});

it("KRITIK akış 4 — mandallıyken 'Bobin Ayarlarıyla Başlat': sunucunun ret metni (eylem: Sıfırla) operatöre AYNEN gösterilir", async () => {
  const on = SOZLESME("bobinAyarlariylaBaslat");
  const s = SOZLESME("acilDurdur") as unknown as AcilDurdur;
  const ag = sahteAg((yol) => (yol === on.istek.yol ? { durum: s.mandal.baslat_reddi.durum, govde: { detail: s.mandal.baslat_reddi.detail } } : undefined));
  const u = await manuelEkran(on);
  await girdiyiYaz(u, on.girdi);
  await bas(u, on.girdi.dugme);
  await act(async () => {});
  expect(ag.gonderilen(on.istek.yol)).toEqual([on.istek.govde]);
  const gosterilen = uyari.mock.calls.map((c) => `${c[0]} ${c[1]}`).join(" | ");
  expect(gosterilen).toContain(s.mandal.baslat_reddi.detail);
  // Ekranın KENDİ başlatma uyarısı da sunucunun gerekçesini söyler (genel "başlatılamadı" DEĞİL) — yalnız genel hata kutusuna kalmaz.
  const ekranUyarisi = uyari.mock.calls.filter((c) => c[0] === T("ayarlar.sistemDurumu.hata")).map((c) => c[1]);
  expect(ekranUyarisi).toEqual([s.mandal.baslat_reddi.detail]);
});

it("KRITIK akış 4 — mandal bandı 'Sıfırla': onaydan sonra sözleşme gövdesi gider, başarı bildirimi gösterilir", async () => {
  const s = SOZLESME("acilDurdur") as unknown as AcilDurdur;
  const bildirimler: string[] = [];
  setToastHandler((m) => bildirimler.push(m));
  mockSnap = { ...SNAP, estopMandali: s.mandal.anlik };
  uyari.mockImplementation((_b: unknown, _g: unknown, dugmeler?: { onPress?: () => void }[]) => {
    dugmeler?.[dugmeler.length - 1]?.onPress?.(); // onay penceresi: "Sıfırla"ya bas
  });
  const ag = sahteAg((yol) => (yol === s.mandal.sifirla.istek.yol ? { govde: s.mandal.sifirla.yanit } : undefined));
  try {
    const u = render(<EstopMandalBandi />);
    await bas(u, "guvenlik.mandal.sifirla");
    await act(async () => {});
    expect(ag.istekler.filter((i) => i.yontem === "POST").map((i) => ({ yol: i.yol, govde: i.govde }))).toEqual([s.mandal.sifirla.istek]);
    expect(bildirimler).toContain(T(s.mandal.sifirla.bildirim));
  } finally {
    setToastHandler(null);
  }
});

// ── Akış 6 · Sürüş Kipi (TY2 / Y424 · A-65 · K8 · TY2b) ───────────────────────────────────────────────────────────────

type Surus = {
  canli_bobinler: { id: number; bipolarYetenek: boolean }[];
  girdi: { tek_yonlu_yapilan: number[] };
  istekler: { yol: string; govde: unknown; yanit: unknown }[];
  ekran: { sonuc: { anahtar: string; kisim: { anahtar: string; degerler: Record<string, unknown> } } };
  seans_kilidi: { ekran: string };
};
const kacis = (m: string) => m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const kutu = (u: ReturnType<typeof render>, id: number) =>
  u.getByLabelText(new RegExp("^" + kacis(T("kontrol.surus.kutuEtiketi", { id, tip: T("kontrol.surus.tipBipolar") }))));

it("KRITIK akış 6 — Sürüş Kipi: bobin 2 ve 5 'tek yönlü' (onaylı) → sözleşme gövdeleri gider, sonuç satırı değişeni söyler", async () => {
  const s = SOZLESME("surusKipi") as unknown as Surus;
  uyari.mockImplementation((_b: unknown, _g: unknown, dugmeler?: { onPress?: () => void }[]) => {
    dugmeler?.[dugmeler.length - 1]?.onPress?.(); // K8 onayı: "Tek yönlü yap"
  });
  const sirali = siraliYanitlar(s.istekler);
  const ag = sahteAg((yol) => sirali(yol));
  const bobinler = s.canli_bobinler.map((c) => ({ ...bobin(c.id), bipolarYetenek: c.bipolarYetenek }));
  const u = render(<SurusKipiSecici coils={bobinler as never} stmConnected />);
  for (const id of s.girdi.tek_yonlu_yapilan) {
    await act(async () => { fireEvent.press(kutu(u, id)); });
    await act(async () => {});
  }
  expect(ag.istekler.map((i) => ({ yol: i.yol, govde: i.govde }))).toEqual(s.istekler.map((i) => ({ yol: i.yol, govde: i.govde })));
  const k = s.ekran.sonuc.kisim;
  expect(u.getByText(T(s.ekran.sonuc.anahtar, { kisim: T(k.anahtar, k.degerler) }))).toBeTruthy();
});

it("KRITIK akış 6 — seans sürerken Sürüş Kipi KİLİTLİ: ileti görünür, kutuya basmak HİÇBİR istek göndermez", async () => {
  const s = SOZLESME("surusKipi") as unknown as Surus;
  uyari.mockImplementation((_b: unknown, _g: unknown, dugmeler?: { onPress?: () => void }[]) => {
    dugmeler?.[dugmeler.length - 1]?.onPress?.(); // onay penceresi açılırsa kullanıcı onaylar — yine de istek GİTMEMELİ
  });
  const ag = sahteAg();
  const bobinler = s.canli_bobinler.map((c) => ({ ...bobin(c.id), bipolarYetenek: c.bipolarYetenek }));
  const u = render(<SurusKipiSecici coils={bobinler as never} stmConnected disabled />);
  expect(u.getByText(T(s.seans_kilidi.ekran))).toBeTruthy();
  for (const id of s.girdi.tek_yonlu_yapilan) {
    await act(async () => { fireEvent.press(kutu(u, id)); });
    await act(async () => {});
  }
  expect(ag.istekler).toEqual([]);
  expect(kutu(u, s.girdi.tek_yonlu_yapilan[0]).props.accessibilityState?.disabled).toBe(true);
});

// ── Akış 9 · KART REDDİ (Y74 · Y20 · TD6 K3 / K12) ───────────────────────────────────────────────────────────────────────

type KartReddi = {
  on_kosul: string;
  aktif_seans: Record<string, unknown>;
  seansta: {
    girdi: Girdi;
    istek: { yol: string; govde: unknown };
    yanit: Record<string, unknown>;
    mandal: Record<string, unknown> & { eylemler: Record<string, string> };
    ekran: {
      neden: string; sonuc: string; sonuc_degil: string; uyari_icerir: string; uyari_degil: string; uyari_sonuc: string[];
    };
  };
  seanssiz: Sozlesme & {
    girdi: { bobin: number };
    yanit: Record<string, unknown>;
    ekran: { hata: string };
  };
  seanssiz_uygula: Sozlesme & {
    kart: { reddedilen_bobin: number };
    yanit: Record<string, unknown>;
    ekran: { uyari_icerir: string; uyari_sonuc: string; uyari_degil: string };
  };
};

/** Seans 'Bobin Ayarlarıyla Başlat'la sürerken bobin 3 kartına %60 yazılır, 'Parametreleri Uygula'ya basılır; sunucu
 *  sözleşmedeki GERÇEK yanıtı (kart reddi satırı) döner. */
async function seanstaKartReddi() {
  const on = SOZLESME("bobinAyarlariylaBaslat");
  const s = SOZLESME("kartReddi") as unknown as KartReddi;
  expect(s.on_kosul).toBe("bobinAyarlariylaBaslat");
  mockSnap = { ...SNAP, coils: SNAP.coils.map((c) => ({ ...c, running: true })) };
  const yanit = Object.fromEntries(Object.entries(s.seansta.yanit).filter(([k]) => !k.startsWith("_")));
  const ag = sahteAg((yol, _g, yontem) => {
    if (yontem === "GET" && yol === "/session/active") return { govde: s.aktif_seans };
    return yol === s.seansta.istek.yol ? { govde: yanit } : undefined;
  });
  const u = await manuelEkran(on);
  await girdiyiYaz(u, on.girdi);
  await girdiyiYaz(u, s.seansta.girdi);
  await bas(u, s.seansta.girdi.dugme);
  await act(async () => {});
  return { s, ag };
}

it("KRITIK akış 9 — seansta %60 duty: ekran SINIRLAMADAN gönderir (manuel serbestlik), kart reddedince kayda 'uygulandı' yazılmaz", async () => {
  const { s, ag } = await seanstaKartReddi();
  expect(ag.istekler.filter((i) => i.yontem === "POST").map((i) => ({ yol: i.yol, govde: i.govde }))).toEqual([s.seansta.istek]);
  expect(uyari.mock.calls.map((c) => c[0])).not.toContain(T("kontrol.ekran.uygulandi"));
});

// DT-K1 (DT2 kusuru, DT3 düzeltmesi): kart reddinde Uygula uyarısı satırın `mesaj`ını (kartın nedeni + eylem) söyler. Seansta ret ACİL
// DURDUR yolundan bütün bobinleri durdurdu, seansı kapattı ve mandalı kurdu (pytest yarısı ölçer) → uyarı mandalı ve "önce Sıfırla"yı
// söyler; gerçeğe aykırı "bobinler ESKİ parametrelerle sürülmeye devam ediyor olabilir" DEMEZ.
it("KRITIK akış 9 — seansta kart reddi: Uygula uyarısı kartın NEDENİNİ + mandalı + 'önce Sıfırla'yı söyler, 'eski parametrelerle sürülüyor olabilir' DEMEZ (DT-K1)", async () => {
  const { s } = await seanstaKartReddi();
  const gosterilen = uyari.mock.calls.map((c) => `${c[0]}\n${c[1]}`).join(" | ");
  expect(gosterilen).toContain(s.seansta.ekran.uyari_icerir);
  for (const k of s.seansta.ekran.uyari_sonuc) expect(gosterilen).toContain(T(k));
  expect(gosterilen).not.toContain(T(s.seansta.ekran.uyari_degil));
});

it("KRITIK akış 9 — seanssız Uygula kart reddi: uyarı kartın NEDENİNİ + 'eski parametrelerle sürülüyor olabilir' der, 'Sıfırla' DEMEZ (DT-K1 seanssız)", async () => {
  const s = (SOZLESME("kartReddi") as unknown as KartReddi).seanssiz_uygula;
  mockSnap = { ...SNAP, coils: SNAP.coils.map((c) => ({ ...c, running: c.id === s.kart.reddedilen_bobin })) };
  const yanit = Object.fromEntries(Object.entries(s.yanit).filter(([k]) => !k.startsWith("_")));
  const ag = sahteAg((yol) => (yol === s.istek.yol ? { govde: yanit } : undefined));
  const u = await manuelEkran(s);
  await girdiyiYaz(u, s.girdi);
  await bas(u, s.girdi.dugme);
  await act(async () => {});
  expect(ag.istekler.filter((i) => i.yontem === "POST").map((i) => ({ yol: i.yol, govde: i.govde }))).toEqual([s.istek]);
  const gosterilen = uyari.mock.calls.map((c) => `${c[0]}\n${c[1]}`).join(" | ");
  expect(gosterilen).toContain(s.ekran.uyari_icerir);
  expect(gosterilen).toContain(T(s.ekran.uyari_sonuc));
  expect(gosterilen).not.toContain(T(s.ekran.uyari_degil));
});

it("KRITIK akış 9 — seansta kart reddi: mandal bandı sunucunun durumuyla nedeni + EYLEMİ söyler, 'Sıfırla'yı iki kez yazmaz", async () => {
  const s = SOZLESME("kartReddi") as unknown as KartReddi;
  const { eylem_icerir: _e, ...mandal } = s.seansta.mandal as Record<string, unknown>;
  mockSnap = { ...SNAP, estopMandali: mandal };
  const u = render(<EstopMandalBandi />);
  const metin = T("guvenlik.mandal.altMetin", {
    neden: T(s.seansta.ekran.neden),
    eylem: s.seansta.mandal.eylemler[i18n.language] + " ",
    sonuc: T(s.seansta.ekran.sonuc),
  });
  expect(u.getByText(metin)).toBeTruthy();
  expect(metin).not.toContain(T(s.seansta.ekran.sonuc_degil));
  expect(u.getByText(T("guvenlik.mandal.baslik"))).toBeTruthy();
});

it("KRITIK akış 9 — seanssız bobin kartı %60: gövde sözleşmeyle gider, kartın ret nedeni + eylemi kartta AYNEN görünür", async () => {
  const s = SOZLESME("kartReddi") as unknown as KartReddi;
  const ag = sahteAg((yol) => (yol === s.seanssiz.istek.yol ? { govde: s.seanssiz.yanit } : undefined));
  const u = await manuelEkran(s.seanssiz);
  await girdiyiYaz(u, s.seanssiz.girdi);
  await etiketeBas(u, "kontrol.panel.baslatEtiketi", s.seanssiz.girdi.bobin - 1);
  await act(async () => {});
  expect(ag.istekler.filter((i) => i.yontem === "POST").map((i) => ({ yol: i.yol, govde: i.govde }))).toEqual([s.seanssiz.istek]);
  expect(u.getByText(s.seanssiz.ekran.hata)).toBeTruthy();
});

// ── Akış 8 · 🤖 Otomatik (hedef → literatür önerisi → Başlat) ────────────────────────────────────────────────────────────

it("KRITIK akış 8 — Otomatik: hedef çipi öneri ister, öneri alanlara yazılır + kaynağı görünür, Başlat ÖNERİ değerleriyle gider", async () => {
  type Oto = Sozlesme & {
    girdi: { sekme: string; hedef: string; dugme: string };
    oneri: { istek: { yol: string; govde: unknown }; yanit: unknown; ekran: string };
  };
  const s = SOZLESME("otomatikBaslat") as unknown as Oto;
  const ag = sahteAg((yol) => {
    if (yol === s.oneri.istek.yol) return { govde: s.oneri.yanit };
    if (yol === s.istek.yol) return { govde: { status: "success" } };
    return undefined;
  });
  mockHasta = { id: s.girdi.hasta.id, name: s.girdi.hasta.ad };
  mockOperatorEposta = s.girdi.operator_eposta;
  const u = render(<ControlScreen />);
  await act(async () => {});
  await bas(u, s.girdi.sekme);
  await act(async () => { fireEvent.press(targetButton(u, hedefEtiketi(i18n.t.bind(i18n) as never, s.girdi.hedef))); });
  await act(async () => {});
  expect(u.getByText(T(s.oneri.ekran))).toBeTruthy();
  await bas(u, s.girdi.dugme);
  await act(async () => {});
  const giden = ag.istekler.filter((i) => i.yontem === "POST").map((i) => ({ yol: i.yol, govde: i.govde }));
  expect(giden).toEqual([s.oneri.istek, s.istek]);
  expect(uyari).not.toHaveBeenCalled();
});
