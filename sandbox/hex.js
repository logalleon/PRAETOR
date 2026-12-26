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

/**
 * Every hex within `range` steps, going around blocked ones. Maps key to
 * { hex, cost, risk, path }. `riskAt(hex)` says how dangerous it is to step off
 * a hex, and of the shortest paths this keeps the safest.
 */
export function reachable(map, start, range, blocked, riskAt = () => 0) {
  const found = new Map([[key(start), { hex: start, cost: 0, risk: 0, path: [] }]]);
  let edge = [...found.values()];
  for (let cost = 1; cost <= range && edge.length; cost++) {
    const next = new Map();
    for (const from of edge) {
      const risk = from.risk + riskAt(from.hex);
      for (const d of DIRECTIONS) {
        const hex = step(from.hex, d);
        const k = key(hex);
        if (!onMap(map, hex) || blocked.has(k) || found.has(k) || next.get(k)?.risk <= risk) continue;
        next.set(k, { hex, cost, risk, path: [...from.path, hex] });
      }
    }
    for (const [k, v] of next) found.set(k, v);
    edge = [...next.values()];
  }
  found.delete(key(start));
  return found;
}

/** Every hex up to `range` away in a straight line, stopping at the first blocked one. */
export function straightLines(map, start, range, blocked, riskAt = () => 0) {
  const found = new Map();
  for (const d of DIRECTIONS) {
    let last = { hex: start, risk: 0, path: [] };
    for (let cost = 1; cost <= range; cost++) {
      const hex = step(start, d, cost);
      if (!onMap(map, hex) || blocked.has(key(hex))) break;
      last = { hex, cost, risk: last.risk + riskAt(last.hex), path: [...last.path, hex] };
      found.set(key(hex), last);
    }
  }
  return found;
}

/**
 * The hexes strictly between two hexes on a straight line. A line can run
 * exactly along an edge, so this gives both versions, one leaning each way.
 */
export function linesBetween(a, b) {
  const n = distance(a, b);
  return [1e-6, -1e-6].map((lean) => Array.from({ length: Math.max(0, n - 1) }, (_, i) => {
    const t = (i + 1) / n;
    const q = a.q + (b.q - a.q) * t + lean;
    const r = a.r + (b.r - a.r) * t + lean;
    const s = -q - r;
    let [rq, rr] = [Math.round(q), Math.round(r)];
    const rs = Math.round(s);
    const [dq, dr, ds] = [Math.abs(rq - q), Math.abs(rr - r), Math.abs(rs - s)];
    if (dq > dr && dq > ds) rq = -rr - rs;
    else if (dr > ds) rr = -rq - rs;
    return { q: rq + 0, r: rr + 0 };
  }));
}
