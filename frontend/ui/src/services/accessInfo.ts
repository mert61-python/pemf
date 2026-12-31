// Author: mertaygn, cglrgrkn
/**
 * Sunucunun hak bilgisi (`GET /api/access/me`, `POST /api/access/refresh`) ve ret gövdesi (`detail`): biçimleri ve savunmacı okuyucuları.
 * Kilidi arayüz HESAPLAMAZ; `locks` / `part_locks` / `denied` sunucu kapısının kendi kararıdır. Tanınmayan alan ve kod atlanır: yeni bir
 * sunucunun yazdığı bilinmeyen değer hiçbir şeyi kapatmaz.
 */
import { MODULE_IDS, MODULE_OF_PART, PERMISSION_IDS, type ModuleId, type PermissionId } from "@/config/moduleCatalog";
import { ACCESS_CODES, type AccessCode, type LockReason, type ModuleLock } from "@/hooks/useModule";

export interface AccessModuleRow {
  code: ModuleId;
  /** Son gün (yıl-ay-gün); süresizse `null`. */
  until: string | null;
}

export interface AccessInfo {
  lock: "off" | "log" | "on";
  signedIn: boolean;
  /** Bilgi internetten mi okundu, bu bilgisayardaki kayıttan mı; `none` = hiç okunamadı. */
  source: "none" | "online" | "file";
  /** Bilginin okunduğu an (ISO). */
  asOf: string | null;
  clinic: { name: string; active: boolean } | null;
  role: string | null;
  permissions: string[];
  modules: AccessModuleRow[];
  /** Bitiş gününden sonra modülün açık kaldığı gün sayısı. */
  graceDays: number;
  /** İzin → o izni taşıyan rollerin kodları (sunucu yazmadıysa boş). */
  rolesOf: Partial<Record<PermissionId, string[]>>;
  locks: Partial<Record<ModuleId, ModuleLock>>;
  partLocks: Record<string, ModuleLock>;
  denied: PermissionId[];
}

/** Bir isteğin erişim reddi: hangi modül / parça / izin yüzünden. */
export interface AccessRefusal extends ModuleLock {
  module: ModuleId | null;
  part: string | null;
  permission: PermissionId | null;
}

/** Sunucu ek süreyi yazmadıysa; sunucunun kendi varsayılanı. */
const GRACE_DAYS = 30;

type Dict = Record<string, unknown>;
const REASONS: readonly unknown[] = ["clinic_not_licensed", "user_not_granted", "expired", "unknown"] satisfies LockReason[];
const STATUS_OF_CODE: Record<AccessCode, number> = {
  sign_in_required: 401, clinic_inactive: 403, forbidden: 403, module_not_licensed: 402, part_not_licensed: 402,
};

const isDict = (v: unknown): v is Dict => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const oneOf = <T extends string>(allowed: readonly T[], v: unknown): T | null => (allowed.includes(v as T) ? (v as T) : null);
const isPart = (v: unknown): v is string => typeof v === "string" && Object.hasOwn(MODULE_OF_PART, v);

function readLock(v: unknown): ModuleLock | null {
  if (!isDict(v)) return null;
  const code = oneOf(ACCESS_CODES, v.code);
  return code && { code, reason: REASONS.includes(v.reason) ? (v.reason as LockReason) : null, until: text(v.until) };
}

function readLocks(v: unknown, known: (key: string) => boolean): Record<string, ModuleLock> {
  const locks: Record<string, ModuleLock> = {};
  for (const [key, raw] of Object.entries(isDict(v) ? v : {})) {
    const lock = readLock(raw);
    if (lock && known(key)) locks[key] = lock;
  }
  return locks;
}

const isModule = (key: unknown): key is ModuleId => oneOf(MODULE_IDS, key) !== null;

/** Yanıt hak bilgisi değilse `null`. */
export function readAccess(body: unknown): AccessInfo | null {
  if (!isDict(body)) return null;
  const lock = oneOf(["off", "log", "on"] as const, body.lock);
  if (!lock) return null;
  const rolesOf: AccessInfo["rolesOf"] = {};
  for (const row of list(isDict(body.catalog) ? body.catalog.permissions : null)) {
    const code = isDict(row) ? oneOf(PERMISSION_IDS, row.code) : null;
    if (code) rolesOf[code] = list((row as Dict).roles).filter((r): r is string => typeof r === "string");
  }
  return {
    lock,
    signedIn: body.signed_in === true,
    source: oneOf(["online", "file"] as const, body.source) ?? "none",
    asOf: text(body.as_of),
    clinic: isDict(body.clinic) ? { name: text(body.clinic.name) ?? "", active: body.clinic.active !== false } : null,
    role: text(body.role),
    permissions: list(body.permissions).filter((p): p is string => typeof p === "string"),
    modules: list(body.modules).flatMap((m) => (isDict(m) && isModule(m.code) ? [{ code: m.code, until: text(m.until) }] : [])),
    graceDays: Number.isInteger(body.grace_days) ? (body.grace_days as number) : GRACE_DAYS,
    rolesOf,
    locks: readLocks(body.locks, isModule),
    partLocks: readLocks(body.part_locks, isPart),
    denied: list(body.denied).flatMap((p) => oneOf(PERMISSION_IDS, p) ?? []),
  };
}

/**
 * Hata yanıtı erişim reddi mi? `status` + `detail.code` birlikte tutmalı; metne BAKILMAZ. Eşleşmemiş cihazın 401'i ve jetonun 402'si
 * kodsuzdur → `null`.
 */
export function readRefusal(status: number, detail: unknown): AccessRefusal | null {
  const lock = readLock(detail);
  if (!lock || STATUS_OF_CODE[lock.code] !== status) return null;
  const { module, part, permission } = detail as Dict;
  return { ...lock, module: oneOf(MODULE_IDS, module), part: isPart(part) ? part : null, permission: oneOf(PERMISSION_IDS, permission) };
}

const refusalListeners = new Set<() => void>();
/** Bir istek erişim reddi aldı → eldeki bilgi eskimiştir, depo yeniden okur. */
export function noteRefusal(): void {
  refusalListeners.forEach((listener) => listener());
}
export function onRefusal(listener: () => void): () => void {
  refusalListeners.add(listener);
  return () => void refusalListeners.delete(listener);
}
