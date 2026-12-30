// Author: mertaygn, cglrgrkn
/**
 * R243 D:G5b-4b — UX-024 (Y562, B4): hasta kartına dokununca hiçbir şey açılmıyordu (üç yazısız simge, geçmişe yol yok). Karta dokun →
 * HASTA SAYFASI: bilgi · son seanslar (en çok 5, adla) · son yapay zekâ sonucu · [▶ Seans başlat] [Düzenle] [Sil]; "Tüm seansları Geçmiş'te
 * gör ›" Geçmiş'i GÖRÜNÜR hasta süzgeciyle açar (UX-013). Ev sahibine seans SIZMAZ; seçim kipinde karta dokunuş SEÇER.
 */
const mockApiGet = jest.fn();
const mockConfirm = jest.fn(async () => false);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: (...a: unknown[]) => (mockConfirm as (...x: unknown[]) => Promise<boolean>)(...a),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
const mockNavigate = jest.fn();
const mockSecHasta = jest.fn();
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ selectedPatient: null, navigateTo: mockNavigate, setSelectedPatient: mockSecHasta }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
let mockKimlik = "a@x.com"; // INC-D-69 (2): otomatik kilit bunu "" yapar
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: mockKimlik, operators: [], kimlikDbOkunamiyor: false }),
}));
let mockKip: { userMode: string; isExpert: boolean; isResearcher: boolean } = { userMode: "veterinarian", isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => true }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));

import { act, fireEvent, render, within } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";

import { PatientScreen } from "@/screens/PatientScreen";
import { pause } from "./controlScreenKit";
import { HASTA_SAYFASI_SEANS } from "@/components/domain/PatientPage";
import { gecmisHastaSuzgeciOku, gecmisHastaSuzgeciTemizle } from "@/utils/pastPatientFilter";
import { ARASTIRMA, HASTA, SAHIP, VET, type Kip } from "./patientScreenRig";
import { profilSozlugu } from "@/utils/profileTerms";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const SEANS = (id: number, ad: string, ek: Record<string, unknown> = {}) => ({
  id, patient_name: ad, session_date: "2026-12-21", start_time: "10:00:00", session_status: "completed", operator_email: "a@x.com",
  duration_minutes: 20, treatment_duration: "20", patient_uuid: null, ...ek, // sunucunun gerçek alanları (INC-D-69)
});
let mockSeanslar: unknown = [];
let mockHastalar: unknown[] = [];
let mockAnalizler: unknown = null;
async function ekran(kip: Kip) {
  mockKip = kip;
  mockApiGet.mockReset();
  mockApiGet.mockImplementation(async (yol: string) =>
    yol === "/patients" ? { status: "success", data: mockHastalar } : yol.startsWith("/history/") ? mockSeanslar : yol.startsWith("/ai/log") ? mockAnalizler : null,
  );
  const u = render(<PatientScreen />);
  await act(async () => {});
  return u;
}
const ac = async (u: Awaited<ReturnType<typeof ekran>>, id = "h1") => {
  if (u.getByTestId("hasta-liste").props.pointerEvents === "none") await pause(); // sayfa az önce kapandı (BG92)
  await act(async () => { fireEvent.press(u.getByTestId(`hasta-kart-${id}`)); });
  await act(async () => {});
  expect(u.queryByTestId("hasta-sayfasi")).not.toBeNull();
};

beforeEach(() => {
  mockKimlik = "a@x.com";
  mockNavigate.mockClear();
  mockSecHasta.mockClear();
  mockConfirm.mockClear();
  mockSeanslar = [SEANS(1, "Mia", { session_status: "emergency_stopped" }), SEANS(2, "Pamuk"), ...Array.from({ length: 6 }, (_, i) => SEANS(10 + i, "mia"))];
  gecmisHastaSuzgeciTemizle();
  mockHastalar = [HASTA("h1", "Mia"), HASTA("h2", "Pamuk")];
  mockAnalizler = null;
});

