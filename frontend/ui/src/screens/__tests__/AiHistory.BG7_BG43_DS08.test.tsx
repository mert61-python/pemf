// Author: mertaygn, cglrgrkn
/**
 * BG7 (V27, V30, V34) — hekim onayının saati 3 saat geri yazıyordu: saat dilimi eki atılıyor, UTC saat yerel saat gibi gösteriliyordu.
 * BG43 (S04, S11) — ev sahibi kendi hayvanı için "hasta" görüyordu: süzgeçte «Tüm hastalar», silme onayında "Hasta kayıtları", "sahipsiz (eski)".
 * DS-08 (K-d48) — seçili analizler TEK istekle silinir; sunucu hangilerinin gittiğini söyler, yanıt gelmezse liste yeniden okunur.
 */
const mockApiGet = jest.fn();
const mockApiPost = jest.fn();
const mockOnay = jest.fn(async (..._a: unknown[]) => true);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformConfirm: (...a: unknown[]) => mockOnay(...a),
}));
const mockToast = jest.fn();
jest.mock("@/services/toastBridge", () => ({ emitToast: (...a: unknown[]) => mockToast(...a) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
let mockOperators: { email: string }[] = [];
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: mockOperators }) }));
let mockKip: Kip = VET;
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";
import type { ApiOpts } from "@/services/apiClient";
import { refuse } from "@/services/__tests__/httpRefusal";
import { TOPLU_SILME_ONAYI } from "@/services/bulkDelete";
import { tarihSaatMetni } from "@/utils/dateFormat";
import { ARASTIRMA, SAHIP, VET, type Kip } from "./patientScreenRig";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const kayit = (id: number, ek: Record<string, unknown> = {}) => ({
  id, created_at: "2026-12-21T11:53:00", mode: "veterinarian", module_id: `m${id}`, module_label: `Modül${id}`,
  patient_name: "Pamuk", operator_email: "a@x.com", input_type: "image", result_summary: `özet-${id}`, ...ek,
});
let mockVeri: unknown[] = [];
type U = ReturnType<typeof render>;
async function ekran(data: unknown[]) {
  mockVeri = data;
  mockApiGet.mockImplementation(async (yol: string, fb: unknown) => (String(yol).startsWith("/ai/log") ? { status: "success", data: mockVeri } : fb));
  const u = render(<AiHistoryScreen />);
  await act(async () => {});
  return u;
}
const bas = async (u: U, id: string) => { await act(async () => { fireEvent.press(u.getByTestId(id)); }); };
/** Hayvan sahibinde "Seç" listenin "⋮" menüsündedir. */
const secKipi = async (u: U) => {
  if (!u.queryByTestId("ai-secim-kipi")) await bas(u, "ai-suzgec");
  await bas(u, "ai-secim-kipi");
};
const ac = async (u: U, ad: string) => {
  await act(async () => { fireEvent.press(u.getByLabelText(T("ai.gecmis.kayitEtiketi", { ad, acik: "" }))); });
};
const okuma = () => mockApiGet.mock.calls.filter((c) => String(c[0]).startsWith("/ai/log?")).length;

beforeEach(() => {
  mockKip = VET;
  mockOperators = [{ email: "a@x.com" }];
  mockApiGet.mockReset();
  mockApiPost.mockReset();
  mockOnay.mockClear();
  mockToast.mockClear();
});

