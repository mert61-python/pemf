// Author: mertaygn, cglrgrkn
/**
 * «Ekibim» (2.4.5 · Y823): rol, modül ve analiz değişikliği, çağırma, geri alma, çıkarma; ret nedeni, internetsizlik ve kişinin kendi satırı.
 * GERÇEK: MyTeamPanel ve alt parçaları, `clinicTeam`. SAHTE: Supabase işlevi (`teamServer`), onay penceresi, ağ durumu.
 */
jest.mock("@/services/supabaseAuth", () => ({ supabaseAuth: { rpc: (n: string, a?: unknown) => mockServer().rpc(n, a) } }));
const mockServer = () => jest.requireActual("@/services/__tests__/teamServer").server;
const mockConfirm = jest.fn(async (..._a: unknown[]) => true);
jest.mock("@/services/apiClient", () => ({ platformConfirm: (...a: unknown[]) => mockConfirm(...a), platformAlert: jest.fn(), apiGet: jest.fn(), apiPost: jest.fn() }));
let mockReconnect: () => void;
jest.mock("@/hooks/useNetworkReachability", () => ({ useNetworkReachability: (f: () => void) => { mockReconnect = f; } }));

import React from "react";
import { StyleSheet } from "react-native";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import { MyTeamPanel } from "@/components/domain/team/MyTeamPanel";
import { rights, Rights } from "@/context/__tests__/accessRig";
import i18n from "i18next";
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { wideWindow } from "@/screens/__tests__/controlScreenKit";
import { setToastHandler } from "@/services/toastBridge";
import { acikFormVarMi } from "@/tutorial/openForm";
import { member, NO_REPLY, refused, server, teamBody } from "@/services/__tests__/teamServer";

const toast = jest.fn();
beforeEach(() => { server.reset(); mockConfirm.mockReset().mockResolvedValue(true); rights.refresh.mockClear(); toast.mockClear(); setToastHandler(toast); });
afterEach(() => setToastHandler(null));
const draw = async () => { const u = render(<Rights start={{ role: "clinic_admin" }}><MyTeamPanel /></Rights>); await act(async () => {}); return u; };
type Ui = Awaited<ReturnType<typeof draw>>;
const press = async (u: Ui, id: string) => { await act(async () => { fireEvent.press(u.getByTestId(id)); }); };
const serve = (over: Record<string, unknown>) => { server.replies.team_get = () => ({ data: teamBody(over), error: null, status: 200 }); };
const disabled = (u: Ui, id: string) => !!u.getByTestId(id).props.accessibilityState?.disabled;

it("liste: ad, e-posta, rol, neyin açık olduğu; yöneticinin kendi satırı işaretli ve basılamaz", async () => {
  serve({ members: [member("yonetici", { role: "clinic_admin", is_me: true, name: "Ayşe" }), member("a", { modules: ["ai-pro-kedi"], parts: ["thermal"] }), member("b", { modules: [] }), member("c", { modules: ["ai-pro-kedi", "yara"] })] });
  const u = await draw();
  const text = (id: string) => within(u.getByTestId(`ekip-uye-${id}`)).getAllByText(/./).map((n) => n.props.children as string);
  expect(text("yonetici")).toEqual(["Ayşe", "Klinik yöneticisi · Bütün modüller\nyonetici@ornek.test", "Siz"]);
  expect([text("a")[1], text("b")[1], text("c")[1]]).toEqual(["Veteriner · 1 modül · analizler kısıtlı\na@ornek.test", "Veteriner · Modül yok\nb@ornek.test", "Veteriner · 2 modül\nc@ornek.test"]);
  expect(u.getByTestId("ekip-uye-yonetici").props.accessibilityRole).toBeUndefined();
  expect(u.getByLabelText("Kişi a kişisini düzenle")).toBeTruthy();
});

