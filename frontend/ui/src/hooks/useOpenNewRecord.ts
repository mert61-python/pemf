// Author: mertaygn, cglrgrkn
/**
 * BG24: "+ Hasta ekle" / "Hayvan Ekle" / "Örnek Ekle" — kayıt sayfasına gider ve YENİ KAYIT FORMU AÇIK gelir (eskiden yalnız listeye
 * götürüyordu; kullanıcı "Yeni kayıt"ı bir kez daha arıyordu). İstek tek kullanımlıktır (`AppNavContext`), menüden gidişte form kapalı gelir.
 * DA-46: `returnBack` — hayvan bir iş için ekleniyorsa (Teşhis / Seans hayvan soruyor) kayıttan sonra o ekrana dönülür; vazgeçilirse dönülmez.
 */
import { useAppNav } from "@/context/AppNavContext";

export function useOpenNewRecord(returnBack = false): () => void {
  const { navigateTo, yeniKayitIste } = useAppNav();
  return () => {
    yeniKayitIste?.(true, returnBack);
    navigateTo("patients");
  };
}
