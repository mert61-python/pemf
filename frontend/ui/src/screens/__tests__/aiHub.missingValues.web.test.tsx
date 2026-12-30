/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * GENİŞ EKRAN. Sunucunun göndermediği değer uydurulmaz ve ekranı bozmaz: sayım listeden yapılır, adsız örnek "—", olasılık %0, bandı olmayan
 * ölçünün satırı yok. Böbrek formunun durum paneli yan sütundadır, sonuç gelince sonucun altında durur (tek kopya).
 * GERÇEK: AiHubScreen (+ modülleri), apiClient. SAHTE en alt katta (KP3_aiHubWebRig).
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaProvider: ({ children }: { children?: unknown }) => children,
    SafeAreaView: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children),
  };
});
let mockKip: "veterinarian" | "researcher" | "pet_owner" = "veterinarian";
let mockHastaNo = 91000;
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockKip, hasAiHub: mockKip !== "pet_owner" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "dr@klinik.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "dr@klinik.com" }),
  useOperatorOptional: () => ({ operatorEmail: "dr@klinik.com", operators: [] }),
}));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true, realtime: false }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: `kp3h-${mockHastaNo}`, name: `Tekir-${mockHastaNo}` } }),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }) }));
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
jest.mock("@/hooks/useResponsive", () => {
  const gercek = jest.requireActual("@/hooks/useResponsive");
  return { ...gercek, useResponsive: () => ({ ...gercek.useResponsive(), isCompact: false, width: 1440, height: 900, contentWidth: 1100, shellKind: "sidebar" }) };
});
/** Doluysa: kabin kamerası bu makinededir ve kare bu hatayla düşer. */
let mockKareHatasi: Error | null = null;
jest.mock("@/components/domain/RunCondition", () => {
  const gercek = jest.requireActual("@/components/domain/RunCondition");
  return { ...gercek, kabinKamerasiKullanilir: () => mockKareHatasi !== null, kabinKaresiAl: async () => { throw mockKareHatasi; } };
});
jest.mock("@/components/UpgradeModal", () => ({ UpgradeModal: () => null }));
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), prepareToRecordAsync: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-image-picker", () => ({ MediaTypeOptions: { Images: "Images" }, launchImageLibraryAsync: jest.fn(), launchCameraAsync: jest.fn() }));
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" }, manipulateAsync: jest.fn() }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn(), documentDirectory: "file:///" }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(async () => undefined), notificationAsync: jest.fn(), selectionAsync: jest.fn(),
  ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
jest.mock("expo-linear-gradient", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return { LinearGradient: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children) };
});

import { act } from "react";
import i18n from "i18next";
import { aiZamanAsimiMesaji } from "@/services/apiClient";
import { rowLabels } from "./aiHubNavigationWeb";
import { ekraniCiz, etiketeBas, ileti, metneBas, postlar, Sahne, web, webKur, webSok } from "./KP3_aiHubWebRig";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

let s: Sahne;
let ozel: (yol: string) => unknown = () => undefined;
beforeEach(async () => {
  mockHastaNo += 1;
  mockKareHatasi = null;
  ozel = () => undefined;
  webKur((yol) => ozel(yol) as never);
  s = new Sahne();
  await i18n.changeLanguage("tr");
});
afterEach(async () => {
  await s.sok();
  webSok();
});

const govde = () => document.body.textContent || "";
const kutu = (testID: string) => document.querySelector(`[data-testid="${testID}"]`);

async function modulAc(kip: typeof mockKip, modul: string) {
  mockKip = kip;
  await ekraniCiz(s);
  await etiketeBas(s, T(modul));
}
async function dosyayla(kip: typeof mockKip, modul: string, secici: string, dosya: File, uc: string, yanit: object) {
  ozel = (yol) => (yol === uc ? [200, yanit] : undefined);
  await modulAc(kip, modul);
  web.dosyaSiradaki = dosya;
  await metneBas(s, T(secici));
  await s.bosalt(4);
  await metneBas(s, T("ai.fgs.analiziBaslat"));
  await s.bosalt(6);
  expect(postlar(uc)).toHaveLength(1);
}
const foto = () => new File(["F"], "secilen.jpg", { type: "image/jpeg" });

it("KRİTİK petri: sayılar gelmezse kuyu listesinden sayılır (kanserli kuyu varken 'hepsi sağlıklı' denmez)", async () => {
  const kuyu = (well_id: string, label: string) => ({ well_id, label, centroid_cabin_mm: [1, 2, 3], area_mm2: 150 });
  await dosyayla("researcher", "ai.modul.petriKuyu.ad", "ai.ortak.dosyaSec", foto(), "/ai/vision/em_petri",
    { status: "success", success: true, method: "plate_grid", wells: [kuyu("A1", "healthy"), kuyu("A2", "cancer"), kuyu("A3", "healthy")] });
  expect(govde()).toContain(T("ai.petri.sonuc.baslik", { count: 3, nc: 1, n_healthy: 2 }));
  expect(kutu("petri-ozet")!.textContent).toBe(`${T("ai.petri.kuyu")} 3${T("ai.petri.kanser")} 1${T("kontrol.efield.saglikli")} 2`);
});

