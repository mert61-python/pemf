// Author: mertaygn, cglrgrkn
/**
 * BG61 — aynı yapay zekâ kaydı üç profilde açılır; profil gerçek sağlayıcıdan seçilir (`UserModeProvider.setUserMode`).
 *  · Araştırma: "Araştırmacı onayladı", "Doğru sonuç / düzeltme", "Karar araştırmacınındır." — hekim / teşhis / klinik geçmez.
 *  · Ev sahibi: değerlendirme alanı hiç yok; hekim kararı varsa listede yalnız rozeti durur ("Hekim onayladı").
 *  · Veteriner: metinler aynen.
 */
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  ...jest.requireActual("@/services/apiClient"),
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(async () => ({ status: "success" })),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [] }) }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";

import { UserModeProvider, useUserMode, type UserMode } from "@/context/UserModeContext";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const record = (id: number, status: string) => ({
  id, created_at: "2026-12-21T11:53:00", mode: "researcher", module_id: "cell_scratch", module_label: `Modül${id}`,
  patient_name: "C2", operator_email: "a@x.com", input_type: "image", result_summary: `özet-${id}`, review_status: status,
  review_note: "", review_history_count: status ? 1 : 0,
});
const EARLIER = [{ status: "corrected", note: "", reviewed_by: "a@x.com", reviewed_at: "2026-12-21T12:00:00" }];

let choose: (m: UserMode) => void = () => undefined;
function Screen() {
  const { userMode, setUserMode } = useUserMode();
  choose = setUserMode;
  return userMode ? <AiHistoryScreen /> : null;
}
type View = ReturnType<typeof render>;
const open = async (u: View, id: number) => {
  await act(async () => { fireEvent.press(u.getByLabelText(T("ai.gecmis.kayitEtiketi", { ad: `Modül${id}`, acik: "" }))); });
};
/** Profil seçilir, onaylı ve değerlendirilmemiş kayıt sırayla açılır; "Düzelt" formu dahil görünen her şey. */
async function everythingShown(u: View, profile: UserMode): Promise<string> {
  await act(async () => { choose(profile); });
  await act(async () => undefined);
  const parts: string[] = [];
  for (const id of [1, 2]) {
    await open(u, id);
    parts.push(JSON.stringify(u.toJSON()));
    const correct = u.queryAllByLabelText(T("ai.pro.degerlendirme.duzeltEtiket"));
    if (correct.length > 0) {
      await act(async () => { fireEvent.press(correct[0]); });
      parts.push(JSON.stringify(u.toJSON()));
    }
  }
  await act(async () => { choose(null); });
  return parts.join("\n");
}

const WORDS = {
  tr: {
    research: ["Araştırmacı onayladı", "Araştırmacı düzeltti", "Doğru sonuç / düzeltme", "Karar araştırmacınındır."],
    clinical: ["Hekim onayladı", "Hekim düzeltti", "Doğru teşhis / düzeltme", "Klinik karar hekimindir."],
    anyClinical: /hekim|teşhis|klinik/i,
  },
  en: {
    research: ["Researcher approved", "Researcher corrected", "Correct result / correction", "The decision belongs to the researcher."],
    clinical: ["Veterinarian approved", "Veterinarian corrected", "Correct diagnosis / correction", "The clinical decision belongs to the veterinarian."],
    anyClinical: /veterinar|diagnos|clinic/i,
  },
} as const;
const setLanguage = async (d: "tr" | "en") => { __bayrakTestiAyarla(d === "en" ? true : null); await act(async () => { await i18n.changeLanguage(d); }); };
afterEach(() => setLanguage("tr"));

it.each(["tr", "en"] as const)("KRİTİK (%s): değerlendirme sözleri seçilen profile göre yazılır; profil değişince eskisi kalmaz", async (d) => {
  await setLanguage(d);
  mockApiGet.mockImplementation(async (path: string, fallback: unknown) => (
    /\/ai\/log\/\d+/.test(String(path)) ? { status: "success", data: { review_history: EARLIER } }
      : String(path).startsWith("/ai/log") ? { status: "success", data: [record(1, "approved"), record(2, "")] } : fallback));
  const u = render(<UserModeProvider><Screen /></UserModeProvider>);
  const w = WORDS[d];
  const has = (text: string, list: readonly string[]) => list.filter((x) => text.includes(x));

  const vet = await everythingShown(u, "veterinarian");
  expect(has(vet, w.clinical)).toEqual(w.clinical);
  expect(has(vet, w.research)).toEqual([]);

  const research = await everythingShown(u, "researcher");
  expect(has(research, w.research)).toEqual(w.research);
  expect(research).not.toMatch(w.anyClinical);

  const owner = await everythingShown(u, "pet_owner");
  expect(has(owner, w.clinical)).toEqual([w.clinical[0]]); // yalnız rozet: hekimin verdiği karar
  expect(has(owner, w.research)).toEqual([]);

  expect(has(await everythingShown(u, "veterinarian"), w.research)).toEqual([]);
});
