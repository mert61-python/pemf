// Author: mertaygn, cglrgrkn
/**
 * INC-E-25 (8) (Y647, erken inceleme `E-G5-H.md` E-G5H-R3) — bağlantı rehberinin tanı kutusu, BAĞLANTI → KOPMA sırasında bayat teşhisi
 * geri getiriyordu: tanı "izolasyon" → bağlanınca kutu gizlenir ama `tani` durumu AYNEN kalır → birkaç dakika sonra bağlantı koparsa kutu
 * ESKİ teşhisi ("izolasyon" / "hazırlanıyor") gösterir; ilk tanı efekti [visible, neden] değişmediği için koşmaz, yenileme 60 sn sonra gelir.
 * Kural: bağlanınca eski teşhis SİLİNİR; bağlantı koparsa (rehber görünür + kod istenmiyorken) tanı HEMEN yeniden koşar. GEÇ GELEN VERİ:
 * sıra testi (bağlı → kopuk → yeni tanı sonradan gelir).
 */
let mockWs = false;
let mockTaniCoz: (v: unknown) => void = () => {};
let mockTaniRed: (e: unknown) => void = () => {};
const mockTani = jest.fn(
  () =>
    new Promise((c, r) => {
      mockTaniCoz = c;
      mockTaniRed = r;
    }),
);
const gercekSonrakiTur = setImmediate; // sahte zamanlayıcıdan ÖNCE (beforeEach) yakalanır: işlenmeyen ret bir sonraki turda yayılır
let mockGercekWs: boolean | undefined;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {}, reconnect: jest.fn(), wsConnected: mockWs, gercekWsConnected: mockGercekWs }) }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/services/agTanisi", () => ({
  ...jest.requireActual("@/services/agTanisi"),
  agTanisiYap: () => mockTani(),
}));

import React from "react";
import { act, render } from "@testing-library/react-native";
import i18n from "i18next";

import { DevicePairingGuide } from "@/components/domain/DevicePairingGuide";

const IZOLASYON = { durum: "izolasyon", cihazIp: "192.168.1.5" };
const kutu = (u: ReturnType<typeof render>) => u.queryByTestId("tani-kutusu");
const kutuMetni = (u: ReturnType<typeof render>) => JSON.stringify(kutu(u)?.props ?? null) + (kutu(u) ? "" : "");

beforeEach(() => {
  mockWs = false;
  mockGercekWs = undefined;
  mockTani.mockClear();
  jest.useFakeTimers(); // tanı yenileme aralığı sızarsa süreç asılı kalmasın (INCD22 dersi)
});
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

async function bagliKopuk(u: ReturnType<typeof render>) {
  mockWs = true;
  u.rerender(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => {});
  mockWs = false;
  u.rerender(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => {});
}

it("KRİTİK INC-E-25 (8) SIRA: bağlan → kop → ESKİ teşhis ('izolasyon') GERİ GELMEZ; tanı HEMEN yeniden koşar, yenisi gelince kutu onu gösterir", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => mockTaniCoz(IZOLASYON));
  expect(kutu(u)).not.toBeNull();
  const ilkCagri = mockTani.mock.calls.length;
  await bagliKopuk(u);
  expect(kutu(u)).toBeNull(); // bayat "izolasyon" gösterilmez
  expect(mockTani.mock.calls.length).toBe(ilkCagri + 1); // 60 sn beklemeden yeni tanı
  await act(async () => mockTaniCoz({ durum: "hazirlaniyor" }));
  expect(kutu(u)).not.toBeNull();
  expect(u.queryByText(i18n.t("ayarlar.ag.hazirlaniyorBaslik"))).not.toBeNull();
});

it("KRİTİK SIRA (DA-37): tanıtımda (örnek kart 'bağlı') cihaz gerçekte kopukken neden kutusu görünür; gerçek bağlantı gelince kalkar", async () => {
  mockWs = true;
  mockGercekWs = false;
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => mockTaniCoz(IZOLASYON));
  expect(kutu(u)).not.toBeNull();
  mockGercekWs = true;
  u.rerender(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => {});
  expect(kutu(u)).toBeNull();
});

