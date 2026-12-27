// Author: mertaygn, cglrgrkn
/**
 * BG24: "+ Hasta ekle" / "Hayvan Ekle" / "Örnek Ekle" — kayıt sayfasına gider ve YENİ KAYIT FORMU AÇIK gelir (eskiden yalnız listeye
 * götürüyordu; kullanıcı "Yeni kayıt"ı bir kez daha arıyordu). İstek tek kullanımlıktır (`AppNavContext`), menüden gidişte form kapalı gelir.
 */
import { useAppNav } from "@/context/AppNavContext";

export function useYeniKayitAc(): () => void {
  const { navigateTo, yeniKayitIste } = useAppNav();
  return () => {
    yeniKayitIste?.(true);
    navigateTo("patients");
  };
}
