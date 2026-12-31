// Author: mertaygn, cglrgrkn
/** `GET /api/access/me` gövdesinin örneği (sunucu kapısının ürettiği biçim). Testler yalnız farkı yazar. */
import { MODULE_IDS, MODULE_OF_PART, PERMISSION_IDS, ROLE_IDS, type ModuleId } from "@/config/moduleCatalog";

type Lock = { code: string; reason: string | null; until: string | null };
export const lockOf = (code: string, reason: string | null = null, until: string | null = null): Lock => ({ code, reason, until });

const CAN: Record<string, readonly string[]> = {
  "patient.write": ["clinic_admin", "veterinarian", "researcher"],
  "record.delete": ["clinic_admin", "veterinarian"],
  "session.start": ROLE_IDS,
  "aipro.start": ["clinic_admin", "veterinarian", "researcher"],
  "analysis.run": ["clinic_admin", "veterinarian", "researcher"],
  "simulation.run": ["clinic_admin", "veterinarian", "researcher"],
  "team.manage": ["clinic_admin"],
};

export function accessBody(o: { role?: string; locks?: Partial<Record<ModuleId, Lock>>; partLocks?: Record<string, Lock>; until?: Partial<Record<ModuleId, string>>; rolesInCatalog?: boolean } & Record<string, unknown> = {}) {
  const { role = "veterinarian", locks = {}, partLocks = {}, until = {}, rolesInCatalog = true, ...rest } = o;
  // Modülü kapalı olan parça, modülün nedenini taşır (sunucu böyle yazar).
  const inherited = Object.fromEntries(Object.entries(MODULE_OF_PART).flatMap(([part, module]) => (locks[module] ? [[part, locks[module]]] : [])));
  return {
    lock: "on", signed_in: true, source: "online", as_of: "2027-03-01T08:00:00+00:00", v: 1, user_id: "u1", is_platform_admin: false,
    clinic: { id: "c1", name: "Örnek Klinik", active: true }, role, role_name: null,
    permissions: PERMISSION_IDS.filter((p) => CAN[p].includes(role)),
    modules: MODULE_IDS.map((code) => ({ code, state: "open", until: until[code] ?? null, parts: null })),
    catalog: { modules: [], parts: [], roles: [], permissions: PERMISSION_IDS.map((code) => ({ code, tr: code, en: code, ...(rolesInCatalog ? { roles: CAN[code] } : {}) })) },
    locks, part_locks: { ...inherited, ...partLocks }, denied: PERMISSION_IDS.filter((p) => !CAN[p].includes(role)),
    ...rest,
  };
}
