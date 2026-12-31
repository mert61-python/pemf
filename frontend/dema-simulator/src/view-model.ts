/** Hangi sayfadayız: hocanın sayfası (`setPage`), çalışma alanı, bizim bölümümüz ve canlı seans → tek ad. */
export type View = 'home' | 'live' | 'cabin' | 'measure' | 'map' | 'slices' | 'coil' | 'play';
/** Kedi sayfasının üç bölümü: aynı anda biri görünür. */
export type Section = 'cabin' | 'measure' | 'slices';

export function currentView({ page, coil, section, live }: { page: string; coil: boolean; section: Section; live: boolean }): View {
  if (page === 'home' || page === 'play') return page;
  if (coil) return 'coil';
  if (page === 'results') return 'map';
  return section === 'cabin' && live ? 'live' : section;
}

/** Üstteki sekmelerde hangi ad seçili görünür. */
export const tabOf = (view: View): View => (view === 'map' ? 'measure' : view === 'coil' ? 'home' : view);
/** Geri tuşu: harita ölçü sayfasına, gerisi başlangıca döner. */
export const backFrom = (view: View): View => (view === 'map' ? 'measure' : 'home');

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
