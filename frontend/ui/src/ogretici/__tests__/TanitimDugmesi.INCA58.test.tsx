// Author: mertaygn, cglrgrkn
/**
 * INC-A-58 (2) (SHP-23 §1 şart 5) — sayfa başlığındaki "?" ve "Tanıtımlar" listesi. GERÇEK: düğme + pencere + OgreticiProvider + depo.
 * Bölüm yokken ve tanıtım sürerken çizilmez; ekranın tek bölümü varsa onu oynatır, yoksa liste; gerçek cihaz çalışırken tanıtım AÇILMAZ.
 */
let mockGercek: { snapshot: Record<string, unknown>; donanimBelirsiz: boolean };
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockGercek }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: jest.fn(), setSelectedPatient: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => ({ isCompact: false, height: 390 }) }));

jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api" } }));
const mockTost = jest.fn();
jest.mock("@/services/toastBridge", () => ({ emitToast: (...a: unknown[]) => mockTost(...a) }));

import React from "react";
import { Platform, StyleSheet } from "react-native";
import { CircleHelp } from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import { BOS_KAYIT, bolumKaydet, defteriBosalt, kaydiYaz } from "@/ogretici/kayit";
import { OgreticiProvider, useOgretici } from "@/ogretici/OgreticiContext";
import { TanitimDugmesi } from "@/ogretici/TanitimDugmesi";
import { TanitimlarPenceresi } from "@/ogretici/TanitimlarPenceresi";
import { tanitimDeposu } from "@/ogretici/tanitimKarti";
import { colors } from "@/theme/tokens";
import type { RouteKey } from "@/types/domain";

let o: ReturnType<typeof useOgretici> = null;
const onListe = jest.fn();
const onKapat = jest.fn();
function Icerik({ rota, acik }: { rota: RouteKey; acik: boolean }) {
  o = useOgretici();
  return (
    <>
      <TanitimDugmesi rota={rota} onListe={onListe} />
      <TanitimlarPenceresi acik={acik} onKapat={onKapat} />
    </>
  );
}
const Agac = ({ rota = "control" as RouteKey, acik = false }) => (
  <OgreticiProvider>
    <Icerik rota={rota} acik={acik} />
  </OgreticiProvider>
);
const ciz = async (p: { rota?: RouteKey; acik?: boolean } = {}) => {
  const u = render(<Agac {...p} />);
  await act(async () => {});
  return u;
};
const bolum = (id: string, ekranlar: RouteKey[]) =>
  bolumKaydet("veterinarian", "masaustu", { id, baslik: () => `Bölüm ${id}`, ekranlar, adimlar: [{ id: `${id}.1`, ekran: null, hedef: null, metin: () => "x", beklenen: "ileri" }] });

beforeAll(() => void tanitimDeposu.seridiBagla());
beforeEach(async () => {
  await AsyncStorage.clear();
  defteriBosalt();
  mockGercek = { snapshot: {}, donanimBelirsiz: false };

  [mockTost, onListe, onKapat].forEach((f) => f.mockClear());
  bolum("v1", ["control"]);
  bolum("v2", ["patients", "dashboard"]);
  bolum("v3", ["dashboard"]);
});
afterEach(() => act(() => tanitimDeposu.kapat("kullanici")));

const soru = (u: ReturnType<typeof render>) => u.queryAllByTestId("ogretici-soru");

describe("'?' düğmesi", () => {
  it("ekranın TEK bölümü → doğrudan o oynar (listenin ilki değil)", async () => {
    const u = await ciz({ rota: "patients" });
    await act(async () => void fireEvent.press(u.getByTestId("ogretici-soru")));
    expect(o!.durum.bolum?.id).toBe("v2");
  });

  it("dil sorusu yok; tanıtım sürerken düğme çizilmez", async () => {
    const u = await ciz();
    expect(u.getByTestId("ogretici-soru").props.accessibilityLabel).toBe("Bu ekranın tanıtımı");
    await act(async () => void fireEvent.press(u.getByTestId("ogretici-soru")));
    expect(o!.durum).toMatchObject({ bolum: { id: "v1" }, dilSorusu: false });
    expect(tanitimDeposu.acikMi()).toBe(true);
    expect(onListe).not.toHaveBeenCalled();
    expect(soru(u)).toHaveLength(0);
  });

  it.each<[string, RouteKey]>([["birden çok bölümü olan", "dashboard"], ["bölümü olmayan", "gecmis"]])("%s ekranda liste açılır", async (_ad, rota) => {
    const u = await ciz({ rota });
    fireEvent.press(u.getByTestId("ogretici-soru"));
    expect(onListe).toHaveBeenCalledTimes(1);
    expect(o!.durum.bolum).toBeNull();
  });

  it("bu profilde bölüm yoksa ve sağlayıcı dışında çizilmez", async () => {
    defteriBosalt();
    expect(soru(await ciz())).toHaveLength(0);
    const disarida = render(<><TanitimDugmesi rota="control" onListe={onListe} /><TanitimlarPenceresi acik onKapat={onKapat} /></>);
    expect(disarida.toJSON()).toBeNull();
  });

  it.each([
    ["gerçek seans", { snapshot: { activeTreatment: { isActive: true } }, donanimBelirsiz: false }, "Seans bitince açılır"],
    ["ACİL DURDUR kilidi", { snapshot: { estopMandali: { aktif: true } }, donanimBelirsiz: false }, "ACİL DURDUR kilidi açılınca açılır"],
    ["teyitsiz durdurma", { snapshot: { estopTeyit: { teyitli: false } }, donanimBelirsiz: false }, "Cihaz durduğunu bildirince açılır"],
  ])("KRİTİK: %s varken soluk; dokununca nedeni söylenir, tanıtım AÇILMAZ", async (_ad, gercek, neden) => {
    mockGercek = gercek;
    const u = await ciz();
    const d = u.getByTestId("ogretici-soru");
    expect(d.props.accessibilityHint).toBe(neden);
    // Kapalı renk: simge üçüncül yazı renginde (soluklaştırılmaz, okunur kalır).
    expect(u.UNSAFE_getByType(CircleHelp).props.color).toBe(colors.textTertiary);
    fireEvent.press(d);
    expect(mockTost.mock.calls).toEqual([[neden, "info"]]);
    expect([tanitimDeposu.acikMi(), onListe.mock.calls.length]).toEqual([false, 0]);
  });
});

