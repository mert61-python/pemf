// Author: mertaygn, cglrgrkn
import { etkinDilDegeri } from "@/i18n/state";

const VOWEL_TO_SUFFIX: Record<string, string> = {
  a: "ın", â: "ın", ı: "ın", e: "in", i: "in", î: "in", o: "un", u: "un", û: "un", ö: "ün", ü: "ün",
};

/**
 * Bir adın iyelik eki almış hâli: "Boncuk" → "Boncuk'un", "Kedi" → "Kedi'nin"; İngilizce arayüzde "Boncuk's". Ek kurulamıyorsa (ad harfle
 * bitmiyor ya da ünlüsü yok: "Örnek 12", "TRT") null — çağıran eki olmayan cümleyi kullanır.
 */
export function genitive(name: string): string | null {
  // Cihaz yereline bağlı kalmasın: "I" → "ı", "İ" → "i" elle; toLowerCase() İngilizce kuralla "I"yı "i" yapar.
  const lower = name.normalize("NFC").replace(/I/g, "ı").replace(/İ/g, "i").toLowerCase();
  if (!/[a-zçğıöşüâîû]$/.test(lower)) return null;
  if (etkinDilDegeri() === "en") return `${name}'s`;
  const vowels = lower.match(/[aâıeiîouûöü]/g);
  if (!vowels) return null;
  const endsWithVowel = /[aâıeiîouûöü]$/.test(lower);
  return `${name}'${endsWithVowel ? "n" : ""}${VOWEL_TO_SUFFIX[vowels[vowels.length - 1]]}`;
}
