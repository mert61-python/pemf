// Author: mertaygn, cglrgrkn
/**
 * Yapay zekâ ekranının görüntü girdisi (kamera / galeri / dosya) — altı modülün 11 kopyası tek yerde.
 *
 * DA-15 (INC-B-51, INC-B-2 / K-b21): kamera izni reddedilince ya da kamera açılamayınca düğme SESSİZ kalıyordu → izin önce istenir (ret:
 * kalıcı kutu + [Telefon ayarlarını aç]), açılış hatası eylem söyler. Android kamera açıkken uygulamayı bellekten atabilir: çekilen
 * fotoğraf kayboluyordu → açmadan önce iz bırakılır (modül + hayvan KİMLİĞİ + saat; görüntü ve ad YAZILMAZ), aynı hayvanla aynı modül
 * bir saat içinde yeniden açılınca `getPendingResultAsync` ile geri alınır. Değerlendirme kendiliğinden BAŞLAMAZ (kullanıcı başlatır).
 *
 * DA-18 (INC-B-43 DG-4): seçim ANINDA önceki görüntü ve sonuç kalkar (`baslarken`), küçültme sürerken yapılan ikinci seçim kazanır;
 * `gorunuyorMu` uçuştaki eski değerlendirmenin yanıtını yeni görüntünün altına düşürmez.
 */
import { useCallback, useEffect, useRef } from "react";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import i18n from "i18next";

import { useToast } from "@/components/ui/ToastProvider";
import { useAppNav } from "@/context/AppNavContext";
import { webIcinKucult } from "@/services/gorselKucult";

export interface SecilenGorsel {
  uri: string;
  base64: string | null;
  /** Web'de küçültülmüş dosya (gövdeye ikili gider); telefonda null. */
  file: any;
}

export const YARIM_SECIM_ANAHTARI = "pemf_ai_yarim_secim";
export const YARIM_SECIM_OMRU_MS = 60 * 60 * 1000;

/**
 * BG17: bu cihazda düğme GERÇEKTEN kamera açar mı? Telefonda evet; tarayıcıda yalnız `capture` destekliyorsa (Android / iOS). Bilgisayarda
 * "Fotoğraf Çek" de dosya penceresi açıyordu — orada düğme çizilmez, "Dosya seç" zaten var. (Belge yoksa — tarayıcı dışı çizim — kamera da yok.)
 */
export function cihazKamerasiVar(): boolean {
  return Platform.OS !== "web" || "capture" in (globalThis.document?.createElement("input") ?? {});
}

/**
 * expo base64 + ImageManipulator ile 1500 px'e küçült + JPEG 0.7 (~200-400KB): HTTP multipart sınırını ("Part exceeded maximum size of
 * 1024KB") aşmaz. AI modelleri zaten iç boyuta küçültüyor (YOLO 640px). Manipülasyon başarısızsa orijinali döndürür (akış kırılmaz).
 */
export async function shrinkForUpload(uri: string): Promise<{ uri: string; base64: string | null }> {
  try {
    const out = await ImageManipulator.manipulateAsync(
      uri,
      // SABİT 1500 px: `rs()` yoğunluk-ölçeklidir → yüksek-DPI cihazda 3000-4500 px'e şişip "<1MB" hedefini bozuyordu.
      [{ resize: { width: 1500 } }],
      { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG, base64: true },
    );
    return { uri: out.uri, base64: out.base64 ?? null };
  } catch {
    return { uri, base64: null };
  }
}

/** Kayıttaki iz bu modülün ve bu hayvanın mı, süresi geçmemiş mi (bozuk kayıt = hayır). */
function izGecerli(ham: string | null, modul: string, hayvan: string): boolean {
  try {
    const iz = JSON.parse(ham ?? "null") as { modul?: string; hayvan?: string; zaman?: number } | null;
    const yas = Date.now() - Number(iz?.zaman);
    return iz?.modul === modul && iz.hayvan === hayvan && yas >= 0 && yas < YARIM_SECIM_OMRU_MS;
  } catch {
    return false;
  }
}

