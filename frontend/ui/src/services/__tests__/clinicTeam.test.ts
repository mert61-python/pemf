// Author: mertaygn, cglrgrkn
/** Ekip isteklerinin sınırı: yanıtın okunması, ret ile yanıtsızlığın ayrılması, yalnız değişenin yazılması, her ret kodunun ayrı cümlesi. */
jest.mock("@/services/supabaseAuth", () => ({ supabaseAuth: { rpc: (n: string, a?: unknown) => mockRpc(n, a) } }));
import i18n from "i18next";
import {
  answerInvite, cancelInvite, inviteMember, readMyInvites, readTeam, removeMember, saveMember, TEAM_CODES, TEAM_TIMEOUT_MS, teamFailureText, type Team, type TeamFailure,
} from "@/services/clinicTeam";
import { member, NO_REPLY, ok, refused, server, teamBody } from "./teamServer";

let mockRpc: (name: string, args?: unknown) => unknown;
beforeEach(() => { server.reset(); mockRpc = (n, a) => server.rpc(n, a); });
const team = async (over: Record<string, unknown> = {}): Promise<Team> => {
  server.replies.team_get = () => ({ data: teamBody(over), error: null, status: 200 });
  const r = await readTeam();
  if (!r.ok) throw new Error(r.code);
  return r.team;
};

it("ekip okunur: açık modüller (herkese açık olan hariç), analizler, roller, üyeler, çağrılar", async () => {
  const t = await team({ invites: [{ id: "i1", email: "yeni@ornek.test", role: "researcher", expires: "2027-01-14T20:51:46+03:00", invited_by: "Ayşe Yönetici" }, { id: "i2", email: "b@ornek.test", role: "technician", invited_by: null }] });
  expect(t).toMatchObject({ clinic: "Mavi Klinik", modules: ["ai-pro-kedi", "klinik-goruntu"], parts: ["landmark", "thermal"], roles: ["clinic_admin", "veterinarian", "technician", "researcher"] });
  expect(t.members[0]).toEqual({ id: "yonetici", email: "yonetici@ornek.test", name: "Ayşe Yönetici", role: "clinic_admin", modules: null, parts: null, isMe: true });
  expect(t.members[1]).toMatchObject({ isMe: false, modules: ["ai-pro-kedi", "petri-fantom"] });
  expect(t.invites).toEqual([{ id: "i1", email: "yeni@ornek.test", role: "researcher", expires: "2027-01-14T20:51:46+03:00", invitedBy: "Ayşe Yönetici" }, { id: "i2", email: "b@ornek.test", role: "technician", expires: null, invitedBy: null }]);
});

it("eksik ya da tanınmayan alan listeyi bozmaz: adsız üye e-postasıyla, bilinmeyen modül / analiz / rol yok sayılır", async () => {
  const t = await team({ clinic: null, modules: [{ code: "yeni-modul", state: "open" }, "x"], parts: ["thermal", "yeni_analiz", 7], roles: [{ code: "baskan" }], members: [member("a", { name: null, modules: ["seans"] }), null], invites: undefined });
  expect(t).toMatchObject({ clinic: "", modules: [], parts: ["thermal"], roles: [], invites: [] });
  expect(t.members).toEqual([expect.objectContaining({ name: "a@ornek.test", modules: [] })]);
  expect((await team({ parts: null })).parts).toEqual([]);
});

it.each<[string, () => unknown, TeamFailure]>([
  ["ret kodu", () => refused("not_allowed"), "not_allowed"],
  ["tanınmayan ret", () => refused("yeni_kural"), "failed"],
  ["biçimsiz yanıt", () => ({ data: null, error: null, status: 200 }), "failed"],
  ["ağ yok", () => NO_REPLY, "offline"],
  ["istemci fırlattı", () => { throw new TypeError("x"); }, "offline"],
  ["oturum geçersiz", () => ({ data: null, error: { code: "42501" }, status: 401 }), "not_signed_in"],
  ["sunucu hatası", () => ({ data: null, error: { code: "XX000" }, status: 500 }), "failed"],
])("%s → %s", async (_n, reply, code) => {
  server.replies.team_get = reply as never;
  expect(await readTeam()).toEqual({ ok: false, code });
});