describe("UX-024 — hasta sayfası", () => {
  it("KRİTİK (veteriner): karta dokun → sayfa: bilgi, yalnız bu hastanın son seansları (en çok 5), durum etiketi; yazılı eylemler", async () => {
    const u = await ekran(VET);
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
    expect(u.getByTestId("hasta-kart-h1").props.accessibilityLabel).toBe(T("hasta.sayfa.acEtiketi", { name: "Mia" }));
    await ac(u);
    const s = within(u.getByTestId("hasta-sayfasi"));
    expect(s.getByText("Mia")).toBeTruthy();
    for (const metin of [T("hasta.kart.sahipAdi"), "Ayşe", T("hasta.kart.kiloAdi"), "4 kg", T("hasta.form.yasEtiketi"), "3 yaş"]) expect(s.getByText(metin)).toBeTruthy();
    expect(mockApiGet).toHaveBeenCalledWith("/history/?limit=50", null, { silent: true });
    expect(s.queryByTestId("hasta-sayfasi-seans-2")).toBeNull(); // Pamuk'un seansı YOK
    expect(s.getAllByTestId(/^hasta-sayfasi-seans-/)).toHaveLength(HASTA_SAYFASI_SEANS);
    expect(s.getByText(new RegExp(T("seans.durum.emergency_stopped")))).toBeTruthy();
    for (const id of ["hasta-sayfasi-baslat", "hasta-sayfasi-duzenle", "hasta-sayfasi-sil", "hasta-sayfasi-tum-seanslar"]) expect(s.queryByTestId(id)).not.toBeNull();
  });

  it("KRİTİK (KVKK, INC-A-38): son seanslar ekranın KAPSAMIYLA süzülür — 'Benim'de başka hekimin seansı YOK, 'Tüm Klinik'te VAR", async () => {
    mockSeanslar = [SEANS(1, "Mia"), SEANS(2, "Mia", { operator_email: "b@x.com" })];
    const u = await ekran(VET);
    await ac(u);
    expect(u.queryByTestId("hasta-sayfasi-seans-1")).not.toBeNull();
    expect(u.queryByTestId("hasta-sayfasi-seans-2")).toBeNull();
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-kapat")); });
    await act(async () => { fireEvent.press(u.getByText(new RegExp(`^${profilSozlugu({ researcher: false }).tumKapsam}`))); });
    await ac(u);
    expect(u.queryByTestId("hasta-sayfasi-seans-2")).not.toBeNull();
  });

  it("KRİTİK: 'Tüm seansları Geçmiş'te gör' → Geçmiş, bu hastanın GÖRÜNÜR süzgeciyle (UX-013); 'Seans başlat' → Kontrol, hasta seçili", async () => {
    const u = await ekran(VET);
    await ac(u);
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-tum-seanslar")); });
    expect(mockNavigate).toHaveBeenCalledWith("gecmis");
    expect(gecmisHastaSuzgeciOku()).toEqual({ id: "h1", ad: "Mia", adTek: true, kayitliKimlikler: ["h1", "h2"], kapsam: "mine" });
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
    await ac(u);
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-baslat")); });
    expect(mockSecHasta).toHaveBeenCalledWith(expect.objectContaining({ id: "h1", name: "Mia" }));
    expect(mockNavigate).toHaveBeenLastCalledWith("control");
  });

  it("Düzenle → form (sayfa kapanır); Sil → mevcut onaylı silme (onay reddi: istek yok); Kapat", async () => {
    const u = await ekran(VET);
    await ac(u);
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-sil")); });
    expect(mockConfirm).toHaveBeenCalledTimes(1);
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
    await ac(u);
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-duzenle")); });
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
    expect(u.queryByDisplayValue("Mia")).not.toBeNull(); // düzenleme formu hastanın adıyla açıldı
    await act(async () => { fireEvent.press(u.getByText(T("ayarlar.iptal"))); });
    await ac(u, "h2");
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-kapat")); });
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
  });

  it("KRİTİK (ev sahibi): seans bölümü / Seans başlat / Geçmiş bağı YOK, geçmiş isteği GİTMEZ (seans sızmaz)", async () => {
    const u = await ekran(SAHIP);
    // INC-D-70 (DG-10 / PUI-11): kartın ekran okuyucu etiketi de olmayan seans bölümünü VAAT ETMEZ
    expect(u.getByTestId("hasta-kart-h1").props.accessibilityLabel).toBe("Mia sayfasını aç (bilgi, yapay zekâ sonucu)");
    await ac(u);
    const s = within(u.getByTestId("hasta-sayfasi"));
    expect(s.queryByTestId("hasta-sayfasi-seanslar")).toBeNull();
    expect(s.queryByTestId("hasta-sayfasi-baslat")).toBeNull();
    expect(s.queryByText(T("hasta.kart.sahipAdi"))).toBeNull(); // kendi hayvanında "Sahip" satırı yok (UX-058)
    expect(mockApiGet.mock.calls.some((c) => String(c[0]).startsWith("/history/"))).toBe(false);
  });

  it.each([["veteriner", VET], ["ev sahibi", SAHIP]] as const)("yaş ve kilo sayfada BİR kez yazar (%s)", async (_ad, kip) => {
    const u = await ekran(kip);
    await ac(u);
    const sayfa = within(u.getByTestId("hasta-sayfasi"));
    for (const metin of [/4 kg/, /3 yaş/]) expect(sayfa.getAllByText(metin)).toHaveLength(1);
  });

  it("araştırma: Grup / Not satırları; seans yok ve yüklenemedi iletileri", async () => {
    mockSeanslar = [];
    const u = await ekran(ARASTIRMA);
    await ac(u);
    expect(within(u.getByTestId("hasta-sayfasi")).getByText(T("hasta.sayfa.seansYokBenim"))).toBeTruthy(); // varsayılan kapsam "Benim"
    expect(within(u.getByTestId("hasta-sayfasi")).getByText("Ayşe")).toBeTruthy(); // Grup
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-kapat")); });
    mockSeanslar = null;
    await ac(u);
    expect(within(u.getByTestId("hasta-sayfasi")).queryByText(T("hasta.sayfa.seanslarYuklenemedi"))).not.toBeNull();
  });

  it("KARŞIT: seçim kipinde karta dokunuş SEÇER, sayfa AÇILMAZ (kimliksiz eski kayıt adla)", async () => {
    mockHastalar = [HASTA("h1", "Mia"), HASTA("", "Zeytin"), HASTA("", "")];
    const u = await ekran(VET);
    await act(async () => { fireEvent.press(u.getByText(T("hasta.liste.sec"))); });
    const sec = (k: string) => act(async () => { fireEvent.press(u.getByTestId(`hasta-secim-${k}`)); });
    await sec("h1");
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
    expect(u.getByTestId("hasta-secim-h1").props.accessibilityState).toMatchObject({ checked: true });
    await sec("Zeytin");
    expect(u.getByTestId("hasta-secim-Zeytin").props.accessibilityState).toMatchObject({ checked: true });
    await sec("");
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
  });

  it("boş alanlar yazılmaz (kilo / yaş yoksa satır yok; sahip yoksa 'Belirtilmemiş'); araştırmada Grup / Not yoksa satır yok", async () => {
    mockHastalar = [HASTA("h1", "Mia", { owner: "", weight: "", age: "" })];
    const v = await ekran(VET);
    await ac(v);
    const s = within(v.getByTestId("hasta-sayfasi"));
    expect(s.getByText(T("hasta.kart.belirtilmemis"))).toBeTruthy();
    const [kilo, yas, grup] = [T("hasta.kart.kiloAdi"), T("hasta.form.yasEtiketi"), T("hasta.form.grupEtiketi")];
    expect([s.queryByText(kilo), s.queryByText(yas)]).toEqual([null, null]);
    v.unmount();
    mockHastalar = [HASTA("h1", "Mia", { weight: "4", age: "7" })];
    const w = await ekran(VET);
    await ac(w);
    const dolu = within(w.getByTestId("hasta-sayfasi"));
    expect([dolu.queryByText(kilo), dolu.queryByText(yas)]).not.toContain(null); // ölçütün kendisi satırı GÖRÜR
    w.unmount();
    mockHastalar = [HASTA("h1", "Mia", { owner: "", vet_contact: "", species: "", breed: "" }), HASTA("h2", "Pamuk", { vet_contact: "Kontrol grubu" })];
    const a = await ekran(ARASTIRMA);
    await ac(a);
    expect(within(a.getByTestId("hasta-sayfasi")).queryByText(grup)).toBeNull();
    await act(async () => { fireEvent.press(a.getByTestId("hasta-sayfasi-kapat")); });
    await ac(a, "h2");
    expect(within(a.getByTestId("hasta-sayfasi")).queryByText("Kontrol grubu")).not.toBeNull(); // Not
  });

  it("son yapay zekâ sonucu (varsa) sayfada; sayfa kapanınca geç gelen seans yanıtı yazılmaz", async () => {
    mockAnalizler = { data: [{ id: 5, patient_uuid: "h1", patient_name: "Mia", operator_email: "a@x.com", created_at: "2026-12-21T10:00:00", module_label: "Yüz", result_summary: "Belirgin ağrı işareti yok" }] };
    let bitir: (v: unknown) => void = () => {};
    const u = await ekran(VET);
    mockApiGet.mockImplementation(async (yol: string) => (yol.startsWith("/history/") ? new Promise((c) => { bitir = c; }) : null));
    await ac(u);
    expect(u.queryByTestId("hasta-sayfasi-son-analiz")).not.toBeNull();
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-kapat")); });
    await act(async () => { bitir([SEANS(1, "Mia")]); });
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
  });
});