describe("BG7 — saat yerel saattir", () => {
  it.each([
    ["2026-12-28T06:02:11+09:00", "2026-12-28T06:02:11+09:00"],
    ["2026-12-28T03:02:11.482913Z", "2026-12-28T03:02:11Z"],
    ["2026-12-28 06:02:11.482913", "2026-12-28T06:02:11"],
  ])("KRİTİK: %s", async (gelen, an) => {
    const u = await ekran([kayit(1, { created_at: gelen, review_status: "approved", reviewed_by: "a@x.com", reviewed_at: gelen })]);
    const [gun, saat] = tarihSaatMetni(new Date(an)).split(" ");
    expect([u.queryByText(gun), u.queryByText(saat)]).not.toContain(null); // günün başlığı ve satırın saati
    await ac(u, "Modül1");
    expect(u.queryAllByText(new RegExp(tarihSaatMetni(new Date(an))))).toHaveLength(2); // kaydın kendi saati + onay satırı
  });

  it("KRİTİK: onaylayınca yazılan saat ŞİMDİKİ yerel saattir (sunucudan yeniden okunmadan)", async () => {
    mockApiPost.mockResolvedValue({ status: "success" });
    const u = await ekran([kayit(1)]);
    await ac(u, "Modül1");
    jest.useFakeTimers({ now: new Date(2026, 11, 28, 6, 2, 0), doNotFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "setImmediate", "clearImmediate", "queueMicrotask", "nextTick"] });
    try {
      await act(async () => { fireEvent.press(u.getByText(T("ai.pro.degerlendirme.onayla"))); });
    } finally {
      jest.useRealTimers();
    }
    expect(u.queryByText(/28\.12\.2026 06:02/)).not.toBeNull();
  });
});

