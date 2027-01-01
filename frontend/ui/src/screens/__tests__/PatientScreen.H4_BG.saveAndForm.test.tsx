// Author: mertaygn, cglrgrkn
/**
 * 2.4.4 DA5 — Hastalar ekranı: H4-2.2 (geç gelen kayıt yanıtı yeni seçimi / yeni formu ezmez) · BG19 (0 kg) · BG44 ("isteğe bağlı") · BG50 (ev
 * sahibinin sayısı kendi hayvanları) · BG88 (kayıt hatasında sunucunun nedeni) · BG92 (çift basış alttaki karta gitmez) · DA-46 ("Hayvan
 * Ekle"den gelen kayıttan sonra geldiği ekrana döner) · araştırma kartındaki boş şerit. GERÇEK: PatientScreen + AppNavProvider. SAHTE: ağ, kimlik.
 */
import { ARASTIRMA, HASTA, SAHIP, VET, type Kip } from "./patientScreenRig";

let mockKip: Kip = SAHIP;
let mockKimlik = "a@x.com";
let mockListe: Record<string, string>[] = [];
type Hata = (status: number, detail?: string) => void;
const mockPost = jest.fn();
const mockToast = jest.fn();
const mockConfirm = jest.fn(async () => false);
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) => (yol === "/patients" ? { status: "success", data: mockListe } : null)),
  apiPost: (...a: unknown[]) => mockPost(...a),
  platformConfirm: () => mockConfirm(), platformAlert: jest.fn(), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8123/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: mockKimlik, operators: [], kimlikDbOkunamiyor: false }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { coils: [] }, wsConnected: true }) }));
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => true }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React, { useState } from "react";
import { Text } from "react-native";
import i18n from "i18next";
import { PatientGate } from "@/components/domain/PatientGate";
import { AppNavProvider, useAppNav, type SelectedPatient } from "@/context/AppNavContext";
import type { UserMode } from "@/context/UserModeContext";
import { TAP_GUARD_MS } from "@/hooks/useTapGuard";
import { PatientScreen } from "@/screens/PatientScreen";
import { closeJobError, setToastHandler } from "@/services/toastBridge";
import type { RouteKey } from "@/types/domain";
import { openPatient } from "./patientSheet";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
let nav: ReturnType<typeof useAppNav>;
let route = "";
function Yakala() { nav = useAppNav(); return null; }
function App({ start = "patients" as RouteKey, routed = true }) {
  const [r, setR] = useState<RouteKey>(start);
  route = r;
  return (
    <AppNavProvider navigateTo={setR} profil={mockKip.userMode as UserMode} route={routed ? r : undefined}>
      <Yakala />
      {r === "patients" ? <PatientScreen /> : <PatientGate><Text>içerik</Text></PatientGate>}
    </AppNavProvider>
  );
}
type Ekran = ReturnType<typeof render>;
const ciz = async (kip: Kip, el = <App />) => { mockKip = kip; const u = render(el); await act(async () => {}); return u; };
const bas = (el: Parameters<typeof fireEvent.press>[0]) => act(async () => void fireEvent.press(el));
const yaz = (u: Ekran, etiket: string, v: string) => act(() => void fireEvent.changeText(u.getByLabelText(T(etiket)), v));
/** Yanıtı testin verdiği an gelen kayıt isteği. */
const askida = () => {
  let ver!: (v: unknown) => void;
  mockPost.mockImplementationOnce(() => new Promise((c) => { ver = c; }));
  return (v: unknown = { status: "success", patient_id: "p9" }) => act(async () => ver(v));
};
const duzenle = async (u: Ekran, name: string) => { await openPatient(u, name); await bas(u.getByLabelText(T("hasta.liste.duzenleEtiketi", { name }))); };
/** Düğme aynı eylemi 400 ms içinde ikinci kez çalıştırmaz. */
const later = () => { const t = Date.now() + 1000; jest.spyOn(Date, "now").mockImplementation(() => t); };
const kaydet = (u: Ekran, yeni = false) => bas(u.getByText(T(yeni ? "ayarlar.kaydet" : "guncelleme.guncelle")));
const sec = (p: SelectedPatient | null) => act(async () => nav.setSelectedPatient(p));
const kimlik = async (u: Ekran, k: string) => { mockKimlik = k; u.rerender(<App />); await act(async () => {}); };
const AD_S = "hasta.form.sahip.adEtiketi";
const AD = "hasta.form.adEtiketi";
const yeniHayvan = async (u: Ekran, ad: string) => {
  await bas(u.getByText(T("hasta.sozluk.sahip.ekle")));
  yaz(u, AD_S, ad);
  await bas(u.getByTestId("hasta-tur-kedi"));
};

