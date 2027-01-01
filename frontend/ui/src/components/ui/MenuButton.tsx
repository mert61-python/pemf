// Author: mertaygn, cglrgrkn
/**
 * MenuButton — birkaç işi tek düğmede toplar (Y861: «Kamera»): basınca her işin adı ve ne yaptığı menüde yazar (`ActionMenu`).
 *
 *   <MenuButton label={t("…")} icon={<Camera />} variant="secondary" menu={[{ key: "photo", label: …, detail: …, onPress: … }]} />
 *
 * `onPress` verilirse menü açılmaz, düğme o işi yapar (sürerken «Durdur»). Düğme aynı öğe olarak kalır: kapanan menünün çift basış koruması kesilmez.
 */
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { ActionMenu, type MenuAction } from "@/components/ui/ActionMenu";
import { Button, type ButtonProps } from "@/components/ui/Button";
import { whenWindowsLeft } from "@/hooks/useWindowTurn";

export interface MenuButtonProps extends ButtonProps { menu: MenuAction[] }

export function MenuButton({ menu, onPress, ...button }: MenuButtonProps) {
  const anchor = useRef<View>(null);
  const [open, setOpen] = useState(false);
  const chosen = useRef<(() => void) | null>(null);
  // Seçilen iş menü kapanınca başlar: iPhone'da sistemin kamerası, kapanmakta olan pencerenin üstünde açılamaz.
  useEffect(() => {
    const run = chosen.current;
    chosen.current = null;
    if (!open && run) whenWindowsLeft(run);
  }, [open]);
  return (
    <View ref={anchor} collapsable={false} style={[s.box, button.block && s.block]}>
      <Button {...button} expanded={onPress ? undefined : open} onPress={onPress ?? (() => setOpen(true))} />
      <ActionMenu
        visible={open} onClose={() => setOpen(false)} anchor={anchor} title={button.label} fromLeft testID={button.testID ? `${button.testID}-menu` : undefined}
        items={menu.map((item) => ({ ...item, onPress: () => { chosen.current = item.onPress; } }))}
      />
    </View>
  );
}

const s = StyleSheet.create({
  // Satırdaki sarı düğmeyle aynı boya uzar.
  box: { flexDirection: "row", maxWidth: "100%" },
  block: { width: "100%" },
});
