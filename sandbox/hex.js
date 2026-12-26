// Hex grid math. Pure functions. Hexes are axial { q, r }, pointy side up.
// A map is a rectangle of cols x rows, with odd rows shifted half a hex right.

export const DIRECTIONS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]].map(([q, r]) => ({ q, r }));

export const key = ({ q, r }) => `${q},${r}`;
export const sameHex = (a, b) => a.q === b.q && a.r === b.r;
export const step = (h, d, n = 1) => ({ q: h.q + d.q * n, r: h.r + d.r * n });
export const distance = (a, b) => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;

/** Convert between axial hexes and the column and row on the map. */
export const fromCell = (col, row) => ({ q: col - Math.floor(row / 2), r: row });
export const toCell = ({ q, r }) => ({ col: q + Math.floor(r / 2), row: r });

export function onMap(map, hex) {
  const { col, row } = toCell(hex);
  return col >= 0 && col < map.cols && row >= 0 && row < map.rows;
}

export function allHexes({ cols, rows }) {
  return Array.from({ length: cols * rows }, (_, i) => fromCell(i % cols, Math.floor(i / cols)));
}

/** Every hex within `range` steps, going around blocked ones. Maps key to { hex, cost }. */
export function reachable(map, start, range, blocked) {
  const found = new Map([[key(start), { hex: start, cost: 0 }]]);
  for (const { hex, cost } of found.values()) { // the Map grows while this runs, which makes it breadth-first
    if (cost >= range) continue;
    for (const d of DIRECTIONS) {
      const next = step(hex, d);
      if (onMap(map, next) && !blocked.has(key(next)) && !found.has(key(next))) found.set(key(next), { hex: next, cost: cost + 1 });
    }
  }
  found.delete(key(start));
  return found;
}

/** Every hex up to `range` away in a straight line, stopping at the first blocked one. */
export function straightLines(map, start, range, blocked) {
  const found = new Map();
  for (const d of DIRECTIONS) {
    for (let n = 1; n <= range; n++) {
      const hex = step(start, d, n);
      if (!onMap(map, hex) || blocked.has(key(hex))) break;
      found.set(key(hex), { hex, cost: n });
    }
  }
  return found;
}