beforeEach(() => {
  mockKimlik = "a@x.com";
  mockListe = [HASTA("h1", "Mia"), HASTA("h2", "Zeytin")];
  mockPost.mockReset().mockResolvedValue({ status: "success", patient_id: "p9" });
  mockToast.mockClear();
  mockConfirm.mockClear();
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

it("KRİTİK: kayıt sürerken klavyenin 'Bitti' tuşu ikinci kayıt açmaz", async () => {
  const u = await ciz(SAHIP);
  await yeniHayvan(u, "Boncuk");
  const ver = askida();
  await kaydet(u, true);
  for (const kutu of u.UNSAFE_root.findAll((n: { type: unknown; props: { returnKeyType?: string } }) => typeof n.type === "string" && n.props.returnKeyType === "done")) await act(async () => void fireEvent(kutu, "submitEditing"));
  expect(mockPost.mock.calls.filter((c) => c[0] === "/patients")).toHaveLength(1);
  await ver();
});

describe("H4-2.2 — yanıt GEÇ gelirse", () => {
  it("KRİTİK SIRA: Mia kaydedilirken Zeytin seçilir → yanıt gelince Zeytin KALIR", async () => {
    const u = await ciz(VET);
    await sec({ id: "h1", name: "Mia" });
    await duzenle(u, "Mia");
    yaz(u, "hasta.form.kiloEtiketi", "5");
    const ver = askida();
    await kaydet(u);
    await sec({ id: "h2", name: "Zeytin" });
    await ver();
    expect(nav.selectedPatient).toEqual({ id: "h2", name: "Zeytin" });
  });

  it("KRİTİK SIRA: kaydedilirken seçim BIRAKILDIYSA (kişi değişti) yanıt onu geri getirmez", async () => {
    const u = await ciz(VET);
    await sec({ id: "h1", name: "Mia" });
    await duzenle(u, "Mia");
    yaz(u, "hasta.form.kiloEtiketi", "5");
    const ver = askida();
    await kaydet(u);
    await kimlik(u, "b@x.com");
    expect(nav.selectedPatient).toBeNull();
    await ver();
    expect(nav.selectedPatient).toBeNull();
  });

  it("kaydedilirken AYNI hayvan seçilirse seçim yeni bilgilerle tazelenir; silinen alan seçimden de düşer", async () => {
    mockListe = [HASTA("h1", "Mia", { vet_contact: "0312" })];
    const u = await ciz(SAHIP);
    await duzenle(u, "Mia");
    yaz(u, "hasta.form.kiloEtiketi", "5");
    yaz(u, "hasta.form.vetTelEtiketi", "");
    const ver = askida();
    await kaydet(u);
    await sec({ id: "h1", name: "Mia", vetContact: "0312", weight: "4" });
    await ver();
    expect(nav.selectedPatient).toMatchObject({ id: "h1", weight: "5" });
    expect(nav.selectedPatient!.vetContact).toBeUndefined();
  });

  it("KRİTİK SIRA (UX-110): yeni hayvan kaydedilirken ev sahibi başka hayvan seçerse o KALIR; kişi değişirse seçim KURULMAZ", async () => {
    const u = await ciz(SAHIP);
    await yeniHayvan(u, "Pamuk");
    let ver = askida();
    await kaydet(u, true);
    await sec({ id: "h2", name: "Zeytin" });
    await ver();
    expect(nav.selectedPatient).toEqual({ id: "h2", name: "Zeytin" });
    u.unmount();
    const y = await ciz(SAHIP);
    await yeniHayvan(y, "Pamuk");
    ver = askida();
    await kaydet(y, true);
    await kimlik(y, "b@x.com");
    await ver();
    expect(nav.selectedPatient).toBeNull();
  });

  it("KRİTİK SIRA: Mia kaydedilirken Zeytin'in formu açılır → Mia'nın yanıtı o formu KAPATMAZ", async () => {
    const u = await ciz(VET);
    await duzenle(u, "Mia");
    yaz(u, "hasta.form.kiloEtiketi", "5");
    const ver = askida();
    await kaydet(u);
    await bas(u.getByText(T("ayarlar.iptal"))); // form açıkken liste kapalı: önce ondan çıkılır
    await duzenle(u, "Zeytin");
    yaz(u, "hasta.form.sahipEtiketi", "Veli");
    await ver();
    expect(u.getByLabelText(T(AD)).props.value).toBe("Zeytin");
    expect(u.getByLabelText(T("hasta.form.sahipEtiketi")).props.value).toBe("Veli");
    expect(mockToast).toHaveBeenCalledWith(T("hasta.form.guncellendi"), "success"); // Mia yine de kaydedildi
    await bas(u.getByText(T("ayarlar.iptal")));
    expect(u.getByTestId("hasta-liste").props.pointerEvents).toBe("auto"); // dokunuş koruması yalnız kendi formu kapanınca başlar
  });

  it("KRİTİK SIRA: vazgeçilip YENİ form açıldıysa da kapanmaz", async () => {
    const u = await ciz(VET);
    await duzenle(u, "Mia");
    yaz(u, "hasta.form.kiloEtiketi", "5");
    const ver = askida();
    await kaydet(u);
    await bas(u.getByText(T("ayarlar.iptal")));
    await act(async () => { await new Promise((c) => setTimeout(c, 450)); }); // düğmenin çift basış koruması
    await bas(u.getByText(T("hasta.sozluk.klinikEkran.yeniKayit")));
    yaz(u, AD, "Boncuk");
    await ver();
    expect(u.getByLabelText(T(AD)).props.value).toBe("Boncuk");
  });

  it.each([["yanıt kilitliyken gelir", true], ["yanıt kişi döndükten sonra gelir", false]])(
    "KRİTİK SIRA: kaydedilirken kilitlenir (%s) → biten kaydın formu geri AÇILMAZ (ikinci kez kaydedilmez)", async (_ad, kilitliyken) => {
      const u = await ciz(VET);
      await bas(u.getByText(T("hasta.sozluk.klinikEkran.yeniKayit")));
      yaz(u, AD, "Boncuk");
      await bas(u.getByTestId("hasta-tur-kedi"));
      const ver = askida();
      await kaydet(u, true);
      await kimlik(u, "");
      if (kilitliyken) await ver();
      await kimlik(u, "a@x.com");
      if (!kilitliyken) {
        expect(u.getByLabelText(T(AD)).props.value).toBe("Boncuk"); // sonuç henüz bilinmiyor → yazılan kaybolmaz
        await ver();
      }
      expect(u.queryByLabelText(T(AD))).toBeNull();
    });

  it("kilitte kaydı BAŞARISIZ olan form geri açılır", async () => {
    const u = await ciz(VET);
    await duzenle(u, "Mia");
    yaz(u, "hasta.form.kiloEtiketi", "5");
    const ver = askida();
    await kaydet(u);
    await kimlik(u, "");
    await ver({ status: "error" });
    await kimlik(u, "a@x.com");
    expect(u.getByLabelText(T("hasta.form.kiloEtiketi")).props.value).toBe("5");
  });
});

describe("form", () => {
  it.each([["0", true], ["0,0", true], ["-1", true], ["200,5", true], ["abc", true], ["0,3", false], ["200", false], ["", false]])(
    "BG19: kilo '%s' → reddedilir: %s", async (kilo, ret) => {
      const u = await ciz(VET);
      await duzenle(u, "Mia");
      yaz(u, "hasta.form.kiloEtiketi", kilo);
      await kaydet(u);
      if (ret) expect(mockToast).toHaveBeenCalledWith(T("hasta.form.kiloAraligi"), "error");
      expect(mockPost).toHaveBeenCalledTimes(ret ? 0 : 1);
    });

  it("BG19: ileti 0'ın geçmediğini söyler (TR + EN)", () => {
    expect(T("hasta.form.kiloAraligi")).toBe("Kilo 0'dan büyük, en fazla 200 kg olmalıdır.");
    expect(T("hasta.form.kiloAraligi", { lng: "en" })).toBe("Weight must be more than 0 and at most 200 kg.");
  });

  it.each([
    ["veteriner", VET, "hasta.sozluk.klinikEkran.yeniKayit", ["Irk", "Yaş", "Kilo (kg)", "Sahip adı", "Sahip e-posta"], 2],
    ["araştırma", ARASTIRMA, "hasta.sozluk.arastirma.yeniKayit", ["Hücre hattı / fantom kodu", "Grup", "Not"], 2],
  ] as const)("BG44 (%s): ad ve tür dışındaki kutuların üstünde '(isteğe bağlı)' yazar", async (_ad, kip, yeni, secmeli, zorunlu) => {
    const u = await ciz(kip);
    await bas(u.getByText(T(yeni)));
    for (const e of secmeli) {
      expect(u.getByText(`${e} (isteğe bağlı)`)).toBeTruthy();
      expect(u.getByLabelText(e).props.accessibilityHint).toBe("isteğe bağlı");
    }
    expect(u.getAllByText(/\(isteğe bağlı\)$/).length).toBe(secmeli.length); // ad / tür YOK
    const kutular = [T(kip === VET ? AD : "hasta.form.ornekAdEtiketi"), T(kip === VET ? "hasta.form.turEtiketi" : "hasta.form.ornekTurEtiketi")];
    expect(kutular.map((k) => [u.queryByText(k) !== null, u.getByLabelText(k).props.accessibilityHint])).toEqual(Array(zorunlu).fill([true, undefined]));
  });

  it("KRİTİK BG88: kayıt reddinde sunucunun NEDENİ yazar (genel hata kutusu yok); neden yoksa genel ileti; form açık kalır", async () => {
    const u = await ciz(VET);
    await duzenle(u, "Mia");
    yaz(u, "hasta.form.kiloEtiketi", "5");
    mockPost.mockImplementationOnce(async (_y: string, _g: unknown, geri: unknown, o: { onHttpError: Hata; gerekceyiCagiranGosterir: boolean }) => {
      expect(o.gerekceyiCagiranGosterir).toBe(true);
      o.onHttpError(507, "Diskte yer kalmadı.");
      return geri;
    });
    await kaydet(u);
    expect(mockToast.mock.calls).toEqual([["Diskte yer kalmadı.", "error"]]);
    await act(async () => { await new Promise((c) => setTimeout(c, 450)); });
    mockPost.mockImplementationOnce(async (_y: string, _g: unknown, geri: unknown, o: { onHttpError: Hata }) => { o.onHttpError(500); return geri; });
    await kaydet(u);
    expect(mockToast.mock.calls[1]).toEqual([T("hasta.form.islemHatasi"), "error"]);
    expect(u.getByLabelText(T("hasta.form.kiloEtiketi")).props.value).toBe("5");
  });

  it("KRİTİK BG92: 'Kaydet'ten sonra liste kısa süre dokunuş almaz (ikinci basış altta kalan hastayı açmaz); süre dolunca alır; başka yerde açık", async () => {
    const u = await ciz(VET);
    expect(u.getByTestId("hasta-liste").props.pointerEvents).toBe("auto");
    await duzenle(u, "Mia");
    yaz(u, "hasta.form.kiloEtiketi", "5");
    jest.useFakeTimers();
    await kaydet(u);
    await openPatient(u, "Mia");
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
    act(() => { jest.advanceTimersByTime(TAP_GUARD_MS); });
    await openPatient(u, "Mia");
    expect(u.queryByTestId("hasta-sayfasi")).not.toBeNull();
  });

  it("BG92: hasta sayfasının ✕'ine çift basışın ikincisi alttaki hastayı açmaz; yarım saniye sonra açılır", async () => {
    const u = await ciz(VET);
    await openPatient(u, "Mia");
    jest.useFakeTimers();
    await bas(u.getByTestId("hasta-sayfasi-kapat"));
    await openPatient(u, "Mia");
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
    act(() => { jest.advanceTimersByTime(TAP_GUARD_MS); });
    await openPatient(u, "Mia");
    expect(u.queryByTestId("hasta-sayfasi")).not.toBeNull();
  });
});

describe("liste", () => {
  const yabanci = [HASTA("k1", "Duman", { operator_email: "b@x.com" }), HASTA("k2", "Limon", { operator_email: "b@x.com" })];
  it("KRİTİK BG50: ev sahibi — kendi hayvanı yoksa '0 hayvan' (kliniğin sayısı YAZILMAZ), 'Seç' düğmesi yok", async () => {
    mockListe = yabanci;
    const u = await ciz(SAHIP);
    expect(u.getByTestId("hasta-sayac").props.children).toBe("0 hayvan");
    expect(u.queryByText(T("hasta.liste.sec"))).toBeNull();
    expect(u.getByText(T("hasta.sozluk.sahip.bos"))).toBeTruthy();
  });

  it("BG50: ev sahibinin aramalı sayısı da kendi hayvanlarından; veterinerde klinik toplamı AYNEN", async () => {
    mockListe = [HASTA("h1", "Mia"), HASTA("h2", "Zeytin"), ...yabanci];
    const u = await ciz(SAHIP);
    expect(u.getByTestId("hasta-sayac").props.children).toBe("2 hayvan");
    act(() => void fireEvent.changeText(u.getByLabelText(T("hasta.sozluk.sahip.araEtiketi")), "Mia"));
    expect(u.getByTestId("hasta-sayac").props.children).toBe("1 / 2 hayvan gösteriliyor");
    u.unmount();
    const v = await ciz(VET);
    expect(v.getByTestId("hasta-sayac").props.children).toBe("2 / 4 hasta gösteriliyor");
    expect(v.getByText(T("hasta.liste.sec"))).toBeTruthy();
  });

  it("BG50 (GEÇ GELEN VERİ): ev sahibi seçim kipindeyken son hayvanı gidince kip kapanır (klinikte başka kayıt olsa da)", async () => {
    mockListe = [HASTA("h1", "Mia"), ...yabanci];
    const u = await ciz(SAHIP);
    await bas(u.getByText(T("hasta.liste.sec")));
    expect(u.getByTestId("hasta-secim-h1")).toBeTruthy();
    mockListe = yabanci;
    mockConfirm.mockResolvedValueOnce(true);
    await bas(u.getByTestId("hasta-secim-h1"));
    await bas(u.getByTestId("hasta-secim-cubugu-sil")); // liste yeniden okunur
    expect(u.queryByText(T("hasta.liste.secimiKapat"))).toBeNull();
  });

  it("araştırma örneğinde hiçbir bilgi yoksa boş koyu şerit ÇİZİLMEZ; grup ya da not varsa çizilir; klinikte hep var (kaydeden hekim adın altında)", async () => {
    const bos = { owner: "", vet_contact: "" };
    mockListe = [HASTA("e1", "Petri-1", bos), HASTA("e2", "Petri-2", { ...bos, owner: "Deney" }), HASTA("e3", "Petri-3", { ...bos, vet_contact: "24 saat" }),
      HASTA("e4", "Petri-4", { ...bos, operator_email: "b@x.com" })];
    const u = await ciz(ARASTIRMA);
    const serit = (id: string) => u.queryByTestId(`hasta-bilgi-${id}`) !== null;
    expect(["e1", "e2", "e3"].map(serit)).toEqual([false, true, true]);
    await bas(u.getByText(new RegExp(`^${T("hasta.sozluk.arastirma.tumKapsam")} \\(`))); // kaydeden hekim adın altında yazar
    expect(serit("e1")).toBe(false);
    // 2.4.5 göz R1-17: yalnız BAŞKASININ kaydında yazar.
    expect(u.getAllByText(new RegExp(` · ${T("hasta.kart.kaydeden", { eposta: "b@x.com" })}$`)).length).toBe(1);
    expect(u.queryByText(new RegExp(T("hasta.kart.kaydeden", { eposta: "a@x.com" })))).toBeNull();
    u.unmount();
    mockListe = [HASTA("h1", "Mia", { ...bos, age: "", weight: "" })];
    const v = await ciz(VET);
    expect(v.getByTestId("hasta-bilgi-h1")).toBeTruthy();
  });
});

describe("DA-46 — 'Hayvan Ekle' ile gelen, kayıttan sonra geldiği ekrana döner", () => {
  const kapidan = async (kip: Kip, el = <App start="ai" />) => {
    mockListe = [];
    const u = await ciz(kip, el);
    await bas(u.getByTestId("kapi-ekle"));
    expect(route).toBe("patients");
    return u;
  };
  const doldurKaydet = async (u: Ekran) => { yaz(u, AD_S, "Pamuk"); await bas(u.getByTestId("hasta-tur-kedi")); await kaydet(u, true); };

  it("KRİTİK: ev sahibi Teşhis'ten ekler → kayıttan sonra Teşhis açılır ve hayvan seçili", async () => {
    const u = await kapidan(SAHIP);
    await doldurKaydet(u);
    expect(route).toBe("ai");
    expect(nav.selectedPatient).toMatchObject({ id: "p9", name: "Pamuk" });
    expect(u.getByText("içerik")).toBeTruthy();
  });

  it("KRİTİK: vazgeçilirse istek düşer — sonra eklenen hayvan dönüş yapmaz", async () => {
    const u = await kapidan(SAHIP);
    await bas(u.getByText(T("ayarlar.iptal")));
    await act(async () => { await new Promise((c) => setTimeout(c, 450)); });
    await yeniHayvan(u, "Pamuk");
    await kaydet(u, true);
    expect(route).toBe("patients");
  });

  it("KRİTİK: tek kullanımlık — sonraki kayıt ve menüden gelen kayıt dönüş yapmaz", async () => {
    const u = await kapidan(SAHIP);
    await doldurKaydet(u);
    await act(async () => nav.navigateTo("patients"));
    await yeniHayvan(u, "Boncuk");
    await kaydet(u, true);
    expect(route).toBe("patients");
  });

  it("KRİTİK SIRA: yanıt gelmeden kullanıcı başka ekrana geçtiyse oradan ALINMAZ", async () => {
    const u = await kapidan(SAHIP);
    const ver = askida();
    await doldurKaydet(u);
    await act(async () => nav.navigateTo("settings"));
    await ver();
    expect(route).toBe("settings");
  });

  it("dönüş istenmemişse (Ana Ekran'daki 'ekle') ya da ekran bildirilmemişse Hastalar'da kalınır", async () => {
    const u = await ciz(SAHIP, <App start="dashboard" />);
    await act(async () => { nav.yeniKayitIste!(true); nav.navigateTo("patients"); });
    await doldurKaydet(u);
    expect(route).toBe("patients");
    u.unmount();
    const y = await kapidan(SAHIP, <App start="ai" routed={false} />);
    await doldurKaydet(y);
    expect(route).toBe("patients");
  });
});

it("GK6 YENİ-8 KRİTİK: kayıt yeniden denenince yalnız önceki kaydın hatası (sunucunun nedeni ya da eksik alan) kapatılır", async () => {
  const closed: string[] = [];
  closeJobError("patient-save"); // önceki testlerin hatası
  setToastHandler(mockToast, (m) => { closed.push(m); });
  const u = await ciz(SAHIP);
  await yeniHayvan(u, "Boncuk");
  mockPost.mockImplementationOnce(async (_yol: string, _g: unknown, bos: unknown, o: { onHttpError: Hata }) => { o.onHttpError(507, "Diskte yer kalmadı"); return bos; });
  await kaydet(u, true);
  expect(mockToast).toHaveBeenLastCalledWith("Diskte yer kalmadı", "error");
  expect(closed).toEqual([]);
  later();
  await kaydet(u, true);
  setToastHandler(null);
  expect(closed).toEqual(["Diskte yer kalmadı"]);
  expect(mockToast).toHaveBeenLastCalledWith(expect.any(String), "success");
  expect(mockPost.mock.calls.map((c) => c[3].job)).toEqual(["patient-save", "patient-save"]);
});
