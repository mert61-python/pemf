// Author: mertaygn, cglrgrkn
import i18n from "i18next";

/**
 * DA-42 (INC-A-53 PLT-3) — ekrandaki büyük harf, UYGULAMANIN diliyle. `textTransform: "uppercase"` Android'de TELEFONUN dilini kullanır:
 * telefon İngilizce, uygulama Türkçeyken "İPTAL" yerine "IPTAL" yazıyordu.
 */
export const localeUpperCase = (s: string): string => (i18n.language === "tr" ? s.replace(/i/g, "İ") : s).toUpperCase();