it("KARŞIT: rehber KAPALIYKEN ya da kod istenirken (eşleştirilmemiş) kopuşta tanı KOŞMAZ; ilk açılışta tanı TEK kez koşar", async () => {
  const kapali = render(<DevicePairingGuide visible={false} onClose={jest.fn()} />);
  mockWs = true;
  kapali.rerender(<DevicePairingGuide visible={false} onClose={jest.fn()} />);
  await act(async () => {});
  mockWs = false;
  kapali.rerender(<DevicePairingGuide visible={false} onClose={jest.fn()} />);
  await act(async () => {});
  expect(mockTani).not.toHaveBeenCalled();
  kapali.unmount();
  const kod = render(<DevicePairingGuide visible neden="eslesmemis" onClose={jest.fn()} />);
  mockWs = true;
  kod.rerender(<DevicePairingGuide visible neden="eslesmemis" onClose={jest.fn()} />);
  await act(async () => {});
  mockWs = false;
  kod.rerender(<DevicePairingGuide visible neden="eslesmemis" onClose={jest.fn()} />);
  await act(async () => {});
  expect(mockTani).not.toHaveBeenCalled();
  kod.unmount();
  render(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => {});
  expect(mockTani).toHaveBeenCalledTimes(1); // açılış: tek tanı (kopuş kolu çift çağrı üretmez)
  void kutuMetni;
});

it("kopuştan sonra rehber kapanırsa geç gelen tanı yazılmaz (sökülmüş / gizli kutuya bayat yazım yok)", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => mockTaniCoz(IZOLASYON));
  await bagliKopuk(u);
  u.rerender(<DevicePairingGuide visible={false} onClose={jest.fn()} />);
  await act(async () => mockTaniCoz(IZOLASYON));
  u.rerender(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => {});
  // yeniden açılış kendi tanısını başlatır; kapalıyken gelen eski yanıt kutuya düşmedi
  expect(kutu(u)).toBeNull();
});

it("kopuştaki tanı HATA verirse sessiz yutulur — kutu boş kalır, işlenmeyen ret (unhandled rejection) YOK", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => mockTaniCoz(IZOLASYON));
  await bagliKopuk(u);
  // ret işleyicisi yoksa jest testi işlenmeyen ret (unhandled rejection) ile düşürür; iddia eşi aşağıda (işleyici BAĞLI mı).
  await act(async () => mockTaniRed(new Error("ağ yok")));
  await new Promise((c) => gercekSonrakiTur(c));
  expect(kutu(u)).toBeNull();
});

it("kopuş tanısının sözüne RET İŞLEYİCİSİ bağlanır (iddia eşi — işleyicisiz zincir işlenmeyen ret üretir)", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => mockTaniCoz(IZOLASYON));
  let retIsleyicisi = false;
  const asili = new Promise<unknown>(() => {}); // hiç çözülmez — yalnız zincirin biçimi ölçülür
  const izli = {
    then(tamam?: (v: unknown) => unknown, ret?: (e: unknown) => unknown) {
      if (ret) retIsleyicisi = true;
      const q = asili.then(tamam, ret);
      return { then: q.then.bind(q), catch: (h: (e: unknown) => unknown) => ((retIsleyicisi = true), q.catch(h)) };
    },
    catch: (h: (e: unknown) => unknown) => ((retIsleyicisi = true), asili.catch(h)),
  };
  mockTani.mockImplementationOnce(() => izli as unknown as Promise<unknown>);
  await bagliKopuk(u);
  expect([mockTani.mock.calls.length, retIsleyicisi]).toEqual([2, true]);
});

// INC-E-34 (3) (Y679, erken inceleme E-G5b-5-2): açılış tanısı YOLDAYKEN bağlantı kurulursa (`[visible, neden]` değişmez → açılış efektinin
// iptali kalkmaz) yanıt bağlandıktan SONRA gelip `tani`ye bayat "izolasyon"u yazıyordu; bağlıyken kutu gizli, kopunca yeni tanı dönene dek
// (2,5 sn zaman aşımlı yoklamalar) eski teşhis görünüyordu. Eski SIRA testi ilk tanıyı bağlanmadan ÖNCE çözüyordu — bu sıra sınanmıyordu.
it("KRİTİK INC-E-34 (3) SIRA: tanı yoldayken BAĞLAN → tanı şimdi döner → KOP: bayat teşhis kutuda GÖRÜNMEZ; yeni tanı gelince o görünür", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
  expect(mockTani).toHaveBeenCalledTimes(1); // açılış tanısı yolda (çözülmedi)
  const acilisCoz = mockTaniCoz;
  mockWs = true;
  u.rerender(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => {});
  await act(async () => acilisCoz(IZOLASYON)); // bağlıyken döner — yazılmamalı
  mockWs = false;
  u.rerender(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => {});
  expect(mockTani).toHaveBeenCalledTimes(2); // kopuş tanısı yolda
  expect(kutu(u)).toBeNull(); // bayat "izolasyon" YOK
  await act(async () => mockTaniCoz({ durum: "hazirlaniyor" }));
  expect(u.queryByText(i18n.t("ayarlar.ag.hazirlaniyorBaslik"))).not.toBeNull();
});