describe("Tanıtımlar listesi", () => {
  it("bütün bölümler; izlenen işaretli; dokununca pencere kapanır ve o bölüm oynar", async () => {
    await kaydiYaz("veterinarian", { ...BOS_KAYIT, goruldu: ["v2"] });
    const u = await ciz({ acik: true });
    expect(u.getByTestId("ogretici-liste-v1").props.accessibilityLabel).toBe("Bölüm v1");
    expect(u.getByTestId("ogretici-liste-v2").props.accessibilityLabel).toBe("Bölüm v2 — izlendi");
    expect(u.queryAllByText("Örnek verilerle çalışır; gerçek cihaz çalışmaz, kayıt yazılmaz.")).toHaveLength(1);
    await act(async () => void fireEvent.press(u.getByTestId("ogretici-liste-v3")));
    expect(onKapat).toHaveBeenCalledTimes(1);
    expect(o!.durum.bolum?.id).toBe("v3");
  });

  it("KRİTİK: web'de liste açıkken gerçek seans başlarsa satırlar kapalı, nedeni yazılı", async () => {
    const isletim = jest.replaceProperty(Platform, "OS", "web"); // telefonda pencere kapanır (aşağıdaki INC-D-68 testi)
    const u = await ciz({ acik: true });
    mockGercek = { snapshot: { activeTreatment: { isActive: true } }, donanimBelirsiz: false };
    await act(async () => u.rerender(<Agac acik />));
    expect(u.queryAllByText("Seans bitince açılır")).toHaveLength(1);
    expect(u.getByTestId("ogretici-liste-v1").props.accessibilityState).toMatchObject({ disabled: true });
    fireEvent.press(u.getByTestId("ogretici-liste-v1"));
    expect(tanitimDeposu.acikMi()).toBe(false);
    isletim.restore();
  });

  it.each<[string, () => void]>([
    ["bobin sürülmeye başlarsa", () => { mockGercek = { snapshot: { coils: [{ running: true }] }, donanimBelirsiz: false }; }],
    ["bobin durumu bilinmez olursa", () => { mockGercek = { snapshot: {}, donanimBelirsiz: true }; }],
    ["durdurma teyitsiz kalırsa", () => { mockGercek = { snapshot: { estopTeyit: { teyitli: false, calisiyordu: true } }, donanimBelirsiz: false }; }],
  ])("KRİTİK (INC-D-68): telefonda liste açıkken %s pencere ÇİZİLMEZ, kapanır, nedeni söylenir (ACİL DURDUR'u örtmez)", async (_ad, kur) => {
    const u = await ciz({ acik: true });
    expect(u.queryAllByTestId("ogretici-liste")).toHaveLength(1); // karşıt: boştayken açık
    expect(onKapat).not.toHaveBeenCalled();
    kur();
    await act(async () => u.rerender(<Agac acik />));
    expect(u.queryAllByTestId("ogretici-liste")).toHaveLength(0);
    expect(onKapat).toHaveBeenCalled();
    expect(mockTost.mock.calls).toEqual([["Bobinler sürülürken ya da durumları bilinmezken bu pencere kapalı kalır — ACİL DURDUR ekranda görünür kalmalı.", "info"]]);
  });

  it("KRİTİK (INC-A-69 (6) · PLT-3): bölümler kayan gövdede, [Kapat] onun DIŞINDA ve kart pencereye göre sınırlı → kısa ekranda da ulaşılır", async () => {
    const u = await ciz({ acik: true });
    const govde = within(u.getByTestId("ogretici-liste-govde"));
    expect(govde.queryAllByTestId("ogretici-liste-v3")).toHaveLength(1);
    expect(govde.queryByTestId("ogretici-liste-kapat")).toBeNull();
    const { maxHeight } = StyleSheet.flatten(u.getByTestId("ogretici-liste").props.style) as { maxHeight: number };
    expect(maxHeight).toBeLessThanOrEqual(390);
  });

  it("Kapat düğmesi ve dışına dokunma kapatır; kartın içine dokunma KAPATMAZ", async () => {
    const u = await ciz({ acik: true });
    fireEvent.press(u.getByTestId("ogretici-liste"));
    expect(onKapat).not.toHaveBeenCalled();
    fireEvent.press(u.getByTestId("ogretici-liste-kapat"));
    fireEvent.press(u.getByTestId("ogretici-liste-perde"));
    expect(onKapat).toHaveBeenCalledTimes(2);
  });
});