it("KRİTİK: rol, modül ve analiz seçilip kaydedilir; klinikte şu an kapalı olan modül kişide korunur ve adıyla yazar", async () => {
  const u = await draw();
  await press(u, "ekip-uye-tekin");
  expect(u.getByTestId("ekip-moduller-kapali").props.children).toMatch(/: Petri ve fantom deneyleri$/);
  expect(!!u.queryByTestId("ekip-moduller-seans")).toBe(false);
  await press(u, "ekip-rol-researcher");
  await press(u, "ekip-moduller-klinik-goruntu");
  await press(u, "ekip-moduller-ai-pro-kedi");
  await press(u, "ekip-analizler-custom");
  await press(u, "ekip-analizler-thermal");
  await press(u, "ekip-kaydet");
  expect(server.writes()).toEqual([
    ["team_set_modules", { p_user: "tekin", p_modules: ["petri-fantom", "klinik-goruntu"] }], ["team_set_parts", { p_user: "tekin", p_parts: ["thermal"] }], ["team_set_role", { p_user: "tekin", p_role: "researcher" }],
  ]);
  expect(toast).toHaveBeenCalledWith("Tekin Teknisyen güncellendi.", "success");
  expect(!!u.queryByTestId("ekip-duzenle")).toBe(false);
  expect(server.calls.filter(([n]) => n === "team_get")).toHaveLength(2);
});

it("KRİTİK: «Kliniğin tamamı» ile «Hiçbiri» iki ayrı seçimdir; işaretsiz «Seçtiklerim» kaydedilemez ve nedeni yazar", async () => {
  serve({ members: [member("a"), member("b")] });
  const u = await draw();
  await press(u, "ekip-uye-a");
  expect(u.getByTestId("ekip-moduller-all").props.accessibilityState.checked).toBe(true);
  await press(u, "ekip-moduller-custom");
  expect(disabled(u, "ekip-kaydet")).toBe(true);
  expect(u.getByText("En az birini işaretleyin ya da «Hiçbiri»ni seçin.")).toBeTruthy();
  await press(u, "ekip-moduller-none");
  await press(u, "ekip-kaydet");
  expect(server.writes()).toEqual([["team_set_modules", { p_user: "a", p_modules: [] }]]);
  serve({ members: [member("a", { modules: [], parts: [] })] });
  const next = await draw();
  await press(next, "ekip-uye-a");
  expect([next.getByTestId("ekip-moduller-none").props.accessibilityState.checked, next.getByTestId("ekip-analizler-none").props.accessibilityState.checked]).toEqual([true, true]);
  await press(next, "ekip-moduller-all");
  await press(next, "ekip-kaydet");
  expect(server.writes()[1]).toEqual(["team_set_modules", { p_user: "a", p_modules: null }]);
});

it("bu sürümün tanımadığı modül kodu ekranda yazmaz ama kaydederken silinmez", async () => {
  serve({ members: [member("a", { modules: ["yeni-modul"] })] });
  const u = await draw();
  await press(u, "ekip-uye-a");
  expect(!!u.queryByTestId("ekip-moduller-kapali")).toBe(false);
  await press(u, "ekip-moduller-ai-pro-kedi");
  await press(u, "ekip-kaydet");
  expect(server.writes()).toEqual([["team_set_modules", { p_user: "a", p_modules: ["yeni-modul", "ai-pro-kedi"] }]]);
});

it("vazgeçince hiçbir şey yazılmaz; aynı satıra basmak kapatır, başka satır onun yerine açılır", async () => {
  serve({ members: [member("a"), member("b")] });
  const u = await draw();
  await press(u, "ekip-uye-a");
  await press(u, "ekip-rol-technician");
  await press(u, "ekip-vazgec");
  expect(!!u.queryByTestId("ekip-duzenle")).toBe(false);
  await press(u, "ekip-uye-a");
  expect(u.getByTestId("ekip-rol-veterinarian").props.accessibilityState.selected).toBe(true);
  await press(u, "ekip-uye-b");
  expect(u.getByTestId("ekip-uye-a").props.accessibilityState.expanded).toBe(false);
  await press(u, "ekip-uye-b");
  expect([!!u.queryByTestId("ekip-duzenle"), server.writes()]).toEqual([false, []]);
});

it("KRİTİK: reddedilen değişikliğin nedeni yazar, düzenleme ve seçimler yerinde kalır, liste yenilenir", async () => {
  server.replies.team_set_role = () => refused("last_admin");
  const u = await draw();
  await press(u, "ekip-uye-tekin");
  await press(u, "ekip-rol-veterinarian");
  await press(u, "ekip-kaydet");
  expect(toast).toHaveBeenCalledWith("Klinikte en az bir yönetici kalmalı. Önce başka birini klinik yöneticisi yapın.", "error");
  expect(u.getByTestId("ekip-rol-veterinarian").props.accessibilityState.selected).toBe(true);
  expect(server.calls.filter(([n]) => n === "team_get")).toHaveLength(2);
  expect(rights.refresh).not.toHaveBeenCalled();
});

