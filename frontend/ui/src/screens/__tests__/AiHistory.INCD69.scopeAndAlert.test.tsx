// Author: mertaygn, cglrgrkn
/**
 * R243 D:G6a2 — INC-D-69 (6)(7) (erken inceleme D:G5b-4b PUI-6 / XS-3):
 * (6) 'Tüm Analiz Geçmişini Sil' düğmesinin yanındaki ipucu her kapsamda "sahipsiz kayıtlar dahil" diyordu; kayıtlı hekimli cihazda 'Benim' ve
 *     cihaz dışından 'Tüm Klinik' sahipsizleri SİLMEZ (backend `delete_ai_log_all`, LE1 S-LE.1). İpucu ile onay AYNI kapsamı söyler.
 * (7) Ev sahibinin geçmiş ayrıntısında "yüz noktalarının görünürlüğü bildirilmiyor" uyarısı yoktu (sonuç kartında var, D1.E09).
 */
const mockApiGet = jest.fn();
const mockOnay = jest.fn(async (..._a: unknown[]) => false);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: (...a: unknown[]) => mockOnay(...a),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
let mockOperatorler: { email: string }[] = [];
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: mockOperatorler }) }));
let mockKip = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockKip, isExpert: mockKip === "veterinarian", isResearcher: mockKip === "researcher" }),
}));
let mockCihaz = true;
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => mockCihaz }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";
import { profilSozlugu } from "@/utils/profileTerms";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const kayit = (ayrinti: unknown) => ({
  id: 9, created_at: "2026-12-21T11:53:00", mode: mockKip, module_id: "landmark", module_label: "FGS", patient_name: "Pamuk",
  operator_email: "a@x.com", input_type: "image", confidence: 0.8, result_summary: "FGS 1/10 (Ağrı yok)", result_detail: ayrinti,
  review_history_count: 0,
});
async function ekran(ayrinti: unknown = {}) {
  mockApiGet.mockImplementation(async (yol: string, fb: unknown) =>
    (String(yol).startsWith("/ai/log") ? { status: "success", data: [kayit(ayrinti)] } : fb));
  const u = render(<AiHistoryScreen />);
  await act(async () => {});
  return u;
}
beforeEach(() => { mockOperatorler = []; mockKip = "veterinarian"; mockCihaz = true; mockOnay.mockClear(); });

