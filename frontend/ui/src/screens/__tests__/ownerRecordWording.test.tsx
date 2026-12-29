// Author: mertaygn, cglrgrkn
/**
 * GK6b BG42 · BG47 · BG43 — hayvan sahibi aynı kaydı her yerde aynı günlük sözlerle okur: Kedim'deki son sonuç, Geçmiş satırı, kayıt ayrıntısı,
 * ⋮ menüsü ve silme onayı. Uzman kısaltması (FGS), "hasta" ve sonuç yüzdesi geçmez. Hekim ve araştırmacı metinleri değişmez.
 * Ölçülen: satır "Ağrı puanı" derken silme onayı "Ağrı Analizi (FGS)", ayrıntı "Gastroenterit (%100)" yazıyordu.
 * Raporun (PDF) eşi: `backend/server/tests/test_owner_ai_pdf_plain_wording.py`.
 */
const mockApiGet = jest.fn();
const mockConfirm = jest.fn(async (..._a: unknown[]) => false);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: (...a: unknown[]) => mockConfirm(...a),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com" }) }));
let mockMode = "pet_owner";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, isExpert: mockMode === "veterinarian", isResearcher: mockMode === "researcher" }) }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";
import { sonAnalizOzeti } from "@/utils/lastResult";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const base = { created_at: "2026-12-21T11:53:00", patient_name: "Mia", operator_email: "a@x.com", input_type: "image" };
const RECORDS = [
  { ...base, id: 1, module_id: "landmark", module_label: "Ağrı Analizi (FGS)", confidence: 0.93, result_summary: "FGS 4/10 (Orta ağrı)", result_detail: { fgs_total: 4, detected: true, nokta_gorunurlugu_dogrulanmadi: true } },
  { ...base, id: 2, module_id: "cat_sound", module_label: "Duygu Sınıflandırma (%)", confidence: 0.91, result_summary: "Mutlu %91", result_detail: { top_1_class: "Happy" } },
  { ...base, id: 3, module_id: "disease", module_label: "Hasta Hastalık Tahmini", confidence: 1, result_summary: "Gastroenterit (%100)", result_detail: { results: [{ disease: "Gastroenteritis", probability: 1 }] } },
  { ...base, id: 4, module_id: "disease", module_label: "Hasta Hastalık Tahmini", confidence: 0.99, result_summary: "Yeni hastalık (%99,5)", result_detail: { results: [{ disease: "Yeni", probability: 0.995 }] } },
  { ...base, id: 5, module_id: "landmark", module_label: "Ağrı Analizi (FGS)", confidence: null, result_summary: "FGS 0/10", result_detail: { fgs_total: 0, detected: false } },
];
const NAMES: Record<string, string> = { landmark: "ai.hayvanSahibi.agriSkoru", cat_sound: "ai.modul.kediSesi.ad", disease: "ai.hayvanSahibi.belirtiKaydi" };
const everyday = (r: (typeof RECORDS)[number]): string => T(NAMES[r.module_id]);
/** "hastalık" serbest, "hasta / hastanın / hastayı" değil. */
const BANNED: Record<string, RegExp> = { tr: /FGS|\bhasta(?!l[ıi])|%\s?\d|\d\s?%/i, en: /FGS|\bpatients?\b|%\s?\d|\d\s?%/i };

/** Ekranda yazan ve ekran okuyucunun okuduğu her metin. */
function texts(node: unknown, out: string[] = []): string[] {
  if (typeof node === "string") out.push(node);
  else if (Array.isArray(node)) node.forEach((x) => texts(x, out));
  else if (node && typeof node === "object") {
    const { props, children } = node as { props?: Record<string, unknown>; children?: unknown };
    for (const k of ["accessibilityLabel", "accessibilityHint", "placeholder"]) if (typeof props?.[k] === "string") out.push(props[k] as string);
    texts(children, out);
  }
  return out;
}

/** Kaydın geçtiği dört yer sırayla açılır → okunan bütün metinler. */
async function read(record: (typeof RECORDS)[number]): Promise<string[]> {
  mockConfirm.mockClear();
  mockApiGet.mockImplementation(async (path: string, fallback: unknown) =>
    String(path).startsWith("/ai/log") ? { status: "success", data: [{ ...record, mode: mockMode }] } : fallback);
  const u = render(<AiHistoryScreen />);
  await act(async () => {});
  const seen = [sonAnalizOzeti({ ...record, mode: mockMode } as never, mockMode === "pet_owner") ?? "", ...texts(u.toJSON())];
  if (!u.queryByTestId(`ai-ayrinti-${record.id}`)) await act(async () => { fireEvent.press(u.getByTestId(`ai-ac-${record.id}`)); });
  expect(u.queryByTestId(`ai-ayrinti-${record.id}`)).not.toBeNull();
  seen.push(...texts(u.toJSON()));
  await act(async () => { fireEvent.press(u.getByTestId(`ai-diger-${record.id}`)); });
  seen.push(...texts(u.toJSON()));
  await act(async () => { fireEvent.press(u.getByLabelText(T("ai.gecmis.kaydiSilEtiketi", { ad: mockMode === "pet_owner" ? everyday(record) : record.module_label }))); });
  expect(mockConfirm).toHaveBeenCalledTimes(1);
  seen.push(...mockConfirm.mock.calls[0].filter((x): x is string => typeof x === "string"));
  u.unmount();
  return seen;
}
beforeEach(() => { mockMode = "pet_owner"; });
afterEach(async () => { await act(async () => { await i18n.changeLanguage("tr"); }); });