it.each([["tr", "İnternete ulaşılamadı. Bağlantıyı denetleyip yeniden deneyin. Kaydedilen: modüller. Kaydedilmeyen: analizler, rol."], ["en", "The internet could not be reached. Check the connection and try again. Saved: modules. Not saved: analyses, role."]])(
  "KRİTİK (%s): yarıda kalan kayıtta neyin yazıldığı ve yazılmadığı söylenir, liste yeniden okunur", async (lang, text) => {
    await act(async () => { await i18n.changeLanguage(lang); });
    server.replies.team_set_parts = () => NO_REPLY;
    const u = await draw();
    await press(u, "ekip-uye-tekin");
    await press(u, "ekip-rol-clinic_admin");
    await press(u, "ekip-moduller-none");
    await press(u, "ekip-analizler-none");
    await press(u, "ekip-kaydet");
    expect(server.writes().map(([n]) => n)).toEqual(["team_set_modules", "team_set_parts"]);
    expect(toast).toHaveBeenLastCalledWith(text, "error");
    expect(server.calls.filter(([n]) => n === "team_get")).toHaveLength(2);
    expect(!!u.queryByTestId("ekip-cevrimdisi")).toBe(false); // okuma başarılı: bağlantı geri geldi
    await act(async () => { await i18n.changeLanguage("tr"); });
  });

it("yönetici yetkisi kalktıysa hak bilgisi yenilenir (bölüm kendiliğinden kalkar)", async () => {
  server.replies.team_remove = () => refused("not_allowed");
  const u = await draw();
  await press(u, "ekip-uye-tekin");
  let wrap = u.getByTestId("ekip-cikar").parent;
  while (wrap && StyleSheet.flatten(wrap.props.style)?.marginRight !== "auto") wrap = wrap.parent;
  expect(StyleSheet.flatten(wrap!.props.style).maxWidth).toBe("100%"); // «Remove from team» yazısı büyütülmüş telefonda karttan taşmaz
  await press(u, "ekip-cikar");
  expect(rights.refresh).toHaveBeenCalledTimes(1);
});

it("KRİTİK: ekipten çıkarma sorar; vazgeçilince çıkarmaz, onaylanınca çıkarır ve satır kalkar", async () => {
  mockConfirm.mockResolvedValueOnce(false);
  const u = await draw();
  await press(u, "ekip-uye-tekin");
  await press(u, "ekip-cikar");
  expect([mockConfirm.mock.calls[0][0], mockConfirm.mock.calls[0][3], server.writes()]).toEqual(["Tekin Teknisyen ekipten çıkarılsın mı?", { tehlikeli: true }, []]);
  server.replies.team_remove = () => { serve({ members: [member("yonetici", { is_me: true })] }); return { data: { ok: true, changed: true }, error: null, status: 200 }; };
  laterPress();
  await press(u, "ekip-cikar");
  expect(server.writes()).toEqual([["team_remove", { p_user: "tekin" }]]);
  expect([!!u.queryByTestId("ekip-uye-tekin"), toast.mock.calls]).toEqual([false, [["Tekin Teknisyen ekipten çıkarıldı.", "success"]]]);
});

