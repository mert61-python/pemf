// Author: mertaygn, cglrgrkn
/**
 * Klinik ekibi (2.4.5 · Y823): Supabase'teki `team_*`, `my_invites` ve `invite_answer` işlevleri. Kimin neyi değiştirebileceğine VERİ TABANI karar
 * verir; burada yalnız istek, yanıtın okunması ve ret kodunun cümlesi var. İstek açık oturumla gider (`supabaseAuth`), cihazdaki sunucuya uğramaz.
 */
import type { TFunction } from "i18next";
import { MODULE_IDS, MODULE_OF_PART, ROLE_IDS, type ModuleId, type RoleId } from "@/config/moduleCatalog";
import { supabaseAuth } from "@/services/supabaseAuth";

/** Supabase istemcisinin kendi zaman aşımı yoktur; yarı açık ağda düğme sonsuza dek dönmesin. */
export const TEAM_TIMEOUT_MS = 20_000;

/** Veri tabanının ret kodları. */
export const TEAM_CODES = [
  "not_signed_in", "not_allowed", "self_change", "not_found", "last_admin", "not_in_clinic_license", "unknown_role", "unknown_module", "unknown_part",
  "unknown_permission", "already_member", "invite_expired", "platform_admin_cannot_join", "invalid_value", "too_many_invites",
] as const;
/** `offline`: yanıt gelmedi. `failed`: tanınmayan ret ya da sunucu hatası. */
export type TeamFailure = (typeof TEAM_CODES)[number] | "offline" | "failed";
export type TeamResult<T = object> = ({ ok: true } & T) | { ok: false; code: TeamFailure };

/** Kişiye verilenler: `null` = kliniğin tamamı, `[]` = hiçbiri. */
export type Grant = string[] | null;
export interface TeamMember {
  id: string;
  email: string;
  name: string;
  role: string;
  modules: Grant;
  parts: Grant;
  isMe: boolean;
}
/** `invitedBy`: çağıranın adı ya da e-postası; bilinmiyorsa `null`. */
export interface TeamInvite { id: string; email: string; role: string; expires: string | null; invitedBy: string | null }
export interface Team {
  clinic: string;
  /** Kliniğin açık modülleri; herkese açık olan `seans` listede yer almaz (kişiye göre kapatılamaz). */
  modules: ModuleId[];
  /** Klinikte açık analizler. */
  parts: string[];
  roles: RoleId[];
  members: TeamMember[];
  invites: TeamInvite[];
}
/** `leaves`: kabul edilirse ayrılınacak klinik. */
export interface ClinicInvite { id: string; clinic: string; role: string; leaves: string | null }

/** Kişiye göre kapatılamayan modül. */
const ALWAYS_OPEN: ModuleId = "seans";

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const rows = (v: unknown): Dict[] => (Array.isArray(v) ? v.filter(isDict) : []);
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const grant = (v: unknown): Grant => (Array.isArray(v) ? texts(v) : null);

async function call(name: string, args?: Dict): Promise<TeamResult<{ body: Dict }>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), TEAM_TIMEOUT_MS); });
  try {
    const reply = await Promise.race([supabaseAuth.rpc(name, args), late]);
    // Veri tabanının verdiği her hatada kod vardır; kodsuz hata = yanıt gelmedi.
    if (!reply || (reply.error && !reply.error.code)) return { ok: false, code: "offline" };
    if (reply.error) return { ok: false, code: reply.status === 401 ? "not_signed_in" : "failed" };
    const body: Dict = isDict(reply.data) ? reply.data : {};
    if (body.ok === true) return { ok: true, body };
    return { ok: false, code: TEAM_CODES.find((c) => c === body.code) ?? "failed" };
  } catch {
    return { ok: false, code: "offline" };
  } finally {
    clearTimeout(timer);
  }
}

const readMember = (m: Dict): TeamMember => ({
  id: text(m.user_id), email: text(m.email), name: text(m.name) || text(m.email), role: text(m.role), isMe: m.is_me === true,
  modules: grant(m.modules)?.filter((code) => code !== ALWAYS_OPEN) ?? null, parts: grant(m.parts),
});

