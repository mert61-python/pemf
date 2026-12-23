// Author: mertaygn, cglrgrkn
/**
 * B5 (E:G5b-5) — bölümlü Ayarlar testlerinin ortak yardımcısı. Ekran artık YALNIZ seçili bölümü çizer; "Ayarlar'ın hiçbir yerinde X yok" /
 * "Ayarlar'da her dokunulabilir ≥ 44 px" gibi BÜTÜN ekran iddiaları her bölüme sırayla dokunarak toplanır (tek bölüme bakan iddia,
 * öteki bölümlerdeki kusuru göremezdi).
 */
import type { Sahne } from "../../context/__tests__/operatorAparati";

/** Listedeki bölüm düğmelerinin `testID`leri (çizim sırasıyla). */
export function bolumKimlikleri(): string[] {
  return (Array.from(document.querySelectorAll('[data-testid^="ayar-bolum-"]')) as HTMLElement[])
    .map((e) => e.getAttribute("data-testid") as string)
    .filter((id) => id !== "ayar-bolum-listesi");
}

/** Her bölüme sırayla dokunur; her bölümde `topla`yı çağırır (bölümün `testID`siyle). */
export async function herBolumde(s: Sahne, topla: (bolum: string) => void): Promise<void> {
  const kimlikler = bolumKimlikleri();
  if (!kimlikler.length) throw new Error("Ayarlar bölüm listesi çizilmedi");
  for (const id of kimlikler) {
    await s.testIdTikla(id);
    await s.bosalt(5);
    topla(id);
  }
}

/** SHP-8 (c): veri taşıma tek satırdan açılan pencerede — taşıma testleri önce pencereyi açar (yedek bölümü seçiliyken). */
export async function tasimaPenceresiniAc(s: Sahne): Promise<void> {
  await s.testIdTikla("veri-tasima-ac");
  await s.bosalt(3);
}

/** Bütün bölümlerin görünen metni (bölüm bölüm, alt alta). */
export async function tumBolumlerMetni(s: Sahne): Promise<string> {
  const parcalar: string[] = [];
  await herBolumde(s, () => parcalar.push(s.metin()));
  return parcalar.join("\n");
}
