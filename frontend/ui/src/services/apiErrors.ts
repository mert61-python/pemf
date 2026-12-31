// Author: mertaygn, cglrgrkn
/**
 * HATA YANITININ TEK SINIFLAYICISI (2.4.5 · Y839): durum kodu + gövdedeki `detail.code` / `detail.reason` + `X-PEMF-Neden` başlığı. Karar metne
 * bakılarak VERİLMEZ (metin istek dilinde gelir ve değişir). `apiClient` ile kendi `fetch`ini yapan analizler, kayıtlı ayarlar ve silme buradan okur.
 */
import i18n from "i18next";
import { noteRefusal, readRefusal, type AccessRefusal } from "@/services/accessInfo";
import { eslesmeGerekli, eslesmemisYanitMi } from "@/services/pairingState";
import { lockText } from "@/utils/lockReason";

/**
 * `unpaired`: bu telefon cihaza eşleşmemiş · `access`: giriş, klinik, rol ya da modül kapalı · `credit`: jeton · `notFound`: kayıt yok ya da size ait
 * değil (sunucu ikisini ayırmaz) · `noRoute`: cihazdaki sürümde bu uç yok · `other`: gerisi.
 */
export type ApiErrorKind = "unpaired" | "access" | "credit" | "notFound" | "noRoute" | "other";
export interface ApiError {
  kind: ApiErrorKind;
  status: number;
  /** Sunucunun makine kodu (`X-PEMF-Neden`). */
  code: string | null;
  /** Kullanıcıya yazılacak neden. Sunucu yazmadıysa `null`: çağıran kendi genel cümlesini yazar. */
  text: string | null;
  refusal: AccessRefusal | null;
}

export const REASON_HEADER = "X-PEMF-Neden";
/** Web çerçevesinin kendi 404 sözü: bu adreste uç yok. Kullanıcı metni değil, çevrilmez. */
const FRAMEWORK_NO_ROUTE = "Not Found";

export function classifyApiError(status: number, body: unknown, code: string | null = null): ApiError {
  const detail = (body as { detail?: unknown } | null | undefined)?.detail;
  const refusal = readRefusal(status, detail);
  // Ret cümlesi kilitli düğmedekiyle aynı işlevden: sunucunun kısa metni ne yapılacağını söylemez.
  if (refusal) return { kind: "access", status, code: refusal.code, text: lockText(i18n.t, refusal, null), refusal };
  const text = typeof detail === "string" ? detail.trim() : "";
  const error = (kind: ApiErrorKind, shown: string | null = text || null): ApiError => ({ kind, status, code, text: shown, refusal: null });
  if (eslesmemisYanitMi(status, body)) return error("unpaired");
  if (status === 402) return error("credit");
  if (status === 405 || (status === 404 && (!text || text === FRAMEWORK_NO_ROUTE))) return error("noRoute", i18n.t("ortak.hata.ucYok"));
  return error(status === 404 ? "notFound" : "other");
}

/** Yanıttan okur: `body` yanıtın çözülmüş gövdesidir. */
export function readApiError(response: Pick<Response, "status" | "headers">, body: unknown): ApiError {
  let code: string | null = null;
  try {
    code = response.headers?.get?.(REASON_HEADER) || null;
  } catch {
    // Başlık okunamadı: durum ve gövde yeter.
  }
  return classifyApiError(response.status, body, code);
}

/** Kendi `fetch`ini yapanlar için: sınıflar ve gereğini başlatır (eldeki hak bilgisi yenilenir, eşleştirme rehberi açılır). */
export function receiveApiError(response: Pick<Response, "status" | "headers">, body: unknown): ApiError {
  const error = readApiError(response, body);
  if (error.kind === "access") noteRefusal();
  if (error.kind === "unpaired") eslesmeGerekli();
  return error;
}