it("petri: küçültülmeyen fotoğrafta da kuyu adları sayfası açılır (boyutu tarayıcı fotoğraftan okur)", async () => {
  await dosyayla("researcher", "ai.modul.petriKuyu.ad", "ai.ortak.dosyaSec", foto(), "/ai/vision/em_petri",
    { status: "success", success: true, method: "plate_grid", wells: [{ label: "cancer", centroid_px: [10, 10], bbox_px: [5, 5, 10, 10] }] });
  expect(kutu("petri-sahne-cip-kuyu_adlari")!.textContent).toBe(T("ai.gorsel.sayfaSonuc"));
  expect(kutu("sonuc-iskeleti")).toBeNull();
});

it("beklerken yan sütunda sonucun yeri ayrılır, ipuçları çekilir (yanıt gelince iskelet kalkar: önceki sınav)", async () => {
  ozel = (yol) => (yol === "/ai/vision/em_petri" ? { askida: true } : undefined);
  await modulAc("researcher", "ai.modul.petriKuyu.ad");
  expect(govde()).toContain(T("ai.petri.ipucuBaslik"));
  web.dosyaSiradaki = foto();
  await metneBas(s, T("ai.ortak.dosyaSec"));
  await s.bosalt(4);
  await metneBas(s, T("ai.fgs.analiziBaslat"));
  await s.bosalt(2);
  expect(kutu("sonuc-iskeleti")!.getAttribute("aria-hidden")).toBe("true");
  expect(govde()).not.toContain(T("ai.petri.ipucuBaslik"));
});

it("böbrek RNA: örnek sayısı gelmezse listeden sayılır; adı gelmeyen örnek '—'", async () => {
  await dosyayla("researcher", "ai.modul.bobrekRna.ad", "ai.rna.csvSec", new File(["patient_id,g1\nP1,1\n"], "rna.csv", { type: "text/csv" }), "/ai/rna/kidney",
    { status: "success", predictions: [{ prediction: "KIRC", prob_KIRC: 0.9, confidence: 0.9 }, { patient_id: "P2", prediction: "Normal", confidence: 0.8 }] });
  expect(govde()).toContain(T("ai.rna.sonuc.kircVar", { kirc: 1, n_patients: 2 }));
  expect(govde()).toContain(`${T("ai.rna.hastaSayisi")} 2`);
  expect(kutu("rna-tablo")!.textContent).toMatch(/—.*P2/);
});

it("kedi sesi: olasılığı gelmeyen sınıf %0 yazar; NaN yazmaz", async () => {
  await dosyayla("veterinarian", "ai.modul.kediSesi.ad", "ai.ses.sesYukle", new File(["S"], "miyav.mp3", { type: "audio/mpeg" }), "/ai/sound/cat",
    { status: "success", top_1_class: "MotherCall", top_1_prob: 0.6, top_k: [{ class: "MotherCall", prob: 0.6 }, { class: "Happy" }] });
  const satirlar = rowLabels("ses-olasiliklar");
  expect(satirlar).toHaveLength(2);
  expect(satirlar[1]).toMatch(/%0$/);
  expect(govde()).not.toContain("NaN");
});

it("yüz ağrısı ayrıntısı: sağlıklı kedi bandı gelmezse ölçü bölümü hiç yazılmaz; eylem birimleri durur", async () => {
  const birim = (score: number) => ({ score });
  await dosyayla("veterinarian", "ai.modul.yuzAgrisi.ad", "ai.ortak.dosyaSec", foto(), "/ai/vision/landmark", {
    status: "success", detected: true, fgs_total: 5,
    raw_fgs: { action_units: { AU1_Ear_Position: birim(1), AU2_Orbital_Tightening: birim(1), AU3_Muzzle_Tension: birim(1), AU4_Whisker_Position: birim(1), AU5_Head_Position: birim(1) }, measurements: { ear_angle_avg: 1.2 } },
  });
  expect(govde()).not.toContain(T("ai.fgs.au.kulak")); // ayrıntı kapalı başlar
  await metneBas(s, T("ai.fgs.ayrintiAc"));
  expect(govde()).toContain(T("ai.fgs.au.kulak"));
  expect(govde()).toContain(T("ai.fgs.olcekAciklamasi"));
  expect(govde()).not.toContain(T("ai.fgs.olcumBandi"));
  expect(govde()).not.toContain(T("ai.fgs.bantNotu"));
});

