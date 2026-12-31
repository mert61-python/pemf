// Author: mertaygn, cglrgrkn
/**
 * Seans sonundaki hasta tepkisi. Kayda Türkçesi yazılır (veri; değişmez), okuyan kendi dilinde görür. Not «Sakinleşti, Uyudu — serbest yazı»
 * biçimindedir (`ObservationNotesModal.save`); raporlardaki eşi `common/session_reaction.py`.
 */
import type { TFunction } from "i18next";

const KEYS = {
  "Sakinleşti": "sakinlesti", "Hareket etti": "hareketEtti", "Uyudu": "uyudu", "Endişeli": "endiseli", "Tepki yok": "tepkiYok", "Rahatsızlık": "rahatsizlik",
} as const;
type Reaction = keyof typeof KEYS;

export const REACTIONS = Object.keys(KEYS) as Reaction[];
export const NOTE_SEPARATOR = " — ";
export const reactionLabel = (t: TFunction, reaction: Reaction): string => t(`hasta.gozlem.tepki.${KEYS[reaction]}`);

/** Notun başındaki tepkiler etkin dilde; serbest yazı ve bilinmeyen söz aynen. */
export function translateReactions(t: TFunction, note: string): string {
  const [head, ...rest] = note.split(NOTE_SEPARATOR);
  const items = head.split(", ");
  if (!items.every((x): x is Reaction => x in KEYS)) return note;
  return [items.map((x) => reactionLabel(t, x)).join(", "), ...rest].join(NOTE_SEPARATOR);
}
