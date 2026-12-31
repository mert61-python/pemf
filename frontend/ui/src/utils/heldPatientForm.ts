// Author: mertaygn, cglrgrkn
/**
 * BG81 — oturum İSTEM DIŞI bitince (şifre başka yerde değişti, hesap kapatıldı, yenileme reddedildi) uygulama sökülür ve yazılmakta olan hasta
 * formu kayboluyordu. Form yalnız BELLEKTE tutulur (diske yazılmaz); AYNI hesap girip AYNI profili seçince Hastalar formu bıraktığı gibi açar.
 * YE-1: menüden başka bölüme geçince de tutulur (hiçbir şey yazılmamışsa tutulmaz); Hastalar'a dönünce olduğu gibi açılır.
 * Bilerek çıkışta ve başka hesap girince silinir. Kişi (hekim) ayrımı ekranda: form yalnız yazanın kimliği gelince görünür (DA-35 kuralı).
 */
import type { UserMode } from "@/context/UserModeContext";
import { yearsFromMonths } from "@/utils/ageRecord";

export interface PatientFormDraft {
  /** Formu yazanın kimliği (etkin operatör; operatörsüz klinikte hesap). */
  identity: string;
  /** Formun kimliği — kaydı bu arada tamamlanan form geri açılmaz. */
  key: object;
  editingId: string | null;
  form: Record<string, string>;
  baseline: Record<string, string>;
  ageUnit: "yil" | "ay";
  otherSpecies: boolean;
}
type OpenForm = { profile: UserMode; draft: PatientFormDraft };

const accountKey = (email: string | undefined): string => (email ?? "").trim().toLowerCase();

let reader: (() => OpenForm | null) | null = null;
let held: (OpenForm & { account: string }) | null = null;
/** Bilerek çıkış başladı: sökülen ekran formu geri koyamaz. */
let leaving = false;

/** Açık formu okuyacak işlevi kaydeder (Hastalar ekranı); dönen işlev kaydı kaldırır. */
export function registerOpenForm(read: () => OpenForm | null): () => void {
  reader = read;
  return () => { if (reader === read) reader = null; };
}

/** Oturum istem dışı bitti: açık form varsa bu hesap için tutulur. */
export function holdOpenForm(account: string): void {
  const open = reader?.();
  if (open) held = { ...open, account: accountKey(account) };
}

/** Formda kullanıcının yazdığı bir şey var mı (yeni kayıtta dolu alan, düzenlemede değişen alan). "Ay" ile açılan yaşın ilk hâli YIL saklanır. */
const written = ({ editingId, form, baseline, ageUnit }: PatientFormDraft): boolean =>
  Object.entries(form).some(([field, value]) => editingId
    ? (value && field === "age" && ageUnit === "ay" ? String(yearsFromMonths(Number(value))) : value.trim()) !== baseline[field].trim()
    : value.trim() !== "");

/** Hastalar ekranından başka bölüme geçildi. */
export function holdFormOnLeave(account: string | undefined): void {
  const open = leaving ? null : reader?.();
  if (open && written(open.draft)) held = { ...open, account: accountKey(account) };
}

/** Yeni oturum: form başka hesabınsa silinir. */
export function keepHeldFormFor(account: string): void {
  leaving = false;
  if (held && held.account !== accountKey(account)) held = null;
}

/** `key` verilmezse (bilerek çıkış) hepsi, verilirse yalnız o form silinir. */
export function dropHeldForm(key?: object): void {
  if (!key) leaving = true;
  if (!key || held?.draft.key === key) held = null;
}

export function hasHeldForm(account: string | undefined, profile: UserMode): boolean {
  return !!held && held.profile === profile && held.account === accountKey(account);
}

/** Tutulan formu verir ve siler (bir kez açılır). */
export function takeHeldForm(account: string | undefined, profile: UserMode): PatientFormDraft | null {
  if (!held || !hasHeldForm(account, profile)) return null;
  const { draft } = held;
  held = null;
  return draft;
}
