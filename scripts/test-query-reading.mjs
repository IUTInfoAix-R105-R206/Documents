// Lecture d'une requête (templates/web-td/js/query-reading.js) : structure lue une fois
// (instructions, blocs SELECT et leurs parents, clause de chaque jeton, CTE), interrogée par
// les contrôles stricts, la traduction, les en-têtes, les explications et la session.
// Usage : node scripts/test-query-reading.mjs
import { readQuery } from "../templates/web-td/js/query-reading.js";

let ok = 0, ko = 0;
function check(label, cond, detail = "") {
  if (cond) ok++;
  else { ko++; console.log(`✗ ${label}${detail ? ` : ${detail}` : ""}`); }
}
// Position du n-ième jeton de texte `text` (insensible à la casse), à partir de 0.
const at = (q, text, nth = 0) => {
  const all = q.tokens.map(([, t], k) => [t.toUpperCase(), k]).filter(([t]) => t === text.toUpperCase());
  if (!all[nth]) throw new Error(`jeton ${text} n°${nth} absent`);
  return all[nth][1];
};

{
  const q = readQuery("SELECT a FROM t WHERE b = 1");
  check("un seul bloc, la requête entière", q.blocks.length === 1 && q.blocks[0].kind === "top");
  check("t est dans le FROM", q.clauseAt(at(q, "t")) === "from");
  check("b est hors du FROM", q.clauseAt(at(q, "b")) === "other");
  check("a est dans le SELECT", q.clauseAt(at(q, "a")) === "other");
}
{
  const q = readQuery("SELECT EXTRACT(YEAR FROM d) FROM t");
  check("FROM d'un appel : argument, pas de clause FROM", q.clauseAt(at(q, "d")) === "call");
  check("le FROM suivant est la clause", q.clauseAt(at(q, "t")) === "from");
}
{
  const q = readQuery("SELECT * FROM t1 JOIN t2 ON t1.a = t2.a, t3 WHERE x = 1");
  check("JOIN : relation", q.clauseAt(at(q, "t2")) === "from");
  check("ON : condition de jointure", q.clauseAt(at(q, "t1", 1)) === "join");
  check("virgule après la condition : retour au FROM", q.clauseAt(at(q, "t3")) === "from");
  check("USING : condition", readQuery("SELECT * FROM t JOIN u USING (a)").clauseAt(7) === "join");
}
{
  const q = readQuery("SELECT * FROM (SELECT a FROM u) x WHERE b IN (SELECT c FROM v)");
  const derived = q.blockOf(at(q, "a")), sub = q.blockOf(at(q, "c"));
  check("table dérivée", q.blocks[derived].kind === "derived" && q.blocks[derived].parent === 0);
  check("sous-requête", q.blocks[sub].kind === "sub" && q.blocks[sub].parent === 0);
  check("x revient au bloc principal", q.blockOf(at(q, "x")) === 0);
  check("u : FROM du bloc dérivé", q.clauseAt(at(q, "u")) === "from");
  check("match : parenthèse fermante", q.tokens[q.match(q.blocks[derived].open)][1] === ")");
}
{
  const q = readQuery("WITH w (x, y) AS ((SELECT a, b FROM t)), v AS (SELECT 1 FROM DUAL) SELECT x FROM w");
  check("deux CTE", q.ctes.length === 2);
  const [w, v] = q.ctes;
  check("CTE w : nom et colonnes", q.tokens[w.name][1] === "w" && w.columns.map((k) => q.tokens[k][1]).join() === "x,y");
  check("CTE v : sans colonnes", q.tokens[v.name][1] === "v" && v.columns.length === 0);
  const body = q.blockOf(w.body + 1);
  check("corps de w : bloc cte", q.blocks[body].kind === "cte");
  const inner = q.blockOf(at(q, "a"));
  check("((SELECT …)) : branche du corps", q.blocks[inner].kind === "branch" && q.blocks[inner].parent === body);
  check("x du SELECT principal : bloc 0", q.blockOf(at(q, "x", 1)) === 0);
}
{
  const q = readQuery("SELECT a FROM t; SELECT b FROM u");
  check("deux instructions", q.statements.length === 2);
  check("instruction de b", q.statementOf(at(q, "b")) === 1);
  const top = q.statements[1].block;
  check("bloc principal de la 2e instruction", q.blockOf(at(q, "b")) === top && q.blocks[top].kind === "top" &&
    q.blocks[top].statement === 1);
}
{
  const q = readQuery("(SELECT a FROM t) UNION (SELECT b FROM u)");
  check("1re branche entre parenthèses", q.blocks[q.blockOf(at(q, "a"))].kind === "branch");
  check("branche suivante : sous-requête", q.blocks[q.blockOf(at(q, "b"))].kind === "sub");
}
{
  const q = readQuery("SELECT a FROM t UNION SELECT b FROM u");
  check("avant UNION : 1re branche", !q.afterSetOp(at(q, "a")));
  check("après UNION : branche suivante", q.afterSetOp(at(q, "b")));
}
{
  const q = readQuery("CREATE VIEW v AS (SELECT a FROM t)");
  check("CREATE VIEW … AS (SELECT) : branche", q.blocks[q.blockOf(at(q, "a"))].kind === "branch");
  const r = readQuery("SELECT a FROM t WHERE EXISTS (SELECT 1 FROM u)");
  check("EXISTS (SELECT) : sous-requête", r.blocks[r.blockOf(at(r, "u"))].kind === "sub");
}
{
  const q = readQuery("SELECT COUNT(*), f(a, b) FROM t");
  check("arguments d'une fonction : call", q.clauseAt(at(q, "a")) === "call");
  check("texte incomplet toléré", readQuery("SELECT a FROM (SELECT b FROM").blocks.length === 2);
}

{
  const q = readQuery("DELETE FROM t RETURNING a, b INTO :x, :y");
  check("RETURNING ferme le FROM : colonnes", q.clauseAt(at(q, "b")) === "other");
}

console.log(`${ko ? "✗" : "✓"} ${ok}/${ok + ko} - lecture d'une requête`);
process.exit(ko ? 1 : 0);