it("yanıt hiç gelmezse 20 saniyede vazgeçilir", async () => {
  jest.useFakeTimers();
  server.replies.team_get = () => new Promise(() => undefined);
  const r = readTeam();
  await jest.advanceTimersByTimeAsync(TEAM_TIMEOUT_MS);
  await expect(r).resolves.toEqual({ ok: false, code: "offline" });
  jest.useRealTimers();
});

it("KRİTİK: üyenin yalnız değişen yanı yazılır; «tamamı» null, «hiçbiri» boş liste gider; sıra değişikliği değişiklik sayılmaz", async () => {
  const [, tekin] = (await team()).members;
  await saveMember(tekin, { role: "technician", modules: ["petri-fantom", "ai-pro-kedi"], parts: null });
  expect(server.writes()).toEqual([]);
  await saveMember(tekin, { role: "researcher", modules: null, parts: [] });
  expect(server.writes()).toEqual([
    ["team_set_modules", { p_user: "tekin", p_modules: null }], ["team_set_parts", { p_user: "tekin", p_parts: [] }], ["team_set_role", { p_user: "tekin", p_role: "researcher" }],
  ]);
});

it("KRİTİK: ilk rette durur; rol EN SON yazıldığı için kısıt yazılamadıysa geniş rol de yazılmaz; nerede kaldığı bildirilir", async () => {
  const [, tekin] = (await team()).members;
  server.replies.team_set_parts = () => NO_REPLY;
  expect(await saveMember(tekin, { role: "clinic_admin", modules: [], parts: [] })).toEqual({ ok: false, code: "offline", saved: ["modules"], left: ["parts", "role"] });
  expect(server.writes().map(([n]) => n)).toEqual(["team_set_modules", "team_set_parts"]);
  server.replies.team_set_role = () => refused("last_admin");
  expect(await saveMember(tekin, { ...tekin, role: "clinic_admin" })).toEqual({ ok: false, code: "last_admin", saved: [], left: ["role"] });
});

it("çağırma, geri alma, çıkarma ve yanıt doğru işlevi doğru alanlarla çağırır", async () => {
  await inviteMember("a@b.co", "technician");
  await cancelInvite("i1");
  await removeMember("u1");
  await answerInvite("i2", true);
  await answerInvite("i3", false);
  expect(server.calls).toEqual([
    ["team_invite", { p_email: "a@b.co", p_role: "technician" }], ["team_invite_cancel", { p_invite: "i1" }], ["team_remove", { p_user: "u1" }],
    ["invite_answer", { p_invite: "i2", p_accept: true }], ["invite_answer", { p_invite: "i3", p_accept: false }],
  ]);
});

it("kişinin çağrıları: ayrılacağı klinik; okunamazsa boş", async () => {
  server.replies.my_invites = () => ok({ invites: [{ id: "i1", clinic: "Mavi", role: "technician", leaves: "Yeşil" }, { id: "i2", clinic: "Sarı", role: "researcher", leaves: null }] });
  expect(await readMyInvites()).toEqual([{ id: "i1", clinic: "Mavi", role: "technician", leaves: "Yeşil" }, { id: "i2", clinic: "Sarı", role: "researcher", leaves: null }]);
  server.replies.my_invites = () => NO_REPLY;
  expect(await readMyInvites()).toEqual([]);
});

it.each(["tr", "en"])("her ret kodunun ayrı cümlesi var (%s)", async (lang) => {
  await i18n.changeLanguage(lang);
  const all = [...TEAM_CODES, "offline", "failed"] as TeamFailure[];
  const sentences = all.map((code) => teamFailureText(i18n.t, code));
  expect(new Set(sentences).size).toBe(all.length);
  for (const s of sentences) expect(s).toMatch(/^[A-ZÇĞİÖŞÜ].{15,}\.$/);
  await i18n.changeLanguage("tr");
});
