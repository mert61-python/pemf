// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 göz: köpeğin sonucunda «Paşa (Köpek) için sonucu geçerli saymayın» yazıyordu, Geçmiş'te aynı kayıt uyarısız «Hafif rahatsızlık olabilir»
 * duruyordu. Satırda kısa, ayrıntıda tam uyarı. Kayıtta tür yazmaz, hayvanın kartından KİMLİKLE okunur: aynı adlı başka hayvanın türü karışmaz.
 */
let mockMode = "pet_owner", mockEmail = "a@x.com", mockOperators: unknown[] = [];
const mockGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a), apiPost: jest.fn(async () => null), platformConfirm: jest.fn(async () => true), platformAlert: jest.fn(),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: mockEmail, operators: mockOperators }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, isExpert: mockMode === "veterinarian", isResearcher: false }) }));

import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";

const record = (id: number, name: string, uuid: string, module_id = "landmark") => ({
  id, created_at: "2027-01-01 13:53:00", mode: mockMode, module_id, module_label: "Ağrı Analizi (FGS)", patient_name: name, patient_uuid: uuid,
  operator_email: "a@x.com", input_type: "image", result_summary: "FGS 2/10 (Hafif)", result_detail: { fgs_total: 2, detected: true }, confidence: null,
});
const PATIENTS = [{ id: "p-dog", name: "Paşa", species: "Köpek" }, { id: "p-cat", name: "Minnoş", species: "Kedi" }, { id: "p-cat2", name: "Paşa", species: "Kedi" }, { id: "p-none", name: "Duman", species: "" }];
let answerPatients: (v: unknown) => void;
const open = async () => {
  const data = [record(1, "Paşa", "p-dog"), record(2, "Minnoş", "p-cat"), record(3, "Paşa", "p-cat2"), record(4, "Duman", "p-none"), record(5, "Silinmiş", "p-gone"), record(6, "Paşa", "")];
  mockGet.mockReset().mockImplementation((path: string, fallback: unknown) =>
    (path === "/patients" ? new Promise((done) => { answerPatients = done; }) : Promise.resolve(path.startsWith("/ai/log") ? { status: "success", data } : fallback)));
  const u = render(<AiHistoryScreen />);
  await act(async () => {});
  return u;
};
type U = Awaited<ReturnType<typeof open>>;
const warned = (u: U, re: RegExp) => [1, 2, 3, 4, 5, 6].filter((id) => within(u.getByTestId(`ai-satir-${id}`)).queryAllByText(re).length > 0);
const arrive = (v: unknown) => act(async () => { answerPatients(v); });

afterEach(async () => { await act(async () => { await i18n.changeLanguage("tr"); }); });

it.each([
  ["pet_owner", "tr", /kediler için hazırlandı, Köpek için geçerli saymayın/, "Bu analiz kediler için hazırlandı. Paşa (Köpek) için sonucu geçerli saymayın."],
  ["pet_owner", "en", /made for cats, do not rely on it for Dog/, "This analysis is made for cats. Do not rely on its result for Paşa (Dog)."],
  ["veterinarian", "tr", /kediler için hazırlanan analiz \(Köpek\)/, "Bu analiz kediler için hazırlandı; hasta: Paşa (Köpek)."],
])("KRİTİK (%s, %s): yalnız köpeğin satırında kısa, ayrıntısında tam uyarı; tür geç gelirse o an eklenir", async (mode, lang, short, full) => {
  mockMode = mode;
  await act(async () => { await i18n.changeLanguage(lang); });
  const u = await open();
  expect(warned(u, short)).toEqual([]); // liste türü beklemez
  await arrive({ status: "success", data: PATIENTS });
  expect(warned(u, short)).toEqual([1]);
  await act(async () => { fireEvent.press(u.getByTestId("ai-ac-1")); });
  expect(within(u.getByTestId("ai-baska-tur-1")).getByText(full)).toBeTruthy();
});

it.each([["pet_owner", []], ["veterinarian", [1]]])("KRİTİK (%s): uç bütün kliniği döndürür; başka hesabın hayvanını yalnız hekim görür, türü de yalnız onda okunur", async (mode, ids) => {
  mockMode = mode as string;
  mockOperators = ["a@x.com", "baska@x.com"].map((email) => ({ email, display_name: "" }));
  try {
    const u = await open();
    await arrive({ status: "success", data: PATIENTS.map((p) => ({ ...p, operator_email: p.id === "p-dog" ? "baska@x.com" : "a@x.com" })) });
    expect(warned(u, /kediler için hazırlan/)).toEqual(ids);
  } finally { mockOperators = []; }
});

it("KRİTİK: kimlik değişince öncekinin hayvan kartları bırakılır, liste yeni kimlikle yeniden okunur", async () => {
  mockMode = "veterinarian";
  try {
    const u = await open();
    await arrive({ status: "success", data: PATIENTS });
    expect(warned(u, /kediler için hazırlan/)).toEqual([1]);
    mockEmail = "b@x.com";
    await act(async () => { u.rerender(<AiHistoryScreen />); });
    expect(mockGet.mock.calls.filter((c) => c[0] === "/patients")).toHaveLength(2);
    expect(u.queryAllByText(/kediler için hazırlan/)).toHaveLength(0);
  } finally { mockEmail = "a@x.com"; }
});

it("türü ya da kimliği boş kart uyarı üretmez; ekran kapandıktan sonra gelen liste yok sayılır", async () => {
  mockMode = "veterinarian";
  const u = await open();
  await arrive({ status: "success", data: [{ species: "Köpek" }, { id: "p-dog", species: null }, { id: "p-cat", species: "Köpek" }] });
  expect(warned(u, /kediler için hazırlan/)).toEqual([2]);
  const v = await open();
  v.unmount();
  const error = jest.spyOn(console, "error").mockImplementation(() => undefined);
  await arrive({ status: "success", data: PATIENTS });
  expect(error).not.toHaveBeenCalled();
  error.mockRestore();
});

it("KARŞIT: kedinin ayrıntısında uyarı yok; hayvanlar okunamazsa liste durur, yenilenince yeniden sorulur", async () => {
  mockMode = "pet_owner";
  const u = await open();
  await arrive(null);
  expect(warned(u, /geçerli saymayın/)).toEqual([]);
  await act(async () => { fireEvent.press(u.getByTestId("ai-ac-2")); });
  expect(u.queryByTestId("ai-ayrinti-2")).not.toBeNull();
  expect(u.queryByTestId("ai-baska-tur-2")).toBeNull();
  expect(mockGet.mock.calls.filter((c) => c[0] === "/patients")).toHaveLength(1);
});
