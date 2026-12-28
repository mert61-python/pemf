// Author: mertaygn, cglrgrkn
/**
 * Seçili AI kayıtlarını siler (DS-08): tek istek, sunucuda tek işlem.
 *
 * Telefon uygulaması bilgisayardan önce güncellenebilir: 2.4.3 sunucusunda toplu silme ucu yoktur → kayıtlar o sürümün bildiği yoldan,
 * tek tek silinir (H4-B.2).
 */
import { apiPost } from "@/services/apiClient";
import { TOPLU_SILME_ONAYI } from "@/services/bulkDelete";

/** `/ai/log/delete_bulk` tek istekte en çok bu kadar kayıt alır. */
const BULK_DELETE_MAX = 1000;

/** `silinen` null: hiçbir kaydın silindiği doğrulanmadı; `neden` sunucunun sözü (yanıt gelmediyse boş). */
export type AiDeleteResult = { silinen: number[] | null; neden: string };

/**
 * Uç bu sunucuda yok mu? 2.4.3'te `GET /ai/log/<id>` yolu eşleştiği için yanıt 405'tir; yol hiç yoksa çerçevenin kendi 404'ü gelir.
 * Yeni sunucunun "kayıt yok ya da yetkiniz yok" 404'ü kendi nedenini taşır, buraya girmez.
 */
const endpointMissing = (status: number, detail: string): boolean => status === 405 || (status === 404 && detail === "Not Found");

export async function deleteAiRecords(ids: number[], email: string): Promise<AiDeleteResult> {
  const batch = ids.slice(0, BULK_DELETE_MAX);
  let status = 0;
  let neden = "";
  const onHttpError = (code: number, detail?: string) => { status = code; neden = detail || ""; };
  const reply = await apiPost<{ silinen?: number[] } | null>(
    "/ai/log/delete_bulk",
    { ids: batch, operator_email: email, confirm: TOPLU_SILME_ONAYI },
    null,
    { silent: true, timeoutMs: 30_000, onHttpError },
  );
  if (!endpointMissing(status, neden)) return { silinen: Array.isArray(reply?.silinen) ? reply.silinen : null, neden };

  neden = "";
  const silinen: number[] = [];
  for (const id of batch) {
    status = 0;
    const r = await apiPost<{ status?: string } | null>("/ai/log/delete", { id, operator_email: email }, null, { silent: true, onHttpError });
    if (r?.status === "success") silinen.push(id);
    else if (status === 0) break; // yanıt yok: bağlantı koptu, kalan her kayıt ayrıca zaman aşımı beklemesin
  }
  return { silinen: silinen.length > 0 ? silinen : null, neden };
}
