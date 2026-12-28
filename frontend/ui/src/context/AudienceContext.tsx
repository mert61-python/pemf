// Author: mertaygn, cglrgrkn
/**
 * AudienceContext — yazı basamağını hangi okura göre seçeceğimiz: evcil hayvan sahibinde yazı büyür (tasarım, "Yazı ve ölçü").
 * Değeri `UserModeProvider` verir; sağlayıcı yoksa (giriş, tek parça testi) hekim basamağı geçerlidir.
 */
import { createContext, useContext } from "react";

const AudienceContext = createContext(false);

export const AudienceProvider = AudienceContext.Provider;

/** Profil evcil hayvan sahibi mi? */
export function useOwnerAudience(): boolean {
  return useContext(AudienceContext);
}
