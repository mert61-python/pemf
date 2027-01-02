// Author: mertaygn, cglrgrkn
/**
 * CH1 · Y151 — "E-posta hesapları" menüsü (`AccountMenu`).
 * ========================================================
 * SÖZLEŞME:
 *  · açık hesaplar listelenir, etkin işaretli ("Etkin"); diğerine tek dokunuşla geçilir;
 *  · çok kullanıcılı cihazda geçişten ÖNCE seçili hekim KİLİTLENİR (hesap geçişi hekim kilidini atlatmaz);
 *  · SEANS SÜRERKEN geçiş, "Hesap ekle" ve ETKİN hesaptan çıkış KAPALI + neden yazılı; park edilmiş hesaptan çıkış açık;
 *  · öğretici tanıtımında GERÇEK kart belirler (Çıkış Yap'ın korumasıyla aynı): örnek seans kilitlemez, gerçek seans kilitler (INC-A-74 (4));
 *  · metin hesabı (e-posta) hekimden (PIN, "Hekim Değiştir (bu cihaz)") AYIRIR;
 *  · pencere açıkken de ACİL DURDUR erişilebilir (Modal kabuğun kayan düğmesini örttüğü için kendi düğmesini çizer);
 *  · >1 hesapta "Tüm hesaplardan çık" etiketi gerçeği söyler ve kabuğun teardown korumalı çıkışını çağırır.
 */
