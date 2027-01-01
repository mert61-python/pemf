// Author: mertaygn, cglrgrkn
/**
 * Y812 (2.4.5) — Simülasyon sayfasının istekleri (`services/studioBridge.ts`): Elmer (uygulamanın kimliğiyle `apiClient`), dosya kaydetme,
 * bilimsel kaynağı açma, iki kaydı saklama ve telefonun sayfa boyu / parmak durumu. Yanıt, isteğin geldiği kanala gider.
 */
import { useCallback, useRef } from "react";
import { Linking, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { apiDelete, apiGet, apiPost, type ApiOpts } from "@/services/apiClient";
import { hesapAnahtari } from "@/services/accountBox";
import { STUDIO_KEYS, STUDIO_LINKS, studioRefusal, studioReply, studioRequest, type ElmerCall, type PagePart, type StudioKey } from "@/services/studioBridge";
import { saveStudioFile } from "@/services/studioFiles";
import { emitToast } from "@/services/toastBridge";

const STORE = "pemf.studio.";
/** Proje adını kullanıcı yazar, hasta adı olabilir: kayıtlar hesabındır, başka hesap görmez; hesapsız kullanım da kendi kaydını bulur. */
const storeKey = (account: string, key: StudioKey) => `${STORE}${account}/${key}`;
/** Hesaba ayrılmadan önceki ortak kayıt: kimin olduğu bilinmez, kimseye gösterilmez. Kullanıcının diske kaydettiği proje dosyası değildir. */
const SHARED_KEYS = STUDIO_KEYS.map((key) => STORE + key);
/** Sayfa yanıtı 30 sn bekler; isteğin iki denemesi ondan önce biter. */
const TIMEOUT_MS = 12_000;

type Page = { onHeight(height: number): void; onHold(held: boolean): void; onTop(): void; onShow(part: PagePart): void; onPlace(inner: boolean): void };
export type StudioReceiver = (text: unknown, reply: (text: string) => void) => void;

async function elmer(no: number, call: ElmerCall): Promise<string> {
  let refusal: string | null = null;
  const options: ApiOpts = {
    silent: true,
    timeoutMs: TIMEOUT_MS,
    onHttpError: (status, detail, _body, error) => {
      // Uç o sürümde yok → sayfa Elmer düğmelerini gizler.
      const absent = error.kind === "noRoute";
      refusal = studioRefusal(no, absent ? "yok" : String(status), detail && !absent ? detail : i18n.t("dema.elmerIstekBasarisiz"));
    },
  };
  const answer = await (call.method === "GET"
    ? apiGet<unknown>(call.path, null, options)
    : call.method === "POST"
      ? apiPost<unknown>(call.path, call.body ?? {}, null, options)
      : apiDelete<unknown>(call.path, null, options));
  if (answer !== null) return studioReply(no, answer);
  return refusal ?? studioRefusal(no, "baglanti", i18n.t("dema.elmerIstekBasarisiz"));
}

async function savedRecords(account: string): Promise<Record<string, string>> {
  const records: Record<string, string> = {};
  AsyncStorage.multiRemove(SHARED_KEYS).catch(() => {}); // silinemese de okunmaz
  try {
    const saved = new Map(await AsyncStorage.multiGet(STUDIO_KEYS.map((key) => storeKey(account, key))));
    for (const key of STUDIO_KEYS) {
      const value = saved.get(storeKey(account, key));
      if (typeof value === "string") records[key] = value;
    }
  } catch {
    // Depo okunamadı: sayfa boş listeyle açılır.
  }
  return records;
}

/** Hesap SİLİNİNCE o hesabın kayıtları da cihazdan silinir (proje adında hasta adı olabilir). Çıkışta silinmez: aynı kişi dönünce bulur. */
export const forgetStudioRecords = (email: string): void => {
  AsyncStorage.multiRemove(STUDIO_KEYS.map((key) => storeKey(hesapAnahtari(email), key))).catch(() => {}); // depo kapalı: hesabın silinmesini durdurmaz
};

/** `account`: oturumdaki hesabın anahtarı (`hesapAnahtari`). Yalnız bu cihazın deposunda kullanılır; sayfaya ve adrese geçmez. */
export function useStudioBridge(page: Page, account: string): StudioReceiver {
  const { t } = useTranslation();
  const pageRef = useRef(page);
  pageRef.current = page;
  return useCallback(
    (text, reply) => {
      const request = studioRequest(text);
      switch (request?.kind) {
        case "elmer":
          void elmer(request.no, request.call).then(reply);
          return;
        case "file": {
          const { no, file } = request;
          void saveStudioFile(file).then((saved) => {
            if (saved && Platform.OS === "web") emitToast(t("seans.indir.baslatildi", { safeName: file.name }), "success"); // telefonda paylaşım sayfası söyler
            reply(saved ? studioReply(no, null) : studioRefusal(no, "dosya", t("dema.dosyaKaydedilemedi")));
          });
          return;
        }
        case "refused":
          reply(studioRefusal(request.no, "sinir", request.why === "size" ? t("dema.olcuSiniri") : request.why === "shape" ? t("dema.bicimSiniri") : t("dema.dosyaKaydedilemedi")));
          return;
        case "read":
          void savedRecords(account).then((records) => reply(studioReply(request.no, records)));
          return;
        case "write":
          AsyncStorage.setItem(storeKey(account, request.key), request.value).catch(() => {}); // depo dolu: kayıt bu oturumda sayfada kalır
          return;
        case "link":
          Linking.openURL(STUDIO_LINKS[request.id]).catch(() => emitToast(t("dema.baglantiAcilamadi"), "error"));
          return;
        case "hold":
          pageRef.current.onHold(request.held);
          return;
        case "page":
          pageRef.current.onHeight(request.height);
          if (request.toTop) pageRef.current.onTop();
          if (request.show) pageRef.current.onShow(request.show);
          return;
        case "place":
          pageRef.current.onPlace(request.inner);
          return;
        default:
      }
    },
    [t, account],
  );
}