const tumKapsamaGec = async (u: Awaited<ReturnType<typeof ekran>>) =>
  act(async () => { fireEvent.press(u.getByText(new RegExp(`^${profilSozlugu({ researcher: false }).tumKapsam}`))); });
const sayfadakiler = (u: Awaited<ReturnType<typeof ekran>>) =>
  u.queryAllByTestId(/^hasta-sayfasi-seans-/).map((x) => String(x.props.testID).replace("hasta-sayfasi-seans-", ""));

describe("INC-D-69 (1) — hasta KİMLİKLE eşlenir (aynı adlı iki hayvan karışmaz)", () => {
  beforeEach(() => {
    mockHastalar = [HASTA("h1", "Boncuk"), HASTA("h2", "Boncuk", { owner: "Mehmet" }), HASTA("h3", "Mia")];
    mockSeanslar = [
      SEANS(1, "Boncuk", { patient_uuid: "h1" }),
      SEANS(2, "Boncuk", { patient_uuid: "h2" }),
      SEANS(3, "Boncuk"), // kimliği yazılmamış eski kayıt
      SEANS(4, "Boncuk K.", { patient_uuid: "h1" }), // ad sonradan düzenlendi: kimlik konuşur
      SEANS(5, "Mia"),
    ];
  });

  it("KRİTİK: her Boncuk yalnız KENDİ seanslarını görür; kimliksiz eski seans gösterilmez, sayısı söylenir", async () => {
    const u = await ekran(VET);
    await ac(u, "h1");
    expect(sayfadakiler(u)).toEqual(["1", "4"]);
    expect(u.queryByTestId("hasta-sayfasi-ad-belirsiz")?.props.children).toBe(T("hasta.sayfa.adBelirsiz", { count: 1 }));
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-kapat")); });
    await ac(u, "h2");
    expect(sayfadakiler(u)).toEqual(["2"]);
  });

  it("KRİTİK (INC-B-45 (1)): silinmiş yinelenen kartın aynı adlı seansı sessizce DÜŞMEZ — listelenmez, sayısı söylenir", async () => {
    mockHastalar = [HASTA("h1", "Boncuk"), HASTA("h3", "Mia")];
    mockSeanslar = [SEANS(1, "Boncuk", { patient_uuid: "h1" }), SEANS(2, "Boncuk", { patient_uuid: "silinmis" }), SEANS(3, "Mia", { patient_uuid: "silinmis2" })];
    const u = await ekran(VET);
    await ac(u, "h1");
    expect(sayfadakiler(u)).toEqual(["1"]);
    expect(u.queryByTestId("hasta-sayfasi-ad-belirsiz")?.props.children).toBe(T("hasta.sayfa.adBelirsiz", { count: 1 }));
  });

  it("KARŞIT: adı TEK olan hastada kimliksiz eski seans hastanındır (kaybolmaz), belirsizlik notu yok", async () => {
    const u = await ekran(VET);
    await ac(u, "h3");
    expect(sayfadakiler(u)).toEqual(["5"]);
    expect(u.queryByTestId("hasta-sayfasi-ad-belirsiz")).toBeNull();
  });

  it("KRİTİK (5): 'Tüm seansları Geçmiş'te gör' kimliği, ad belirsizliğini ve KAPSAMI taşır", async () => {
    const u = await ekran(VET);
    await tumKapsamaGec(u);
    await ac(u, "h2");
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-tum-seanslar")); });
    expect(gecmisHastaSuzgeciOku()).toEqual({ id: "h2", ad: "Boncuk", adTek: false, kayitliKimlikler: ["h1", "h2", "h3"], kapsam: "all" });
  });
});

