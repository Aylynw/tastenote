import { readFileSync } from 'node:fs';
const [a, b, t, skipArg] = process.argv.slice(2);
const skip = new Set((skipArg || '').split('|').filter(Boolean));
if (!a || !b) { console.error('usage: diff-rects.mjs <surface.json> <app.json> [tol=2] [skip-selectors separated by |]'); process.exit(2); }
const tol = t === undefined ? 2 : Number(t);
const S = JSON.parse(readFileSync(a, 'utf8')), A = JSON.parse(readFileSync(b, 'utf8'));
let bad = 0;
for (const sel of Object.keys(S)) {
  if (skip.has(sel)) continue;
  const sv = S[sel], av = A[sel];
  if (sv == null || av == null) {
    // Both null: the element is absent on both sides, which matches.
    if (sv === null && av === null) continue;
    console.log(`${sel} missing ${JSON.stringify(sv)} ${JSON.stringify(av)}`); bad++;
    continue;
  }
  for (const k of ['x', 'y', 'w', 'h']) {
    const sk = S[sel][k], ak = A[sel][k];
    const d = Math.abs(sk - ak);
    if (typeof sk !== 'number' || typeof ak !== 'number' || !Number.isFinite(d) || !(d <= tol)) { console.log(`${sel} ${k} ${S[sel][k]} ${A[sel][k]}`); bad++; }
  }
}
console.log(bad ? `${bad} over tol ${tol}` : `ok (tol ${tol})`);
process.exit(bad ? 1 : 0);
