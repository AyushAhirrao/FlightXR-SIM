/** Piecewise-linear lookup tables (clamped at the ends), the form used by published aircraft data. */
export type Table1 = readonly (readonly [number, number])[];

export function lookup(t: Table1, x: number): number {
  if (x <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) {
    if (x <= t[i][0]) {
      const [x0, y0] = t[i - 1],
        [x1, y1] = t[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return t[t.length - 1][1];
}

export interface Table2 {
  cols: readonly number[];
  rows: readonly (readonly number[])[]; // [rowKey, ...values]
}

export function lookup2(t: Table2, r: number, c: number): number {
  const { cols, rows } = t;
  let ci = 0;
  while (ci < cols.length - 2 && c > cols[ci + 1]) ci++;
  const cf = Math.min(1, Math.max(0, (c - cols[ci]) / (cols[ci + 1] - cols[ci])));
  const at = (row: readonly number[]) => row[ci + 1] + (row[ci + 2] - row[ci + 1]) * cf;
  if (r <= rows[0][0]) return at(rows[0]);
  for (let i = 1; i < rows.length; i++) {
    if (r <= rows[i][0]) {
      const f = (r - rows[i - 1][0]) / (rows[i][0] - rows[i - 1][0]);
      return at(rows[i - 1]) * (1 - f) + at(rows[i]) * f;
    }
  }
  return at(rows[rows.length - 1]);
}
