/**
 * GK6a YENİ-A3 — "Bobin 2 tek yönlü (Unipolar) sürüşe alındı — bir sonraki başlatmada uygulanır." yazısı, kart kipi uyguladıktan sonra
 * da duruyordu. Yazı bir SÖZDÜR: sürüş başlayıp kart o bobinde seçilen kipi bildirince kalkar; kart eski kipteyse ya da bildirmediyse durur.
 * GERÇEK: DriveModePicker. SAHTE: apiClient (ağ, onay penceresi).
 */
let mockYanit: unknown = { status: "success" };
jest.mock("@/services/apiClient", () => ({
  apiPost: async () => mockYanit,
  platformConfirm: async () => true,
}));

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { DriveModePicker } from "@/components/domain/DriveModePicker";
import type { CoilStatus } from "@/types/domain";

const SOZ = /bir sonraki başlatmada uygulanır/;
type Kip = boolean | undefined;
/** `kart`: kartın bildirdiği kip · `istek`: sunucudaki kayıtlı seçim (true = tek yönlü). Verilmeyen bobinler çift yönlü ve eşleşik. */
const bobinler = (surus: boolean, kart: Record<number, Kip>, istek: Record<number, boolean> = {}): CoilStatus[] =>
  Array.from({ length: 7 }, (_, i) => ({
    id: i + 1, connected: true, running: surus && i < 5, frequencyHz: 0, dutyCycle: 0, magneticMt: 0, objectTemp: 0,
    ambientTemp: 0, currentA: 0, bipolarYetenek: i < 5, unipolarIstek: istek[i + 1] ?? i >= 5,
    unipolar: i + 1 in kart ? kart[i + 1] : i >= 5,
  }));
const kutu = (id: number) => screen.getByLabelText(new RegExp(`^Bobin ${id},`));
const ciz = (c: CoilStatus[]) => <DriveModePicker coils={c} stmConnected />;
const bas = async (id: number) => { await act(async () => { fireEvent.press(kutu(id)); }); };

beforeEach(() => { mockYanit = { status: "success" }; });

test("KRITIK: sürüş başlar, kart hâlâ eski kipte → yazı durur; kart seçilen kipi SONRADAN bildirince kalkar ve sürüş bitince geri gelmez", async () => {
  const u = render(ciz(bobinler(false, {})));
  await bas(2);
  expect(screen.getByText(/Bobin 2 tek yönlü/)).toHaveTextContent(SOZ);
  u.rerender(ciz(bobinler(true, {}, { 2: true })));
  expect(screen.getByText(SOZ)).toBeTruthy();
  u.rerender(ciz(bobinler(true, { 2: true }, { 2: true })));
  expect(screen.queryByText(SOZ)).toBeNull();
  u.rerender(ciz(bobinler(false, { 2: true }, { 2: true })));
  expect(screen.queryByText(SOZ)).toBeNull();
});

test("KARŞIT: kart kipi bildirmiyorsa (eski kart yazılımı) sürüş sırasında yazı durur", async () => {
  const u = render(ciz(bobinler(false, { 2: undefined })));
  await bas(2);
  u.rerender(ciz(bobinler(true, { 2: undefined }, { 2: true })));
  expect(screen.getByText(SOZ)).toBeTruthy();
});

test("KARŞIT: sürüş yokken kartın son bildirdiği kip seçimle aynı olsa da yazı durur (kart seçimi henüz almadı)", async () => {
  const u = render(ciz(bobinler(false, { 2: true })));
  await bas(2);
  u.rerender(ciz(bobinler(false, { 2: true }, { 2: true })));
  expect(screen.getByText(SOZ)).toBeTruthy();
});

test("birden çok bobin değiştiyse hepsi uygulanınca kalkar; değişmeyen bir bobinin farkı yazıyı tutmaz", async () => {
  const u = render(ciz(bobinler(false, {})));
  await act(async () => { fireEvent.press(screen.getByLabelText("Tüm bobinleri unipolar sür")); });
  const hepsi = { 1: true, 2: true, 3: true, 4: true, 5: true };
  u.rerender(ciz(bobinler(true, { 1: true, 2: true }, hepsi)));
  expect(screen.getByText(SOZ)).toBeTruthy();
  u.rerender(ciz(bobinler(true, hepsi, hepsi)));
  expect(screen.queryByText(SOZ)).toBeNull();

  u.rerender(ciz(bobinler(false, hepsi, hepsi)));
  await bas(3);
  u.rerender(ciz(bobinler(true, { ...hepsi, 1: false, 3: false }, { ...hepsi, 3: false })));
  expect(screen.queryByText(SOZ)).toBeNull();
});

test("KARŞIT: gönderilemeyen seçimin uyarısı sürüş başlayınca kalkmaz", async () => {
  mockYanit = null;
  const u = render(ciz(bobinler(false, {})));
  await bas(2);
  const uyari = screen.getByTestId("surus-kipi-sonuc").props.children as string;
  expect(uyari).not.toMatch(SOZ);
  u.rerender(ciz(bobinler(true, {}, {})));
  expect(screen.getByTestId("surus-kipi-sonuc")).toHaveTextContent(uyari);
});

test("KRITIK: sonuç basılan düğmelerin ÜSTÜNDE yazar; altta kalınca kısa ekranda görünmüyordu (YE-9 ile aynı kusur)", async () => {
  const u = render(ciz(bobinler(false, {})));
  await act(async () => { fireEvent.press(screen.getByLabelText("Tüm bobinleri unipolar sür")); });
  const drawn = JSON.stringify(u.toJSON());
  const [result, button] = ["surus-kipi-sonuc", "Tüm bobinleri unipolar sür"].map((x) => drawn.indexOf(x));
  expect(result).toBeGreaterThan(0);
  expect(result).toBeLessThan(button);
});