describe("INC-D-69 (2) — kimlik düşünce açık hasta sayfası KAPANIR (Y103)", () => {
  it("KRİTİK: sayfa açıkken otomatik kilit → ad / sahip ekranda kalmaz, 'Seans başlat' yok; aynı kişi dönünce kendiliğinden AÇILMAZ", async () => {
    const u = await ekran(VET);
    await ac(u);
    mockKimlik = "";
    await act(async () => { u.rerender(<PatientScreen />); });
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
    expect(u.queryByText("Mia")).toBeNull();
    expect(u.queryByTestId("hasta-sayfasi-baslat")).toBeNull();
    expect(mockSecHasta).not.toHaveBeenCalled();
    mockKimlik = "a@x.com";
    await act(async () => { u.rerender(<PatientScreen />); });
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
    await ac(u); // karta yeniden dokununca açılır
  });

  it("operatör değişince (kimlik boşalmadan) de kapanır", async () => {
    const u = await ekran(VET);
    await ac(u);
    mockKimlik = "b@x.com";
    await act(async () => { u.rerender(<PatientScreen />); });
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
  });

  it("SIRA: seans yanıtı kilitten SONRA gelirse sayfa geri açılmaz", async () => {
    let bitir: (v: unknown) => void = () => {};
    const u = await ekran(VET);
    mockApiGet.mockImplementation(async (yol: string) => (yol.startsWith("/history/") ? new Promise((c) => { bitir = c; }) : null));
    await ac(u);
    mockKimlik = "";
    await act(async () => { u.rerender(<PatientScreen />); });
    await act(async () => { bitir([SEANS(1, "Mia")]); });
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
    expect(sayfadakiler(u)).toEqual([]);
  });
});

