// Author: mertaygn, cglrgrkn
/**
 * INC-A-60 (Y707, YÜKSEK — YAYINI TIKAR) — tanıtımda seçilen ÖRNEK hasta ("Pamuk (örnek)") tanıtım kapanınca SEÇİLİ KALIYORDU → Kontrol'ün
 * "hasta seçilmeden tedavi başlamaz" kapısı (sahip 2026-08-07) açık geliyor, gerçek seans var olmayan hastaya yazılabiliyordu. Tersi de vardı:
 * önceden seçili GERÇEK hastanın adı tanıtımda görünüyordu.
 * KURAL: tanıtımın seçimi + Kontrol / Geçmiş belleği AYRIDIR ve tanıtımla SİLİNİR; geçiş AYNI çizimde. Kapanınca kullanıcının ÖNCEKİ gerçek
 * seçimi geri gelir — kimlik ya da profil tanıtım sırasında değiştiyse GELMEZ.
 * GERÇEK: AppNavProvider + tanıtım deposu. Sahte: kimlik, ağ.
 */
let mockKimlik = "vet@klinik.com";
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: mockKimlik }) }));
jest.mock("@/services/apiClient", () => ({ tanitimGecidiKur: jest.fn() }));

import React from "react";
import { Text } from "react-native";
import { act, render } from "@testing-library/react-native";
import { AppNavProvider, useAppNav } from "@/context/AppNavContext";
import type { UserMode } from "@/context/UserModeContext";
import { ORNEK_HASTA_KIMLIGI, tanitimDeposu, useTanitimDurumu } from "@/ogretici/tanitimKarti";

let nav: ReturnType<typeof useAppNav>;
/** Her çizimde (tanıtım açık mı, görünen seçim) çifti — "aynı çizimde" kuralı bundan ölçülür. */
let cizimler: [boolean, string | undefined][] = [];
function Yakala() {
  nav = useAppNav();
  cizimler.push([useTanitimDurumu().acik, nav.selectedPatient?.id]);
  return <Text>{nav.selectedPatient?.name ?? "(yok)"}</Text>;
}
const Agac = ({ profil = "veterinarian" }: { profil?: UserMode }) => (
  <AppNavProvider navigateTo={jest.fn()} profil={profil}>
    <Yakala />
  </AppNavProvider>
);
const GERCEK = { id: "p9", name: "Zeytin", species: "Kedi" };
const ORNEK = { id: ORNEK_HASTA_KIMLIGI, name: "Pamuk (örnek)" };
const ac = () => act(() => void tanitimDeposu.ac(null));
const kapat = (n: "acilDurdur" | "gercekKart" | "kullanici" = "kullanici") => act(() => tanitimDeposu.kapat(n));
const sec = (p: typeof ORNEK | null) => act(() => nav.setSelectedPatient(p));

/** INC-A-61 (1): depo yalnız TANITIM şeridi takılıyken açılır — bu dosya katmanı çizmez, şeridi elle bağlar. */
beforeAll(() => void tanitimDeposu.seridiBagla());
beforeEach(() => {
  mockKimlik = "vet@klinik.com";
  cizimler = [];
});
afterEach(() => kapat());

describe("INC-A-60 — örnek hasta gerçek kullanıma SIZMAZ", () => {
  it.each(["kullanici", "acilDurdur", "gercekKart"] as const)("KRİTİK SIRA: tanıtımda örnek seçilir → tanıtım kapanır (%s) → seçim YOK", (neden) => {
    render(<Agac />);
    ac();
    sec(ORNEK);
    expect(nav.selectedPatient).toEqual(ORNEK);
    kapat(neden);
    expect(nav.selectedPatient).toBeNull(); // Kontrol requirePatient `selectedPatient?.id` → hasta ister
    // AYNI ÇİZİM: tanıtım kapalıyken örnek hastanın görüldüğü TEK çizim bile yok.
    expect(cizimler.some(([acik, id]) => !acik && id === ORNEK_HASTA_KIMLIGI)).toBe(false);
  });

  it("KRİTİK SIRA (H4-2.2): gerçek kayıt sürerken tanıtım açılırsa seçim damgası DEĞİŞİR — geç yanıt tanıtımın içine hasta seçmez", () => {
    render(<Agac />);
    const once = nav.selectionMark?.();
    ac();
    expect(nav.selectionMark?.()).not.toBe(once);
    kapat();
    expect(nav.selectionMark?.()).toBe(once); // tanıtım kapandı, seçim değişmedi → kayıt seçimi kurabilir
  });

  it("GEÇ GELEN seçim: tanıtım kapandıktan sonra örnek kimlikle seçim yapılamaz (uçuşta kalan yanıt / bayat liste)", () => {
    render(<Agac />);
    ac();
    kapat();
    sec(ORNEK);
    expect(nav.selectedPatient).toBeNull();
    sec({ id: "tanitim-hasta-3", name: "Eklenen" }); // tanıtımda eklenen hasta da örnek veridir
    expect(nav.selectedPatient).toBeNull();
    sec(GERCEK); // KARŞIT: gerçek hasta seçilir
    expect(nav.selectedPatient).toEqual(GERCEK);
    sec(null);
    expect(nav.selectedPatient).toBeNull();
  });

  it("önceki tanıtımın seçimi YENİ tanıtıma taşınmaz", () => {
    render(<Agac />);
    ac();
    sec(ORNEK);
    kapat();
    ac();
    expect(nav.selectedPatient).toBeNull();
  });
});

