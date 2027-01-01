// Author: mertaygn, cglrgrkn
/**
 * Seans sonundaki hasta tepkisi. Kayda Türkçesi yazılır (veri; değişmez), okuyan kendi dilinde görür. Not «Sakinleşti, Uyudu — serbest yazı»
 * biçimindedir (`ObservationNotesModal.save`); raporlardaki eşi `common/session_reaction.py`.
 */
import type { TFunction } from "i18next";

const LABELS = {
  "Sakinleşti": (t: TFunction): string => t("hasta.gozlem.tepki.sakinlesti"),
  "Hareket etti": (t: TFunction): string => t("hasta.gozlem.tepki.hareketEtti"),
  "Uyudu": (t: TFunction): string => t("hasta.gozlem.tepki.uyudu"),
  "Endişeli": (t: TFunction): string => t("hasta.gozlem.tepki.endiseli"),
  "Tepki yok": (t: TFunction): string => t("hasta.gozlem.tepki.tepkiYok"),
  "Rahatsızlık": (t: TFunction): string => t("hasta.gozlem.tepki.rahatsizlik"),
};
type Reaction = keyof typeof LABELS;

export const REACTIONS = Object.keys(LABELS) as Reaction[];
/** Ötekilerle birlikte seçilmeyen tepki. */
const ALONE: Partial<Record<string, true>> = { "Tepki yok": true };

/** Basılan tepkiyi seçer ya da bırakır. Kayıtta "Hareket etti, Tepki yok" yazıyordu (`ALONE`). */
export function toggleReaction(selected: ReadonlySet<string>, pressed: Reaction): Set<string> {
  if (selected.has(pressed)) return new Set([...selected].filter((r) => r !== pressed));
  return new Set([...selected].filter((r) => !ALONE[pressed] && !ALONE[r])).add(pressed);
}
export const NOTE_SEPARATOR = " — ";
export const reactionLabel = (t: TFunction, reaction: Reaction): string => LABELS[reaction](t);

/** Notun başındaki tepkiler etkin dilde; serbest yazı ve bilinmeyen söz aynen. */
export function translateReactions(t: TFunction, note: string): string {
  const [head, ...rest] = note.split(NOTE_SEPARATOR);
  const items = head.split(", ");
  if (!items.every((x): x is Reaction => Object.hasOwn(LABELS, x))) return note;
  return [items.map((x) => reactionLabel(t, x)).join(", "), ...rest].join(NOTE_SEPARATOR);
}
