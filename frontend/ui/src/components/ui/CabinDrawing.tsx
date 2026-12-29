// Author: mertaygn, cglrgrkn
/**
 * CabinDrawing — kabinin çizimi: yedi bobinin durumu ve içindeki hayvan / deney (tasarım s. 5, 9, 24).
 *
 *   <CabinDrawing running={[1, 2, 3]} connected={[1, 2, 3, 4, 5, 6]} content="cat" accessibilityLabel={t("…")} />
 *
 * Durum yalnız renkle anlatılmaz: çalışan bobin sarı, dolu ve kalın çizgili; bağlı olan dört halka; bağlı olmayan tek KESİK halka. Çizim
 * kendisi veri istemez ve düğme değildir; bobin durumu çağırandan gelir (veri geç gelirse çağıran yeniden çizer).
 */
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Ellipse, G, Path, Text as SvgText } from "react-native-svg";
import {
  ANIMAL_TRANSFORM, BACK_COILS, BACK_FRAME, CABIN_VIEW, CAT, type CoilShape, DOG, FLOOR, FRONT_COILS, FRONT_FRAME, PHANTOM_HOLES, PLATE, ROOF, WELLS,
} from "@/components/ui/cabinPaths";
import { useDesign } from "@/hooks/useDesign";
import { colors } from "@/theme/tokens";

export type CabinContent = "cat" | "dog" | "plate" | "phantom";

export interface CabinDrawingProps {
  /** Çalışan bobinler. */
  running?: readonly number[];
  /** Bağlı bobinler. */
  connected: readonly number[];
  /** Seçili ama çalışmayan bobinler. */
  selected?: readonly number[];
  content?: CabinContent;
  /** Bobin numaraları; süs olarak durduğu yerde (giriş ekranı) kapatılır. */
  numbers?: boolean;
  /** Çizimin en geniş hâli; dar kapta küçülür. */
  maxWidth?: number;
  /** Çizimin yazıyla karşılığı: "7 bobin bağlı, 3'ü çalışıyor". */
  accessibilityLabel: string;
  testID?: string;
}

/** Rozetlerin merkezinden görünüm kutusunun üst / alt kenarına kalan pay (bobin 1, 4). */
const BADGE_ROOM = 33;
const badgeRadius = (fontSize: number) => Math.max(18, fontSize * 0.82);

const RINGS = [1, 0.92, 0.84, 0.76];
/** Uygulamanın yazı tipi SVG yazısına kendiliğinden geçmez (`theme/fonts` yalnız Text'i sarar); ağırlık dosyanın adındadır. */
const NUMBER_FONT = "Inter_700Bold";

function Coil({ coil, running, connected, selected, fontSize }: { coil: CoilShape; running: boolean; connected: boolean; selected: boolean; fontSize: number | null }) {
  const { no, x, y, rx, ry, angle, badge: [bx, by] } = coil;
  const stroke = running || selected ? colors.accent : connected ? colors.textSecondary : colors.textTertiary;
  const present = running || connected;
  const [strokeWidth, opacity] = running ? [3.2, 1] : selected ? [2.4, 1] : [1.7, connected ? 0.75 : 0.5];
  return (
    <>
      <G
        testID={`cabin-coil-${no}`}
        transform={`rotate(${angle} ${x} ${y})`}
        fill={running ? colors.accent : "none"}
        fillOpacity={0.13}
        stroke={stroke}
        strokeWidth={strokeWidth}
        opacity={opacity}
        strokeDasharray={present ? undefined : "7 7"}
      >
        {(present ? RINGS : [1]).map((k) => <Ellipse key={k} cx={x} cy={y} rx={Math.round(rx * k)} ry={Math.round(ry * k)} />)}
      </G>
      {fontSize === null ? null : (
        <>
          <Circle cx={bx} cy={by} r={badgeRadius(fontSize)} fill={running ? colors.accent : colors.surface} stroke={stroke} strokeWidth={2} />
          <SvgText x={bx} y={by + fontSize * 0.36} textAnchor="middle" fontFamily={NUMBER_FONT} fontSize={fontSize} fill={running ? colors.onAccent : colors.text}>
            {String(no)}
          </SvgText>
        </>
      )}
    </>
  );
}

function Content({ content }: { content: CabinContent }) {
  const dots = (points: readonly (readonly [number, number])[], rx: number, ry: number) =>
    points.map(([x, y]) => <Ellipse key={`${x}-${y}`} cx={x} cy={y} rx={rx} ry={ry} fill={colors.textSecondary} />);
  if (content === "plate") {
    return (
      <G testID="cabin-plate">
        <Path d={PLATE} fill={colors.surfaceSelected} stroke={colors.textSecondary} strokeWidth={3} />
        {dots(WELLS, 13, 7.5)}
      </G>
    );
  }
  if (content === "phantom") {
    return (
      <G testID="cabin-phantom">
        <Ellipse cx={400} cy={545} rx={112} ry={40} fill={colors.surfaceSelected} stroke={colors.textSecondary} strokeWidth={3} />
        <Ellipse cx={400} cy={527} rx={112} ry={40} fill={colors.surfaceAlt} stroke={colors.textSecondary} strokeWidth={3} />
        {dots(PHANTOM_HOLES, 11, 6.5)}
      </G>
    );
  }
  return <Path testID={`cabin-${content}`} d={content === "cat" ? CAT : DOG} transform={ANIMAL_TRANSFORM} fill={colors.textSecondary} />;
}

export function CabinDrawing({ running = [], connected, selected = [], content, numbers = true, maxWidth = 560, accessibilityLabel, testID }: CabinDrawingProps) {
  const d = useDesign();
  const [width, setWidth] = useState(maxWidth);
  // Çizim küçülünce numaralar da küçülmesin: ekranda en az `small` boyunda kalır.
  const fontSize = numbers ? Math.max(20, ((d.type.small + 1) * CABIN_VIEW.width) / width) : null;
  // Küçük çizimde büyüyen rozet kenarda kesilmesin.
  const pad = fontSize === null ? 0 : Math.max(0, badgeRadius(fontSize) + 2 - BADGE_ROOM);
  const coils = (list: readonly CoilShape[]) =>
    list.map((c) => (
      <Coil key={c.no} coil={c} fontSize={fontSize} running={running.includes(c.no)} connected={connected.includes(c.no)} selected={selected.includes(c.no)} />
    ));
  const glass = { fill: colors.surfaceSelected, fillOpacity: 0.35 };
  const frame = { fill: "none", stroke: colors.text, strokeOpacity: 0.8, strokeWidth: 3.2, strokeLinejoin: "round" as const };
  return (
    <View
      style={[s.box, { maxWidth }]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width || maxWidth)}
    >
      <Svg width="100%" height="100%" viewBox={`${CABIN_VIEW.x} ${CABIN_VIEW.y - pad} ${CABIN_VIEW.width} ${CABIN_VIEW.height + 2 * pad}`}>
        {coils(BACK_COILS)}
        <Path d={FLOOR} {...glass} />
        <Path d={BACK_FRAME} {...frame} />
        {content ? <Content content={content} /> : null}
        <Path d={ROOF} {...glass} />
        <Path d={FRONT_FRAME} {...frame} />
        {coils(FRONT_COILS)}
      </Svg>
    </View>
  );
}

const s = StyleSheet.create({
  box: { width: "100%", aspectRatio: CABIN_VIEW.width / CABIN_VIEW.height, alignSelf: "center" },
});