describe("BG43 — ev sahibine 'hasta' denmez", () => {
  const metinler = (u: U): string => JSON.stringify(u.toJSON()) + JSON.stringify(mockOnay.mock.calls);
  const boslat = async (u: U) => {
    // İki modül, iki hayvan: Pamuk + Modül2 süzgeci boş sonuç verir.
    for (const label of ["Pamuk", "Modül2"]) {
      const etiket = T("ai.gecmis.filtreEtiketi", { label });
      if (!u.queryByLabelText(etiket)) await bas(u, "ai-suzgec"); // sekme / çip olmayan süzgeç menüdedir
      await act(async () => { fireEvent.press(u.getByLabelText(etiket)); });
    }
  };
  const iki = [kayit(1), kayit(2, { patient_name: "Boncuk" })];

  it("KRİTİK: süzgeç, boş süzgeç iletisi ve silme onayı hayvan sözüyle; 'sahipsiz' geçmez", async () => {
    mockKip = SAHIP;
    mockOperators = [];
    const u = await ekran(iki);
    expect(u.queryByText("Tüm hayvanlarım")).not.toBeNull();
    await boslat(u);
    expect(u.queryByText(T("ai.gecmis.filtreKayitYokSahip"))).not.toBeNull();
    await secKipi(u);
    await bas(u, "ai-gecmisi-sil");
    expect(mockOnay.mock.calls[0]).toEqual([T("ai.gecmis.gecmisiSilBaslik"), T("ai.gecmis.gecmisiSilGovdeSahip", { kapsamMetni: T("ai.gecmis.kapsam.kendiSahipsizSahip") }), T("ortak.sil"), { tehlikeli: true }]);
    expect(metinler(u)).not.toMatch(/hasta|sahipsiz/i);
  });

  it("KRİTİK: araştırmada örnek sözüyle", async () => {
    mockKip = ARASTIRMA;
    mockOperators = [];
    const u = await ekran(iki);
    await bas(u, "ai-suzgec");
    expect(u.queryByText("Tüm örnekler")).not.toBeNull();
    await boslat(u);
    expect(u.queryByText(T("ai.gecmis.filtreKayitYokArastirma"))).not.toBeNull();
    await bas(u, "ai-secim-kipi");
    await bas(u, "ai-gecmisi-sil");
    expect(mockOnay.mock.calls[0][1]).toBe(T("ai.gecmis.gecmisiSilGovdeArastirma", { kapsamMetni: T("ai.gecmis.kapsam.kendiSahipsiz") }));
    expect(metinler(u)).not.toMatch(/hasta/i);
  });

  it("KARŞIT: veterinerin metinleri aynı kalır", async () => {
    mockOperators = [];
    const u = await ekran(iki);
    await bas(u, "ai-suzgec");
    expect(u.queryByText("Tüm hastalar")).not.toBeNull();
    await boslat(u);
    expect(u.queryByText(T("ai.gecmis.filtreKayitYok"))).not.toBeNull();
    await bas(u, "ai-secim-kipi");
    await bas(u, "ai-gecmisi-sil");
    expect(mockOnay.mock.calls[0][1]).toBe(T("ai.gecmis.gecmisiSilGovde", { kapsamMetni: T("ai.gecmis.kapsam.kendiSahipsiz") }));
  });

  it.each([["araştırma", () => ARASTIRMA], ["ev sahibi", () => SAHIP]] as const)("BG61 (%s): kendi kaydı seçilmediyse silinmez, nedeninde 'hekim' geçmez", async (_ad, kip) => {
    mockKip = kip();
    mockOperators = [];
    const u = await ekran([kayit(2, { operator_email: "" })]);
    await secKipi(u);
    await bas(u, "ai-secim-cubugu-tumunu");
    await bas(u, "ai-secim-cubugu-sil");
    await bas(u, "ai-secim-cubugu-vazgec");
    await ac(u, String(kayit(2).module_label));
    await bas(u, "ai-diger-2");
    await act(async () => { fireEvent.press(u.getByText(T("ai.gecmis.kaydiSil"))); });
    const uyari = [T("ai.gecmis.silinemez"), T("hasta.kimlik.yalnizKendiSilmeDiger")];
    expect(mockOnay.mock.calls).toEqual([uyari, uyari]); // toplu ve tekil silme
    expect(mockApiPost).not.toHaveBeenCalled();
  });

  it("BG61: araştırmada kalan kayıtlar 'başka bir araştırmacıya ait' diye söylenir", async () => {
    mockKip = ARASTIRMA;
    mockOperators = [];
    const u = await ekran([kayit(1), kayit(2, { operator_email: "" })]);
    await bas(u, "ai-secim-kipi");
    await bas(u, "ai-secim-cubugu-tumunu");
    mockApiPost.mockResolvedValue({ status: "success", silinen: [1], silinemeyen: [] });
    await bas(u, "ai-secim-cubugu-sil");
    expect(mockOnay.mock.calls[0][1]).toBe(`${T("ai.gecmis.secilenleriSilGovde", { count: 1 })} Başka bir araştırmacıya ait ya da sahipsiz 1 kayıt silinmeyecek.`);
  });

  it("ev sahibinde sahibi yazılmamış kayıt seçilirse kalan sayısı 'size ait olmayan' diye söylenir", async () => {
    mockKip = SAHIP;
    mockOperators = [];
    const u = await ekran([kayit(1), kayit(2, { operator_email: "" })]);
    await secKipi(u);
    await bas(u, "ai-secim-cubugu-tumunu");
    mockApiPost.mockResolvedValue({ status: "success", silinen: [1], silinemeyen: [] });
    await bas(u, "ai-secim-cubugu-sil");
    expect(mockOnay.mock.calls[0][1]).toBe(`${T("ai.gecmis.secilenleriSilGovde", { count: 1 })} Size ait olmayan 1 kayıt silinmeyecek.`);
  });
});