describe("çağırma", () => {
  it("e-posta küçük harfe çevrilip rolle gider, kutu boşalır; geri alma çağrıyı siler", async () => {
    const u = await draw();
    fireEvent.changeText(u.getByTestId("ekip-eposta"), "  Yeni@Ornek.Test ");
    await press(u, "ekip-cagri-rol-technician");
    server.replies.team_invite = () => { serve({ invites: [{ id: "i1", email: "yeni@ornek.test", role: "technician", expires: "2027-01-14T20:51:46+03:00", invited_by: "Ayşe Yönetici" }, { id: "i2", email: "b@ornek.test", role: "researcher" }] }); return { data: { ok: true, invite: "i1", changed: true }, error: null, status: 200 }; };
    await press(u, "ekip-cagir-dugme");
    expect(server.writes()).toEqual([["team_invite", { p_email: "yeni@ornek.test", p_role: "technician" }]]);
    expect(u.getByTestId("ekip-eposta").props.value).toBe("");
    expect(u.getByText("Teknisyen · 14.01.2027 gününe kadar geçerli\nÇağıran: Ayşe Yönetici")).toBeTruthy();
    expect(within(u.getByTestId("ekip-cagrilar")).getByText("Araştırmacı")).toBeTruthy();
    await press(u, "ekip-geri-al-i1");
    expect(server.writes()[1]).toEqual(["team_invite_cancel", { p_invite: "i1" }]);
    expect(toast).toHaveBeenLastCalledWith("yeni@ornek.test çağrısı geri alındı.", "success");
  });

  it.each([["", "E-posta adresi geçerli değil. Denetleyip yeniden yazın."], ["ali@", "E-posta adresi geçerli değil. Denetleyip yeniden yazın."], ["TEKIN@ornek.test", "Bu kişi zaten ekibinizde."]])("%j gönderilmez, nedeni kutunun altında yazar", async (address, why) => {
    const u = await draw();
    fireEvent.changeText(u.getByTestId("ekip-eposta"), address);
    fireEvent(u.getByTestId("ekip-eposta"), "submitEditing");
    expect(u.getByText(why)).toBeTruthy();
    expect(server.writes()).toEqual([]);
    fireEvent.changeText(u.getByTestId("ekip-eposta"), "a@b.co");
    expect(!!u.queryByText(why)).toBe(false);
  });

  it.each([
    ["already_member", "Bu kişi başka bir kliniğin ekibinde. Katılabilmesi için önce oradan ayrılması gerekir."],
    ["too_many_invites", "Klinikte en çok 50 çağrı yanıt bekleyebilir. Önce gerekmeyenleri geri alın."],
    ["yarin_eklenen_kural", "İşlem tamamlanamadı. Biraz sonra yeniden deneyin."],
  ])("sunucunun reddi (%s) kutunun altında yazar, adres silinmez", async (code, why) => {
    server.replies.team_invite = () => refused(code);
    const u = await draw();
    fireEvent.changeText(u.getByTestId("ekip-eposta"), "a@b.co");
    await press(u, "ekip-cagir-dugme");
    expect(u.getByText(why)).toBeTruthy();
    expect(u.getByTestId("ekip-eposta").props.value).toBe("a@b.co");
  });
});

describe("internet yokken", () => {
  const INVITED = { invites: [{ id: "i1", email: "y@ornek.test", role: "technician" }] };
  it("KRİTİK: «Çevrimdışı» yazar, liste kalır, bütün düğmeler kapanır; bağlantı gelince kendiliğinden açılır", async () => {
    serve(INVITED);
    const u = await draw();
    await press(u, "ekip-uye-tekin");
    await act(async () => { mockReconnect(); });
    expect(server.calls).toHaveLength(1); // bağlıyken ağ olayı yeni istek üretmez
    server.replies.team_get = () => NO_REPLY;
    server.replies.team_set_role = () => NO_REPLY;
    await press(u, "ekip-rol-researcher");
    await press(u, "ekip-kaydet");
    expect(within(u.getByTestId("ekip-cevrimdisi")).getByText("Çevrimdışı")).toBeTruthy();
    expect(u.getByTestId("ekip-uye-tekin")).toBeTruthy();
    for (const id of ["ekip-kaydet", "ekip-cikar", "ekip-moduller-all", "ekip-rol-technician", "ekip-moduller-ai-pro-kedi", "ekip-geri-al-i1", "ekip-cagir-dugme", "ekip-cagri-rol-technician"]) expect([id, disabled(u, id)]).toEqual([id, true]);
    expect(u.getByTestId("ekip-eposta").props.editable).toBe(false);
    serve(INVITED);
    await act(async () => { mockReconnect(); });
    expect([!!u.queryByTestId("ekip-cevrimdisi"), disabled(u, "ekip-kaydet")]).toEqual([false, false]);
  });

  it("ilk açılışta internet yoksa liste yerine nedeni yazar; «Tekrar Dene» okur", async () => {
    server.replies.team_get = () => NO_REPLY;
    const u = await draw();
    expect([!!u.queryByTestId("ekip-liste"), u.queryByTestId("ekip-cevrimdisi") !== null]).toEqual([false, true]);
    serve({});
    await press(u, "ekip-tekrar");
    expect(u.getByTestId("ekip-liste")).toBeTruthy();
  });

  it("başka bir nedenle okunamazsa o neden yazar", async () => {
    server.replies.team_get = () => refused("not_allowed");
    const u = await draw();
    expect(within(u.getByTestId("ekip-hata")).getByText(/yalnız klinik yöneticisi/)).toBeTruthy();
  });
});

