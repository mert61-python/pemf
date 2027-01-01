// Author: mertaygn, cglrgrkn
/**
 * YT-23 · GEÇ GELEN VERİ: kişi «Değerlendir»e basıp hemen Geçmiş'e geçince kayıt sonradan yazılıyor, açık duran liste 30 sn «Henüz sonuç yok» diyordu.
 * Kayıt gelince liste kendiliğinden tamamlanır; açık ayrıntı, seçim ve süzgeç bozulmaz, silinen kayıt geri gelmez, kapalı ekran istek atmaz.
 */
const mockApiGet = jest.fn();
const mockApiPost = jest.fn(async (..._a: unknown[]): Promise<unknown> => ({ status: "success" }));
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a), apiPost: (...a: unknown[]) => mockApiPost(...a), platformConfirm: jest.fn(async () => true),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [] }) }));
let mockMode = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMode, isExpert: mockMode === "veterinarian", isResearcher: mockMode === "researcher" }),
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";
import { announceAnalysisSaved } from "@/services/analysisSaved";

const record = (id: number, name: string) => ({
  id, created_at: "2026-12-21T11:53:00", mode: mockMode, module_id: "landmark", module_label: "FGS", patient_name: name, operator_email: "a@x.com", input_type: "image",
  confidence: 0.8, result_summary: `özet ${id}`, result_detail: {}, review_history_count: 0,
});
type Answer = { status: string; data: unknown };
let answers: ((a: Answer) => void)[] = [];
const reads = () => mockApiGet.mock.calls.filter((c) => String(c[0]).startsWith("/ai/log?")).length;
const answer = (data: unknown, status = "success") => act(async () => { answers.shift()!({ status, data }); });
const saved = () => act(async () => { announceAnalysisSaved(); });
const shown = (u: ReturnType<typeof render>) => ["Pamuk", "Tekir", "Duman"].filter((ad) => u.queryAllByText(new RegExp(ad)).length > 0);

beforeEach(() => {
  mockMode = "veterinarian";
  answers = [];
  mockApiPost.mockClear();
  mockApiGet.mockReset().mockImplementation((path: string, fallback: unknown) =>
    (String(path).startsWith("/ai/log?") ? new Promise((r) => { answers.push(r); }) : Promise.resolve(fallback)));
});

it.each(["veterinarian", "researcher", "pet_owner"])("KRİTİK SIRA (%s): liste boş açıldı, kayıt sonra yazıldı → kendiliğinden görünür", async (mode) => {
  mockMode = mode;
  const u = render(<AiHistoryScreen />);
  await answer([]);
  expect([reads(), shown(u)]).toEqual([1, []]);
  await saved();
  await answer([record(5, "Pamuk")]);
  expect([reads(), shown(u)]).toEqual([2, ["Pamuk"]]);
});

it("KRİTİK SIRA: kayıt liste okunurken yazıldı → okuma bitince bir kez daha bakılır, iki haber tek bakıştır", async () => {
  const u = render(<AiHistoryScreen />);
  await saved();
  await saved();
  expect(reads()).toBe(1);
  await answer([]); // kayıttan önceki görüntü
  expect(reads()).toBe(2);
  await saved(); // bakış sürerken bir kayıt daha
  await answer([record(5, "Pamuk")]);
  expect(reads()).toBe(3);
  await answer([record(6, "Tekir"), record(5, "Pamuk")]);
  expect([reads(), shown(u), u.getAllByText(/Pamuk/).length]).toEqual([3, ["Pamuk", "Tekir"], 1]);
});

it("KRİTİK: bakış sırasında silinen kayıt geri gelmez; açık ayrıntı açık kalır, yükleniyor iskeleti çizilmez", async () => {
  const u = render(<AiHistoryScreen />);
  await answer([record(5, "Pamuk"), record(4, "Tekir")]);
  await act(async () => { fireEvent.press(u.getByText(/Tekir/)); });
  const before = u.getAllByText(/özet 4/).length;
  await saved();
  expect([shown(u), u.getAllByText(/özet 4/).length]).toEqual([["Pamuk", "Tekir"], before]);
  await act(async () => { fireEvent.press(u.getByTestId("ai-diger-5")); });
  await act(async () => { fireEvent.press(u.getAllByRole("menuitem")[0]); });
  const deleted = mockApiPost.mock.calls.filter((c) => c[0] === "/ai/log/delete").length;
  await answer([record(6, "Duman"), record(5, "Pamuk"), record(4, "Tekir")]);
  expect([deleted, shown(u), u.getAllByText(/özet 4/).length]).toEqual([1, ["Tekir", "Duman"], before]);
});

it("okunamayan liste kayıt gelince açılır; bakış başarısızsa liste olduğu gibi kalır", async () => {
  const u = render(<AiHistoryScreen />);
  await answer([], "error");
  await saved();
  await answer([record(5, "Pamuk")]);
  expect(shown(u)).toEqual(["Pamuk"]);
  await saved();
  await answer([], "error");
  expect(shown(u)).toEqual(["Pamuk"]);
});

it("KARŞIT: kapanan ekran istek atmaz, okuma sürerken kapansa da", async () => {
  const u = render(<AiHistoryScreen />);
  await saved();
  u.unmount();
  await answer([]);
  await saved();
  expect(reads()).toBe(1);
});