// INC-E-37 (2) (Y685, erken inceleme E-G5b-5b DG-2 / E5b-2 / M3): INC-E-34 (3) koruması "yanıt geldiği AN bağlı mı" bayrağıydı — açılış tanısı
// bağlan + KOP sonrasına uzarsa bayrak yine false'tu ve bağlantı ÖNCESİ teşhis yazılıyordu: kopuş tanısından ÖNCE dönerse bayat teşhis görünür,
// SONRA dönerse taze teşhisi EZER. Kural: bağlantı NESLİ — açılış tanısı başlarken nesli yakalar; arada bağlantı kurulduysa yanıt bayattır.
const IZOLASYON_BASLIK = () => i18n.t("ayarlar.ag.izolasyonBaslik");
const HAZIRLANIYOR_BASLIK = () => i18n.t("ayarlar.ag.hazirlaniyorBaslik");

async function yoldayBaglanKop(u: ReturnType<typeof render>) {
  expect(mockTani).toHaveBeenCalledTimes(1); // açılış tanısı yolda (çözülmedi)
  const acilisCoz = mockTaniCoz;
  await bagliKopuk(u);
  expect(mockTani).toHaveBeenCalledTimes(2); // kopuş tanısı yolda
  return { acilisCoz, kopusCoz: mockTaniCoz };
}

it("KRİTİK INC-E-37 (2) TERS SIRA: tanı yoldayken bağlan → kop → kopuş tanısı ÖNCE döner, açılış tanısı SONRA: taze teşhis EZİLMEZ", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
  const { acilisCoz, kopusCoz } = await yoldayBaglanKop(u);
  await act(async () => kopusCoz({ durum: "hazirlaniyor" }));
  expect(u.queryByText(HAZIRLANIYOR_BASLIK())).not.toBeNull();
  await act(async () => acilisCoz(IZOLASYON)); // bağlantı öncesine ait — yazılmamalı
  expect(u.queryByText(IZOLASYON_BASLIK())).toBeNull();
  expect(u.queryByText(HAZIRLANIYOR_BASLIK())).not.toBeNull();
});

it("KRİTİK INC-E-37 (2) SIRA: açılış tanısı kopuştan SONRA ama kopuş tanısından ÖNCE döner → bayat teşhis görünmez; kopuş tanısı gelince o görünür", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
  const { acilisCoz, kopusCoz } = await yoldayBaglanKop(u);
  await act(async () => acilisCoz(IZOLASYON));
  expect(kutu(u)).toBeNull();
  await act(async () => kopusCoz({ durum: "hazirlaniyor" }));
  expect(u.queryByText(HAZIRLANIYOR_BASLIK())).not.toBeNull();
  expect(u.queryByText(IZOLASYON_BASLIK())).toBeNull();
});

it("KARŞIT INC-E-37 (2): bağlantı HİÇ değişmediyse açılış tanısı yazılır (nesil koruması geçerli yanıtı yutmaz)", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => mockTaniCoz(IZOLASYON));
  expect(u.queryByText(IZOLASYON_BASLIK())).not.toBeNull();
});

it("INC-E-37 (2): BAĞLIYKEN açılan rehberin açılış tanısı bağlıyken döner → kopuşta kutu boş (bayat yok), kopuş tanısı gelince o görünür", async () => {
  mockWs = true;
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => {});
  expect(mockTani).toHaveBeenCalledTimes(1);
  const acilisCoz = mockTaniCoz;
  await act(async () => acilisCoz(IZOLASYON));
  mockWs = false;
  u.rerender(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => {});
  expect(mockTani).toHaveBeenCalledTimes(2);
  expect(kutu(u)).toBeNull();
  await act(async () => mockTaniCoz({ durum: "hazirlaniyor" }));
  expect(u.queryByText(HAZIRLANIYOR_BASLIK())).not.toBeNull();
});
