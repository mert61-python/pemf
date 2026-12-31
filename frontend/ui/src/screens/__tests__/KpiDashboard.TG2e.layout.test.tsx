// Author: mertaygn, cglrgrkn
/**
 * TG2e · Raporlar (tasarım s. 60, 148, 167) — düzen ve GEÇ GELEN VERİ:
 *  - sayılar gelene dek "…"; okunamazsa "—" ve nedeni + "Tekrar Dene" (0 yazılmaz); okunamayan YENİLEME eldeki sayıyı silmez;
 *  - bağlantı gelince, seans bitince ve profil değişince sayılar kendiliğinden yenilenir; geç kalan eski yanıt yenisini ezmez;
 *  - telefonda bobinler "Bağlı bobin 7 / 7" satırının altında açılır, bilgisayarda hep açıktır.
 */
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockApiGet(...a) }));
const mockCanli = { wsConnected: true, connectionQuality: "live", aktif: false, coils: [] as unknown[] };
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { coils: mockCanli.coils, activeTreatment: { isActive: mockCanli.aktif } }, sensorHistory: {},
    wsConnected: mockCanli.wsConnected, connectionQuality: mockCanli.connectionQuality,
  }),
}));
let mockProfil = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockProfil }) }));

import { act, fireEvent, render } from "@testing-library/react-native";
import { setWindow } from "@/components/domain/__tests__/windowSize";
import { KpiDashboardScreen } from "@/screens/KpiDashboardScreen";

const OZET = (n: number) => ({ totalSessions: n, completedSessions: n, stoppedSessions: 0, avgDurationMin: 10, last7Days: [{ date: "2026-12-26", count: n }], modeDistribution: { Manuel: n } });
const bobinler = Array.from({ length: 7 }, (_, i) => ({ id: i + 1, connected: true, running: false, objectTemp: 0, magneticMt: 0, currentA: 0, frequencyHz: 0, measuredFields: [] }));
const bekle = () => act(async () => {});
type Ekran = ReturnType<typeof render>;
const yenile = async (u: Ekran) => { u.rerender(<KpiDashboardScreen />); await bekle(); };

beforeEach(() => {
  mockApiGet.mockReset().mockResolvedValue(null);
  Object.assign(mockCanli, { wsConnected: true, connectionQuality: "live", aktif: false, coils: bobinler });
  mockProfil = "veterinarian";
  setWindow(1280);
});
afterEach(() => setWindow(750, 1334, 2));

it("beklerken '…' ve yer tutucu; 'Henüz seans yok' denmez", async () => {
  let coz!: (v: unknown) => void;
  mockApiGet.mockReturnValue(new Promise((r) => { coz = r; }));
  const u = render(<KpiDashboardScreen />);
  expect(u.getByLabelText("Toplam seans: …")).toBeTruthy();
  expect(u.getByLabelText("Ort. süre: …")).toBeTruthy();
  expect(u.getAllByLabelText("Yükleniyor…")).toHaveLength(2);
  expect(u.queryByText(/Henüz seans yok/)).toBeNull();
  await act(async () => { coz(OZET(3)); });
  expect(u.getByLabelText("Toplam seans: 3")).toBeTruthy();
  expect(u.queryByLabelText("Yükleniyor…")).toBeNull();
});

it("KRİTİK: iki kaynak da okunamazsa 0 YAZILMAZ — '—', neden ve 'Tekrar Dene'; basınca yeniden sorar", async () => {
  const u = render(<KpiDashboardScreen />);
  await bekle();
  expect(u.getByLabelText("Toplam seans: —")).toBeTruthy();
  expect(u.getByLabelText("Tamamlanma: —")).toBeTruthy();
  expect(u.getByText("Rapor sayıları okunamadı. Cihaz bağlantısını kontrol edip yeniden deneyin.")).toBeTruthy();
  expect(u.queryByTestId("report-days")).toBeNull();
  expect(u.queryByTestId("report-modes")).toBeNull();
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/kpi/summary" ? OZET(5) : null));
  await act(async () => { fireEvent.press(u.getByText("Tekrar Dene")); });
  expect(u.getByLabelText("Toplam seans: 5")).toBeTruthy();
  expect(u.queryByTestId("report-failed")).toBeNull();
});

it("KRİTİK GEÇ GELEN VERİ: bağlantı gelince, seans bitince ve profil değişince sayılar yenilenir", async () => {
  mockCanli.wsConnected = false;
  const u = render(<KpiDashboardScreen />);
  await bekle();
  expect(u.getByTestId("report-failed")).toBeTruthy();
  let n = 5;
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/kpi/summary" ? OZET(n) : null));
  mockCanli.wsConnected = true;
  await yenile(u);
  expect(u.getByLabelText("Toplam seans: 5")).toBeTruthy();
  mockCanli.aktif = true;
  await yenile(u);
  n = 6;
  mockCanli.aktif = false;
  await yenile(u);
  expect(u.getByLabelText("Toplam seans: 6")).toBeTruthy();
  n = 2;
  mockProfil = "researcher";
  await yenile(u);
  expect(u.getByLabelText("Toplam deney: 2")).toBeTruthy();
});