it.each(["tr", "en"])("KRİTİK (%s): hayvan sahibinde Kedim, Geçmiş satırı, ayrıntı, menü ve silme onayında FGS, 'hasta' ve yüzde yok", async (lang) => {
  await act(async () => { await i18n.changeLanguage(lang); });
  for (const record of RECORDS) {
    // Sunucu adı isteğin dilinde verir; ekran kendi sözlüğünden yazdığı için gelen ad ne olursa olsun günlük addır.
    const seen = await read(record);
    expect(seen.length).toBeGreaterThan(20);
    expect({ id: record.id, wrong: [...new Set(seen.filter((x) => BANNED[lang].test(x)))] }).toEqual({ id: record.id, wrong: [] });
  }
});

it("KRİTİK: satırın ve düğmelerin ekran okuyucu adı da günlük addır; silme onayı aynı adı söyler", async () => {
  for (const record of RECORDS) {
    const seen = await read(record);
    const ad = everyday(record);
    for (const label of [T("ai.gecmis.paylasEtiketi", { ad }), T("ai.gecmis.kaydiSilEtiketi", { ad })]) expect(seen).toContain(label);
    expect(mockConfirm.mock.calls[0].join(" ")).toContain(`${ad} · Mia`);
  }
});

it("süzgeç menüsü ve seçilenler listesi günlük adı yazar; süzgeç o adla süzer; özeti olmayan kayıtta Kedim adı yazar", async () => {
  mockApiGet.mockImplementation(async (path: string, fallback: unknown) =>
    String(path).startsWith("/ai/log") ? { status: "success", data: [RECORDS[0], RECORDS[1]].map((x) => ({ ...x, mode: mockMode })) } : fallback);
  const u = render(<AiHistoryScreen />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByTestId("ai-suzgec")); });
  expect(texts(u.toJSON()).filter((x) => BANNED.tr.test(x))).toEqual([]);
  await act(async () => { fireEvent.press(u.getByLabelText(T("ai.gecmis.filtreEtiketi", { label: "Ağrı puanı" }))); });
  expect([u.queryByTestId("ai-satir-1"), u.queryByTestId("ai-satir-2")].map((x) => x !== null)).toEqual([true, false]);
  await act(async () => { fireEvent.press(u.getByTestId("ai-suzgec")); });
  await act(async () => { fireEvent.press(u.getByTestId("ai-secim-kipi")); });
  await act(async () => { fireEvent.press(u.getByTestId("ai-secim-1")); });
  expect(texts(u.toJSON()).filter((x) => BANNED.tr.test(x))).toEqual([]);
  expect(sonAnalizOzeti({ ...RECORDS[0], result_summary: "", result_detail: null } as never, true)).toBe("21.12.2026 · Ağrı puanı");
  expect(sonAnalizOzeti({ ...RECORDS[0], result_summary: "", result_detail: null } as never)).toBe("21.12.2026 · Ağrı Analizi (FGS)");
});

it.each(["veterinarian", "researcher"])("KARŞIT (%s): uzman adı ve yüzdeli sonuç aynen", async (mode) => {
  mockMode = mode;
  const pain = (await read(RECORDS[0])).join("\n");
  expect(pain).toContain("Ağrı Analizi (FGS)");
  expect(mockConfirm.mock.calls[0].join(" ")).toContain("Ağrı Analizi (FGS) · Mia");
  const disease = (await read(RECORDS[2])).join("\n");
  expect([disease.includes("Gastroenterit (%100)"), disease.includes("Hasta Hastalık Tahmini")]).toEqual([true, true]);
});

it("BG43: belirti ekranının ipucu hayvan sahibine kendi hayvanının kaydını söyler (TR + EN)", () => {
  expect(T("ai.hastalik.ipucuKayitSahip")).toBe("Yaş ve kilo hayvanınızın kaydından gelir");
  expect(T("ai.hastalik.ipucuKayitSahip", { lng: "en" })).toBe("Age and weight come from your pet's record");
});
