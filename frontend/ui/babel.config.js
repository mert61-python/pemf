// Author: mertaygn, cglrgrkn
/**
 * Expo's own preset (what is used when this file does not exist) + one rule of ours.
 *
 * Screen readers in the BROWSER: react-native-web ignores `accessibilityState`, so "selected / open / closed / on / off" was never announced
 * there although every screen sets it. This rule rewrites `accessibilityState={…}` to `{...ariaState({…}, role)}` at build time; the meaning
 * lives in `src/utils/ariaState.ts`. Screens keep writing plain React Native and nobody has to remember a second set of attributes.
 *
 * The rule is kept inside this file on purpose: Metro's cache key follows this file, not the files it requires.
 * Gate: `src/utils/__tests__/ariaState.everyScreen.test.ts`.
 */
const HELPER = "@/utils/ariaState";

function accessibilityStateToAria({ types: t }) {
  const nameOf = (node) => (node ? node.name ?? node.value : undefined);
  const valueOf = (attribute) => {
    const v = attribute?.value;
    return t.isJSXExpressionContainer(v) ? v.expression : v;
  };
  const skipped = (state) => /[\\/](node_modules|__tests__)[\\/]/.test(state.filename ?? "");

  /** `ariaState(<state>, <role>[, true])` — the third argument: the element names its own `aria-current`. */
  const call = (path, state, stateValue, find) => {
    const program = path.scope.getProgramParent();
    if (!state.ariaStateId) {
      state.ariaStateId = program.generateUidIdentifier("ariaState");
      program.path.unshiftContainer("body", t.importDeclaration([t.importSpecifier(state.ariaStateId, t.identifier("ariaState"))], t.stringLiteral(HELPER)));
    }
    const role = find("accessibilityRole") ?? find("role");
    const args = [stateValue, role ? t.cloneNode(role) : t.identifier("undefined")];
    if (find("aria-current")) args.push(t.booleanLiteral(true));
    return t.callExpression(t.cloneNode(state.ariaStateId), args);
  };

  return {
    name: "accessibility-state-to-aria",
    visitor: {
      JSXOpeningElement(path, state) {
        if (skipped(state)) return;
        const all = path.node.attributes;
        const find = (name) => valueOf(all.find((a) => t.isJSXAttribute(a) && a.name.name === name));
        const at = all.findIndex((a) => t.isJSXAttribute(a) && a.name.name === "accessibilityState");
        if (at < 0) return;
        all[at] = t.jsxSpreadAttribute(call(path, state, valueOf(all[at]), find));
        path.requeue();
      },
      // Props prepared as an object and spread later: `{ accessibilityRole: "checkbox", accessibilityState: { checked } }`.
      ObjectExpression(path, state) {
        if (skipped(state)) return;
        const all = path.node.properties;
        const find = (name) => all.find((p) => t.isObjectProperty(p) && !p.computed && nameOf(p.key) === name)?.value;
        const at = all.findIndex((p) => t.isObjectProperty(p) && !p.computed && nameOf(p.key) === "accessibilityState");
        if (at < 0 || !find("accessibilityRole")) return;
        all[at] = t.spreadElement(call(path, state, all[at].value, find));
        path.requeue();
      },
    },
  };
}

module.exports = (api) => {
  api.cache(true);
  return { presets: ["babel-preset-expo"], plugins: [accessibilityStateToAria] };
};
