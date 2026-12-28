// Author: mertaygn, cglrgrkn
/**
 * INC-A-71 (1) (Y729 · VG-1) — VERİ KAYBI KAPISI: kaydedilmemiş form açıkken tanıtım SORMADAN başlamaz.
 * KUSUR: tek bölümlü ekranda başlıktaki "?" tanıtımı hemen açıyordu; tanıtım açılınca ekran yeniden kurulur (PemfApp: anahtar = tanıtım
 * nesli) → Hastalar'daki yarım form sessizce siliniyordu. KURAL: "?" ve "Tanıtımlar" listesi önce sorar; vazgeçilirse form olduğu gibi
 * kalır. Form yoksa hiçbir şey sorulmaz.
 * INC-A-74 (5): ilk açılışta tanıtımı DİL SEÇİMİ açar → soru da orada sorulur (dil sorusu beklerken form açılabilir).
 * INC-A-76 (3): o soru, örnek hastanın adı ve "neden açılmadı" iletisi AZ ÖNCE SEÇİLEN dildedir. Kusur: dil düğmesi, basıldığı çizimin
 * işlevini çağırıyor; `useTranslation`ın `t`si o çizimin diline sabit → İngilizce seçen kullanıcıya veri kaybı sorusu Türkçe çıkıyordu.
 * INC-A-76 (4): dil seçiminden sonra tanıtım açılamazsa nedeni söylenir ("?" yolu gibi).
 * GERÇEK: PatientScreen + OgreticiProvider + "?" + liste + dil balonu (gerçek dil değişimi) + tanıtım deposu + ekranın nesille yeniden
 * kurulması. SAHTE: ağ, onay penceresi.
 */
let mockGercek: { snapshot: Record<string, unknown>; donanimBelirsiz: boolean };
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockGercek }));
const mockConfirm = jest.fn((..._a: unknown[]): Promise<boolean> => Promise.resolve(true));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => ({ status: "success", data: [] })),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: (...a: unknown[]) => mockConfirm(...a),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
const mockTost = jest.fn();
jest.mock("@/services/toastBridge", () => ({ emitToast: (...a: unknown[]) => mockTost(...a) }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn(), isExpert: true, isResearcher: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => ({ isCompact: false, height: 800 }) }));
jest.mock("@/hooks/useDonanimCalisiyor", () => ({ useDonanimCalisiyor: () => false }));

import React from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { AppNavProvider } from "@/context/AppNavContext";
import { bolumKaydet, defteriBosalt } from "@/ogretici/kayit";
import { OgreticiProvider, useOgretici } from "@/ogretici/OgreticiContext";
import { OgreticiKatmani } from "@/ogretici/OgreticiKatmani";
import { TanitimDugmesi } from "@/ogretici/TanitimDugmesi";
import { TanitimlarPenceresi } from "@/ogretici/TanitimlarPenceresi";
import { tanitimDeposu, useTanitimDurumu } from "@/ogretici/tanitimKarti";
import { PatientScreen } from "@/screens/PatientScreen";
import { ciftTikPayi } from "@/screens/__tests__/hastaEkraniAparati";

