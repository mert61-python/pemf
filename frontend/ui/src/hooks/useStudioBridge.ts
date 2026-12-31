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
import { STUDIO_KEYS, STUDIO_LINKS, studioRefusal, studioReply, studioRequest, type ElmerCall, type PagePart } from "@/services/studioBridge";
import { saveStudioFile } from "@/services/studioFiles";
import { emitToast } from "@/services/toastBridge";

const STORE = "pemf.studio.";
/** Sayfa yanıtı 30 sn bekler; isteğin iki denemesi ondan önce biter. */
const TIMEOUT_MS = 12_000;

type Page = { onHeight(height: number): void; onHold(held: boolean): void; onTop(): void; onShow(part: PagePart): void; onPlace(inner: boolean): void };
export type StudioReceiver = (text: unknown, reply: (text: string) => void) => void;

async function elmer(no: number, call: ElmerCall): Promise<string> {
  let refusal: string | null = null;
  const options: ApiOpts = {
    silent: true,
    timeoutMs: TIMEOUT_MS,
    onHttpError: (status, detail) => {
      // Sunucunun kendi metni olmayan 404: bu uçlar o sürümde yok → sayfa Elmer düğmelerini gizler.
      const absent = status === 404 && (!detail || detail === "Not Found");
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

async function savedRecords(): Promise<Record<string, string>> {
  const records: Record<string, string> = {};
  try {
    for (const [key, value] of await AsyncStorage.multiGet(STUDIO_KEYS.map((k) => STORE + k))) {
      if (value !== null) records[key.slice(STORE.length)] = value;
    }
  } catch {
    // Depo okunamadı: sayfa boş listeyle açılır.
  }
  return records;
}

export function useStudioBridge(page: Page): StudioReceiver {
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
          reply(studioRefusal(request.no, "sinir", request.why === "size" ? t("dema.olcuSiniri") : t("dema.dosyaKaydedilemedi")));
          return;
        case "read":
          void savedRecords().then((records) => reply(studioReply(request.no, records)));
          return;
        case "write":
          AsyncStorage.setItem(STORE + request.key, request.value).catch(() => {}); // depo dolu: kayıt bu oturumda sayfada kalır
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
    [t],
  );
}