it("okunamayan yenileme eldeki sayıyı SİLMEZ, uyarır; geç kalan eski yanıt yenisini ezmez", async () => {
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/kpi/summary" ? OZET(5) : null));
  const u = render(<KpiDashboardScreen />);
  await bekle();
  let gec!: (v: unknown) => void;
  mockApiGet.mockReturnValue(new Promise((r) => { gec = r; }));
  mockCanli.aktif = true;
  await yenile(u); // bu isteğin yanıtı geç kalacak
  mockApiGet.mockReset().mockResolvedValue(null);
  mockCanli.aktif = false;
  await yenile(u);
  expect(u.getByLabelText("Toplam seans: 5")).toBeTruthy();
  expect(u.getByTestId("report-days")).toBeTruthy();
  expect(u.getByTestId("report-failed")).toBeTruthy();
  await act(async () => { gec(OZET(99)); });
  expect(u.queryByLabelText("Toplam seans: 99")).toBeNull();
});

it("yedek kaynak durdurulanı bilmez: '—' (0 değil); dağılımlar 'Veri Yok'", async () => {
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/history/statistics" ? { total_sessions: 4, completed_sessions: 2 } : null));
  const u = render(<KpiDashboardScreen />);
  await bekle();
  await bekle();
  expect(u.getByLabelText("Durdurulan / iptal: —")).toBeTruthy();
  expect(u.getByLabelText("Tamamlanma: %50")).toBeTruthy();
  expect(u.getAllByText("Veri Yok")).toHaveLength(2);
});

it("hiç seans yok (s. 167): sayılar 0, oran '—', dağılım 'Henüz seans yok'; araştırmada 'Henüz deney yok'", async () => {
  mockApiGet.mockResolvedValue({ ...OZET(0), modeDistribution: {} });
  const u = render(<KpiDashboardScreen />);
  await bekle();
  expect(u.getByLabelText("Toplam seans: 0")).toBeTruthy();
  expect(u.getByLabelText("Tamamlanma: —")).toBeTruthy();
  expect(u.getByLabelText("26.12.2026: 0 seans")).toBeTruthy();
  expect(u.getByText("Henüz seans yok; ilk seanstan sonra burada görünür.")).toBeTruthy();
  mockProfil = "researcher";
  await yenile(u);
  expect(u.getByText("Henüz deney yok; ilk deneyden sonra burada görünür.")).toBeTruthy();
});

it("bilgisayarda bobin tablosu açık durur ve ölçüm notu sağda; büyük yazıda durum adın altına iner", async () => {
  const u = render(<KpiDashboardScreen />);
  await bekle();
  expect(u.getByText("Bobinler")).toBeTruthy();
  expect(u.getByText("Durum", { includeHiddenElements: true })).toBeTruthy();
  expect(u.queryByTestId("report-connected")).toBeNull();
  expect(u.getByTestId("report-no-reading")).toBeTruthy();
  u.unmount();
  setWindow(1280, 900, 1.3);
  const buyuk = render(<KpiDashboardScreen />);
  await bekle();
  expect(buyuk.queryByText("Durum", { includeHiddenElements: true })).toBeNull();
  expect(buyuk.getByTestId("report-coil-7")).toBeTruthy();
});

it("telefonda bobinler 'Bağlı bobin 7 / 7' satırına basınca açılır; liste yoksa satır basılmaz", async () => {
  setWindow(390);
  const u = render(<KpiDashboardScreen />);
  await bekle();
  const satir = () => u.getByTestId("report-connected");
  expect(satir().props.accessibilityState).toEqual({ expanded: false });
  expect(satir().props.accessibilityLabel).toBe("Bağlı bobin: 7 / 7");
  expect(u.queryByTestId("report-coil-1")).toBeNull();
  expect(u.queryByTestId("report-no-reading")).toBeNull();
  await act(async () => { fireEvent.press(satir()); });
  expect(satir().props.accessibilityState).toEqual({ expanded: true });
  expect(u.getByTestId("report-coil-7")).toBeTruthy();
  expect(u.getByTestId("report-no-reading")).toBeTruthy();
  await act(async () => { fireEvent.press(satir()); });
  expect(u.queryByTestId("report-coil-1")).toBeNull();
  mockCanli.coils = [];
  mockCanli.connectionQuality = "offline";
  await yenile(u);
  expect(satir().props.accessibilityRole).toBeUndefined();
  expect(satir().props.accessibilityLabel).toBe("Bağlı bobin: 0 / 7");
});

it("süren seans toplamın yanında ayrı yazar ve tamamlanma oranını düşürmez; seans yokken yazmaz", async () => {
  mockApiGet.mockImplementation(async (path: string) => (path === "/kpi/summary" ? { ...OZET(5), completedSessions: 3, stoppedSessions: 1 } : null));
  const u = render(<KpiDashboardScreen />);
  await bekle();
  expect(u.getByLabelText("Toplam seans: 5 (1 sürüyor)")).toBeTruthy();
  expect(u.getByLabelText("Tamamlanma: %75")).toBeTruthy();
  mockApiGet.mockImplementation(async (path: string) => (path === "/kpi/summary" ? { ...OZET(1), completedSessions: 0 } : null));
  const first = render(<KpiDashboardScreen />);
  await bekle();
  expect(first.getByLabelText("Tamamlanma: —")).toBeTruthy(); // biten seans yokken oran uydurulmaz
});
