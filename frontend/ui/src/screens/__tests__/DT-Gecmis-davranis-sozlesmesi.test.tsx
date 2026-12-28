// Author: mertaygn, cglrgrkn
/**
 * DT (istem 100 · Y440) — akış 7: SEANS KAYDI → GEÇMİŞ LİSTESİ + AYRINTI (ortak sözleşme `__fixtures__/davranis/seansKaydi.json`).
 *
 * Sözleşmedeki liste / ayrıntı yanıtları sunucunun GERÇEK çıktısıdır: pytest yarısı (`backend/server/tests/test_DT_davranis_kontrol_UCTAN_UCA.py`
 * akış 7) aynı seansı (Bobin Ayarlarıyla Başlat → Parametreleri Uygula → Durdur) GERÇEK uçlarla oynatır, karta giden baytlardan
 * sürülen değerleri çıkarır ve liste / ayrıntı / PDF'in bunlarla eşleştiğini sınar. Burada ekran AYNI yanıtla bu değerleri gösterir.
 *
 * SAHTE: yalnız `fetch` (ağ) ve ekranın bu zincirle ilgisiz bağlamları (oturum, kullanıcı kipi, gezinme, bildirim). `apiClient`,
 * `TreatmentHistoryScreen`, `SessionDetailModal` GERÇEK.
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://192.168.1.50:8123/api", bridgeBaseUrl: "http://192.168.1.50:8123/api" },
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "vet@klinik.test" } }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn() }) }));

import React from "react";
import { act, render, within } from "@testing-library/react-native";
import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";
import { SessionDetailModal } from "@/components/domain/SessionDetailModal";
import { sahteAg, T } from "./davranisAparati";

type Satir = Record<string, unknown> & { id: number; frequency_hz: number | null };
type Kayit = {
  surulen: Record<string, number[][] | string>;
  liste: { yol: string; yanit: Satir[]; ekran: { rozet: string; aralik_metni: string } };
  ayrinti: { yol: string; yanit: unknown; ekran: { baslatma: string; aralik_metni: string } };
  kusur_DT_K2: { surulmemis_frekans_hz: number; frekans_metni: string };
};
const S = require("./__fixtures__/davranis/seansKaydi.json") as Kayit;
const surulen = Object.entries(S.surulen).filter(([k]) => !k.startsWith("_")) as [string, number[][]][];

/** Geçmiş ekranı: sunucu listesi sözleşmedeki GERÇEK yanıt. */
async function gecmisEkrani() {
  sahteAg((yol, _g, yontem) => (yontem === "GET" && yol.startsWith(S.liste.yol + "?") ? { govde: S.liste.yanit } : undefined));
  const u = render(<TreatmentHistoryScreen />);
  await act(async () => {});
  return u;
}

it("KRITIK akış 7 — geçmiş satırı: 'Bobin ayarlı' rozeti + karta giden değerlerin aralığı (PDF ile AYNI metin)", async () => {
  const u = await gecmisEkrani();
  const satir = within(u.getByTestId(`gecmis-baslatma-${S.liste.yanit[0].id}`));
  expect(satir.getByText(T(S.liste.ekran.rozet))).toBeTruthy();
  expect(satir.getByText(S.liste.ekran.aralik_metni)).toBeTruthy();
});

// DT-K2 (DT2 kusuru, DT3 düzeltmesi): Bobin Ayarlarıyla seansta geçmiş satırının 'Frekans' alanı üst satırın değerini (60 Hz) gösteriyordu —
// o değer HİÇBİR bobine gitmedi (Y395: ekran = kartın aldığı). Alan karta giden bobin frekanslarının aralığını gösterir (PDF / CSV ile AYNI);
// pytest yarısı kayıt, seans PDF'i, CSV ve hasta raporu PDF'inde aynı alanı sınar.
it("KRITIK akış 7 — geçmiş satırı 'Frekans' alanı karta GİDEN bobin frekanslarının aralığı, karta gitmemiş değer DEĞİL (DT-K2)", async () => {
  const u = await gecmisEkrani();
  const hz = new Set(surulen.flatMap(([, d]) => d.map((v) => v[0])));
  expect(hz.has(S.kusur_DT_K2.surulmemis_frekans_hz)).toBe(false); // sözleşmenin ön koşulu
  // SHP-10 (Y550 "frekans tek yerde"): bobin ayarlı satırda frekans yalnız rozetin yanındaki aralık ipucunda ("63–147 Hz · %20–50 · …").
  const ipucu = within(u.getByTestId(`gecmis-baslatma-${S.liste.yanit[0].id}`));
  expect(ipucu.getByText(new RegExp(`^${S.kusur_DT_K2.frekans_metni} ·`))).toBeTruthy();
  expect(u.queryByText(new RegExp(`(^|[^0-9–])${S.kusur_DT_K2.surulmemis_frekans_hz} Hz`))).toBeNull();
  expect(u.queryByText(/(^|[^0-9–])0 Hz/)).toBeNull();
});

it("KRITIK akış 7 — ayrıntı penceresi: başlatma türü + aralık; HER bobinin koşu satırları karta giden Hz / duty değerleri", async () => {
  sahteAg((yol, _g, yontem) => (yontem === "GET" && yol === S.ayrinti.yol ? { govde: S.ayrinti.yanit } : undefined));
  const u = render(
    <SessionDetailModal visible sessionId={S.liste.yanit[0].id} onClose={jest.fn()} adsizAd="—" bildir={jest.fn()} />,
  );
  await act(async () => {});
  expect(u.getByText(T(S.ayrinti.ekran.baslatma))).toBeTruthy();
  expect(u.getByText(S.ayrinti.ekran.aralik_metni)).toBeTruthy();
  for (const [bobin, degerler] of surulen) {
    const satirlar = u.getAllByTestId(`seans-bobin-satiri-${bobin}`);
    const metin = satirlar.map((s) => within(s).getAllByText(/./).map((x) => x.props.children).join(" ")).join(" | ");
    for (const [hz, duty] of degerler) {
      expect(metin).toContain(`${hz} Hz`);
      expect(metin).toContain(T("ai.ortak.yuzde", { deger: duty }));
    }
  }
  // Durdurulan bobin (2) yalnız sürüldüğü değerle görünür; ona 0 / 1 Hz koşusu yazılmadı.
  expect(within(u.getAllByTestId("seans-bobin-satiri-2")[0]).queryByText("1 Hz")).toBeNull();
});
