// Author: mertaygn, cglrgrkn
/** Ekip işlevlerinin testteki veri tabanı: yanıt biçimi gerçek sunucudan alındı. `reply` tek çağrının yanıtını değiştirir, `calls` gönderilenleri tutar. */
type Reply = { data: unknown; error: { code?: string; message?: string } | null; status: number };
export const ok = (data: object = {}): Reply => ({ data: { ok: true, ...data }, error: null, status: 200 });
export const refused = (code: string): Reply => ({ data: { ok: false, code }, error: null, status: 200 });
export const NO_REPLY: Reply = { data: null, error: { code: "", message: "TypeError: fetch failed" }, status: 0 };

const ROLES = ["clinic_admin", "veterinarian", "technician", "researcher"];
export const member = (id: string, over: Record<string, unknown> = {}) => ({
  user_id: id, email: `${id}@ornek.test`, name: `Kişi ${id}`, role: "veterinarian", modules: null as string[] | null, parts: null as string[] | null, is_me: false, exceptions: {}, ...over,
});
export function teamBody(over: Record<string, unknown> = {}) {
  return {
    ok: true, clinic: { id: "c1", name: "Mavi Klinik", active: true }, roles: ROLES.map((code) => ({ code, tr: code, en: code })), parts: ["landmark", "thermal"],
    modules: [
      { code: "seans", state: "open", until: null }, { code: "ai-pro-kedi", state: "open", until: null }, { code: "klinik-goruntu", state: "open", until: "2027-12-31" },
      { code: "petri-fantom", state: "expired", until: "2026-11-01" }, { code: "bobrek", state: "closed", until: "2026-12-31" },
    ],
    members: [member("yonetici", { role: "clinic_admin", is_me: true, name: "Ayşe Yönetici" }), member("tekin", { role: "technician", name: "Tekin Teknisyen", modules: ["ai-pro-kedi", "petri-fantom"] })],
    invites: [] as object[], ...over,
  };
}

export const server = {
  calls: [] as [string, unknown][],
  replies: {} as Record<string, (args: unknown) => Reply | Promise<Reply>>,
  reset() { this.calls = []; this.replies = { team_get: () => ({ data: teamBody(), error: null, status: 200 }) }; },
  rpc(name: string, args?: unknown): Promise<Reply> {
    this.calls.push([name, args]);
    return Promise.resolve(this.replies[name]?.(args) ?? ok({ changed: true }));
  },
  /** Okuma dışındaki çağrılar. */
  writes(): [string, unknown][] { return this.calls.filter(([n]) => n !== "team_get" && n !== "my_invites"); },
};