describe("DS-08 — seçili analizler tek istekle silinir", () => {
  const sec = async (u: U) => { await bas(u, "ai-secim-kipi"); await bas(u, "ai-secim-cubugu-tumunu"); };

  it("KRİTİK: tek istek, onay parolası ve kimlikle; listeden yalnız sunucunun sildikleri çıkar", async () => {
    const u = await ekran([kayit(1), kayit(2), kayit(3)]);
    mockApiPost.mockResolvedValue({ status: "success", istenen: 3, silinen: [1, 3], silinemeyen: [2] });
    await sec(u);
    await bas(u, "ai-secim-cubugu-sil");
    expect(mockApiPost.mock.calls.map((c) => c.slice(0, 2))).toEqual([
      ["/ai/log/delete_bulk", { ids: [1, 2, 3], operator_email: "a@x.com", confirm: TOPLU_SILME_ONAYI }],
    ]);
    expect(u.queryByText("özet-1")).toBeNull();
    expect(u.queryByText("özet-2")).not.toBeNull();
    expect(u.queryByText("özet-3")).toBeNull();
    expect(mockToast).toHaveBeenCalledWith(T("ai.gecmis.silindiKismi", { n: 2, adet: 3 }), "error");
  });

  it("1000'den çok kayıt seçilirse istek sunucunun sınırını aşmaz; kalan sayısı söylenir", async () => {
    const u = await ekran(Array.from({ length: 1001 }, (_, i) => kayit(i + 1)));
    mockApiPost.mockImplementation(async (_y: string, g: { ids: number[] }) => ({ status: "success", silinen: g.ids, silinemeyen: [] }));
    await sec(u);
    await bas(u, "ai-secim-cubugu-sil");
    expect(mockApiPost.mock.calls.map((c) => (c[1] as { ids: number[] }).ids.length)).toEqual([1000]);
    expect(u.queryByText("özet-1001")).not.toBeNull();
    expect(mockToast).toHaveBeenCalledWith(T("ai.gecmis.silindiKismi", { n: 1000, adet: 1001 }), "error");
  }, 60_000);

  it("KRİTİK: sunucu reddederse nedeni yazar; liste yeniden okunur, kayıtlar yerinde", async () => {
    const u = await ekran([kayit(1), kayit(2)]);
    mockApiPost.mockImplementation(async (_y: string, _g: unknown, fb: unknown, o: Parameters<typeof refuse>[0]) => {
      refuse(o, 500, "Seçilen kayıtlar silinemedi; hiçbiri silinmedi.");
      return fb;
    });
    await sec(u);
    const once = okuma();
    await bas(u, "ai-secim-cubugu-sil");
    expect(mockToast.mock.calls).toEqual([["Seçilen kayıtlar silinemedi; hiçbiri silinmedi.", "error"]]);
    expect(okuma()).toBe(once + 1);
    expect(u.queryByText("özet-1")).not.toBeNull();
    expect(u.getByTestId("ai-secim-1").props.accessibilityState).toMatchObject({ checked: false });
  });

  it.each([["yanıt yok", null], ["nedensiz ret", 502]])("KRİTİK (%s): silinip silinmediği bilinmez → liste cihazdan yeniden okunur, 'silinemedi' denmez", async (_ad, durum) => {
    const u = await ekran([kayit(1), kayit(2)]);
    mockApiPost.mockImplementation(async (_y: string, _g: unknown, fb: unknown, o: Parameters<typeof refuse>[0]) => {
      if (durum) refuse(o, durum);
      mockVeri = [kayit(2)]; // sunucu 1'i silmişti, yanıtı yolda kayboldu
      return fb;
    });
    await sec(u);
    await bas(u, "ai-secim-cubugu-sil");
    expect(mockToast.mock.calls).toEqual([[T("ai.gecmis.silmeYanitiYok"), "error"]]);
    expect(u.queryByText("özet-1")).toBeNull();
    expect(u.queryByText("özet-2")).not.toBeNull();
  });
});

