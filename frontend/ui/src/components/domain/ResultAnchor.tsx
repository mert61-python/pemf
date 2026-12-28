// Author: mertaygn, cglrgrkn
/**
 * TG 5 — değerlendirme bitince sayfa sonucun başına kayar. Sonuç, fotoğrafın ve düğmelerin altında ekranın dışında çiziliyordu; kullanıcı
 * "hiçbir şey olmadı" sanıyordu. Sonuç kutusunun İLK çocuğu olarak konur; kaydırıcı kabuğundur (`ScrollToContext`), kabuk dışında etkisizdir.
 */
import { useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { useScrollTo } from "@/context/ScrollToContext";

/** Bir kez kaydırılmış sonuçlar: modüle geri dönünce bellekten çizilen eski sonuç sayfayı oynatmaz. */
const shown = new WeakSet<object>();

/** `of` = gösterilen sonuç: her YENİ sonuç nesnesinde bir kez kaydırır (başka ekrandayken biten değerlendirmede dönünce). */
export function ResultAnchor({ of }: { of: object }) {
  const anchor = useRef<View>(null);
  const scrollTo = useScrollTo();
  useEffect(() => {
    if (shown.has(of)) return;
    shown.add(of);
    scrollTo(anchor.current);
  }, [of, scrollTo]);
  return <View ref={anchor} style={styles.anchor} collapsable={false} pointerEvents="none" />;
}

const styles = StyleSheet.create({
  anchor: { position: "absolute", top: 0, left: 0, width: 1, height: 1 }, // akışta yer tutmaz (kutunun boşluğunu büyütmez)
});
