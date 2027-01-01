/**
 * Y472 (2) (sahip, tezgâh 09-12 · istem 110 R1) — SEANS DIŞI sürerken kip değişikliği SERBEST (özellik) ve ekranda "karta anında
 * uygulanır" notu; seans sürerken kilit KALIR.
 *
 * Tezgâh A1 `kt2_surerken_kip`: B1 seanssız sürerken kip hem tek tek hem "Hepsi …" ile değiştirilebildi (KT1 f tanımı: seanssız
 * sürüşte kip anında uygulanır, seansta kilit — kip_gecis ölçümü 18:24 ✓). Sahip bunu ÖZELLİK olarak tuttu, yalnız operatöre
 * söylenmesini istedi. GERÇEK: DriveModePicker; SAHTE: apiClient (ağ sınırı).
 */
const mockApiPost = jest.fn(async () => ({ status: "success" }));
jest.mock("@/services/apiClient", () => ({
  apiPost: (...a: unknown[]) => mockApiPost(...(a as [])),
  platformConfirm: async () => true,
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import { DriveModePicker } from "@/components/domain/DriveModePicker";
import { setActiveProfile } from "@/services/activeProfile";
import type { CoilStatus } from "@/types/domain";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const bobinler = (calisan: number[] = []): CoilStatus[] =>
  Array.from({ length: 7 }, (_, i) => ({
    id: i + 1, connected: true, running: calisan.includes(i + 1), frequencyHz: 0, dutyCycle: 0, magneticMt: 0,
    objectTemp: 0, ambientTemp: 0, currentA: 0, bipolarYetenek: i < 5, unipolarIstek: false, unipolar: false,
  }));

beforeEach(() => mockApiPost.mockClear());
afterEach(async () => { await act(async () => { await i18n.changeLanguage("tr"); }); });

test("KRITIK: seans DIŞI sürüşte not 'karta anında uygulanır' görünür ve kip değişikliği SERBEST (istek gider)", async () => {
  const u = render(<DriveModePicker coils={bobinler([2])} stmConnected />);
  expect(u.getByText(T("kontrol.surus.seansDisiAninda"))).toBeTruthy();
  expect(T("kontrol.surus.seansDisiAninda")).not.toBe("kontrol.surus.seansDisiAninda");
  await act(async () => { fireEvent.press(u.getByLabelText(T("kontrol.surus.hepsiUnipolarEtiketi"))); });
  expect(mockApiPost).toHaveBeenCalledTimes(1);
});

test("KARŞIT: seans sürerken kilit KALIR (not yok, kilit metni var, istek gitmez) · sürüş yokken not yok", async () => {
  const seansta = render(<DriveModePicker coils={bobinler([2])} stmConnected disabled />);
  expect(seansta.queryByText(T("kontrol.surus.seansDisiAninda"))).toBeNull();
  expect(seansta.getByText(T("kontrol.surus.seansKilitli"))).toBeTruthy();
  await act(async () => { fireEvent.press(seansta.getByLabelText(T("kontrol.surus.hepsiUnipolarEtiketi"))); });
  expect(mockApiPost).not.toHaveBeenCalled();
  seansta.unmount();
  const bos = render(<DriveModePicker coils={bobinler()} stmConnected />);
  expect(bos.queryByText(T("kontrol.surus.seansDisiAninda"))).toBeNull();
});

test("KRİTİK (GD-6): araştırmada iki not da «deney» der, kilit aynı kalır", async () => {
  const clear = setActiveProfile("researcher");
  const locked = render(<DriveModePicker coils={bobinler([2])} stmConnected disabled />);
  expect(locked.getByText("Deney sürerken sürüş kipi değiştirilemez — yeni kip için deneyi durdurup yeniden başlatın.")).toBeTruthy();
  await act(async () => { fireEvent.press(locked.getByLabelText(T("kontrol.surus.hepsiUnipolarEtiketi"))); });
  expect(mockApiPost).not.toHaveBeenCalled();
  locked.unmount();
  const free = render(<DriveModePicker coils={bobinler([2])} stmConnected />);
  expect(free.getByText("Deney dışı sürüş: kip değişikliği karta anında uygulanır.")).toBeTruthy();
  clear();
});

test("EN: not İngilizce", async () => {
  await act(async () => { await i18n.changeLanguage("en"); });
  const u = render(<DriveModePicker coils={bobinler([1])} stmConnected />);
  expect(u.getByText("Driving outside a session: a mode change is applied to the board immediately.")).toBeTruthy();
});
