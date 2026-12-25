// Author: mertaygn, cglrgrkn
/**
 * INC-A-71 (1) (Y729) — AÇIK FORM İŞARETİ: tanıtım açılınca ekran yeniden kurulur ve kaydedilmemiş form silinir. Formu olan ekran
 * `useAcikForm(formAcik)` ile işaret koyar; tanıtım başlatılırken (`OgreticiContext.baslat`) işaret varsa önce sorulur.
 */
import { useEffect } from "react";

let sayi = 0;

/** Şu an ekranda kaydedilmemiş bir form açık mı (çağrı ANINDA okunur). */
export const acikFormVarMi = (): boolean => sayi > 0;

/** `formAcik` true olduğu sürece işaret durur; form kapanınca ya da ekran sökülünce kendiliğinden kalkar. */
export function useAcikForm(formAcik: boolean): void {
  useEffect(() => {
    if (!formAcik) return undefined;
    sayi += 1;
    return () => {
      sayi -= 1;
    };
  }, [formAcik]);
}
