// Author: mertaygn, cglrgrkn
/**
 * INC-D-68 (Y703, YÜKSEK — yayını tıkar; sahip "ACİL DURDUR her zaman görünür", Y221; INC-B-23 sınıfı). ÖLÇÜLEN (700c0424): Hasta sayfası
 * (UX-024) ve Seans Detayı native'de ayrı pencere (RN Modal) olduğu hâlde sürüşe bakmıyordu → telefonda kabuğun kayan ACİL DURDUR'unu örtüyordu.
 * SÖZLEŞME (native): donanım sürülürken / STM belirsizken / modül sürerken / teyitsiz durdurmadan sonra pencere ÇİZİLMEZ; açıkken sürüş
 * BAŞLARSA kapanır, nedeni söylenir ve sürüş bitince KENDİLİĞİNDEN geri açılmaz. Boşta davranış AYNEN. Web: `….INCD68.web.test.tsx`.
 */
import { act, render } from "@testing-library/react-native";
import i18n from "i18next";
import React, { useState } from "react";

const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockApiGet(...a), apiPost: jest.fn(), platformAlert: jest.fn() }));
const mockToast = jest.fn();
jest.mock("@/services/toastBridge", () => ({ emitToast: (...a: unknown[]) => mockToast(...a) }));
let mockSnap: Record<string, unknown>;
let mockBelirsiz = false;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: mockSnap, donanimBelirsiz: mockBelirsiz }) }));
let mockModul = false;
jest.mock("@/services/moduller", () => ({ useModulSuruyor: () => mockModul }));

import { HastaSayfasi } from "@/components/domain/HastaSayfasi";
import { useKabinSurusu } from "@/components/domain/KabinServisi";
import { SessionDetailModal } from "@/components/domain/SessionDetailModal";
import { yerelTeyitsizDuyur } from "@/services/acilDurdurNedenleri";
import { useDonanimSuruluyorYaDaBelirsiz } from "@/hooks/useSurusteKapananPencere";

const BOSTA = { stm: "online", coils: [{ id: 1, running: false }], activeTreatment: { isActive: false } };
const SURUSTE = { ...BOSTA, coils: [{ id: 1, running: true }] };
const NEDEN = () => i18n.t("guvenlik.pencere.surusteKapali") as unknown as string;
const bos = () => undefined;

/** Üst ekranın gerçek deseni: `onClose` seçimi düşürür. */
function HastaSarmal({ izle }: { izle: jest.Mock }) {
  const [acik, setAcik] = useState(true);
  return acik ? (
    <HastaSayfasi ad="Mia" adTek altBaslik="" bilgiler={[]} sonAnaliz={null} kapsam={{ scope: "mine", myEmail: "a@x.com" }} onDuzenle={bos} onSil={bos}
      onClose={() => { izle(); setAcik(false); }} />
  ) : null;
}
function DetaySarmal({ izle }: { izle: jest.Mock }) {
  const [id, setId] = useState<number | null>(7);
  return <SessionDetailModal visible={id !== null} sessionId={id} onClose={() => { izle(); setId(null); }} />;
}
const PENCERELER: [string, (p: { izle: jest.Mock }) => React.JSX.Element | null, (e: ReturnType<typeof render>) => unknown][] = [
  ["Hasta sayfası", HastaSarmal, (e) => e.queryByTestId("hasta-sayfasi")],
  ["Seans Detayı", DetaySarmal, (e) => e.queryByText(i18n.t("seans.detay.baslik") as unknown as string)],
];

beforeEach(() => {
  mockSnap = BOSTA;
  mockBelirsiz = false;
  mockModul = false;
  mockToast.mockClear();
  mockApiGet.mockReset().mockResolvedValue(null);
});

