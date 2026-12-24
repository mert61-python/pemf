// Author: mertaygn, cglrgrkn
/**
 * INC-A-48 (1) (Y690 · E:G5b-5c kapanışı K-e57; Y694 koordinatör kararı) — kurtarma kodu bandı (RecoveryCodeBanner) ÜÇ profilde de çizilir
 * (AppShell), ama açıklaması "hasta kayıtları" diyordu: ev sahibine (kendi hayvanları) ve araştırmaya (örnek kayıtları) yanlış. Bileşene profil
 * dalı eklemek yerine (Y694) metin profilden bağımsız: "kayıtlarınız" / "your records". Uyarının anlamı ve vurgusu AYNEN (yalnız bu yedek
 * anahtarla açılır · bir kopyasını bilgisayarın dışında saklayın).
 * KALICI KAPI: `bant.json` `kurtarma.*` TR'de "hasta", EN'de "patient" DEMEZ (bant her profilde görünür).
 */
import tr from "@/i18n/tr/bant.json";
import en from "@/i18n/en/bant.json";

function duzlestir(d: Record<string, unknown>, on = ""): [string, string][] {
  return Object.entries(d).flatMap(([k, v]) =>
    v && typeof v === "object" ? duzlestir(v as Record<string, unknown>, `${on}${k}.`) : [[`${on}${k}`, String(v)] as [string, string]],
  );
}
const kurtarma = (d: unknown) => duzlestir((d as Record<string, Record<string, unknown>>).kurtarma, "kurtarma.");

describe("INC-A-48 (1) — kurtarma bandı profilden bağımsız konuşur", () => {
  it("KRİTİK: kurtarma.* TR'de 'hasta' geçmez (ev sahibi / araştırma da görür)", () => {
    expect(kurtarma(tr).filter(([, v]) => /hasta/i.test(v))).toEqual([]);
  });

  it("KRİTİK: kurtarma.* EN'de 'patient' geçmez", () => {
    expect(kurtarma(en).filter(([, v]) => /patient/i.test(v))).toEqual([]);
  });

  it("uyarının anlamı ve vurgusu AYNEN: yalnız bu yedek anahtarla açılır + kopyası bilgisayarın dışında", () => {
    const t = (tr as { kurtarma: { aciklamaSade: string } }).kurtarma.aciklamaSade;
    const e = (en as { kurtarma: { aciklamaSade: string } }).kurtarma.aciklamaSade;
    expect(t).toBe("Bilgisayar bozulursa kayıtlarınız yalnız bu yedek anahtarla (kurtarma kodu) açılır; bir kopyasını bilgisayarın dışında saklayın.");
    expect(e).toBe("If this computer fails, your records can only be opened with this backup key (recovery code); keep a copy outside this computer.");
  });
});