describe("INC-A-60 — gerçek seçim tanıtımda GÖRÜNMEZ, kapanınca geri gelir", () => {
  it("gerçek hasta seçili → tanıtım: hiçbir çizimde gerçek ad yok → kapanınca AYNI gerçek seçim", () => {
    render(<Agac />);
    sec(GERCEK);
    ac();
    expect(nav.selectedPatient).toBeNull();
    sec(ORNEK);
    kapat();
    expect(nav.selectedPatient).toEqual(GERCEK);
    expect(cizimler.some(([acik, id]) => acik && id === GERCEK.id)).toBe(false);
  });

  it("KARŞIT: tanıtım sırasında KİMLİK değişti → önceki seçim geri GELMEZ", () => {
    const u = render(<Agac />);
    sec(GERCEK);
    ac();
    sec(ORNEK);
    mockKimlik = "baska@klinik.com";
    u.rerender(<Agac />);
    expect(nav.selectedPatient).toBeNull(); // kimlik düşünce tanıtımın seçimi de düşer (O-A3.6)
    kapat();
    expect(nav.selectedPatient).toBeNull();
  });

  it("KARŞIT: tanıtım sırasında PROFİL değişti → geri GELMEZ; kapanışla AYNI anda değişse de", () => {
    const u = render(<Agac />);
    sec(GERCEK);
    ac();
    u.rerender(<Agac profil="researcher" />);
    kapat();
    expect(nav.selectedPatient).toBeNull();

    sec(GERCEK);
    ac();
    act(() => {
      tanitimDeposu.kapat("kullanici");
      u.rerender(<Agac profil="veterinarian" />);
    });
    expect(nav.selectedPatient).toBeNull();
    // Tanıtım DIŞINDA seçim SİLİNMEZ, yalnız kendi profilinde geçerlidir (BG1): araştırmada yok, veterinere dönünce yine seçili.
    sec(GERCEK);
    u.rerender(<Agac profil="researcher" />);
    expect(nav.selectedPatient).toBeNull();
    u.rerender(<Agac profil="veterinarian" />);
    expect(nav.selectedPatient).toEqual(GERCEK);
  });
});

describe("INC-A-60 — Kontrol belleği, AI Pro ön seçimi ve Geçmiş isteği de ayrı", () => {
  it("tanıtımda yazılan bellek gerçeğe, gerçeğin belleği tanıtıma sızmaz; gerçek bellek kapanınca yerinde", () => {
    render(<Agac />);
    nav.kontrolHafizasi!.current.sekme = "aipro";
    act(() => nav.setAiProModeli("fantom"));
    nav.gecmisSekmesiIste!("yapayZeka");
    ac();
    expect(nav.kontrolHafizasi!.current).toEqual({});
    expect(nav.aiProModeli).toBe("");
    expect(nav.gecmisIstegiOku!()).toBeNull();
    nav.kontrolHafizasi!.current.sekme = "manual";
    act(() => nav.setAiProModeli("petri"));
    nav.gecmisSekmesiIste!("seanslar");
    kapat();
    expect(nav.kontrolHafizasi!.current).toEqual({ sekme: "aipro" });
    expect(nav.aiProModeli).toBe("fantom");
    expect(nav.gecmisIstegiOku!()).toBe("yapayZeka");
    ac();
    expect(nav.kontrolHafizasi!.current).toEqual({}); // önceki tanıtımın belleği de kalmaz
    expect(nav.aiProModeli).toBe("");
    expect(nav.gecmisIstegiOku!()).toBeNull();
  });

  it("KARŞIT: örnek veri depoda değişince (seans / hasta ekleme) tanıtımın seçimi ve belleği KORUNUR", () => {
    render(<Agac />);
    ac();
    sec(ORNEK);
    act(() => nav.setAiProModeli("petri")); // aynı tanıtımda ikinci yazma öncekini SİLMEZ
    nav.kontrolHafizasi!.current.sekme = "manual";
    act(() => void tanitimDeposu.yanitla("POST", "/session/start", { patient_name: "Pamuk (örnek)", duration_minutes: 5 }));
    act(() => void tanitimDeposu.yanitla("POST", "/session/stop"));
    expect(nav.selectedPatient).toEqual(ORNEK);
    expect(nav.aiProModeli).toBe("petri");
    expect(nav.kontrolHafizasi!.current).toEqual({ sekme: "manual" });
  });
});
