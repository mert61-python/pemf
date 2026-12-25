// Author: mertaygn, cglrgrkn
/**
 * BLD-11 (Y567 · SHP-22, D:G6a2) — yeni sürüm hazır (sessiz, günde en çok bir). Kaynak telefonun kendi sürüm denetimidir
 * (`mobileUpdate.guncellemeVarMi`): bilgisayarın yazılımını başlatıcı günceller, sunucudaki eski denetleyici kapalıdır. Uygulama ARKAYA
 * geçerken denetlenir (öndeyken bant zaten söyler). Seans / bobin sürerken gönderilmez; bildirim yalnız haber verir, hiçbir şey indirmez ve
 * kurmaz (Y253: kurulum kullanıcı onayıyla). Kullanıcı bu sürümü ertelediyse (`atlandiMi`) susar.
 */
import { useEffect, useRef } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { CihazBildirimi, Ceviri } from "@/services/cihazBildirimi";

/** Güncelleme modülü (dosya / paylaşım yerel modülleri) yalnız denetim anında yüklenir: kanca canlı veri sağlayıcısının içinde yaşar,
 *  oradaki bir yükleme hatası bütün uygulamayı düşürürdü. */
// eslint-disable-next-line @typescript-eslint/no-var-requires -- gerekçe yukarıda
const guncellemeModulu = (): typeof import("@/services/mobileUpdate") => require("@/services/mobileUpdate");

export const GUN_ANAHTARI = "pemf.bildirim.yeniSurumGunu";
/** Ağ: sürüm dosyası okunduktan sonra yeniden en erken bu kadar sonra bakılır (uygulama sık sık arkaya alınır). */
export const DENETIM_ARALIGI_MS = 6 * 3600 * 1000;

export interface YeniSurumGirdisi {
  onPlanda: boolean;
  /** Seans sürüyor, bobin çalışıyor ya da durumu bilinmiyor. */
  mesgul: boolean;
  /** Profil ve tercih bu bildirimi alıyor mu (almıyorsa ağa da çıkılmaz). */
  istenir: boolean;
  t: Ceviri;
  gonder: (b: CihazBildirimi) => Promise<boolean>;
}

const yerelGun = (d: Date): string => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

export function useYeniSurumBildirimi(g: YeniSurumGirdisi): void {
  const ref = useRef(g);
  ref.current = g;
  const sonDenetim = useRef(0);

  useEffect(() => {
    const uygun = () => ref.current.istenir && !ref.current.mesgul && !ref.current.onPlanda;
    const simdi = Date.now();
    if (!uygun() || (sonDenetim.current > 0 && simdi - sonDenetim.current < DENETIM_ARALIGI_MS)) return;
    sonDenetim.current = simdi;
    void (async () => {
      try {
        const gun = yerelGun(new Date(simdi));
        if ((await AsyncStorage.getItem(GUN_ANAHTARI)) === gun) return;
        const { atlandiMi, guncellemeVarMi } = guncellemeModulu();
        const r = await guncellemeVarMi();
        // INC-D-77 (5): sürüm dosyası okunamadıysa (cihazın internetsiz ağı) ya da ağ beklerken seans başladıysa hak harcanmaz
        if (r.sebep === "manifest" || !uygun()) {
          sonDenetim.current = 0;
          return;
        }
        if (!r.varMi || !r.surum || atlandiMi(r.surum.versionCode)) return;
        const metin = ref.current.t("bildirim.yeniSurum", { surum: r.surum.version });
        const gosterildi = await ref.current.gonder({ kimlik: "yerel-surum", tur: "BLD-11", kanal: "bilgi", mesajlar: { tr: metin, en: metin } });
        if (gosterildi) await AsyncStorage.setItem(GUN_ANAHTARI, gun);
      } catch (e) {
        sonDenetim.current = 0;
        console.warn("yeni sürüm bildirimi denetlenemedi (uygulama içi bant sürer)", e);
      }
    })();
  }, [g.onPlanda]);
}
