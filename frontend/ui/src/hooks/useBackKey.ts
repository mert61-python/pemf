// Author: mertaygn, cglrgrkn
/**
 * Geri tuşu — Android (UX-100) ve telefon tarayıcısı (BG99) aynı kurala bağlıdır.
 *
 * Uygulama tek sayfadır; ekranlar `useState` ile değişir. Geri tuşu bu yüzden Android'de uygulamadan, tarayıcıda siteden çıkarıyordu: seans
 * sürerken ACİL DURDUR ekrandan kalkıyor, bobinler çalışmayı sürdürüyordu.
 *
 * Kural: açık pencere kapanır · ekranın alt sayfasından (`useSubPage`) o ekrana · alt ekrandan profilin ana ekranına dönülür (kaydedilmemiş form varsa önce sorulur) · ana ekranda ilk basış
 * uyarır, 2 sn içindeki ikincisi çıkar. Tarayıcıda bobinler çalışırken / durumu belirsizken çıkış sorulur ve önce durdurulur (`useTeardownGuard`).
 *
 * Tarayıcı düzeneği: geçmişe bir bekçi kaydı eklenir; geri tuşu önce onu tüketir (`popstate`), sayfa açık kalır, kayıt yeniden konur. Tarayıcı
 * dokunuş olmadan eklenen kaydı atlayabilir → sürüş sırasında `beforeunload` ikinci korumadır (tarayıcının kendi sorusu). Cihazın kendi
 * ekranında o soru sorulmaz: başlatıcının pencereyi kapatması beklemez, kapanışta bobinleri başlatıcı durdurur.
 */
import { useCallback, useEffect, useRef } from "react";
import { BackHandler, Platform } from "react-native";
import { useTranslation } from "react-i18next";

import { useToast } from "@/components/ui/ToastProvider";
import { useDonanimSuruluyorYaDaBelirsiz } from "@/hooks/useSurusteKapananPencere";
import { useTeardownGuard } from "@/hooks/useTeardownGuard";
import { acikFormVarMi } from "@/ogretici/acikForm";
import { platformConfirm } from "@/services/apiClient";
import { backendBuMakinede } from "@/services/backendKonumu";
import type { RouteKey } from "@/types/domain";

/** Ana ekranda ikinci basışın çıkış sayıldığı süre. */
export const EXIT_WINDOW_MS = 2000;
const GUARD = "pemfBackGuard";

/** Tarayıcı geçmişi var mı (Android'de ve sunucu tarafı çizimde yoktur). */
const inBrowser = () => Platform.OS === "web" && typeof window.history !== "undefined";
const onGuardEntry = () => window.history.state?.[GUARD] === true;
const placeGuard = () => {
  if (!onGuardEntry()) window.history.pushState({ ...window.history.state, [GUARD]: true }, "");
};
/** Açık pencereyi kapatır (react-native-web `Modal` yalnız Esc'i dinler → `onRequestClose`). */
const closeOpenWindow = (): boolean => {
  if (!document.querySelector('[role="dialog"][aria-modal="true"]')) return false;
  document.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape" }));
  return true;
};

export function useBackKey(activeRoute: RouteKey, homeRoute: RouteKey, onRouteChange: (route: RouteKey) => void, closeSubPage?: () => void): void {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const guardTeardown = useTeardownGuard();
  const driving = useDonanimSuruluyorYaDaBelirsiz();
  const lastPress = useRef(0);
  const leaving = useRef(false);

  /** Dönen değer: basış burada karşılandı mı (`false` = çıkışa bırakılır). */
  const press = useCallback((): boolean => {
    if (closeSubPage) {
      closeSubPage();
      return true;
    }
    if (activeRoute !== homeRoute) {
      if (!acikFormVarMi()) onRouteChange(homeRoute);
      else {
        void platformConfirm(t("kabuk.geri.formBaslik"), t("kabuk.geri.formGovde"), t("kabuk.geri.formOnay"), { tehlikeli: true })
          .then((ok) => { if (ok) onRouteChange(homeRoute); });
      }
      return true;
    }
    const now = Date.now();
    if (now - lastPress.current < EXIT_WINDOW_MS) return false;
    // INC-A-8: uyarı hata tostunca YUTULDUYSA (false) çıkış penceresi açılmaz — görünmeyen uyarıdan sonra ikinci basış çıkmasın.
    if (showToast(t("kabuk.geri.cikmakIcinTekrar"), "info") !== false) lastPress.current = now;
    return true;
  }, [activeRoute, closeSubPage, homeRoute, onRouteChange, showToast, t]);

  /** Tarayıcı, ana ekran, bobinler çalışıyor / belirsiz: sorar, onaylanınca önce durdurur, sonra siteden çıkar. */
  const leaveWhileDriving = useCallback(async () => {
    const ok = await guardTeardown(t("kabuk.geri.eylemAdi"), {
      confirmWhenIdle: { title: t("guvenlik.teardown.calisiyorOlabilir"), body: t("kabuk.geri.belirsizGovde"), confirmLabel: t("guvenlik.teardown.yineDeCik") },
    });
    if (!ok) return;
    leaving.current = true; // sorusu soruldu, tarayıcı ikinci kez sormasın
    setTimeout(() => { leaving.current = false; }, EXIT_WINDOW_MS); // geride sayfa yoksa çıkılmaz, koruma sürer
    window.history.go(-2); // bekçi kaydı + sayfanın kendi kaydı
  }, [guardTeardown, t]);

  // Dinleyiciler bir kez kurulur, basış ANINDAKİ duruma bakar: seans sonradan başlar / biter, bağlantı sonradan belirsizleşir.
  const atHome = activeRoute === homeRoute && !closeSubPage;
  const now = useRef({ press, leaveWhileDriving, driving, atHome });
  now.current = { press, leaveWhileDriving, driving, atHome };

  // Uyarının 2 sn'lik boşluğunda seans başlarsa bekçi beklemeden konur (dokunuştan hemen sonra eklenen kaydı tarayıcı atlamaz).
  useEffect(() => {
    if (driving && inBrowser()) placeGuard();
  }, [driving]);

  useEffect(() => {
    if (Platform.OS !== "web") {
      const listener = BackHandler.addEventListener("hardwareBackPress", () => now.current.press());
      return () => listener.remove();
    }
    if (!inBrowser()) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onPop = (event: PopStateEvent) => {
      if (onGuardEntry()) return; // "ileri" ile bekçi kaydına dönüldü
      event.stopImmediatePropagation(); // yönlendirici bunu sayfa değişimi sanmasın
      clearTimeout(timer);
      const { atHome: home, driving: active } = now.current;
      if (!closeOpenWindow()) {
        if (home && active) void now.current.leaveWhileDriving();
        else {
          const before = lastPress.current;
          now.current.press();
          if (home && lastPress.current !== before) {
            // Uyarı göründü: bekçi süre dolana dek konmaz, bu sürede ikinci basış tarayıcıya kalır.
            timer = setTimeout(placeGuard, EXIT_WINDOW_MS);
            return;
          }
        }
      }
      placeGuard();
    };
    const onUnload = (event: BeforeUnloadEvent) => {
      if (now.current.driving && !leaving.current && !backendBuMakinede()) event.preventDefault();
    };
    placeGuard();
    window.addEventListener("popstate", onPop, true);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("popstate", onPop, true);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, []);
}
