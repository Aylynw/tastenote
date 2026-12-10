/** "<prefix>-<n>" with the smallest n not used by any node. */
export function newId(prefix: string, nodes: { id: string }[]): string {
  const used = new Set(nodes.map((n) => n.id));
  let n = 1;
  while (used.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}
