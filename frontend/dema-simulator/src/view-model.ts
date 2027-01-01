/** Hangi sayfadayız: hocanın sayfası (`setPage`), çalışma alanı, bizim bölümümüz ve canlı seans → tek ad. */
export type View = 'home' | 'live' | 'cabin' | 'measure' | 'single' | 'map' | 'slices' | 'coil' | 'play';
/** Kedi sayfasının üç bölümü: aynı anda biri görünür. */
export type Section = 'cabin' | 'single' | 'slices';

/** `measuring`: kabin sayfası «Kedimin ölçüsü» olarak açıldı (aynı sahne, seçili kedi ölçülü). */
export function currentView({ page, coil, section, live, measuring }: { page: string; coil: boolean; section: Section; live: boolean; measuring: boolean }): View {
  if (page === 'home' || page === 'play') return page;
  if (coil) return 'coil';
  if (page === 'results') return 'map';
  if (section !== 'cabin') return section;
  return live ? 'live' : measuring ? 'measure' : 'cabin';
}

/** Üstteki sekmelerde hangi ad seçili görünür. */
export const tabOf = (view: View): View => (view === 'map' || view === 'single' || view === 'coil' ? 'home' : view);
/** Geri tuşu: harita tek bobinli hesaba, gerisi başlangıca döner. */
export const backFrom = (view: View): View => (view === 'map' ? 'single' : 'home');

/**
 * Süren seansta sayfa canlı görünümle açılır; yalnız sayfa yeni açılmışken ve kullanıcı daha bir şeye dokunmamışken. Sonradan başlayan
 * seans kimseyi bulunduğu yerden almaz, başlangıçtaki düğme durumu yazar.
 */
export function createArrival() {
  let waiting = true;
  return {
    touched(): void {
      waiting = false;
    },
    /** İlk kesin durum iletisinde bir kez sorulur. */
    opensLive(state: string, view: View): boolean {
      if (!waiting || state === 'waiting') return false;
      waiting = false;
      return state === 'running' && view === 'home';
    },
  };
}
