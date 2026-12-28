// Author: mertaygn, cglrgrkn
/**
 * BG91 · Y777 (3) — çıkışta «Durdur ve devam et»: kart bağlıyken olağan durdurma, doğrulanınca ACİL DURDUR YOK (cihaz kilitlenmez).
 * Doğrulanamazsa ya da kartın durumu bilinmiyorsa ACİL DURDUR "çıkışta" nedeniyle gider (A-59, Y55 AYNEN).
 * Olağan durdurmanın kendisi `exitStop.BG91` testinde; burada kapının seçimi.
 */
const mockSira: string[] = [];
let mockOlagan: () => Promise<boolean>;
jest.mock("@/services/exitStop", () => ({ stopForExit: () => { mockSira.push("olagan"); return mockOlagan(); } }));
jest.mock("@/services/emergencyStop", () => ({
  performEmergencyStop: async (kaynak?: string) => { mockSira.push(`acil:${kaynak}`); return { confirmed: true, kartReddetti: false }; },
}));
jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn(), platformConfirm: jest.fn(async () => { mockSira.push("onay"); return true; }) }));
let mockCanli: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCanli }));

import { renderHook } from "@testing-library/react-native";
import { useTeardownGuard } from "@/hooks/useTeardownGuard";

const kos = async (snapshot: Record<string, unknown>, donanimBelirsiz = false) => {
  mockCanli = { snapshot, donanimBelirsiz };
  return renderHook(() => useTeardownGuard()).result.current("Çıkış yapmak");
};
const SEANS = { coils: [{ id: 1, running: true }], activeTreatment: { isActive: true } };
beforeEach(() => { mockSira.length = 0; mockOlagan = async () => true; });

it("KRİTİK: kart bağlı + durduğu doğrulandı → devam edilir, ACİL DURDUR gönderilmez", async () => {
  await expect(kos({ ...SEANS, stm: "online" })).resolves.toBe(true);
  expect(mockSira).toEqual(["onay", "olagan"]);
});

it.each([
  ["doğrulanamadı", async () => false],
  ["beklenmeyen hata", async () => { throw new Error("x"); }],
])("KRİTİK: olağan durdurma %s → ACİL DURDUR 'çıkışta' nedeniyle gider", async (_ad, olagan) => {
  mockOlagan = olagan as () => Promise<boolean>;
  await expect(kos({ ...SEANS, stm: "online" })).resolves.toBe(true);
  expect(mockSira).toEqual(["onay", "olagan", "acil:exit"]);
});

it.each([
  ["kart bağlı değil", { ...SEANS, stm: "offline" }, false],
  ["kart hiç bildirilmedi", SEANS, false],
  ["durum belirsiz", { coils: [], activeTreatment: { isActive: false }, stm: "online" }, true],
])("KRİTİK (A-59 · Y55): %s → olağan durdurma denenmez, doğrudan ACİL DURDUR", async (_ad, snap, belirsiz) => {
  await expect(kos(snap, belirsiz)).resolves.toBe(true);
  expect(mockSira).toEqual(["onay", "acil:exit"]);
});
