// Author: mertaygn, cglrgrkn
/** Test öğesinin okunan kısmı (paketin tür dosyası yok). */
type Node = { type: unknown; children: (Node | string)[] };

const read = (node: Node): string =>
  node.children.map((child) => (typeof child === "string" ? child : read(child))).join(node.type === "Text" ? "" : " ");

/** Öğenin ekranda okunan yazısı: iç içe `Text` bitişik, yan yana parçalar arası tek boşluk ("Doz 0,60 mT"). Ad ile değerin ayrı `Text`te
 *  durduğu satırlarda `props.children` yerine bu okunur. */
export const textOf = (node: Node): string => read(node).replace(/\s+/g, " ").trim();
