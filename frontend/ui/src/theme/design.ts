// Author: mertaygn, cglrgrkn
/**
 * TASARIM ÖLÇÜLERİ — onaylı tasarımın yazı, boşluk, denetim ve düzen basamağı (`DENETIM/ZINCIR/tg/tasarim/tokens.json`, Y786).
 *
 * NEDEN AYRI DOSYA: `tokens.ts`teki `rs()` / `rf()` / `spacing` / `typography` uygulama açılırken BİR KEZ hesaplanır; pencere büyüyünce ya da
 * telefon yan çevrilince değişmez (RESPONSIVE.md kök neden 3). Buradaki değerler saf işlevle, o anki pencereden gelir → `useDesign()`.
 * Yeni parçalar ve yeni parçalara geçen ekranlar YALNIZ bunu kullanır; eski adlar ekranlar geçtikçe kalkar (`legacyTokenRatchet.test.ts`).
 *
 * SAF'tır: react-native import etmez.
 */
import { SHORT_HEIGHT } from "@/theme/breakpoints";
import type { ShellKind } from "@/theme/layout";

/** small: açıklama, etiket, rozet · body: gövde, düğme · row: liste satırı adı, panel başlığı · section: bölüm · screen: ekran adı · figure: ana sayı. */
export interface TypeScale {
  small: number;
  body: number;
  row: number;
  section: number;
  screen: number;
  figure: number;
}

const DESKTOP_TYPE: TypeScale = { small: 13, body: 15, row: 17, section: 20, screen: 24, figure: 40 };
/** Hayvan sahibi profili: az bilgi, büyük yazı. */
const OWNER_TYPE: TypeScale = { small: 15, body: 17, row: 19, section: 23, screen: 26, figure: 48 };
const PHONE_TYPE: TypeScale = { small: 14, body: 16, row: 17, section: 20, screen: 22, figure: 38 };

/** Bu genişlikten itibaren her ölçü `LARGE_SCALE` ile büyür: 2560 px'lik ekranda içerik ortada küçük kalmaz. */
export const LARGE_WIDTH = 2200;
export const LARGE_SCALE = 1.35;

/** Yan sütun ancak bu kadar içerik genişliği varken yana iner: 1100 px pencere − 232 menü − 2 × 24 kenar. */
export const SIDE_BY_SIDE_MIN = 820;
/** Alçak pencerede (yan çevrik telefon, 880 × 600) içerik aşağı değil yana açılır (tasarım s. 161, 162, 169): daha dar yer yeter. */
const LOW_HEIGHT = 640;
const SIDE_BY_SIDE_LOW_MIN = 600;

/** `low`: iki sütun yalnız pencere alçak olduğu için mi (geniş yerleşimin sığmayan parçaları çizilmez). */
export function columnRule({ contentWidth, height }: { contentWidth: number; height: number }): { wide: boolean; low: boolean } {
  const wide = contentWidth >= SIDE_BY_SIDE_MIN;
  return { wide, low: !wide && height < LOW_HEIGHT && contentWidth >= SIDE_BY_SIDE_LOW_MIN };
}

export interface DesignInput {
  /** Telefon düzeni: alt menülü kabuk ya da kısa (yan çevrik) ekran. */
  phone: boolean;
  /** Evcil hayvan sahibi profili. */
  owner: boolean;
  /** Pencere ≥ `LARGE_WIDTH`. */
  large: boolean;
}

export interface Design extends DesignInput {
  /** Çok geniş ekranın büyütme katı (1 ya da `LARGE_SCALE`): kabın enine bakan eşik yazıyla birlikte büyür. */
  scale: number;
  type: TypeScale;
  /** Boşluk basamağı 4 · 8 · 12 · 16 · 24 · 32. */
  space: { xs: number; sm: number; md: number; lg: number; xl: number; xxl: number };
  /** Yükseklikler. min: çerçeveli / sade düğme, çip, sekme · main: asıl ve kapalı düğme · input: giriş kutusu · icon: düğme simgesi. */
  control: { min: number; main: number; input: number; icon: number; row: number; slot: number };
  /** edge: ekran kenarı · gap: paneller arası · pad: panel içi · side: sağ sütun · max: içerik tavanı · reading: form / ayar sütunu tavanı · dialog: pencere. */
  layout: { edge: number; gap: number; pad: number; side: number; max: number; reading: number; dialog: number; topBar: number };
}

export function getDesign({ phone, owner, large }: DesignInput): Design {
  const k = large ? LARGE_SCALE : 1;
  const px = (n: number) => Math.round(n * k);
  const base = phone ? PHONE_TYPE : owner ? OWNER_TYPE : DESKTOP_TYPE;
  return {
    phone,
    owner,
    large,
    scale: k,
    type: {
      small: px(base.small),
      body: px(base.body),
      row: px(base.row),
      section: px(base.section),
      screen: px(base.screen),
      figure: px(base.figure),
    },
    space: { xs: px(4), sm: px(8), md: px(12), lg: px(16), xl: px(24), xxl: px(32) },
    control: { min: px(phone ? 48 : 44), main: px(phone ? 54 : 52), input: px(phone ? 48 : 46), icon: px(19), row: px(68), slot: px(44) },
    layout: { edge: px(phone ? 14 : 24), gap: px(phone ? 12 : 20), pad: px(phone ? 14 : 20), side: px(440), max: px(1640), reading: px(900), dialog: px(520), topBar: px(phone ? 60 : 64) },
  };
}

/** Telefon düzeni mi? Alt menü telefonun işaretidir; yan çevrik telefonda menü yana geçer ama ekran hâlâ kısadır. */
export function isPhoneLayout(shellKind: ShellKind, height: number): boolean {
  return shellKind === "bottom" || height < SHORT_HEIGHT;
}
