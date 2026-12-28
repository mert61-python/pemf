// Author: mertaygn, cglrgrkn
/**
 * Son analizler. `/api/ai/log` bütün kliniğin kayıtlarını döndürür → süzme burada: hayvan seçiliyse yalnız onun kayıtları (aynı adlı ikinci
 * hayvan karışmaz), ev sahibi yalnız kendininkini, hayvansız liste herkeste yalnız kendi analizleri. Okunamazsa boş.
 */
const mockUser: { mode: { isExpert: boolean; isResearcher: boolean }; op: { operatorEmail: string; operators?: unknown[] } | null; session: { email?: string } | null } =
  { mode: { isExpert: true, isResearcher: false }, op: null, session: null };
const mockGet = jest.fn();
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockUser.mode }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => mockUser.op }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: mockUser.session }) }));
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockGet(...a) }));

import { act, renderHook } from "@testing-library/react-native";
import { latestPerModule, useRecentAnalyses, type RecentAnalysesQuery } from "@/hooks/useRecentAnalyses";

const ME = "dr@klinik.com";
const records = [
  { id: 1, patient_uuid: "p1", patient_name: "Pamuk", operator_email: ME },
  { id: 2, patient_uuid: "p1", patient_name: "Pamuk", operator_email: "baska@klinik.com" },
  { id: 3, patient_uuid: "p2", patient_name: "Pamuk", operator_email: ME }, // aynı adlı öteki hayvan
  { id: 4, patient_uuid: "", patient_name: "Pamuk", operator_email: "" }, // kimliksiz eski kayıt
  { id: 5, patient_uuid: "p3", patient_name: "Mia", operator_email: ME },
];
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
async function read(query: RecentAnalysesQuery) {
  const h = renderHook((q: RecentAnalysesQuery) => useRecentAnalyses(q), { initialProps: query });
  await settle();
  return h;
}
const ids = (list: { id?: number }[]) => list.map((k) => k.id);

beforeEach(() => {
  mockGet.mockReset().mockResolvedValue({ data: records });
  mockUser.mode = { isExpert: true, isResearcher: false };
  mockUser.op = { operatorEmail: ME, operators: [{}] };
  mockUser.session = { email: "ortak@klinik.com" };
});

it("hekim, seçili hayvan: kliniğin o hayvana ait bütün kayıtları; aynı adlı öteki hayvan ve kimliksiz eski kayıt yok", async () => {
  const { result } = await read({ patient: { id: "p1", name: "Pamuk" } });
  expect(ids(result.current)).toEqual([1, 2]);
  expect(mockGet).toHaveBeenCalledTimes(1);
  expect(mockGet).toHaveBeenCalledWith("/ai/log?limit=20&patient_name=Pamuk&patient_id=p1", null, { silent: true });
});

it("ad adreste kodlanır; kimliği olmayan hayvan adla aranır ve yalnız kimliksiz kayıtları görür", async () => {
  mockGet.mockResolvedValue({ data: [...records, { id: 6, patient_name: "Kara & Ak", operator_email: ME }] });
  const { result, rerender } = await read({ patient: { name: "Pamuk" } });
  expect(ids(result.current)).toEqual([4]);
  rerender({ patient: { name: "Kara & Ak" } });
  await settle();
  expect(mockGet).toHaveBeenLastCalledWith("/ai/log?limit=20&patient_name=Kara%20%26%20Ak", null, { silent: true });
  expect(ids(result.current)).toEqual([6]);
});

it("ev sahibi, seçili hayvan: başkasının kaydı görünmez", async () => {
  mockUser.mode = { isExpert: false, isResearcher: false };
  const { result } = await read({ patient: { id: "p1", name: "Pamuk" } });
  expect(ids(result.current)).toEqual([1]);
});

it("hayvansız liste (araştırma): bütün örnekler ama yalnız kendi analizleri (sahipsiz eski kayıt dahil)", async () => {
  mockUser.mode = { isExpert: false, isResearcher: true };
  const { result } = await read({});
  expect(mockGet).toHaveBeenCalledWith("/ai/log?limit=20", null, { silent: true });
  expect(ids(result.current)).toEqual([1, 3, 4, 5]);
});

it("ev sahibi, hayvansız: kayıtlı kullanıcılı cihazda sahipsiz kayıt görünmez; kullanıcısız cihazda oturumun e-postası geçerlidir", async () => {
  mockUser.mode = { isExpert: false, isResearcher: false };
  expect(ids((await read({})).result.current)).toEqual([1, 3, 5]);
  mockUser.op = null;
  mockUser.session = { email: ME.toUpperCase() };
  expect(ids((await read({ patient: null })).result.current)).toEqual([1, 3, 4, 5]);
  mockUser.session = null;
  expect(ids((await read({})).result.current)).toEqual([]);
});

it.each([null, {}, { data: null }, { data: "bozuk" }])("okunamadı ya da biçimi bozuk (%j) → boş", async (answer) => {
  mockGet.mockResolvedValue(answer);
  expect((await read({ patient: { id: "p1", name: "Pamuk" } })).result.current).toEqual([]);
});

it("hayvan değişince önceki hayvanın kayıtları hemen kalkar; geç gelen eski yanıt yeni hayvana yazılmaz", async () => {
  const answers: ((v: unknown) => void)[] = [];
  mockGet.mockImplementation(() => new Promise((r) => { answers.push(r); }));
  const { result, rerender } = await read({ patient: { id: "p1", name: "Pamuk" } });
  await act(async () => { answers[0]({ data: records }); });
  expect(ids(result.current)).toEqual([1, 2]);
  rerender({ patient: { id: "p2", name: "Pamuk" } });
  expect(result.current).toEqual([]);
  rerender({ patient: { id: "p3", name: "Mia" } });
  await act(async () => { answers[2]({ data: records }); });
  await act(async () => { answers[1]({ data: records }); });
  expect(ids(result.current)).toEqual([5]);
});

it("modül başına en yeni kayıt, en çok istenen sayıda; eski kayıtta modül kimliği yoksa adı ayırır", () => {
  const list = [
    { id: 9, module_id: "landmark" }, { id: 8, module_id: "landmark" }, { id: 7, module_label: "Eski" }, { id: 6, module_label: "Eski" }, { id: 5 }, { id: 4 }, { id: 3, module_id: "termal" },
  ];
  expect(ids(latestPerModule(list, 10))).toEqual([9, 7, 5, 3]);
  expect(ids(latestPerModule(list, 2))).toEqual([9, 7]);
});