const T = (k: string) => i18n.t(k as never) as unknown as string;
let o: ReturnType<typeof useOgretici> = null;
const Ekran = () => <PatientScreen key={useTanitimDurumu().nesil} />;
function Icerik({ ekran, liste }: { ekran: boolean; liste: boolean }) {
  o = useOgretici();
  return (
    <>
      <TanitimDugmesi rota="patients" onListe={jest.fn()} />
      <TanitimlarPenceresi acik={liste} onKapat={jest.fn()} />
      {ekran ? <Ekran /> : null}
    </>
  );
}
const Agac = ({ ekran = true, liste = false, katman = false }) => (
  <AppNavProvider navigateTo={jest.fn()}>
    <OgreticiProvider>
      <Icerik ekran={ekran} liste={liste} />
      {katman ? <OgreticiKatmani /> : null}
    </OgreticiProvider>
  </AppNavProvider>
);
type Cizim = ReturnType<typeof render>;
const bas = (el: Parameters<typeof fireEvent.press>[0]) => act(async () => void fireEvent.press(el));
const AD = () => T("hasta.form.adEtiketi");
const yazilan = (u: Cizim) => u.queryByLabelText(AD())?.props.value;
async function ciz(p: { ekran?: boolean; liste?: boolean; katman?: boolean } = {}) {
  const u = render(<Agac {...p} />);
  await act(async () => {});
  return u;
}
/** Kullanıcı yeni hasta formunu açar ve ad yazar. */
async function formuDoldur(u: Cizim) {
  await bas(u.getByText(T("hasta.sozluk.klinikEkran.yeniKayit")));
  act(() => void fireEvent.changeText(u.getByLabelText(AD()), "Zeytin"));
  expect(yazilan(u)).toBe("Zeytin");
}
const durum = () => [tanitimDeposu.acikMi(), o!.durum.bolum?.id ?? null];
/** Yanıtı testin verdiği onay penceresi. */
function bekleyenOnay() {
  let yanitla: (evet: boolean) => void = () => {};
  mockConfirm.mockImplementationOnce(() => new Promise((c) => { yanitla = c; }));
  return (evet: boolean) => act(async () => yanitla(evet));
}

beforeAll(() => void tanitimDeposu.seridiBagla());
beforeEach(async () => {
  await AsyncStorage.clear();
  defteriBosalt();
  mockGercek = { snapshot: {}, donanimBelirsiz: false };
  mockConfirm.mockReset().mockResolvedValue(true);
  mockTost.mockClear();
  bolumKaydet("veterinarian", "masaustu", {
    id: "v1", baslik: () => "Hasta", ekranlar: ["patients"], adimlar: [{ id: "v1.1", ekran: null, hedef: null, metin: () => "x", beklenen: "ileri" }],
  });
});
afterEach(async () => {
  act(() => tanitimDeposu.kapat("kullanici"));
  await act(async () => void (await i18n.changeLanguage("tr")));
});

const YOLLAR: [string, boolean, string][] = [
  ["'?' düğmesi", false, "ogretici-soru"],
  ["Tanıtımlar listesi", true, "ogretici-liste-v1"],
];

