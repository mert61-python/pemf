// Author: mertaygn, cglrgrkn
/**
 * R243 D:G5b-4b — UX-076 (Y562, K-A4): AI Geçmişi'nde yıkıcı "Tüm Analiz Geçmişini Sil" başlıkta 85×16 px yazıydı (HEPSİNİ siler) → "Seç" kipine
 * taşındı; onay AYNEN. Seç kipinde kayıt kartı SEÇER (ayrıntı açmaz), seçilenler yalnız KİMLİĞİN KENDİ kayıtlarıyla silinir (D2.20 · Y83);
 * kapsamın tamamını silen "Tüm Analiz Geçmişini Sil" (KVKK silme hakkı) Seç kipinde kalır; liste boşalınca kip kapanır.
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
let mockEposta = "a@x.com";
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: mockEposta, operators: [{ email: "a@x.com" }] }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";
import { SelectBar } from "@/components/ui/SelectBar";
import { touch } from "@/theme/tokens";
import { stil } from "./patientScreenRig";
import { profilSozlugu } from "@/utils/profileTerms";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const kayit = (id: number, ek: Record<string, unknown> = {}) => ({
  id, created_at: "2026-12-21T11:53:00", mode: "veterinarian", module_id: "landmark", module_label: `Modül${id}`,
  patient_name: "Pamuk", operator_email: "a@x.com", input_type: "image", result_summary: `özet-${id}`, ...ek,
});
let mockVeri: unknown[] = [];
async function ekran(data: unknown[]) {
  mockVeri = data;
  mockApiGet.mockImplementation(async (yol: string, fb: unknown) => (String(yol).startsWith("/ai/log") ? { status: "success", data: mockVeri } : fb));
  const u = render(<AiHistoryScreen />);
  await act(async () => {});
  return u;
}
const bas = async (u: ReturnType<typeof render>, id: string) => { await act(async () => { fireEvent.press(u.getByTestId(id)); }); };
/** "Tüm Klinik" kapsamı — başka hekimin kaydı ancak orada görünür (seçilebilir). */
const tumKlinik = async (u: ReturnType<typeof render>) => {
  await act(async () => { fireEvent.press(u.getByLabelText(T("ai.gecmis.tumKapsamEtiketi", { tumKapsamKucuk: profilSozlugu({ researcher: false }).tumKapsamKucuk }))); });
};

beforeEach(() => {
  mockEposta = "a@x.com";
  mockApiGet.mockReset();
  mockApiPost.mockReset();
  mockApiPost.mockImplementation(async (_y: string, g: { ids?: number[] }) => ({ status: "success", silinen: g.ids, silinemeyen: [] })); // DS-08: tek istek
  mockOnay.mockClear();
  mockOnay.mockImplementation(async () => true);
  mockToast.mockClear();
});

