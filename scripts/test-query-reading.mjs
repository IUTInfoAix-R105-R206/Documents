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
  const all = q.tokens.map(({ upper }, k) => [upper, k]).filter(([t]) => t === text.toUpperCase());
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
  check("match : parenthèse fermante", q.tokens[q.match(q.blocks[derived].open)].text === ")");
}
{
  const q = readQuery("WITH w (x, y) AS ((SELECT a, b FROM t)), v AS (SELECT 1 FROM DUAL) SELECT x FROM w");
  check("deux CTE", q.ctes.length === 2);
  const [w, v] = q.ctes;
  check("CTE w : nom et colonnes", q.tokens[w.name].text === "w" && w.columns.map((k) => q.tokens[k].text).join() === "x,y");
  check("CTE v : sans colonnes", q.tokens[v.name].text === "v" && v.columns.length === 0);
  const body = q.blockOf(w.body + 1);
  check("corps de w : bloc cte", q.blocks[body].kind === "cte");
  const inner = q.blockOf(at(q, "a"));
  check("((SELECT …)) : branche du corps", q.blocks[inner].kind === "branch" && q.blocks[inner].parent === body);
  check("x du SELECT principal : bloc 0", q.blockOf(at(q, "x", 1)) === 0);
}
{
  // Jointure entre parenthèses : ses relations, dans un même élément du FROM.
  const read = (sql) => {
    const q = readQuery(sql);
    return q.relations.map((r) => `${r.table === null ? "()" : q.tokens[r.table].text} ${r.alias === null ? "-" : q.tokens[r.alias].text} ${r.source}${r.joined ? "j" : ""}`).join();
  };
  check("FROM (a t1 JOIN b t2 …)", read("SELECT 1 FROM (a t1 JOIN b t2 ON t1.x = t2.x)") === "a t1 1j,b t2 1j");
  check("FROM ((SELECT …) t1 JOIN …)", read("SELECT 1 FROM ((SELECT x FROM a) t1 JOIN b t2 ON t1.x = t2.x)") === "() t1 1j,a - 2,b t2 1j");
  check("FROM ((a JOIN b …) JOIN c …), d", read("SELECT 1 FROM ((a JOIN b ON 1 = 1) JOIN c ON 1 = 1), d") === "a - 1j,d - 2,b - 1j,c - 1j");
  check("c JOIN (a JOIN b …)", read("SELECT 1 FROM c JOIN (a JOIN b ON 1 = 1) ON 1 = 1") === "c - 1j,a - 1j,b - 1j");
  check("table dérivée seule", read("SELECT 1 FROM (SELECT x FROM a) k") === "() k 1,a - 2");
  check("parenthèse non fermée", read("SELECT 1 FROM (a JOIN b").startsWith("b"));
}
{
  // Parenthèses en trop : chacune ouvre une requête, la plus extérieure donne la nature.
  const kinds = (sql) => readQuery(sql).blocks.slice(1).map((b) => b.kind).join();
  check("(((SELECT …)))", kinds("SELECT a FROM t WHERE a = (((SELECT b FROM u)))") === "sub,branch,branch");
  check("((WITH …))", kinds("SELECT a FROM t WHERE a = ((WITH w AS (SELECT 1 b FROM u) SELECT b FROM w))") === "sub,branch,cte");
  check("FROM (((SELECT …)))", kinds("SELECT a FROM (((SELECT b FROM u))) k") === "derived,branch,branch");
  check("((SELECT …) + 1) n'est pas une requête", kinds("SELECT ((SELECT b FROM u) + 1) FROM t") === "sub");
  check("FROM ((SELECT …) k JOIN t …) : table dérivée", kinds("SELECT a FROM ((SELECT b FROM u) k JOIN t ON a = b)") === "derived");
  check("((SELECT …) UNION …)", kinds("SELECT a FROM t WHERE a IN ((SELECT b FROM u) UNION SELECT 1 FROM u)") === "sub,branch");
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

{
  // Requêtes SELECT (une par mot SELECT) : fin, clauses de premier niveau, éléments, tables.
  const q = readQuery("SELECT a x, b AS y, COUNT(*) FROM app.t T1 JOIN (SELECT c FROM u) d ON T1.a = d.c, v " +
    "WHERE a IN (SELECT e FROM w) GROUP BY a ORDER BY 1 UNION SELECT f FROM z");
  check("quatre SELECT", q.selects.length === 4);
  const [s0, s1, s2, s3] = q.selects;
  check("fin du 1er : UNION", q.tokens[s0.end].text === "UNION");
  check("clauses du 1er", ["FROM", "WHERE", "GROUP", "ORDER"].every((c) => c in s0.clauses) && !("HAVING" in s0.clauses));
  check("éléments et alias", s0.items.map(([, , al]) => al).join() === "X,Y,");
  check("région WHERE", q.tokens[s0.region("WHERE")[0]].text === "a" && q.tokens[s0.region("WHERE")[1]].text === "GROUP");
  const tables = s0.from.map((it) => [it.table === null ? "()" : q.tokens[it.table].text, it.schema === null ? "" : q.tokens[it.schema].text,
    it.alias === null ? "" : q.tokens[it.alias].text].join("/"));
  check("tables du FROM", tables.join() === "t/app/T1,()//d,v//", tables.join());
  check("ON de la jointure", s0.ons.length === 1 && q.tokens[s0.ons[0][0]].text === "T1");
  check("SELECT de chaque jeton", q.selectOf(at(q, "c")) === s1 && q.selectOf(at(q, "e")) === s2 && q.selectOf(at(q, "f")) === s3);
  check("hors sous-requête : 1er SELECT", q.selectOf(at(q, "v")) === s0);
  check("table dérivée : ses parenthèses", q.tokens[s0.from[1].open].text === "(");
}

{
  // Relations nommées après FROM, JOIN, INTO et UPDATE, à tout niveau (lecture tolérante des
  // explications d'erreurs : AS admis devant l'alias, la liste s'arrête au premier élément illisible).
  const q = readQuery("INSERT INTO s.t SELECT a FROM (SELECT b FROM u) AS d, v w JOIN x ON 1 = 1; " +
    "UPDATE y z SET a = 1");
  const show = (r) => [r.open === null ? q.tokens[r.table].text : "()", r.schema === null ? "" : q.tokens[r.schema].text,
    r.alias === null ? "" : q.tokens[r.alias].text].join("/");
  check("relations", q.relations.map(show).join() === "t/s/,()//d,v//w,u//,x//,y//z", q.relations.map(show).join());
  const d = q.relations[1];
  check("table dérivée : ses parenthèses", q.tokens[d.open].text === "(" && q.tokens[d.close].text === ")");
  check("élément illisible : fin de la liste", readQuery("SELECT a FROM t, 1, u").relations.length === 1);
  check("parenthèse non fermée : fin de la liste", readQuery("SELECT a FROM (SELECT b").relations.length === 0);
  // Éléments du FROM (source, joined) : une jointure ANSI en est un seul ; la liste reprend
  // après sa condition ON ou USING ; DELETE sans FROM en tête d'instruction ; at : le mot.
  const j = readQuery("SELECT 1 FROM a JOIN b ON a.x = (SELECT 1 FROM e) JOIN c USING (x), (SELECT 1 FROM f) g; DELETE h WHERE 1 = 1");
  const name = (r) => (r.open === null ? j.tokens[r.table].text : "()");
  const got = j.relations.map((r) => `${name(r)}:${r.source}${r.joined ? "j" : ""}:${j.tokens[r.at].text}`).join();
  check("éléments du FROM, jointures, DELETE", got === "a:1j:FROM,b:1j:JOIN,e:2:FROM,c:1j:JOIN,():3:JOIN,f:4:FROM,h:5:DELETE", got);
  const two = readQuery("SELECT * FROM a JOIN b ON a.x = b.x; SELECT * FROM c, d").relations.map((r) => r.table);
  check("condition ON : la liste s'arrête au « ; »", two.length === 4, two.length);
  check("ON DELETE et DELETE FROM : pas de relation",
    readQuery("CREATE TABLE t (a REFERENCES u ON DELETE CASCADE); DELETE FROM v").relations.map((r) => r.table).length === 1);
}

{
  // Nom en plusieurs parties : la relation va jusqu'à la dernière, l'alias la suit.
  const q = readQuery("SELECT x FROM a.b.c d");
  const [it] = q.selects[0].from;
  check("a.b.c : table c, alias d", q.tokens[it.table].text === "c" && q.tokens[it.schema].text === "b" && q.tokens[it.alias].text === "d");
}

console.log(`${ko ? "✗" : "✓"} ${ok}/${ok + ko} - lecture d'une requête`);
process.exit(ko ? 1 : 0);