describe("INC-A-71 (1) — açık form tanıtımla silinmez", () => {
  it.each(YOLLAR)("KRİTİK %s: önce sorulur; vazgeçilince form ve yazılan ad YERİNDE, tanıtım kapalı", async (_ad, liste, id) => {
    const u = await ciz({ liste });
    await formuDoldur(u);
    const yanitla = bekleyenOnay();
    await bas(u.getByTestId(id));
    expect([mockConfirm.mock.calls, durum()]).toEqual([
      [["Bu ekrandaki form kapanacak", expect.stringContaining("kaydetmediğiniz bilgiler silinir"), "Tanıtımı aç"]],
      [false, null],
    ]);
    await yanitla(false);
    expect([yazilan(u), durum()]).toEqual(["Zeytin", [false, null]]);
  });

  it.each(YOLLAR)("%s: onaylanınca o bölüm açılır", async (_ad, liste, id) => {
    const u = await ciz({ liste });
    await formuDoldur(u);
    await bas(u.getByTestId(id));
    expect([mockConfirm.mock.calls.length, durum(), yazilan(u)]).toEqual([1, [true, "v1"], undefined]);
  });

  it.each(YOLLAR)("%s: form hiç açılmadıysa sorulmaz, tanıtım hemen açılır", async (_ad, liste, id) => {
    const u = await ciz({ liste });
    await bas(u.getByTestId(id));
    expect([mockConfirm.mock.calls.length, durum()]).toEqual([0, [true, "v1"]]);
  });

  it("form kapatıldıysa ya da ekrandan çıkıldıysa sorulmaz (işaret kalkar)", async () => {
    const u = await ciz();
    await formuDoldur(u);
    await ciftTikPayi();
    await bas(u.getByText(T("ayarlar.iptal")));
    await bas(u.getByTestId("ogretici-soru"));
    expect([mockConfirm.mock.calls.length, durum()]).toEqual([0, [true, "v1"]]);
    act(() => o!.cik());
    await ciftTikPayi();
    await formuDoldur(u);
    u.rerender(<Agac ekran={false} />);
    await bas(u.getByTestId("ogretici-soru"));
    expect([mockConfirm.mock.calls.length, durum()]).toEqual([0, [true, "v1"]]);
  });

  it("KRİTİK SIRA: pencere açıkken GERÇEK kart çalışmaya başladıysa onaylansa da tanıtım açılmaz; nedeni söylenir, form yerinde", async () => {
    const u = await ciz();
    await formuDoldur(u);
    const yanitla = bekleyenOnay();
    await bas(u.getByTestId("ogretici-soru"));
    mockGercek = { snapshot: { activeTreatment: { isActive: true } }, donanimBelirsiz: false };
    u.rerender(<Agac />);
    await yanitla(true);
    expect([mockTost.mock.calls, durum(), yazilan(u)]).toEqual([[["Seans bitince açılır", "info"]], [false, null], "Zeytin"]);
  });

  it("KRİTİK SIRA: pencere açıkken uygulama ağacı söküldüyse (çıkış / hesap değişimi) onay tanıtımı AÇMAZ", async () => {
    const u = await ciz();
    await formuDoldur(u);
    const yanitla = bekleyenOnay();
    await bas(u.getByTestId("ogretici-soru"));
    u.unmount();
    await yanitla(true);
    expect([tanitimDeposu.acikMi(), mockTost.mock.calls]).toEqual([false, []]);
  });

  it("pencere açıkken ikinci dokunuş ikinci pencere açmaz; yanıttan sonra yeniden sorulabilir", async () => {
    const u = await ciz();
    await formuDoldur(u);
    const yanitla = bekleyenOnay();
    await act(async () => void [o!.baslat("v1"), o!.baslat("v1")]);
    expect(mockConfirm).toHaveBeenCalledTimes(1);
    await yanitla(false);
    mockConfirm.mockResolvedValueOnce(false);
    await act(async () => void o!.baslat("v1"));
    expect(mockConfirm).toHaveBeenCalledTimes(2);
  });

  it("gerçek kart sürerken ve tanıtım zaten açıkken sorulmaz (engel aynen döner; örnek ekranın formu gerçek kayıt değildir)", async () => {
    const u = await ciz();
    await formuDoldur(u);
    mockGercek = { snapshot: { activeTreatment: { isActive: true } }, donanimBelirsiz: false };
    u.rerender(<Agac />);
    expect(o!.baslat("v1")).toBe("gercekSuruyor");
    mockGercek = { snapshot: {}, donanimBelirsiz: false };
    u.rerender(<Agac />);
    await bas(u.getByTestId("ogretici-soru")); // onay → tanıtım açık
    mockConfirm.mockClear();
    await ciftTikPayi();
    await formuDoldur(u);
    await act(async () => void o!.baslat("v1"));
    expect([mockConfirm.mock.calls.length, durum()]).toEqual([0, [true, "v1"]]);
  });

  describe("INC-A-74 (5) — ilk açılış: dil sorusu beklerken açılan form", () => {
    const dilSorusunuAc = async () => {
      await act(async () => void o!.baslat("v1", { ilkAcilis: true }));
      expect([o!.durum.dilSorusu, tanitimDeposu.acikMi()]).toEqual([true, false]);
    };
    const dilSec = () => act(async () => o!.dilSecildi());
    const hal = (u: Cizim) => [yazilan(u), o!.durum.dilSorusu, tanitimDeposu.acikMi()];

    it("KRİTİK SIRA: dil seçilince önce sorulur; vazgeçilince form YERİNDE ve dil sorusu açık; yeniden seçip onaylayınca açılır", async () => {
      const u = await ciz();
      await dilSorusunuAc();
      await formuDoldur(u);
      const yanitla = bekleyenOnay();
      await dilSec();
      expect([mockConfirm.mock.calls, hal(u)]).toEqual([
        [["Bu ekrandaki form kapanacak", expect.stringContaining("kaydetmediğiniz bilgiler silinir"), "Tanıtımı aç"]],
        ["Zeytin", true, false],
      ]);
      await yanitla(false);
      expect(hal(u)).toEqual(["Zeytin", true, false]);
      await dilSec();
      expect([mockConfirm.mock.calls.length, hal(u), durum()]).toEqual([2, [undefined, false, true], [true, "v1"]]);
    });

    it("form ÖNCEDEN açıksa tek kez sorulur — dil seçilince (dil sorusu formu kapatmaz)", async () => {
      const u = await ciz();
      await formuDoldur(u);
      await dilSorusunuAc();
      expect([mockConfirm.mock.calls.length, yazilan(u)]).toEqual([0, "Zeytin"]);
      await dilSec();
      expect([mockConfirm.mock.calls.length, durum()]).toEqual([1, [true, "v1"]]);
    });

    it("form yoksa sorulmaz, tanıtım hemen açılır", async () => {
      await ciz();
      await dilSorusunuAc();
      await dilSec();
      expect([mockConfirm.mock.calls.length, durum()]).toEqual([0, [true, "v1"]]);
    });

    it("KRİTİK SIRA: soru beklerken öğreticiden çıkıldıysa onay tanıtımı AÇMAZ, form yerinde", async () => {
      const u = await ciz();
      await dilSorusunuAc();
      await formuDoldur(u);
      const yanitla = bekleyenOnay();
      await dilSec();
      act(() => o!.cik());
      await yanitla(true);
      expect([yazilan(u), durum()]).toEqual(["Zeytin", [false, null]]);
      await dilSec(); // çıkıştan SONRA gelen dil yanıtı (sunucu yavaş) boşuna sormaz
      expect(mockConfirm).toHaveBeenCalledTimes(1);
    });

    it("KRİTİK SIRA: soru beklerken GERÇEK kart çalışmaya başladıysa onaylansa da tanıtım açılmaz, form yerinde; kart zaten çalışıyorsa hiç sorulmaz", async () => {
      const u = await ciz();
      await dilSorusunuAc();
      await formuDoldur(u);
      const yanitla = bekleyenOnay();
      await dilSec();
      mockGercek = { snapshot: { activeTreatment: { isActive: true } }, donanimBelirsiz: false };
      u.rerender(<Agac />);
      await yanitla(true);
      const nedenSoylendi = [["Seans bitince açılır", "info"]]; // INC-A-76 (4)
      expect([yazilan(u), durum(), mockTost.mock.calls]).toEqual(["Zeytin", [false, null], nedenSoylendi]);

      mockGercek = { snapshot: {}, donanimBelirsiz: false };
      u.rerender(<Agac />);
      await dilSorusunuAc();
      mockGercek = { snapshot: { activeTreatment: { isActive: true } }, donanimBelirsiz: false };
      u.rerender(<Agac />);
      mockConfirm.mockClear();
      mockTost.mockClear();
      await dilSec();
      expect([mockConfirm.mock.calls.length, yazilan(u), durum(), mockTost.mock.calls]).toEqual([0, "Zeytin", [false, null], nedenSoylendi]);
    });

    describe("INC-A-76 (3) — dil balonundan BAŞKA dil seçilince", () => {
      const EN = { soru: ["The open form will close", expect.stringContaining("press Cancel"), "Open the tour"], hasta: ["Pamuk (sample)", "Cat"], neden: "Available when the session ends" };
      const TR = { soru: ["Bu ekrandaki form kapanacak", expect.stringContaining("İptal'e basıp"), "Tanıtımı aç"], hasta: ["Pamuk (örnek)", "Kedi"], neden: "Seans bitince açılır" };
      const YONLER: [string, string, typeof TR][] = [["tr", "en", EN], ["en", "tr", TR]];
      /** Arayüz `ilk` dilinde; form dolu, dil sorusu açık; kullanıcı balondan `yeni` dili seçer. */
      async function dilDegistir(ilk: string, yeni: string) {
        await i18n.changeLanguage(ilk);
        const u = await ciz({ katman: true });
        await formuDoldur(u);
        await dilSorusunuAc();
        const yanitla = bekleyenOnay();
        await bas(u.getByTestId(`ogretici-dil-${yeni}`));
        expect(i18n.language).toBe(yeni);
        return { u, yanitla };
      }

      it("KRİTİK SIRA (DA-36): form sorusu ekrandayken öteki dile basılamaz; vazgeçilince yine basılır", async () => {
        const { u, yanitla } = await dilDegistir("tr", "en");
        const kapali = () => ["tr", "en"].map((d) => u.getByTestId(`ogretici-dil-${d}`).props.accessibilityState?.disabled === true);
        expect(kapali()).toEqual([true, true]);
        await bas(u.getByTestId("ogretici-dil-tr"));
        expect([i18n.language, mockConfirm.mock.calls.length]).toEqual(["en", 1]);
        await yanitla(false);
        expect(kapali()).toEqual([false, false]);
      });

      it.each(YONLER)("KRİTİK SIRA %s → %s: form sorusu ve örnek hasta seçilen dilde", async (ilk, yeni, beklenen) => {
        const { yanitla } = await dilDegistir(ilk, yeni);
        expect(mockConfirm.mock.calls).toEqual([beklenen.soru]);
        await yanitla(true);
        const [h] = tanitimDeposu.durum().hastalar;
        expect([durum(), h.name, h.species]).toEqual([[true, "v1"], ...beklenen.hasta]);
      });

      it.each(YONLER)("KRİTİK SIRA (DA-36) %s → %s: form sorusu ekrandayken dil düğmeleri basılmaz (soru bir dilde, tanıtım ötekinde kalmaz); vazgeçince yeniden basılır", async (ilk, yeni, beklenen) => {
        const { u, yanitla } = await dilDegistir(ilk, yeni);
        await bas(u.getByTestId(`ogretici-dil-${ilk}`));
        await bas(u.getByTestId(`ogretici-dil-${yeni}`));
        expect([i18n.language, mockConfirm.mock.calls]).toEqual([yeni, [beklenen.soru]]);
        await yanitla(false);
        await bas(u.getByTestId(`ogretici-dil-${ilk}`));
        expect([i18n.language, mockConfirm.mock.calls.length]).toEqual([ilk, 2]);
      });

      it.each(YONLER)("KRİTİK SIRA %s → %s: soru beklerken gerçek kart çalışmaya başladı → neden seçilen dilde söylenir", async (ilk, yeni, beklenen) => {
        const { u, yanitla } = await dilDegistir(ilk, yeni);
        mockGercek = { snapshot: { activeTreatment: { isActive: true } }, donanimBelirsiz: false };
        u.rerender(<Agac katman />);
        await yanitla(true);
        expect([durum(), mockTost.mock.calls]).toEqual([[false, null], [[beklenen.neden, "info"]]]);
      });
    });
  });

  it("İngilizce arayüzde soru İngilizcedir", async () => {
    await i18n.changeLanguage("en");
    try {
      const u = await ciz();
      await formuDoldur(u);
      mockConfirm.mockResolvedValueOnce(false);
      await bas(u.getByTestId("ogretici-soru"));
      expect(mockConfirm.mock.calls).toEqual([["The open form will close", expect.stringContaining("information you have not saved is deleted"), "Open the tour"]]);
    } finally {
      await i18n.changeLanguage("tr");
    }
  });
});
