// Author: mertaygn, cglrgrkn
/** Yazı büyütülmüş mü (telefonun yazı boyutu ayarı)? Büyükse yan yana duran iki yazı alt alta geçer; yoksa sözcük ortadan bölünür. */
import { useWindowDimensions } from "react-native";

export const useLargeText = (): boolean => useWindowDimensions().fontScale > 1.3;
