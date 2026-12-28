// Author: mertaygn, cglrgrkn
import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";

/**
 * Simgeyi içinde durduğu parçanın rengine ve boyuna getirir. Ekranlar düğmeye `color={colors.white}` simge veriyordu; sarı düğmede beyaz simge
 * okunmaz. Rengi parça bilir, çağıran değil.
 */
export function tintIcon(icon: ReactNode, color: string, size: number): ReactNode {
  return isValidElement(icon) ? cloneElement(icon as ReactElement<{ color?: string; size?: number }>, { color, size }) : icon;
}