describe("INC-D-69 (6) — 'Tüm Analiz Geçmişini Sil' ipucu gerçek kapsamı söyler", () => {
  const BIR = [{ email: "a@x.com" }];
  it.each([
    ["hekim kayıtlı, 'Benim'", BIR, true, false, "ai.gecmis.kapsam.kendi", false],
    ["hekim kayıtlı değil, 'Benim'", [], true, false, "ai.gecmis.kapsam.kendiSahipsiz", true],
    ["hekim kayıtlı, cihaz dışından 'Tüm Klinik'", BIR, false, true, "ai.gecmis.kapsam.uzaktan", false],
    ["hekim kayıtlı, cihaz ekranında 'Tüm Klinik'", BIR, true, true, "ai.gecmis.kapsam.klinik", true],
    ["hekim kayıtlı değil, cihaz dışından 'Tüm Klinik'", [], false, true, "ai.gecmis.kapsam.klinik", true],
  ] as const)("KRİTİK: %s → ipucu = onaydaki kapsam", async (_ad, operatorler, cihaz, klinik, anahtar, sahipsizSilinir) => {
    mockOperatorler = [...operatorler];
    mockCihaz = cihaz;
    const u = await ekran();
    if (klinik) {
      const kucuk = profilSozlugu({ researcher: false }).tumKapsamKucuk;
      await act(async () => { fireEvent.press(u.getByLabelText(T("ai.gecmis.tumKapsamEtiketi", { tumKapsamKucuk: kucuk }))); });
    }
    await act(async () => { fireEvent.press(u.getByTestId("ai-secim-kipi")); });
    const kapsamMetni = T(anahtar);
    expect(u.queryByText(T("ai.gecmis.tumunuSilIpucu", { kapsamMetni }))).not.toBeNull();
    expect(T("ai.gecmis.tumunuSilIpucu", { kapsamMetni })).toContain(kapsamMetni);
    // Sahipsizlerin silinmediği kapsamda ipucu "sahipsiz kayıtlar dahil" DEMEZ.
    if (!sahipsizSilinir) expect(u.queryByText(/sahipsiz kayıtlar dahil/i)).toBeNull();
    await act(async () => { fireEvent.press(u.getByTestId("ai-gecmisi-sil")); });
    expect(mockOnay.mock.calls[0]).toEqual([T("ai.gecmis.gecmisiSilBaslik"), T("ai.gecmis.gecmisiSilGovde", { kapsamMetni }), T("ortak.sil"), { tehlikeli: true }]);
  });

  it("BG61: araştırmada cihaz dışından 'Tüm Ekip' ipucu da onayı da 'başka araştırmacıların' der", async () => {
    mockKip = "researcher"; mockOperatorler = [...BIR]; mockCihaz = false;
    const u = await ekran();
    await act(async () => { fireEvent.press(u.getByLabelText(T("ai.gecmis.tumKapsamEtiketi", { tumKapsamKucuk: profilSozlugu({ researcher: true }).tumKapsamKucuk }))); });
    await act(async () => { fireEvent.press(u.getByTestId("ai-secim-kipi")); });
    const kapsamMetni = T("ai.gecmis.kapsam.uzaktanDiger");
    expect(kapsamMetni).toContain("başka araştırmacıların");
    expect(u.queryByText(T("ai.gecmis.tumunuSilIpucu", { kapsamMetni }))).not.toBeNull();
    await act(async () => { fireEvent.press(u.getByTestId("ai-gecmisi-sil")); });
    expect(mockOnay.mock.calls[0][1]).toBe(T("ai.gecmis.gecmisiSilGovdeArastirma", { kapsamMetni }));
  });

  it("KRİTİK: ipucunun sabit bölümü 'sahipsiz / unowned' vaat etmez (TR + EN) — kapsamı yalnız `kapsamMetni` söyler", () => {
    for (const dil of ["tr", "en"]) {
      const ham = require(`@/i18n/${dil}/ai.json`).gecmis.tumunuSilIpucu as string;
      expect(ham).toContain("{{kapsamMetni}}");
      expect(ham).not.toMatch(/sahipsiz|unowned/i);
    }
  });
});

describe("INC-D-69 (7) — ev sahibi ayrıntısında yüz doğrulanamadı uyarısı", () => {
  const ac = async (ayrinti: unknown) => {
    const u = await ekran(ayrinti);
    await act(async () => { fireEvent.press(u.getByLabelText(T("ai.gecmis.kayitEtiketi", { ad: mockKip === "pet_owner" ? "Ağrı puanı" : "FGS", acik: "" }))); });
    expect(u.queryByTestId("ai-paylas-9")).not.toBeNull(); // ayrıntı açık
    return u;
  };
  it("KRİTİK: nokta görünürlüğü doğrulanmadıysa ev sahibi uyarıyı sonuç kartındaki metinle görür", async () => {
    mockKip = "pet_owner";
    const u = await ac({ nokta_gorunurlugu_dogrulanmadi: true });
    expect(u.getByTestId("ai-nokta-uyarisi-9").props.children).toBe(T("ai.hayvanSahibi.noktaUyarisi")); // BG42: günlük dil
  });
  it.each([["false", { nokta_gorunurlugu_dogrulanmadi: false }], ["alan yok", {}], ["ayrıntı yok", null], ["metin", "ham"]])(
    "KARŞIT: %s → uyarı YOK", async (_ad, ayrinti) => {
      mockKip = "pet_owner";
      expect((await ac(ayrinti)).queryByTestId("ai-nokta-uyarisi-9")).toBeNull();
    });
  it("KARŞIT: veterinerde ayrı uyarı satırı YOK (teknik ayrıntı satırı AYNEN)", async () => {
    const u = await ac({ nokta_gorunurlugu_dogrulanmadi: true });
    expect(u.queryByTestId("ai-nokta-uyarisi-9")).toBeNull();
    await act(async () => { fireEvent.press(u.getByTestId("ai-olcumler-9")); });
    expect(u.queryByText(T("ai.ckd.secenek.evet"))).not.toBeNull();
  });
});
