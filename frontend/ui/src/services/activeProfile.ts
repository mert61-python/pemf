// Author: mertaygn, cglrgrkn
/**
 * Etkin arayüz profili — bileşen dışındaki kod için (istek başlığı, metin yardımcıları). `UserModeContext.setUserMode` yazar
 * (`apiClient.setProfilBasligi`); yalnız bellekte durur, kalıcı değildir. Erişim kapısı DEĞİL.
 */
let profil: string | null = null;
let writes = 0;
/** Dönen işlev yalnız BU yazışı siler: arada yeni kök yazdıysa dokunmaz (bkz. `okBridge.setOnayIsleyici`). */
export const setActiveProfile = (p: string | null): (() => void) => {
  profil = p || null;
  const mine = ++writes;
  return () => { if (mine === writes) profil = null; };
};
export const activeProfile = (): string | null => profil;
/** Araştırma profili: ekranda hekim / hasta / teşhis yerine araştırmacı / örnek / sonuç yazar (sahip kararı #12). */
export const inResearchProfile = (): boolean => profil === "researcher";