describe("H4-B.2 — bilgisayar henüz 2.4.3: toplu silme ucu yok", () => {
  type Opts = Pick<ApiOpts, "silent" | "onHttpError">;
  /** Uç yokken çerçevenin kendi yanıtı; tek kayıt ucu `answer`a göre davranır. */
  const oldServer = (missing: [number, string], answer: (id: number, o: Opts) => unknown = () => ({ status: "success" })) =>
    mockApiPost.mockImplementation(async (yol: string, g: { id: number }, fb: unknown, o: Opts) => {
      if (yol === "/ai/log/delete_bulk") { refuse(o, ...missing); return fb; }
      return answer(g.id, o) ?? fb;
    });
  const single = () => mockApiPost.mock.calls.filter((c) => c[0] === "/ai/log/delete");
  const deleteAll = async (u: U) => { await bas(u, "ai-secim-kipi"); await bas(u, "ai-secim-cubugu-tumunu"); await bas(u, "ai-secim-cubugu-sil"); };

  // 2.4.3'te `GET /ai/log/<id>` yolu eşleştiği için yanıt 404 değil 405'tir (ölçüldü 28-12); yol hiç yoksa 404.
  it.each<[number, string]>([[405, "Method Not Allowed"], [404, "Not Found"]])("KRİTİK (%s): kayıtlar tek tek silinir; çerçevenin İngilizce sözü ekrana çıkmaz", async (status, text) => {
    const u = await ekran([kayit(1), kayit(2)]);
    oldServer([status, text]);
    await deleteAll(u);
    expect(single().map((c) => c[1])).toEqual([{ id: 1, operator_email: "a@x.com" }, { id: 2, operator_email: "a@x.com" }]);
    expect(single().every((c) => (c[3] as Opts).silent)).toBe(true); // genel hata kutusu kayıt başına yinelenmesin
    expect(u.queryByText("özet-1")).toBeNull();
    expect(u.queryByText("özet-2")).toBeNull();
    expect(mockToast.mock.calls).toEqual([[T("ai.gecmis.silindi", { count: 2 }), "success"]]);
  });

  it("KRİTİK: biri reddedilirse öteki yine silinir, kaçının silindiği yazar", async () => {
    const u = await ekran([kayit(1), kayit(2), kayit(3)]);
    oldServer([405, "Method Not Allowed"], (id, o) => { if (id === 2) { refuse(o, 404, "Kayıt bulunamadı."); return null; } return { status: "success" }; });
    await deleteAll(u);
    expect(single()).toHaveLength(3);
    expect(u.queryByText("özet-2")).not.toBeNull();
    expect(mockToast.mock.calls).toEqual([[T("ai.gecmis.silindiKismi", { n: 2, adet: 3 }), "error"]]);
  });

  it("KRİTİK: bağlantı yarıda koparsa kalan kayıtlar için beklenmez; silinenler listeden çıkar", async () => {
    const u = await ekran([kayit(1), kayit(2), kayit(3)]);
    oldServer([405, "Method Not Allowed"], (id) => (id === 1 ? { status: "success" } : null));
    await deleteAll(u);
    expect(single().map((c) => (c[1] as { id: number }).id)).toEqual([1, 2]);
    expect(u.queryByText("özet-1")).toBeNull();
    expect(u.queryByText("özet-3")).not.toBeNull();
    expect(mockToast.mock.calls).toEqual([[T("ai.gecmis.silindiKismi", { n: 1, adet: 3 }), "error"]]);
  });

  it("hiçbiri silinmediyse sunucunun nedeni yazar, liste yeniden okunur", async () => {
    const u = await ekran([kayit(1)]);
    oldServer([405, "Method Not Allowed"], (_id, o) => { refuse(o, 428, "Önce operatör seçin."); return null; });
    await bas(u, "ai-secim-kipi");
    await bas(u, "ai-secim-cubugu-tumunu");
    const once = okuma();
    await bas(u, "ai-secim-cubugu-sil");
    expect(mockToast.mock.calls).toEqual([["Önce operatör seçin.", "error"]]);
    expect(okuma()).toBe(once + 1);
  });

  it("bağlantı ilk kayıtta koparsa çerçevenin sözü değil, yanıt gelmediği yazar", async () => {
    const u = await ekran([kayit(1)]);
    oldServer([405, "Method Not Allowed"], () => null);
    await deleteAll(u);
    expect(mockToast.mock.calls).toEqual([[T("ai.gecmis.silmeYanitiYok"), "error"]]);
  });

  it("KARŞIT: yeni sunucunun kendi 404'ü (hiçbiri silinemedi) eski sunucu sanılmaz, nedeni yazar", async () => {
    const u = await ekran([kayit(1)]);
    oldServer([404, "Seçilen kayıtların hiçbiri silinemedi."]);
    await deleteAll(u);
    expect(single()).toHaveLength(0);
    expect(mockToast.mock.calls).toEqual([["Seçilen kayıtların hiçbiri silinemedi.", "error"]]);
  });
});
