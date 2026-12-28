// Author: mertaygn, cglrgrkn
/**
 * S-242.4 · TE-13 (tezgâh 15-12 LattePanda) — "Eşleşmiş cihazlar" listesi:
 *  - eski kayıtların User-Agent adı (`okhttp/4.12.0`, `Mozilla/5.0 …`) "Telefon (<eşleşme tarihi>)" / "Tarayıcı (…)" görünür (iki satır aynı
 *    adla ayırt edilemiyordu); istemcinin verdiği ad AYNEN;
 *  - son görülme (sunucu `sonGorulme`): anahtarı ezilmiş telefonun kaydı "eşleşmiş" görünüp hiç görülmüyordu → ayırt edilir, kaldırılabilir;
 *  - GEÇ GELEN VERİ: ekran açıkken yeni eşleşme (telefonda kod girildi) çıkıp girmeden listeye gelir (sıra testi; zamanlayıcı silinince
 *    KIRMIZI) ve ekran kapanınca yoklama durur. TR + EN.
 */
const mockGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: jest.fn(),
  platformConfirm: jest.fn(),
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));

import React from "react";
import i18n from "i18next";
import { act, render } from "@testing-library/react-native";

import { EslesmisCihazlarKarti, LISTE_YENILEME_MS, gorunenAd } from "@/components/domain/EslesmisCihazlarKarti";
import { textOf } from "@/screens/__tests__/controlScreenKit";

const ESKI = { kimlik: "e1", ad: "okhttp/4.12.0", tarih: "2026-12-09T17:28:00", sonGorulme: "" };
const YENI = { kimlik: "y2", ad: "samsung SM-S918B", tarih: "2026-12-15T20:19:45", sonGorulme: "2026-12-15T20:26:10" };
const WEB = { kimlik: "w3", ad: "Mozilla/5.0 (Linux; Android 16) Chrome/131", tarih: "2026-12-15T20:27:53" };

beforeEach(() => {
  mockGet.mockReset();
  jest.useFakeTimers();
});
afterEach(async () => {
  jest.useRealTimers();
  await i18n.changeLanguage("tr");
});

const bekle = async () => {
  await act(async () => {
    await Promise.resolve();
  });
};

it("KRİTİK GEÇ GELEN VERİ: ekran açıkken yeni eşleşme yoklamayla listeye GELİR; ekran kapanınca yoklama DURUR", async () => {
  mockGet.mockResolvedValueOnce({ cihazlar: [ESKI] }).mockResolvedValue({ cihazlar: [ESKI, YENI] });
  const u = render(<EslesmisCihazlarKarti />);
  await bekle();
  expect(u.queryByTestId("eslesmis-y2")).toBeNull();
  await act(async () => {
    jest.advanceTimersByTime(LISTE_YENILEME_MS);
  });
  await bekle();
  expect(u.getByTestId("eslesmis-y2")).toBeTruthy(); // çıkıp girmeden
  const n = mockGet.mock.calls.length;
  u.unmount();
  jest.advanceTimersByTime(LISTE_YENILEME_MS * 3);
  expect(mockGet.mock.calls.length).toBe(n);
});

// INC-D-6 (Y585, E:G5b-5): satırdaki üç tarih (UA adının tarihi · "Eşleştirildi" · "Son görülme") uygulamanın TEK biçiminde (`utils/tarihBicimi`,
// UX-077) — eskiden "09-12 17:28" · "2026-12-15 20:19:45" · "2026-12-15 20:26:10" (üç ayrı biçim).
it("KRİTİK S-242.4 · TE-13: UA adı 'Telefon (tarih)' / 'Tarayıcı (tarih)'; verilen ad AYNEN; son görülme ayırt eder", async () => {
  mockGet.mockResolvedValue({ cihazlar: [ESKI, YENI, WEB] });
  const u = render(<EslesmisCihazlarKarti />);
  await bekle();
  expect(u.getByText("Telefon (09.12.2026 17:28)")).toBeTruthy();
  expect(u.getByText("samsung SM-S918B")).toBeTruthy();
  expect(u.getByText("Tarayıcı (15.12.2026 20:27)")).toBeTruthy();
  const satir = (kimlik: string) => textOf(u.getByTestId(`eslesmis-${kimlik}`));
  expect(satir("e1")).toContain("Eşleştirildi: 09.12.2026 17:28 · Son görülme: bu açılıştan beri görülmedi");
  expect(satir("y2")).toContain("Eşleştirildi: 15.12.2026 20:19 · Son görülme: 15.12.2026 20:26");
  expect(satir("w3")).not.toContain("Son görülme"); // eski backend alanı göndermez → yazmaz
  expect(u.getByTestId("eslesmis-kaldir-e1").props.accessibilityLabel).toBe("Telefon (09.12.2026 17:28) eşleştirmesini kaldır");
});

it("S-242.4 EN: Phone / Browser / Last seen", async () => {
  await i18n.changeLanguage("en");
  mockGet.mockResolvedValue({ cihazlar: [ESKI, YENI, WEB] });
  const u = render(<EslesmisCihazlarKarti />);
  await bekle();
  expect(u.getByText("Phone (09/12/2026 17:28)")).toBeTruthy(); // INC-D-6: EN biçimi en-GB (gün/ay/yıl, 24 saat)
  expect(u.getByText("Browser (15/12/2026 20:27)")).toBeTruthy();
  expect(textOf(u.getByTestId("eslesmis-e1"))).toContain("· Last seen: not since this start");
  expect(textOf(u.getByTestId("eslesmis-y2"))).toContain("· Last seen: 15/12/2026 20:26");
});

it("gorunenAd: boş ad 'Adı bilinmeyen'; kısa / bozuk tarih olduğu gibi; ad içinde '/' olsa da UA değilse AYNEN", () => {
  const t = i18n.t.bind(i18n) as typeof i18n.t;
  expect(gorunenAd({ kimlik: "a", ad: "  ", tarih: "" }, t)).toBe("Adı bilinmeyen cihaz");
  expect(gorunenAd({ kimlik: "a", ad: "Dalvik/2.1.0 (Linux)", tarih: "?" }, t)).toBe("Telefon (?)");
  expect(gorunenAd({ kimlik: "a", ad: "okhttp/4.12.0", tarih: "" }, t)).toBe("Telefon (—)");
  expect(gorunenAd({ kimlik: "a", ad: "Klinik 2 / ön masa", tarih: "2026-12-15T20:19:45" }, t)).toBe("Klinik 2 / ön masa");
});