describe("UX-076 — 'Tüm Analiz Geçmişini Sil' Seç kipinde", () => {
  it("KRİTİK: başlıkta yıkıcı düğme YOK; 'Seç' ≥ 44 px; Seç kipinde 'Tüm Analiz Geçmişini Sil' onayla (AYNEN) kapsamı siler", async () => {
    const u = await ekran([kayit(1), kayit(2)]);
    expect(u.queryByLabelText(T("ai.gecmis.kendiSilEtiketi"))).toBeNull();
    expect(u.queryByText(T("ai.gecmis.gecmisiSil"))).toBeNull();
    const sec = u.getByTestId("ai-secim-kipi");
    expect(Number(stil(sec as never).minHeight)).toBeGreaterThanOrEqual(touch.min);
    await bas(u, "ai-secim-kipi");
    const sil = u.getByTestId("ai-gecmisi-sil");
    expect(sil.props.accessibilityLabel).toBe(T("ai.gecmis.kendiSilEtiketi"));
    expect(Number(stil(sil as never).minHeight)).toBeGreaterThanOrEqual(touch.min);
    await bas(u, "ai-gecmisi-sil");
    expect(mockOnay).toHaveBeenCalledTimes(1);
    expect((mockOnay.mock.calls[0] as unknown[])[0]).toBe(T("ai.gecmis.gecmisiSilBaslik"));
    expect(mockApiPost.mock.calls[0][0]).toBe("/ai/log/delete_all");
  });

  it("KRİTİK (2.4.5 göz R1-5): hepsini silen düğme seçim çubuğunda değil, listenin ALTINDA; seçime bakmadığı yanında yazar", async () => {
    const u = await ekran([kayit(1), kayit(2)]);
    await bas(u, "ai-secim-kipi");
    await bas(u, "ai-secim-1");
    const sira = JSON.stringify(u.toJSON());
    const yerler = ["ai-secim-cubugu-sil", "ai-gecmis-liste", "ai-gecmisi-sil-satiri"].map((x) => sira.indexOf(`"${x}"`));
    expect(yerler.every((x) => x > 0) && yerler[0] < yerler[1] && yerler[1] < yerler[2]).toBe(true);
    expect(u.queryByText(T("ai.gecmis.tumunuSilIpucu", { kapsamMetni: T("ai.gecmis.kapsam.kendi") }))).not.toBeNull();
    expect(T("ai.gecmis.tumunuSilIpucu", { kapsamMetni: "" })).toContain("Seçiminize bakmaz");
  });

  it("KRİTİK: seçilenler YALNIZ kendi kayıtlarıyla silinir; onay kaç kaydın gideceğini ve başkasınınkinin kalacağını söyler", async () => {
    const u = await ekran([kayit(1), kayit(2), kayit(3, { operator_email: "b@x.com" })]);
    await tumKlinik(u);
    await bas(u, "ai-secim-kipi");
    for (const id of [1, 2, 3]) await bas(u, `ai-secim-${id}`);
    await bas(u, "ai-secim-cubugu-sil");
    const [baslik, govde] = mockOnay.mock.calls[0] as unknown as [string, string];
    expect(baslik).toBe(T("ai.gecmis.secilenleriSilBaslik"));
    expect(govde).toBe(`${T("ai.gecmis.secilenleriSilGovde", { count: 2 })} ${T("ai.gecmis.secilenlerdenKalan", { count: 1 })}`);
    expect(mockApiPost.mock.calls.map((c) => [c[0], (c[1] as { ids: number[] }).ids])).toEqual([["/ai/log/delete_bulk", [1, 2]]]);
    expect(mockApiPost.mock.calls.every((c) => (c[1] as { operator_email: string }).operator_email === "a@x.com")).toBe(true);
    expect(u.queryByText("özet-1")).toBeNull();
    expect(u.queryByText("özet-3")).not.toBeNull();
    expect(mockToast).toHaveBeenCalledWith(T("ai.gecmis.silindi", { count: 2 }), "success");
  });

  it("KARŞIT: onay reddedilirse istek YOK; yalnız başkasının kaydı seçiliyse silinemez uyarısı, istek YOK", async () => {
    const u = await ekran([kayit(1), kayit(3, { operator_email: "b@x.com" })]);
    await tumKlinik(u);
    await bas(u, "ai-secim-kipi");
    await bas(u, "ai-secim-1");
    mockOnay.mockImplementationOnce(async () => false);
    await bas(u, "ai-secim-cubugu-sil");
    expect(mockApiPost).not.toHaveBeenCalled();
    await bas(u, "ai-secim-1");
    await bas(u, "ai-secim-3");
    const saat = jest.spyOn(Date, "now").mockReturnValue(Date.now() + 1000); // aynı düğmeye 400 ms içindeki ikinci basış yutulur (`Button`)
    await bas(u, "ai-secim-cubugu-sil");
    saat.mockRestore();
    expect((mockOnay.mock.calls[1] as unknown[])[0]).toBe(T("ai.gecmis.silinemez"));
    expect(mockApiPost).not.toHaveBeenCalled();
  });

  it("KRİTİK: yarıda kalan silme kaç tanesinin gittiğini SÖYLER; yalnız silinenler listeden çıkar", async () => {
    const u = await ekran([kayit(1), kayit(2)]);
    mockApiPost.mockImplementation(async () => ({ status: "success", silinen: [1], silinemeyen: [2] }));
    await bas(u, "ai-secim-kipi");
    await bas(u, "ai-secim-cubugu-tumunu");
    await bas(u, "ai-secim-cubugu-sil");
    expect(mockToast).toHaveBeenCalledWith(T("ai.gecmis.silindiKismi", { n: 1, adet: 2 }), "error");
    expect(u.queryByText("özet-1")).toBeNull();
    expect(u.queryByText("özet-2")).not.toBeNull();
  });

  it("KRİTİK: Seç kipinde kart dokunuşu SEÇER, ayrıntı AÇMAZ; liste boşalınca kip KAPANIR", async () => {
    const u = await ekran([kayit(1)]);
    await bas(u, "ai-secim-kipi");
    await act(async () => { fireEvent.press(u.getByLabelText(T("ai.gecmis.secimEtiketi", { ad: "Modül1" }))); });
    expect(u.getByTestId("ai-secim-1").props.accessibilityState).toMatchObject({ checked: true });
    expect(u.queryByTestId("ai-paylas-1")).toBeNull(); // ayrıntı açılmadı
    await bas(u, "ai-secim-cubugu-sil");
    expect(u.queryByText("özet-1")).toBeNull();
    expect(u.queryByTestId("ai-gecmisi-sil-satiri")).toBeNull();
    expect(u.queryByTestId("ai-secim-kipi")).toBeNull(); // kayıt yok → Seç de yok
    // SIRA: yenileme yeni kaydı getirir → seçim kipinde DEĞİL (onay kutusu / seçim alanı yok)
    mockVeri = [kayit(5)];
    await act(async () => { fireEvent.press(u.getByLabelText(T("ai.gecmis.yenileEtiketi"))); });
    expect(u.queryByText("özet-5")).not.toBeNull();
    expect(u.queryByTestId("ai-secim-5")).toBeNull();
    expect(u.queryByTestId("ai-gecmisi-sil-satiri")).toBeNull();
  });

  it("KARŞIT: sahipsiz (eski) kayıt seçilse de tekil yoldan SİLİNMEZ (yalnız kapsam silmesi götürür); adı olmayan modül etiketi yedekle", async () => {
    const u = await ekran([kayit(1, { operator_email: "", module_label: "", module_id: "petri" }), kayit(2, { module_label: "", module_id: "" })]);
    await tumKlinik(u);
    await bas(u, "ai-secim-kipi");
    expect(u.getByTestId("ai-secim-1").props.accessibilityLabel).toBe(T("ai.gecmis.secimEtiketi", { ad: "petri" }));
    expect(u.getByTestId("ai-secim-2").props.accessibilityLabel).toBe(T("ai.gecmis.secimEtiketi", { ad: "AI" }));
    await bas(u, "ai-secim-1");
    await bas(u, "ai-secim-cubugu-sil");
    expect((mockOnay.mock.calls[0] as unknown[])[0]).toBe(T("ai.gecmis.silinemez"));
    expect(mockApiPost).not.toHaveBeenCalled();
  });

  it("KARŞIT: boş seçimde ve silme sürerken ikinci 'Sil' istek ÜRETMEZ; yüklenmemiş sayfa varken çubuk 'ekranda olmayan' notunu taşır", async () => {
    const u = await ekran(Array.from({ length: 300 }, (_, i) => kayit(i + 1)));
    await bas(u, "ai-secim-kipi");
    expect(u.queryByTestId("ai-secim-cubugu-gizli")).not.toBeNull(); // hasMore → "Tümünü Seç" yüklenmemişleri kapsamaz
    const cubuk = () => u.UNSAFE_getByType(SelectBar).props as { onSil: () => void };
    await act(async () => { cubuk().onSil(); }); // boş seçim
    expect(mockOnay).not.toHaveBeenCalled();
    let bitir: (v: unknown) => void = () => {};
    mockApiPost.mockImplementation(() => new Promise((c) => { bitir = c; }));
    await bas(u, "ai-secim-1");
    await act(async () => { cubuk().onSil(); });
    await act(async () => { cubuk().onSil(); }); // silme sürüyor
    expect(mockOnay).toHaveBeenCalledTimes(1);
    expect(mockApiPost).toHaveBeenCalledTimes(1);
    await act(async () => { bitir({ status: "success", silinen: [1], silinemeyen: [] }); });
  });

  it("KRİTİK (kimlik, Y103): kimliksizken kayıt gösterilmez → seçilecek kayıt YOK, silme isteği GİTMEZ (sahipsiz kayıt boş e-postayla eşleşmez)", async () => {
    mockEposta = "";
    const u = await ekran([kayit(1), kayit(2, { operator_email: "" })]);
    await bas(u, "ai-secim-kipi");
    expect(u.queryByTestId("ai-secim-1")).toBeNull();
    expect(u.queryByTestId("ai-secim-2")).toBeNull();
    expect(u.getByTestId("ai-secim-cubugu-sil").props.accessibilityState).toMatchObject({ disabled: true });
    await bas(u, "ai-secim-cubugu-sil");
    expect(mockApiPost).not.toHaveBeenCalled();
  });
});