describe("ilk 50 seanstan eski kayıt (hasta kimliğiyle sorulur)", () => {
  const BASKALARI = Array.from({ length: 50 }, (_, i) => SEANS(500 - i, "Pamuk", { patient_uuid: "h9" }));
  const ESKILER = [
    SEANS(40, "Boncuk", { patient_uuid: "h1" }), SEANS(30, "Boncuk", { patient_uuid: "h2" }), SEANS(20, "Boncuk"), SEANS(10, "Boncuk K.", { patient_uuid: "h1" }),
  ];
  let adresler: string[];
  /** Bugünkü sunucu: `q` ad / not arar, `patient_uuid` o hastanın seanslarını verir (boş değer 422). */
  const sunucu = (kirik?: "q" | "patient_uuid") => {
    adresler = [];
    mockApiGet.mockImplementation(async (yol: string) => {
      if (yol === "/patients") return { status: "success", data: mockHastalar };
      if (!yol.startsWith("/history/")) return null;
      adresler.push(yol);
      const p = new URLSearchParams(yol.split("?")[1]);
      if (p.get("patient_uuid") === "" || (kirik && p.has(kirik))) return null;
      const hepsi = [...BASKALARI, ...ESKILER];
      if (p.has("patient_uuid")) return hepsi.filter((x) => (x as unknown as { patient_uuid?: string }).patient_uuid === p.get("patient_uuid"));
      return (p.has("q") ? hepsi.filter((x) => x.patient_name.includes(p.get("q")!)) : hepsi).slice(0, Number(p.get("limit")));
    });
  };
  beforeEach(() => { mockHastalar = [HASTA("h1", "Boncuk"), HASTA("h2", "Boncuk", { owner: "Mehmet" })]; });

  it("KRİTİK: aynı adlı iki hayvandan her biri KENDİ eski seanslarını görür; kimliksiz olan sayılır, 'daha eski kayıtlar olabilir' denmez", async () => {
    const u = await ekran(VET);
    sunucu();
    await ac(u, "h1");
    expect(sayfadakiler(u)).toEqual(["40", "10"]); // adı sonradan değişen kayıt da
    expect(u.queryByTestId("hasta-sayfasi-ad-belirsiz")?.props.children).toBe(T("hasta.sayfa.adBelirsiz", { count: 1 }));
    expect(u.queryByTestId("hasta-sayfasi-eskisi-olabilir")).toBeNull();
    expect(adresler).toEqual(["/history/?limit=50", "/history/?limit=50&q=Boncuk", "/history/?limit=50&patient_uuid=h1"]);
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-kapat")); });
    await ac(u, "h2");
    expect(sayfadakiler(u)).toEqual(["30"]);
  });

  it("KRİTİK: hastanın kimliği yoksa patient_uuid HİÇ gönderilmez; adıyla bulunur", async () => {
    mockHastalar = [HASTA("", "Boncuk K.")];
    const u = await ekran(VET);
    sunucu();
    await act(async () => { fireEvent.press(u.getByText("Boncuk K.")); });
    expect(sayfadakiler(u)).toEqual(["10"]);
    expect(adresler).toEqual(["/history/?limit=50", "/history/?limit=50&q=Boncuk%20K."]);
  });

  it.each(["q", "patient_uuid"] as const)("%s yanıtı gelmezse eksik liste gösterilmez, 'Tekrar Dene' yeniden sorar", async (kirik) => {
    const u = await ekran(VET);
    sunucu(kirik);
    await ac(u, "h1");
    expect(sayfadakiler(u)).toEqual([]);
    expect(u.queryByText(T("hasta.sayfa.seanslarYuklenemedi"))).not.toBeNull();
    sunucu();
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-tekrar-dene")); });
    expect(sayfadakiler(u)).toEqual(["40", "10"]);
  });
});

