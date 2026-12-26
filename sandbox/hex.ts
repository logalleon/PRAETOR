// Hex grid math. Pure functions. Hexes are axial { q, r }, pointy side up.
// A map is a rectangle of cols x rows, with odd rows shifted half a hex right.

import type { Hex, MapSize, Route } from './types.ts';

export const DIRECTIONS: Hex[] = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]].map(([q, r]) => ({ q, r }));

export const key = ({ q, r }: Hex) => `${q},${r}`;
export const sameHex = (a: Hex, b: Hex) => a.q === b.q && a.r === b.r;
export const step = (h: Hex, d: Hex, n = 1): Hex => ({ q: h.q + d.q * n, r: h.r + d.r * n });
export const distance = (a: Hex, b: Hex) => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;

/** Convert between axial hexes and the column and row on the map. */
export const fromCell = (col: number, row: number): Hex => ({ q: col - Math.floor(row / 2), r: row });
export const toCell = ({ q, r }: Hex) => ({ col: q + Math.floor(r / 2), row: r });

export function onMap(map: MapSize, hex: Hex) {
  const { col, row } = toCell(hex);
  return col >= 0 && col < map.cols && row >= 0 && row < map.rows;
}

export function allHexes({ cols, rows }: MapSize) {
  return Array.from({ length: cols * rows }, (_, i) => fromCell(i % cols, Math.floor(i / cols)));
}

/** How many Opportunity attacks a step invites. */
type RiskAt = (from: Hex, to: Hex) => number;

/**
 * Every hex within `range` steps, going around blocked ones. Maps key to
 * { hex, cost, risk, path }. `riskAt(from, to)` says how dangerous a step is, and
 * of the shortest paths this keeps the safest. `over` holds hexes that can be
 * crossed but not stopped on.
 */
export function reachable(map: MapSize, start: Hex, range: number, blocked: Set<string>, riskAt: RiskAt = () => 0, over = new Set<string>()): Map<string, Route> {
  const found = new Map<string, Route>([[key(start), { hex: start, cost: 0, risk: 0, path: [] }]]);
  let edge = [...found.values()];
  for (let cost = 1; cost <= range && edge.length; cost++) {
    const next = new Map<string, Route>();
    for (const from of edge) {
      for (const d of DIRECTIONS) {
        const hex = step(from.hex, d);
        const k = key(hex);
        if (!onMap(map, hex) || blocked.has(k) || found.has(k)) continue;
        const risk = from.risk + riskAt(from.hex, hex);
        if ((next.get(k)?.risk ?? Infinity) <= risk) continue;
        next.set(k, { hex, cost, risk, path: [...from.path, hex] });
      }
    }
    for (const [k, v] of next) found.set(k, v);
    edge = [...next.values()];
  }
  found.delete(key(start));
  for (const k of over) found.delete(k);
  return found;
}

/** Every hex up to `range` away in a straight line, stopping at the first blocked one. */
export function straightLines(map: MapSize, start: Hex, range: number, blocked: Set<string>, riskAt: RiskAt = () => 0, over = new Set<string>()): Map<string, Route> {
  const found = new Map<string, Route>();
  for (const d of DIRECTIONS) {
    let last: Route = { hex: start, cost: 0, risk: 0, path: [] };
    for (let cost = 1; cost <= range; cost++) {
      const hex = step(start, d, cost);
      if (!onMap(map, hex) || blocked.has(key(hex))) break;
      last = { hex, cost, risk: last.risk + riskAt(last.hex, hex), path: [...last.path, hex] };
      if (!over.has(key(hex))) found.set(key(hex), last);
    }
  }
  return found;
}

/**
 * The hexes strictly between two hexes on a straight line. A line can run
 * exactly along an edge, so this gives both versions, one leaning each way.
 */
export function linesBetween(a: Hex, b: Hex): Hex[][] {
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

/**
 * Every way to place a triangle `size` hexes deep with one corner right in
 * front of a hex. Size 2 is one hex, then the two behind it.
 */
export function triangles(from: Hex, size: number): Hex[][] {
  return DIRECTIONS.flatMap((d, i) => [1, 5].map((turn) => {
    const side = DIRECTIONS[(i + turn) % 6];
    const hexes: Hex[] = [];
    for (let a = 0; a < size; a++) for (let b = 0; a + b < size; b++) hexes.push(step(step(from, d, a + 1), side, b));
    return hexes;
  }));
}
