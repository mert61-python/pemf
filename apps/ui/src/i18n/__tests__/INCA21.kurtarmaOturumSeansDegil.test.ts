// Author: mertaygn, cglrgrkn
/**
 * INC-A-21 (Y596 · erken inceleme A:G5-K2 PLT-3, DÜŞÜK) — kurtarma kodu bandının "Sonra hatırlat" erişilebilirlik etiketi TR'de "bu açılışta
 * gizler" diyor, EN'de "for this session" diyordu. Terim sözlüğünde (tools/i18n/terimler.json, K-4) Session = SEANS (tedavi seansı); "uygulamanın bu
 * açılışı" anlamında "session" demek kullanıcıya "bu tedavi seansında" diye okunur.
 * KALICI KAPI: A'nın `bant.json` `kurtarma.*` bölümünde TR metni "seans" demiyorsa EN metni "session" DEMEZ.
 */
import tr from "@/i18n/tr/bant.json";
import en from "@/i18n/en/bant.json";

function duzlestir(d: Record<string, unknown>, on = ""): [string, string][] {
  return Object.entries(d).flatMap(([k, v]) =>
    v && typeof v === "object" ? duzlestir(v as Record<string, unknown>, `${on}${k}.`) : [[`${on}${k}`, String(v)] as [string, string]],
  );
}

describe("INC-A-21 — kurtarma bandında EN 'session' yalnız TR 'seans' iken", () => {
  it("kurtarma.* — TR seans demiyorsa EN session demez", () => {
    const trD = Object.fromEntries(duzlestir((tr as Record<string, Record<string, unknown>>).kurtarma, "kurtarma."));
    const sapan = duzlestir((en as Record<string, Record<string, unknown>>).kurtarma, "kurtarma.").filter(
      ([k, v]) => /session/i.test(v) && !/seans/i.test(trD[k] ?? ""),
    );
    expect(sapan).toEqual([]);
  });

  it("'Sonra hatırlat' etiketi EN'de de 'uygulama yeniden başlatılana dek' anlamını taşır", () => {
    const v = (en as { kurtarma: { sonraHatirlatEtiketi: string } }).kurtarma.sonraHatirlatEtiketi;
    expect(v).toMatch(/until the app is restarted/);
    expect((tr as { kurtarma: { sonraHatirlatEtiketi: string } }).kurtarma.sonraHatirlatEtiketi).toMatch(/bu açılışta/);
  });
});