export function useGorselSecimi({ modul, duzenle = false, kalite = 0.8, gorunen, izin, baslarken, secildi, geriAlindi }: {
  /** Önbellek anahtarı (yarım kalan çekim yalnız AYNI modülde geri alınır). */
  modul: string;
  duzenle?: boolean;
  kalite?: number;
  /** Ekrandaki görüntünün adresi (geç yanıt denetimi). */
  gorunen: string | null;
  /** Kamera izni kutusu (kamerası olmayan modülde verilmez). */
  izin?: { reddet: (tur: "kamera") => void; kapat: () => void };
  /** Yeni seçim yapıldı: önceki görüntü + sonuç HEMEN kaldırılır (küçültme sürerken eski görüntü durmaz). */
  baslarken: () => void;
  secildi: (g: SecilenGorsel) => void;
  /** Yarım kalan çekim geri alındı (verilmezse `secildi`). */
  geriAlindi?: (g: SecilenGorsel) => void;
}) {
  const { showToast } = useToast();
  const hayvan = useAppNav().selectedPatient?.id ?? "";
  const geri = useRef({ baslarken, secildi, geriAlindi });
  useEffect(() => { geri.current = { baslarken, secildi, geriAlindi }; });
  const nesil = useRef(0);
  const ekrandaki = useRef(gorunen);
  useEffect(() => { ekrandaki.current = gorunen; }, [gorunen]);
  const takili = useRef(true);
  useEffect(() => { takili.current = true; return () => { takili.current = false; }; }, []);

  /** Yeni seçim: eskisini geçersiz kılar; dönen işlev "hâlâ son seçim mi" sorusunu yanıtlar (ekran kapandıysa hayır). */
  const yeniSecim = useCallback(() => {
    const bu = ++nesil.current;
    ekrandaki.current = null;
    geri.current.baslarken();
    return () => takili.current && bu === nesil.current;
  }, []);

  const yerelGorsel = useCallback(async (adres: string, dosya: any, ver: (g: SecilenGorsel) => void) => {
    const gecerli = yeniSecim();
    const k = await shrinkForUpload(adres);
    if (!gecerli()) return;
    ekrandaki.current = k.uri;
    ver({ uri: k.uri, base64: k.base64, file: dosya || null });
  }, [yeniSecim]);

  // Yarım kalan çekim yalnız Android'de olur (`getPendingResultAsync` öteki platformlarda null döner).
  useEffect(() => {
    if (Platform.OS !== "android" || !hayvan) return;
    let birakildi = false;
    void (async () => {
      try {
        if (!izGecerli(await AsyncStorage.getItem(YARIM_SECIM_ANAHTARI), modul, hayvan) || birakildi) return;
        await AsyncStorage.removeItem(YARIM_SECIM_ANAHTARI);
        const r = await ImagePicker.getPendingResultAsync();
        if (birakildi || nesil.current !== 0 || !r || !("assets" in r) || !r.assets?.[0]) return;
        await yerelGorsel(r.assets[0].uri, null, (g) => (geri.current.geriAlindi ?? geri.current.secildi)(g));
        showToast(i18n.t("ai.gorsel.yarimCekimGeriAlindi"), "info");
      } catch { /* geri alınamadı → kullanıcı yeniden çeker (ekran zaten boş) */ }
    })();
    return () => { birakildi = true; };
  }, [modul, hayvan, showToast, yerelGorsel]);

  const webdenSec = (kamera: boolean) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    if (kamera) (input as any).capture = "environment";
    input.onchange = (e: Event) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const gecerli = yeniSecim();
      // `webIcinKucult` başarısızlıkta ORİJİNALİ döndürür — küçültme bir optimizasyondur, kapı değil.
      void webIcinKucult(file).then((k) => {
        if (!gecerli()) return;
        const uri = URL.createObjectURL(k);
        ekrandaki.current = uri;
        geri.current.secildi({ uri, base64: null, file: k });
      });
    };
    input.click();
  };

  const sec = async (kamera: boolean) => {
    if (Platform.OS === "web") return webdenSec(kamera);
    let res: ImagePicker.ImagePickerResult;
    try {
      if (kamera) {
        if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) return izin?.reddet("kamera");
        izin?.kapat();
      }
      if (hayvan) await AsyncStorage.setItem(YARIM_SECIM_ANAHTARI, JSON.stringify({ modul, hayvan, zaman: Date.now() }));
      res = kamera
        ? await ImagePicker.launchCameraAsync({ allowsEditing: duzenle, quality: kalite, base64: true })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, allowsEditing: duzenle, quality: kalite, base64: true });
    } catch {
      showToast(kamera ? i18n.t("ai.gorsel.kameraAcilamadi") : i18n.t("ai.gorsel.galeriAcilamadi"), "error");
      return;
    } finally {
      void AsyncStorage.removeItem(YARIM_SECIM_ANAHTARI);
    }
    if (!res.canceled) await yerelGorsel(res.assets[0].uri, (res.assets[0] as any).file, (g) => geri.current.secildi(g));
  };

  return {
    kameradan: () => sec(true),
    galeriden: () => sec(false),
    /** Uçuştaki değerlendirme bu görüntüyle mi başlamıştı — başka görüntüye geçildiyse yanıtı ekrana yazılmaz. */
    gorunuyorMu: useCallback((uri: string | null) => ekrandaki.current === uri, []),
    /** Görüntü seçici DIŞINDAN değişti ("Yeni Fotoğraf", canlı kamera): süren küçültme geçersiz. */
    birak: useCallback(() => { nesil.current++; ekrandaki.current = null; }, []),
  };
}
