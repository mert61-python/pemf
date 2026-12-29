// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-C3 — uykudan sonra «Kilidi aç»a basılınca «Kilit açıldı …» onayı yerine «Seans durduruldu.» çıkıyordu: kilit sürerken bekleyen bitiş
 * haberi kilit kalkınca gösteriliyor, onayın yerine geçiyordu. Kilitlenen seansın bitişi ayrıca haber olmaz (nedenini bant söyler).
 * YENİ-C9 «Ayrıca»: program seans sırasında kapanıp geri gelince de «Seans durduruldu.» diyordu; seansı kimse durdurmadı. Bitiş bağlantı
 * kopukken olduysa nasıl bittiği bilinmez → ileti yok.
 * GERÇEK: ToastProvider, EstopLatchBand, kanca. SAHTE: canlı durum, ağ, onay penceresi.
 */
let mockLive: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/services/apiClient", () => ({
  ...jest.requireActual("@/services/apiClient"),
  apiPost: jest.fn(async () => ({ status: "success" })), platformConfirm: jest.fn(async () => true), platformAlert: jest.fn(),
}));

import React from "react";
import { act, fireEvent, render, type RenderAPI } from "@testing-library/react-native";
import i18n from "@/i18n";
import { EstopLatchBand } from "@/components/ui/EstopLatchBand";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { SETTLE_MS, useSessionEndNotice, WINDOW_MS } from "@/hooks/useSessionEndNotice";

const SURUYOR = () => ({ isActive: true, durationSec: 300, elapsedSec: 9 }); // her sunucu haberi yeni nesnedir
const BITTI = { isActive: false };
const KILITLI = { estopMandali: { aktif: true, neden: "stm_watchdog_timeout" } };
const ACIK = { estopMandali: { aktif: false } };
const ONAY = i18n.t("guvenlik.mandal.sifirlandi");
const DURDURULDU = i18n.t("seans.bitis.durduruldu");
const TAMAMLANDI = i18n.t("seans.bitis.tamamlandi");

function Izleyici() { useSessionEndNotice(); return null; }
const agac = () => <ToastProvider><Izleyici /><EstopLatchBand /></ToastProvider>;
let u: RenderAPI;
/** Canlı durum: verilen parça değişir, kalanı (seans nesnesi dahil) yerinde kalır. */
const canli = (snap: object = {}, ek: object = {}) => {
  const gercekSnapshot = { stm: "online", coils: [{ id: 1, running: false }], ...(mockLive?.gercekSnapshot as object), ...snap };
  mockLive = { wsConnected: true, haveRealData: true, tanitimAcik: false, donanimBelirsiz: false, connectionQuality: "live", ...mockLive, ...ek, snapshot: gercekSnapshot, gercekSnapshot };
  u?.rerender(agac());
};
const ileri = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });
/** «Kilidi aç» → onay → sunucu kilidi kaldırır → bant kalkar. */
const kilidiAc = async () => {
  await act(async () => { fireEvent.press(u.getByTestId("estop-mandal-kilidi-ac")); });
  canli(ACIK);
};
/** Şu an ekrandaki balon. */
const balon = () => [ONAY, DURDURULDU, TAMAMLANDI].filter((m) => u.queryByText(m) !== null);

beforeEach(() => {
  jest.useFakeTimers();
  mockLive = {};
  u = undefined as unknown as RenderAPI;
  canli({ activeTreatment: SURUYOR(), ...ACIK });
  u = render(agac());
});
afterEach(() => { u.unmount(); jest.useRealTimers(); });

describe("KRİTİK YENİ-C3: kilit açma onayı ekranda kalır — bitiş haberi hangi sırada gelirse gelsin", () => {
  it.each<[string, () => void, () => void]>([
    ["kilitten önce", () => { canli({ activeTreatment: BITTI }); ileri(SETTLE_MS - 100); canli(KILITLI); }, () => {}],
    ["kilitle birlikte", () => canli({ activeTreatment: BITTI, ...KILITLI }), () => {}],
    ["kilitten sonra", () => { canli(KILITLI); ileri(2000); canli({ activeTreatment: BITTI }); }, () => {}],
    ["kilit açıldıktan sonra", () => canli(KILITLI), () => canli({ activeTreatment: BITTI })],
  ])("%s", async (_ad, once, sonra) => {
    once();
    ileri(3000);
    expect(balon()).toEqual([]);
    await kilidiAc();
    expect(balon()).toEqual([ONAY]);
    sonra();
    ileri(SETTLE_MS + 100);
    expect(balon()).toEqual([ONAY]);
    ileri(WINDOW_MS);
    expect(balon()).toEqual([]); // onay kendi süresinde kalkar, arkasından eski haber çıkmaz
  });

  it("KARŞIT: kilit açıldıktan sonra başlayan seansın bitişi yine söylenir", async () => {
    canli({ activeTreatment: BITTI, ...KILITLI });
    await kilidiAc();
    ileri(WINDOW_MS);
    canli({ activeTreatment: SURUYOR() });
    canli({ activeTreatment: BITTI });
    ileri(SETTLE_MS);
    expect(balon()).toEqual([DURDURULDU]);
  });
});

describe("KRİTİK YENİ-C9: program seans sırasında kapanıp geri gelince 'durduruldu' / 'tamamlandı' denmez", () => {
  const KOPUK = { wsConnected: false, connectionQuality: "offline" };
  const BAGLI = { wsConnected: true, connectionQuality: "live" };
  it.each<[string, () => void]>([
    ["önce bağlantı, sonra durum", () => { canli({}, BAGLI); ileri(200); canli({ activeTreatment: BITTI }); }],
    ["önce durum (yoklama), sonra bağlantı", () => { canli({ activeTreatment: BITTI }); ileri(200); canli({}, BAGLI); }],
    ["ikisi birlikte", () => canli({ activeTreatment: BITTI }, BAGLI)],
  ])("%s", (_ad, geriGel) => {
    canli({}, KOPUK);
    ileri(4000);
    geriGel();
    ileri(SETTLE_MS + 100); // balon 3 sn durur: hemen bakılır
    expect(balon()).toEqual([]);
    ileri(WINDOW_MS);
    expect(balon()).toEqual([]);
  });

  it("kapalı kalınan süre planı aşsa da 'tamamlandı' denmez", () => {
    canli({ activeTreatment: { ...SURUYOR(), baslangicEpoch: Date.now() / 1000 - 9 } });
    canli({}, KOPUK);
    ileri(400_000);
    canli({ activeTreatment: BITTI }, BAGLI);
    ileri(SETTLE_MS);
    expect(balon()).toEqual([]);
  });

  it("KARŞIT: kısa kopukluktan sonra seansın sürdüğü görüldüyse bitişi söylenir; bağlıyken öğrenilen bitiş araya giren kopuklukta kaybolmaz", () => {
    canli({}, KOPUK);
    ileri(2000);
    canli({}, BAGLI);
    canli({ activeTreatment: SURUYOR() });
    canli({ activeTreatment: BITTI });
    canli({}, KOPUK);
    ileri(2000);
    expect(balon()).toEqual([]);
    canli({}, BAGLI);
    ileri(0);
    expect(balon()).toEqual([DURDURULDU]);
  });
});
