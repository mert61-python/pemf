// Author: mertaygn, cglrgrkn
/**
 * Saklama süresi dolan ya da kimliği silinen kayıtta sunucu ad ve not yerine bir işaret saklar (`database/thdb_pii.py`). İşaret ekrana, onay
 * sorusuna ve dosya adına çıkmaz: kişi ne olduğunu okur. Kayıttaki değer değişmez.
 */
import type { TFunction } from "i18next";
import { translateReactions } from "@/utils/sessionReaction";

const MARKS = ["[REDACTED]", "[ANONIM]"];
type Value = string | null | undefined;

export const isRemoved = (value: Value): boolean => MARKS.includes((value ?? "").trim());

/** Dosya adı ve düzenleme kutusu: silinmiş ya da boş değerin yerine `fallback`. */
export const valueOr = (value: Value, fallback: string): string => (value && !isRemoved(value) ? value : fallback);

/** Hastanın, örneğin ya da operatörün adı; bilinmiyorsa "". */
export const nameText = (t: TFunction, value: Value): string => (isRemoved(value) ? t("hasta.kart.adSilindi") : (value ?? "").trim());

/** Seansın notu, hasta tepkisi etkin dilde; yoksa "". */
export const noteText = (t: TFunction, value: Value): string => (isRemoved(value) ? t("hasta.gozlem.notSilindi") : translateReactions(t, (value ?? "").trim()));