it("yüz ağrısı ayrıntısı: eylem birimleri gelmezse puansız satır yazılmaz; ölçüler bandıyla durur", async () => {
  await dosyayla("veterinarian", "ai.modul.yuzAgrisi.ad", "ai.ortak.dosyaSec", foto(), "/ai/vision/landmark", {
    status: "success", detected: true, fgs_total: 5, raw_fgs: { measurements: { ear_angle_avg: 1.426 } }, fgs_bantlari: { ear_angle: { p5: 1, p95: 2 } },
  });
  await metneBas(s, T("ai.fgs.ayrintiAc"));
  expect(govde()).toContain(T("ai.fgs.bantAraligi", { alt: "1,00", ust: "2,00" })); // YENİ-A7: "1.00" idi; Türkçede "1.426" binlik okunur
  expect(govde()).toContain("1,426");
  expect(govde()).not.toContain("1.426");
  expect(govde()).not.toContain(T("ai.fgs.au.kulak"));
});

it("kabin karesi sunucu gerekçesi olmadan düşerse tarayıcının ham iletisi gösterilmez", async () => {
  mockKareHatasi = Object.assign(new Error("signal is aborted without reason"), { name: "AbortError" });
  await modulAc("researcher", "ai.modul.fantomTumor.ad");
  await metneBas(s, T("ai.gorsel.fotografCek"));
  expect(ileti()).toBe(aiZamanAsimiMesaji());
});

describe("böbrek hastalığı formu", () => {
  const ALANLAR = [["age", "7"], ["bp", "80"], ["bgr", "120"], ["sod", "140"], ["pot", "4"], ["pcv", "40"]] as const;
  async function yaz(alan: string, deger: string) {
    const etiket = alan === "age" ? T("hasta.form.yasEtiketi") : T(`ai.ckd.alan.${alan}`);
    const el = Array.from(document.querySelectorAll("input")).find((e) => e.getAttribute("aria-label") === etiket);
    if (!el) throw new Error(`"${etiket}" kutusu yok`);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, deger);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const panelSayisi = () => document.querySelectorAll('[data-testid="ckd-dolu-alan"]').length;

  it("KRİTİK: yeterli alan dolu ama temel böbrek değeri yoksa EKSİK OLANIN o olduğu yazar (alan sayısı değil)", async () => {
    await modulAc("researcher", "ai.modul.bobrekHastaligi.ad");
    expect(govde()).toContain(T("ai.ckd.onceAlan", { count: 6 }));
    for (const [k, v] of ALANLAR) await yaz(k, v);
    expect(govde()).toContain(T("ai.ckd.onceCekirdek"));
    expect(govde()).not.toContain(T("ai.ckd.onceAlan", { count: 6 }));
    await yaz("sc", "1,2");
    expect(govde()).not.toContain(T("ai.ckd.onceCekirdek"));
  });

  it("durum paneli tek kopyadır ve sonuçtan sonra da durur; model adı gelmezse satırı yok; kararı zayıflatan etken «Karşı yönde» yazar, ok yok (2.4.5 #18)", async () => {
    ozel = (yol) => (yol === "/ai/disease/kidney" ? [200, { status: "success", label: "ckd", prob_pct: 80,
      xai: { top_features: [{ feature: "htn", attribution: 0.6 }, { feature: "sc", attribution: 0.4 }, { feature: "hemo", attribution: -0.3 }, { feature: "pcv", attribution: -0.2 }] } }] : undefined);
    await modulAc("researcher", "ai.modul.bobrekHastaligi.ad");
    expect(panelSayisi()).toBe(1);
    for (const [k, v] of [...ALANLAR, ["sc", "1,2"]] as const) await yaz(k, v);
    await metneBas(s, T("ai.fgs.analiziBaslat"));
    await s.bosalt(4);
    expect(govde()).toContain(T("ai.ckd.sonuc.ckdOlasi"));
    expect(panelSayisi()).toBe(1);
    expect(govde()).not.toContain(T("ai.ckd.model", { ad: "" }).trim());
    // YENİ-A8: hipertansiyon ve hemoglobin girilmedi (yerlerine ortalama gider) → etken değil; kayıtta da yok.
    expect(govde()).toContain(T("ai.xai.kararSurukleyenler", { metin: `${T("ai.ckd.alan.sc")} · ${T("ai.xai.karsiYonde", { metin: T("ai.ckd.alan.pcv") })}` }));
    expect((postlar("/ai/log")[0].govde as { result_detail: { xai: object } }).result_detail.xai)
      .toEqual({ top_features: [{ feature: "sc", attribution: 0.4 }, { feature: "pcv", attribution: -0.2 }] });
  });
});

it("hastalık formu: durum satırı düğmenin YANINDA (telefonda altındadır)", async () => {
  await modulAc("veterinarian", "ai.modul.hastalik.ad");
  const satir = kutu("hastalik-belirti-durumu")!.parentElement!;
  expect(getComputedStyle(satir).flexDirection).toBe("row");
});