describe("INC-D-69 (3) — 'kayıtlı seans yok' YALNIZ doğruyken", () => {
  const DOLU_SAYFA = Array.from({ length: 50 }, (_, i) => SEANS(100 + i, "Pamuk"));
  it("KRİTİK: bakılan 50 seans DOLU ve hastanınki yoksa 'daha eski kayıtlar olabilir'", async () => {
    mockSeanslar = DOLU_SAYFA;
    const u = await ekran(VET);
    await ac(u);
    expect(u.getByTestId("hasta-sayfasi-eskisi-olabilir").props.children).toBe(T("hasta.sayfa.yalnizSonlar", { n: 50 }));
    expect(u.queryByText(T("hasta.sayfa.seansYok"))).toBeNull();
    expect(u.queryByText(T("hasta.sayfa.seansYokBenim"))).toBeNull();
  });

  it("dolu sayfada 5'ten az bulunursa liste + aynı not; 5 bulunursa not yok; sayfa dolu değilse not yok", async () => {
    mockSeanslar = [SEANS(1, "Mia"), ...DOLU_SAYFA.slice(1)];
    const u = await ekran(VET);
    await ac(u);
    expect(sayfadakiler(u)).toEqual(["1"]);
    expect(u.queryByTestId("hasta-sayfasi-eskisi-olabilir")).not.toBeNull();
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-kapat")); });
    mockSeanslar = [...[1, 2, 3, 4, 5].map((i) => SEANS(i, "Mia")), ...DOLU_SAYFA.slice(5)];
    await ac(u);
    expect(sayfadakiler(u)).toHaveLength(HASTA_SAYFASI_SEANS);
    expect(u.queryByTestId("hasta-sayfasi-eskisi-olabilir")).toBeNull();
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-kapat")); });
    mockSeanslar = [SEANS(1, "Mia"), ...DOLU_SAYFA.slice(2)]; // 49 kayıt
    await ac(u);
    expect(u.queryByTestId("hasta-sayfasi-eskisi-olabilir")).toBeNull();
  });

  it("KRİTİK: 'Benim'de başka hekimin seansı gizliyken 'Kayıtlı seans yok' DENMEZ ('kendi seanslarınız'); 'Tüm Klinik'te gerçekten yoksa denir", async () => {
    mockSeanslar = [SEANS(2, "Mia", { operator_email: "b@x.com" })];
    const u = await ekran(VET);
    await ac(u);
    expect(u.queryByText(T("hasta.sayfa.seansYokBenim"))).not.toBeNull();
    expect(u.queryByText(T("hasta.sayfa.seansYok"))).toBeNull();
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-kapat")); });
    await tumKapsamaGec(u);
    mockSeanslar = [];
    await ac(u);
    expect(u.queryByText(T("hasta.sayfa.seansYok"))).not.toBeNull();
  });
});
