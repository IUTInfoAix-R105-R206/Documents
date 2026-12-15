// test-canon.mjs - fige le contrat des empreintes (templates/web-td/js/canon.js).
//
// Les empreintes publiées dans questions.json et celles que la page calcule viennent du même
// canon.js : une modification de la mise en forme changerait toutes les empreintes sans
// qu'aucun autre test ne le voie. Valeurs attendues relevées avec l'ancien jumeau Python
// (webtd_canon.py), identique à canon.js à cette date.
//   node scripts/test-canon.mjs
import { canonCell, hashResult, sha256Hex } from "../templates/web-td/js/canon.js";

const CELLS = [
  [null, "\x00N"],
  [0, "0"],
  [5, "5"],
  [-3, "-3"],
  [6.25, "6.25"],
  [-6.25, "-6.25"],
  [-0, "0"],
  [1 / 3, "0.333333"],
  [2 / 3, "0.666667"],
  [1 / 128, "0.007813"],
  [22 / 7, "3.142857"],
  [0.1, "0.1"],
  ["MAROC", "MAROC"],
  ["5", "5"],
  ["", ""],
  ["A|B", "A|B"],
  ["back\\slash", "back\\\\slash"],
  ["sep\x1fUS\x1eRS\x1dGS", "sep\\uUS\\rRS\\gGS"],
  ["ÉTÉ ÀÇÙ", "ÉTÉ ÀÇÙ"],
];

const RESULTS = [
  [2, [[1, 6.25], [2, null]], false, "6ea2ffe8e027da9f6e22b0843d8509f0256e18ef2aaaa5128cd875425f6c3048"],
  [1, [["B"], ["A"]], true, "06369091f1a466564f2050b17922886de409ba5b7a95bdd81ca3df1809dd3b3d"],
  [1, [], false, "d223e67a48c641698b7389afa91fc576c3206c30e2715c58d9a42b393d11382e"],
];

let ok = 0, ko = 0;
const check = (cond, msg) => { if (cond) ok++; else { ko++; console.log("✗ " + msg); } };

for (const [v, want] of CELLS) {
  const got = canonCell(v);
  check(got === want, `canonCell(${JSON.stringify(v)}) = ${JSON.stringify(got)}, attendu ${JSON.stringify(want)}`);
}
for (const [ncols, rows, ordered, want] of RESULTS) {
  const got = await hashResult(ncols, rows, ordered);
  check(got === want, `hashResult(${ncols}, ${JSON.stringify(rows)}, ${ordered}) = ${got.slice(0, 12)}…, attendu ${want.slice(0, 12)}…`);
}
// Lignes triées si l'ordre ne compte pas ; ordre conservé sinon.
check(await hashResult(1, [["A"], ["B"]], false) === await hashResult(1, [["B"], ["A"]], false), "tri des lignes non ordonnées");
check(await hashResult(1, [["A"], ["B"]], true) !== await hashResult(1, [["B"], ["A"]], true), "ordre conservé si ordonné");
// Le nom des colonnes ne compte pas, leur nombre si.
check(await hashResult(1, [], false) !== await hashResult(2, [], false), "nombre de colonnes dans l'empreinte");
// Repli SHA-256 en JavaScript pur (page servie hors contexte sécurisé, sans crypto.subtle).
const subtle = Object.getOwnPropertyDescriptor(globalThis, "crypto");
const texts = ["", "abc", "x".repeat(1000), "ÉTÉ\x1f\x1e\x1d"];
const native = await Promise.all(texts.map(sha256Hex));
Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true });
const fallback = await Promise.all(texts.map(sha256Hex));
Object.defineProperty(globalThis, "crypto", subtle);
texts.forEach((t, i) => check(native[i] === fallback[i], `repli SHA-256 différent pour ${JSON.stringify(t.slice(0, 10))}`));

console.log(`${ok}/${ok + ko} OK - contrat des empreintes (canon.js)`);
process.exit(ko === 0 ? 0 : 1);
