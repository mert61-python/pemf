// Author: mertaygn, cglrgrkn
/**
 * INC-D-76 (1) (Y719, D:G6b) — telefon bildirimi kancasının uygulamaya TAKILDIĞI görünmez öğe. `LiveDataProvider` çizer (uygulamanın en
 * dışı): ekran / profil / hesap değişince sökülmez, bağlantı haberinin (BLD-9) belleği kaybolmaz. Hiçbir şey çizmez.
 *
 * Kendi hata sınırı vardır: bildirim bir kolaylıktır, buradaki bir çizim hatası uygulamayı (ACİL DURDUR dahil) düşüremez — telefon
 * bildirimi susar, uygulama içi zil sürer.
 */
import { Component, type ReactNode } from "react";
import { useCihazBildirimi, type CanliBildirimKaynagi } from "@/hooks/useCihazBildirimi";

class SessizSinir extends Component<{ children: ReactNode }, { dustu: boolean }> {
  state = { dustu: false };
  static getDerivedStateFromError() {
    return { dustu: true };
  }
  componentDidCatch(hata: unknown) {
    console.error("telefon bildirimi kancası düştü (uygulama içi zil sürer)", hata);
  }
  render() {
    return this.state.dustu ? null : this.props.children;
  }
}

function Kanca({ canli }: { canli: CanliBildirimKaynagi }) {
  useCihazBildirimi(canli);
  return null;
}

export function CihazBildirimiKaynagi({ canli }: { canli: CanliBildirimKaynagi }) {
  return (
    <SessizSinir>
      <Kanca canli={canli} />
    </SessizSinir>
  );
}
