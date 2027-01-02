// Author: mertaygn, cglrgrkn
/**
 * liveState — canlı verinin O ANKİ hâli, React dışından okunur. Onay penceresi kapandıktan ya da ACİL DURDUR yanıtı geldikten SONRA karar veren
 * kod bunu kullanır: bileşenin kapanışındaki değer o sırada bayattır. Takılı `LiveDataProvider` kaydeder (son takılan geçerlidir).
 */
import type { DashboardSnapshot } from "@/types/domain";

export interface LiveState {
  /** Canlı bağlantı şu an açık. */
  connected: boolean;
  /** Bilgisayara ulaşılamadığı BİLİNİYOR: canlı bağlantı kapalı ve az önceki yoklama yanıtsız kaldı. */
  unreachable: boolean;
  /** Gerçek kartın son bilinen durumu (tanıtımın örnek kartı değil). */
  snapshot: DashboardSnapshot;
}

let read: (() => LiveState) | null = null;

/** Dönen işlev yalnız BU kaydı siler. */
export function setLiveStateReader(reader: () => LiveState): () => void {
  read = reader;
  return () => {
    if (read === reader) read = null;
  };
}

/** Sağlayıcı takılı değilse null: bilinmiyor. */
export const liveState = (): LiveState | null => read?.() ?? null;