let mockAuth: any;
let mockSnap: any;
/** Tanıtım açıkken ekranda örnek kart görünür; gerçek kart ayrı alandadır (`LiveDataContext.gercekSnapshot`). */
let mockGercek: any;
let mockOp: any;
const mockConfirm = jest.fn(async () => true);
/** Çıkışın onaydan SONRAKİ taze okuması (`hesapGecisi.onaySonrasiEngel`). */
const mockApiGet = jest.fn(async (_yol: string): Promise<unknown> => null);
jest.mock("@/context/AuthContext", () => ({ useAuth: () => mockAuth }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: mockSnap, gercekSnapshot: mockGercek, donanimBelirsiz: false }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => mockOp }));
jest.mock("@/services/apiClient", () => ({
  platformConfirm: (...a: unknown[]) => (mockConfirm as any)(...a),
  apiGet: (yol: string) => mockApiGet(yol),
}));
jest.mock("@/services/supabaseAuth", () => ({
  supabaseAuth: { auth: {} },
  oturumDeposu: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
jest.mock("@/components/ui/GlobalEmergencyStop", () => {
  const { Text } = require("react-native");
  const R = require("react");
  return { GlobalEmergencyStop: ({ onYukseklik }: { onYukseklik?: (h: number) => void }) => R.createElement(Text, { onPress: () => onYukseklik?.(60) }, "ACIL-DURDUR") };
});

import React from "react";
import { StyleSheet } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { AccountMenu } from "@/components/domain/AccountMenu";
import { hesapGecisSeansEngeli } from "@/services/accountHop";
import { spacing } from "@/theme/tokens";

const sira: string[] = [];
const BOSTA = { coils: [{ id: 1, running: false }], activeTreatment: { isActive: false } };
const SEANSTA = { coils: [{ id: 1, running: true }], activeTreatment: { isActive: true } };

beforeEach(() => {
  sira.length = 0;
  mockConfirm.mockClear();
  mockApiGet.mockReset().mockResolvedValue(BOSTA);
  mockSnap = BOSTA;
  mockGercek = undefined;
  mockOp = { multiUser: true, active: { email: "dr.x@klinik.com" }, lock: jest.fn(() => sira.push("lock")) };
  mockAuth = {
    session: { email: "a@klinik.com" },
    hesaplar: ["a@klinik.com", "b@klinik.com"],
    hesabaGec: jest.fn(async () => { sira.push("gec"); return { ok: true }; }),
    hesaptanCik: jest.fn(async () => ({ ok: true })),
    hesapEkle: jest.fn(async () => { sira.push("ekle"); }),
  };
});

const ciz = (onTumundenCik = jest.fn(), kip?: React.ComponentProps<typeof AccountMenu>["kip"]) => ({
  u: render(<AccountMenu visible onClose={jest.fn()} onTumundenCik={onTumundenCik} kip={kip} />),
  onTumundenCik,
});
const pasif = (el: any) => el.props.accessibilityState?.disabled === true || el.props["aria-disabled"] === true;

it("KRİTİK: açık hesaplar listelenir, etkin işaretli; diğerine geçişte ÖNCE hekim kilitlenir, SONRA geçilir", async () => {
  const { u } = ciz();
  expect(u.getByLabelText("a@klinik.com — etkin hesap")).toBeTruthy();
  expect(u.getByText("Etkin")).toBeTruthy();
  await act(async () => { fireEvent.press(u.getByLabelText("b@klinik.com hesabına geç")); });
  expect(mockAuth.hesabaGec).toHaveBeenCalledWith("b@klinik.com");
  expect(sira).toEqual(["lock", "gec"]);
});

it("KRİTİK seans sürerken: geçiş / hesap ekle / ETKİN hesaptan çıkış KAPALI + neden; park edilmiş hesaptan çıkış AÇIK", async () => {
  mockSnap = SEANSTA;
  const { u } = ciz();
  expect(u.queryByTestId("hesap-menusu-engel")?.props.children).toBe(hesapGecisSeansEngeli());
  const gec = u.getByLabelText("b@klinik.com hesabına geç");
  expect(pasif(gec)).toBe(true);
  await act(async () => { fireEvent.press(gec); });
  expect(mockAuth.hesabaGec).not.toHaveBeenCalled();
  await act(async () => { fireEvent.press(u.getByLabelText("Hesap ekle")); });
  expect(mockAuth.hesapEkle).not.toHaveBeenCalled();
  expect(pasif(u.getByLabelText("a@klinik.com hesabından çık"))).toBe(true);
  await act(async () => { fireEvent.press(u.getByLabelText("a@klinik.com hesabından çık")); });
  expect(mockAuth.hesaptanCik).not.toHaveBeenCalled();
  await act(async () => { fireEvent.press(u.getByLabelText("b@klinik.com hesabından çık")); });
  expect(mockAuth.hesaptanCik).toHaveBeenCalledWith("b@klinik.com");
});

it("KRİTİK (INC-A-74 (4)) tanıtımda örnek seans sürer, gerçek kart boşta → kilit YOK: hesaba geçilir, eklenir, çıkılır", async () => {
  mockSnap = SEANSTA;
  mockGercek = BOSTA;
  const { u } = ciz();
  expect(u.queryByTestId("hesap-menusu-engel")).toBeNull();
  await act(async () => { fireEvent.press(u.getByLabelText("a@klinik.com hesabından çık")); });
  expect([mockApiGet.mock.calls, mockAuth.hesaptanCik.mock.calls]).toEqual([[["/dashboard-snapshot"]], [["a@klinik.com"]]]);
  await act(async () => { fireEvent.press(u.getByLabelText("b@klinik.com hesabına geç")); });
  expect(mockAuth.hesabaGec).toHaveBeenCalledWith("b@klinik.com");
  await act(async () => { fireEvent.press(u.getByLabelText("Hesap ekle")); });
  expect(mockAuth.hesapEkle).toHaveBeenCalledTimes(1);
});

it("KRİTİK SIRA (INC-A-76 (6)): onay penceresi açıkken GERÇEK seans başladıysa hesaptan çıkılmaz", async () => {
  mockSnap = SEANSTA; // tanıtımın örnek seansı
  mockGercek = BOSTA;
  mockApiGet.mockResolvedValue(SEANSTA); // onaydan sonraki taze okuma: gerçek kart çalışıyor
  const { u } = ciz();
  await act(async () => { fireEvent.press(u.getByLabelText("a@klinik.com hesabından çık")); });
  expect([mockConfirm.mock.calls.length, mockAuth.hesaptanCik.mock.calls.length]).toEqual([1, 0]);
});

it.each([["çıkılır", BOSTA, 1], ["seans başladı, iptal", SEANSTA, 0]])("onaydan sonra beklenirken satırda «Çıkılıyor…» yazar, bitince kalkar (%s)", async (_ad, durum, cikis) => {
  let yanitla: (v: unknown) => void = () => undefined;
  mockApiGet.mockReturnValue(new Promise((r) => { yanitla = r; }));
  const { u } = ciz();
  await act(async () => { fireEvent.press(u.getByLabelText("a@klinik.com hesabından çık")); });
  expect(u.getByText("Çıkılıyor…")).toBeTruthy();
  expect(u.getByLabelText("Çıkılıyor…").props.accessibilityState).toMatchObject({ busy: true });
  expect(u.getByLabelText("b@klinik.com hesabından çık")).toBeTruthy(); // öteki satırın yazısı değişmez
  await act(async () => { yanitla(durum); });
  expect(u.queryByText("Çıkılıyor…")).toBeNull();
  expect(mockAuth.hesaptanCik).toHaveBeenCalledTimes(cikis);
});

it("KRİTİK (INC-A-74 (4)) tanıtımda örnek kart boşta, GERÇEK seans sürer → kilit KALIR ve neden yazılı", async () => {
  mockSnap = BOSTA;
  mockGercek = SEANSTA;
  const { u } = ciz();
  expect(u.queryByTestId("hesap-menusu-engel")?.props.children).toBe(hesapGecisSeansEngeli());
  await act(async () => { fireEvent.press(u.getByLabelText("b@klinik.com hesabına geç")); });
  expect(mockAuth.hesabaGec).not.toHaveBeenCalled();
});

it("KRİTİK 'Hesap ekle' (boşta): ÖNCE hekim kilitlenir, sonra ekleme kipi açılır", async () => {
  const { u } = ciz();
  await act(async () => { fireEvent.press(u.getByLabelText("Hesap ekle")); });
  expect(sira).toEqual(["lock", "ekle"]);
});

it("metin hesap (e-posta) ile hekimi (PIN) AYIRIR; pencere açıkken ACİL DURDUR erişilebilir", () => {
  const { u } = ciz();
  const aciklama = u.getByTestId("hesap-menusu-aciklama").props.children as string;
  expect(aciklama).toContain("Hesap = giriş yaptığınız e-posta");
  expect(aciklama).toContain("üst çubuktaki kişi simgeli düğmeye dokunun (PIN sorulur)");
  expect(u.getByText("ACIL-DURDUR")).toBeTruthy();
});

it("KRİTİK: ACİL DURDUR görününce kart yukarı kayar — düğmeleri çubuğun altında kalmaz", () => {
  const { u } = ciz();
  const pay = () => (StyleSheet.flatten(u.getByTestId("hesap-menusu-perde").props.style) as { paddingBottom: number }).paddingBottom;
  expect(pay()).toBe(0);
  fireEvent.press(u.getByText("ACIL-DURDUR"));
  expect(pay()).toBe(60 + spacing.md);
});

it("KRİTİK >1 hesapta 'Tüm hesaplardan çık' etiketi gerçeği söyler ve kabuğun çıkışını çağırır; tek hesapta 'Çıkış yap'", async () => {
  const { u, onTumundenCik } = ciz();
  await act(async () => { fireEvent.press(u.getByLabelText("Tüm hesaplardan çık")); });
  expect(onTumundenCik).toHaveBeenCalledTimes(1);
  mockAuth = { ...mockAuth, hesaplar: ["a@klinik.com"] };
  const tek = render(<AccountMenu visible onClose={jest.fn()} onTumundenCik={jest.fn()} />);
  expect(tek.queryByLabelText("Tüm hesaplardan çık")).toBeNull();
  expect(tek.getByLabelText("Çıkış yap")).toBeTruthy();
});

it("KARŞIT tek kullanıcılı cihaz (kayıtlı hekim yok): geçişte kilitlenecek hekim yok, geçiş yine yapılır", async () => {
  mockOp = { multiUser: false, active: null, lock: jest.fn() };
  const { u } = ciz();
  await act(async () => { fireEvent.press(u.getByLabelText("b@klinik.com hesabına geç")); });
  expect(mockOp.lock).not.toHaveBeenCalled();
  expect(mockAuth.hesabaGec).toHaveBeenCalledWith("b@klinik.com");
});

// BG45: pencere hayvan sahibine jeton, abonelik ve PIN anlatıyor; araştırmada olmayan "Hekim Değiştir" düğmesini söylüyordu.
describe("BG45 — açıklama profile göre", () => {
  const aciklama = (kip?: React.ComponentProps<typeof AccountMenu>["kip"]) =>
    String(ciz(undefined, kip).u.getByTestId("hesap-menusu-aciklama").props.children);

  it("hayvan sahibi: yalnız hesabın ne olduğu ve geçiş", () => {
    const m = aciklama("pet_owner");
    expect(m).toMatch(/giriş yaptığınız e-posta/);
    expect(m).not.toMatch(/jeton|abonelik|PIN|hekim|kişiler/i);
  });

  it("araştırmacı: kendi düğmesinin adı söylenir", () => {
    const m = aciklama("researcher");
    expect(m).toContain("araştırmacılar arasında geçmek için üst çubuktaki kişi simgeli düğmeye");
    expect(m).not.toMatch(/hekim/i);
  });

  it.each([["veterinarian" as const], [null], [undefined]])("klinik / profil henüz bilinmiyor (%s): hekim adıyla", (kip) => {
    expect(aciklama(kip)).toContain("hekimler arasında geçmek için üst çubuktaki kişi simgeli düğmeye");
  });

  it.each([["researcher" as const, 'araştırmacılar arasında geçmek için profil menüsündeki "Araştırmacı Değiştir (bu cihaz)" satırına'],
    ["veterinarian" as const, 'hekimler arasında geçmek için profil menüsündeki "Hekim Değiştir (bu cihaz)" satırına']])(
    "P3-9: telefonda tek kullanıcılı kurulum → düğme profil menüsünün satırıdır, adıyla söylenir (%s)", (kip, soz) => {
      mockOp = { multiUser: false, active: null, lock: jest.fn() };
      expect(aciklama(kip)).toContain(soz);
    });
});