describe("INC-D-70 — Seç kipi düşük bulguları", () => {
  it("KRİTİK (DG-8 / TD-7): kendi + sahipsiz karışık seçimde onay sahipsizi 'başka hekimin' saymaz", async () => {
    const u = await ekran([kayit(1), kayit(2, { operator_email: "" })]);
    await bas(u, "ai-secim-kipi");
    await bas(u, "ai-secim-cubugu-tumunu");
    await bas(u, "ai-secim-cubugu-sil");
    expect((mockOnay.mock.calls[0] as unknown[])[1]).toContain("Başka bir hekime ait ya da sahipsiz 1 kayıt silinmeyecek.");
    expect(mockApiPost.mock.calls.map((c) => (c[1] as { ids: number[] }).ids)).toEqual([[1]]);
  });

  it("KRİTİK (TD-8): yüklü sayfanın tamamı silinince eski kayıtlar yeniden okunur — 'kayıt yok' denmez", async () => {
    const u = await ekran(Array.from({ length: 300 }, (_, i) => kayit(i + 1)));
    await bas(u, "ai-secim-kipi");
    await bas(u, "ai-secim-cubugu-tumunu");
    mockVeri = [kayit(900)]; // sunucuda kalan eski kayıt
    await bas(u, "ai-secim-cubugu-sil");
    expect(mockApiPost.mock.calls.map((c) => (c[1] as { ids: number[] }).ids.length)).toEqual([300]);
    expect(u.queryByText("özet-900")).not.toBeNull();
  });

  it("KARŞIT (TD-8): ekranda kayıt kaldıysa ya da yüklenmemiş kayıt yoksa liste yeniden okunmaz", async () => {
    const u = await ekran(Array.from({ length: 300 }, (_, i) => kayit(i + 1)));
    const okuma = () => mockApiGet.mock.calls.filter((c) => String(c[0]).startsWith("/ai/log")).length;
    const once = okuma();
    await bas(u, "ai-secim-kipi");
    await bas(u, "ai-secim-1");
    await bas(u, "ai-secim-cubugu-sil");
    expect(okuma()).toBe(once);
    u.unmount();
    const v = await ekran([kayit(1)]);
    const sonra = okuma();
    await bas(v, "ai-secim-kipi");
    await bas(v, "ai-secim-1");
    await bas(v, "ai-secim-cubugu-sil");
    expect(okuma()).toBe(sonra);
  });

  it("KRİTİK (PUI-8): Seç kipinde başlık onay kutusudur (seçili durumu + eylemi söyler); kip kapalıyken 'ayrıntı aç' düğmesi", async () => {
    const u = await ekran([kayit(1)]);
    const etiket = T("ai.gecmis.kayitEtiketi", { ad: "Modül1", acik: "" });
    expect(u.getByLabelText(etiket).props).toMatchObject({ accessibilityRole: "button", accessibilityState: { expanded: false }, accessibilityHint: T("ai.gecmis.ayrintiAc") });
    await bas(u, "ai-secim-kipi");
    expect(u.queryByLabelText(etiket)).toBeNull();
    const kutu = u.getByTestId("ai-secim-1").props;
    expect(kutu).toMatchObject({ accessibilityRole: "checkbox", accessibilityState: { checked: false }, accessibilityLabel: T("ai.gecmis.secimEtiketi", { ad: "Modül1" }) });
    expect(kutu.accessibilityHint).toBeUndefined();
    expect(u.getAllByRole("checkbox")).toHaveLength(1); // iç içe ikinci onay kutusu yok
  });
});