export async function readTeam(): Promise<TeamResult<{ team: Team }>> {
  const r = await call("team_get");
  if (!r.ok) return r;
  const { clinic, modules, parts, roles, members, invites } = r.body;
  const open = rows(modules).flatMap((m) => (m.state === "open" ? [m.code] : []));
  const sent = rows(roles).map((x) => x.code);
  return {
    ok: true,
    team: {
      clinic: isDict(clinic) ? text(clinic.name) : "",
      modules: MODULE_IDS.filter((id) => id !== ALWAYS_OPEN && open.includes(id)),
      parts: texts(parts).filter((p) => Object.hasOwn(MODULE_OF_PART, p)),
      roles: ROLE_IDS.filter((id) => sent.includes(id)),
      members: rows(members).map(readMember),
      invites: rows(invites).map((i) => ({ id: text(i.id), email: text(i.email), role: text(i.role), expires: text(i.expires) || null, invitedBy: text(i.invited_by) || null })),
    },
  };
}

export const inviteMember = (email: string, role: string) => call("team_invite", { p_email: email, p_role: role });
export const cancelInvite = (id: string) => call("team_invite_cancel", { p_invite: id });
export const removeMember = (user: string) => call("team_remove", { p_user: user });

export type MemberSide = "modules" | "parts" | "role";
/** `saved` / `left`: yarıda kaldıysa yazılanlar ve yazılmayanlar. */
export type SaveResult = { ok: true } | { ok: false; code: TeamFailure; saved: MemberSide[]; left: MemberSide[] };

const same = (a: Grant, b: Grant): boolean => JSON.stringify(a && [...a].sort()) === JSON.stringify(b && [...b].sort());
type Rights = Pick<TeamMember, "role" | "modules" | "parts">;
export const sameRights = (a: Rights, b: Rights): boolean => a.role === b.role && same(a.modules, b.modules) && same(a.parts, b.parts);

/**
 * Kişinin değişen yanlarını sırayla yazar; ilk rette durur. Önce kısıtlar, EN SON rol: yarıda kalırsa kişi geniş rolü kısıtsız almış olmaz.
 */
export async function saveMember(member: TeamMember, next: Rights): Promise<SaveResult> {
  const steps: [MemberSide, () => Promise<TeamResult>][] = [];
  if (!same(next.modules, member.modules)) steps.push(["modules", () => call("team_set_modules", { p_user: member.id, p_modules: next.modules })]);
  if (!same(next.parts, member.parts)) steps.push(["parts", () => call("team_set_parts", { p_user: member.id, p_parts: next.parts })]);
  if (next.role !== member.role) steps.push(["role", () => call("team_set_role", { p_user: member.id, p_role: next.role })]);
  const sides = steps.map(([side]) => side);
  for (const [i, [, write]] of steps.entries()) {
    const r = await write();
    if (!r.ok) return { ok: false, code: r.code, saved: sides.slice(0, i), left: sides.slice(i) };
  }
  return { ok: true };
}

export async function readMyInvites(): Promise<ClinicInvite[]> {
  const r = await call("my_invites");
  return r.ok ? rows(r.body.invites).map((i) => ({ id: text(i.id), clinic: text(i.clinic), role: text(i.role), leaves: text(i.leaves) || null })) : [];
}
export const answerInvite = (id: string, accept: boolean) => call("invite_answer", { p_invite: id, p_accept: accept });

/** Neden olmadığı ve ne yapılacağı. */
export function teamFailureText(t: TFunction, code: TeamFailure): string {
  const sentences: Record<TeamFailure, string> = {
    offline: t("ayarlar.ekip.hata.cevrimdisi"),
    failed: t("ayarlar.ekip.hata.olmadi"),
    not_signed_in: t("ayarlar.ekip.hata.oturum"),
    not_allowed: t("ayarlar.ekip.hata.yetki"),
    self_change: t("ayarlar.ekip.hata.kendisi"),
    not_found: t("ayarlar.ekip.hata.bulunamadi"),
    last_admin: t("ayarlar.ekip.hata.sonYonetici"),
    not_in_clinic_license: t("ayarlar.ekip.hata.klinikteYok"),
    unknown_role: t("ayarlar.ekip.hata.rolYok"),
    unknown_module: t("ayarlar.ekip.hata.modulYok"),
    unknown_part: t("ayarlar.ekip.hata.analizYok"),
    unknown_permission: t("ayarlar.ekip.hata.yetkiYok"),
    already_member: t("ayarlar.ekip.hata.baskaKlinikte"),
    invite_expired: t("ayarlar.ekip.hata.cagriBitti"),
    platform_admin_cannot_join: t("ayarlar.ekip.hata.katilamaz"),
    invalid_value: t("ayarlar.ekip.hata.eposta"),
    too_many_invites: t("ayarlar.ekip.hata.cokCagri"),
  };
  return sentences[code];
}