it("SIRA: geç gelen eski liste yenisinin üstüne yazmaz", async () => {
  const replies: ((r: unknown) => void)[] = [];
  const u = await (async () => { server.replies.team_get = () => NO_REPLY; return draw(); })();
  server.replies.team_get = () => new Promise((r) => { replies.push(r as never); }) as never;
  await act(async () => { mockReconnect(); });
  await press(u, "ekip-tekrar");
  const list = (id: string) => ({ data: teamBody({ members: [member(id)] }), error: null, status: 200 });
  await act(async () => { replies[1](list("yeni")); });
  await act(async () => { replies[0](list("eski")); });
  expect([u.queryByTestId("ekip-uye-yeni") !== null, !!u.queryByTestId("ekip-uye-eski")]).toEqual([true, false]);
});

it("iş sürerken öteki düğmeler kapalıdır, süren düğme bekleme gösterir", async () => {
  serve({ invites: [{ id: "i1", email: "y@ornek.test", role: "technician" }] });
  const u = await draw();
  let done: (r: unknown) => void = () => undefined;
  server.replies.team_set_role = () => new Promise((r) => { done = r as never; }) as never;
  await press(u, "ekip-uye-tekin");
  await press(u, "ekip-rol-researcher");
  await press(u, "ekip-kaydet");
  expect(u.getByTestId("ekip-kaydet").props.accessibilityState.busy).toBe(true);
  for (const id of ["ekip-cagir-dugme", "ekip-geri-al-i1", "ekip-cikar", "ekip-vazgec"]) expect([id, disabled(u, id)]).toEqual([id, true]);
  await act(async () => { done({ data: { ok: true }, error: null, status: 200 }); });
  expect([!!u.queryByTestId("ekip-duzenle"), disabled(u, "ekip-cagir-dugme")]).toEqual([false, false]);
});

it("KRİTİK: kaydedilmemiş değişiklik ve yazılmış adres «açık form» sayılır, ekrandan çıkarken sorulur; yalnız bakılan kişide sorulmaz", async () => {
  const u = await draw();
  const seen = [acikFormVarMi()];
  await press(u, "ekip-uye-tekin");
  seen.push(acikFormVarMi());
  await press(u, "ekip-rol-researcher");
  seen.push(acikFormVarMi());
  await press(u, "ekip-rol-technician");
  seen.push(acikFormVarMi());
  await press(u, "ekip-moduller-none");
  seen.push(acikFormVarMi());
  await press(u, "ekip-vazgec");
  seen.push(acikFormVarMi());
  await press(u, "ekip-uye-tekin");
  await press(u, "ekip-analizler-none");
  seen.push(acikFormVarMi());
  await press(u, "ekip-vazgec");
  await act(async () => { fireEvent.changeText(u.getByTestId("ekip-eposta"), "yeni@ornek.test"); });
  seen.push(acikFormVarMi());
  await act(async () => { fireEvent.changeText(u.getByTestId("ekip-eposta"), " "); });
  expect([...seen, acikFormVarMi()]).toEqual([false, false, true, false, true, false, true, true, false]);
});

it("KRİTİK SIRA: kaydederken ağ koparsa düğmeler hemen kapanır, yanıtı gecikecek yeni okuma beklenmez", async () => {
  const u = await draw();
  await press(u, "ekip-uye-tekin");
  await press(u, "ekip-rol-researcher");
  server.replies.team_set_role = () => NO_REPLY;
  server.replies.team_get = () => new Promise(() => undefined) as never;
  await press(u, "ekip-kaydet");
  expect([!!u.queryByTestId("ekip-cevrimdisi"), disabled(u, "ekip-kaydet"), !!u.getByTestId("ekip-kaydet").props.accessibilityState.busy]).toEqual([true, true, false]);
});

it("okunurken bekleme görünür", async () => {
  server.replies.team_get = () => new Promise(() => undefined) as never;
  expect((await draw()).getByTestId("ekip-bekleniyor")).toBeTruthy();
});

it("bölümün adı bilgisayarda listenin başında, telefonda yalnız üst çubukta yazar", async () => {
  const size = wideWindow();
  expect((await draw()).getByText("Ekibim")).toBeTruthy();
  size.mockRestore();
  const phone = wideWindow(390, 844);
  expect(!!(await draw()).queryByText("Ekibim")).toBe(false);
  phone.mockRestore();
});