describe.each(PENCERELER)("INC-D-68 — %s (native)", (_ad, Sarmal, bul) => {
  const cizdir = async () => {
    const izle = jest.fn();
    const e = render(<Sarmal izle={izle} />);
    await act(async () => {});
    const yenile = async () => {
      e.rerender(<Sarmal izle={izle} />);
      await act(async () => {});
    };
    return { e, izle, yenile };
  };

  it("KRİTİK (sıra): pencere AÇIKKEN sürüş başlarsa KAPANIR + neden söylenir; sürüş bitince kendiliğinden geri AÇILMAZ", async () => {
    const { e, izle, yenile } = await cizdir();
    expect(bul(e)).not.toBeNull(); // karşıt: boştayken açık
    expect(mockToast).not.toHaveBeenCalled();
    mockSnap = SURUSTE;
    await yenile();
    expect(bul(e)).toBeNull();
    expect(izle).toHaveBeenCalled();
    expect(mockToast.mock.calls).toEqual([[NEDEN(), "info"]]);
    mockSnap = BOSTA;
    await yenile();
    expect(bul(e)).toBeNull();
  });

  it.each([
    ["seans sürüyor (bobin satırı henüz yok)", () => { mockSnap = { ...BOSTA, activeTreatment: { isActive: true } }; }],
    ["STM koptu — bobin durumu BİLİNMİYOR", () => { mockBelirsiz = true; }],
    ["geliştirici modülü sürüyor", () => { mockModul = true; }],
    ["durdurma teyitsiz (çalışıyordu)", () => { mockSnap = { ...BOSTA, estopTeyit: { teyitli: false, calisiyordu: true } }; }],
  ])("KRİTİK: %s → pencere hiç ÇİZİLMEZ", async (_n, kur) => {
    kur();
    const { e, izle } = await cizdir();
    expect(bul(e)).toBeNull();
    expect(izle).toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledTimes(1);
  });

  it("KARŞIT (Y227): boştayken verilen teyitsiz durdurma pencereyi engellemez", async () => {
    mockSnap = { ...BOSTA, estopTeyit: { teyitli: false, calisiyordu: false } };
    const { e, izle } = await cizdir();
    expect(bul(e)).not.toBeNull();
    expect(izle).not.toHaveBeenCalled();
    expect(mockToast).not.toHaveBeenCalled();
  });
});

it("KRİTİK: üst ekran kapatmayı hemen işlemese de sürüşte pencere BİR AN BİLE çizilmez (kancanın sonucu `visible`dır)", async () => {
  mockSnap = SURUSTE;
  const kapat = jest.fn();
  const e = render(
    <>
      <HastaSayfasi ad="Mia" adTek altBaslik="" bilgiler={[]} sonAnaliz={null} kapsam={{ scope: "mine", myEmail: "a@x.com" }} onDuzenle={bos} onSil={bos} onClose={kapat} />
      <SessionDetailModal visible sessionId={7} onClose={kapat} />
    </>,
  );
  await act(async () => {});
  expect(e.queryByTestId("hasta-sayfasi")).toBeNull();
  expect(e.queryByText(i18n.t("seans.detay.baslik") as unknown as string)).toBeNull();
  expect(kapat).toHaveBeenCalled();
});

it("KRİTİK: ölçü KabinServisi'nin (INC-B-23) ölçüsüyle HER durum bileşiminde aynı (iki kural ayrışmasın)", () => {
  const gorulen = new Set<boolean>();
  const Olc = ({ yaz }: { yaz: (a: boolean, b: boolean) => void }) => {
    yaz(useDonanimSuruluyorYaDaBelirsiz(), useKabinSurusu());
    return null;
  };
  const teyitler = [undefined, { teyitli: true }, { teyitli: false }, { teyitli: false, calisiyordu: true }, { teyitli: false, calisiyordu: false }];
  for (const bobin of [false, true]) for (const seans of [false, true]) for (const modul of [false, true]) for (const belirsiz of [false, true])
    for (const yerel of [false, true]) for (const estopTeyit of teyitler) {
      yerelTeyitsizDuyur(teyitler, yerel); // DA-25: bu telefondaki doğrulanamamış basış
      mockSnap = { coils: [{ id: 1, running: bobin }], activeTreatment: { isActive: seans }, estopTeyit };
      mockModul = modul;
      mockBelirsiz = belirsiz;
      let sonuc: [boolean, boolean] | null = null;
      render(<Olc yaz={(a, b) => { sonuc = [a, b]; }} />).unmount();
      expect(sonuc![0]).toBe(sonuc![1]);
      expect(sonuc![0]).toBe(bobin || seans || modul || belirsiz || yerel || (estopTeyit?.teyitli === false && (estopTeyit as { calisiyordu?: boolean }).calisiyordu !== false));
      gorulen.add(sonuc![0]);
    }
  yerelTeyitsizDuyur(teyitler, false);
  expect(gorulen.size).toBe(2);
});

it("neden metni iki dilde ACİL DURDUR'un görünür kalacağını söyler (kritik)", () => {
  expect(i18n.t("guvenlik.pencere.surusteKapali", { lng: "tr" })).toMatch(/ACİL DURDUR.*görünür/);
  expect(i18n.t("guvenlik.pencere.surusteKapali", { lng: "en" })).toMatch(/EMERGENCY STOP.*visible/);
});
