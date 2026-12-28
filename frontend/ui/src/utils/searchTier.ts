// Author: mertaygn, cglrgrkn
/**
 * BG13 — hasta / seans araması İKİ KADEMELİ: önce tam eşleşen ("exact"), altında yalnız harfleri benzeyen ("similar"): "ayse" yazınca
 * "Ayşe" de bulunur, hekim hastayı yok sanıp ikinci kez kaydetmez. Ş / S ayrımı korunur: benzer yazılış AYRI başlık altında gösterilir,
 * tam eşleşenle karışmaz (kural `aramaNormalize`de).
 */
import { aramaNormalize } from "@/utils/aramaNormalize";

export type SearchTier = "exact" | "similar";
type SearchText = string | null | undefined;

const words = (text: SearchText): string => aramaNormalize(text).replace(/\s+/g, " ");
/** Türkçe harfler ve öteki aksanlar düşer: ş→s, ı→i, ö→o. */
const plain = (text: string): string => text.replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** `query` metinlerden birinde geçiyor mu? Boş sorgu her şeyle tam eşleşir (süzme yok). */
export function searchTier(texts: SearchText[], query: SearchText): SearchTier | null {
  const q = words(query).trim();
  if (!q) return "exact";
  const all = texts.map(words);
  if (all.some((x) => x.includes(q))) return "exact";
  return all.some((x) => plain(x).includes(plain(q))) ? "similar" : null;
}

/** Listeyi sırasını koruyarak iki kademeye böler; eşleşmeyen düşer. */
export function splitBySearch<T>(list: T[], query: SearchText, texts: (item: T) => SearchText[]): { exact: T[]; similar: T[] } {
  const out = { exact: [] as T[], similar: [] as T[] };
  for (const item of list) {
    const tier = searchTier(texts(item), query);
    if (tier) out[tier].push(item);
  }
  return out;
}

/** BG8 — listede "25.12.2026" görünen gün kayıtta "2026-12-25": sunucudaki arama (`session/history_search.py`) ile aynı yazılışlar. */
export function searchableDates(value: SearchText): string[] {
  const text = String(value ?? "");
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (!m) return [text];
  const [, year, month, day] = m;
  return [text, ...[".", "/"].flatMap((sep) => [[day, month, year].join(sep), [Number(day), Number(month), year].join(sep)])];
}
