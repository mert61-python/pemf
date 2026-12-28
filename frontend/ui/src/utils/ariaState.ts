// Author: mertaygn, cglrgrkn
/**
 * The ONE place where React Native's `accessibilityState` becomes the browser's `aria-*` attributes. Not called by hand: `babel.config.js`
 * rewrites every `accessibilityState` in the app to this function (react-native-web drops `accessibilityState` silently).
 *
 * Which attribute carries "selected" depends on the role — `aria-selected` on a button is invalid and is not announced (ARIA 1.2):
 *  tab, option, row, cell → `aria-selected` · checkbox, radio, switch → `aria-checked` · button → `aria-pressed`, unless the element already says
 *  `aria-current` itself (menu items: "current page").
 * `disabled` is not translated: react-native-web derives it from the element's own `disabled`, and `aria-disabled` alone would make the
 * browser drop the click of a control that is still meant to answer.
 */
import { Platform, type AccessibilityState } from "react-native";

type Aria = { "aria-expanded"?: boolean; "aria-busy"?: boolean; "aria-checked"?: boolean | "mixed"; "aria-selected"?: boolean; "aria-pressed"?: boolean | "mixed" };
type StateProps = { accessibilityState: AccessibilityState | undefined } & Aria;

const CHECKED = new Set(["checkbox", "radio", "switch", "menuitemcheckbox", "menuitemradio"]);
const SELECTED = new Set(["tab", "option", "row", "gridcell", "cell", "columnheader", "rowheader", "treeitem"]);

export function ariaState(state: AccessibilityState | undefined, role: string | undefined, hasCurrent = false): StateProps {
  const props: StateProps = { accessibilityState: state };
  if (Platform.OS !== "web" || !state) return props;
  if (state.expanded !== undefined) props["aria-expanded"] = state.expanded;
  if (state.busy !== undefined) props["aria-busy"] = state.busy;
  const on = state.checked ?? state.selected;
  if (on === undefined) return props;
  if (CHECKED.has(role ?? "")) props["aria-checked"] = on;
  else if (SELECTED.has(role ?? "")) props["aria-selected"] = on === true;
  else if (!hasCurrent) props["aria-pressed"] = on;
  return props;
}
