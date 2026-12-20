// test-oracle-functions.mjs - le catalogue des fonctions Oracle (templates/web-td/js/oracle-functions.js)
// et ses lecteurs : contrôle strict, traduction, explications, autocomplétion, coloration.
// Chaque fonction simulée s'exécute sur sql.js avec son exemple et doit rendre la valeur
// qu'Oracle rend : le jour où une mise à jour de sql.js retire une fonction, ce test le dit.
//   node scripts/test-oracle-functions.mjs
import { createRequire } from "node:module";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { RESERVED, FUNCTIONS, AGGREGATES as CATALOG_AGGREGATES, AGGREGATES } from "../templates/web-td/js/oracle-functions.js";
import { checkOracle } from "../templates/web-td/js/oracle-checks.js";
import { Session } from "../templates/web-td/js/oracle-session.js";
import { suggest } from "../templates/web-td/js/autocomplete.js";
import { highlightSQL } from "../templates/web-td/js/highlight.js";

// sql.js annonce le retrait de ses anciennes fonctions d'extension : ce test le verrait.
const warn = console.warn, log = console.log;
const quiet = (out) => (...a) => { if (!String(a[0]).startsWith("sql.js: legacy function")) out(...a); };
console.warn = quiet(warn); console.log = quiet(log);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });

let n = 0, failed = 0;
function check(name, ok, detail = "") {
  n++;
  if (!ok) { failed++; console.error(`✗ ${name}${detail ? " : " + detail : ""}`); }
}
const T = "CREATE TABLE T (a NUMBER, b VARCHAR2(10)); INSERT INTO T VALUES (1, 'x'); INSERT INTO T VALUES (2, 'y');\n";
function last(sql) {
  const out = new Session(SQL).run(sql).at(-1);
  return out.error ?? out.rows;
}
const same = (got, want) => typeof want === "number"
  ? typeof got === "number" && Math.abs(got - want) < 1e-9 : got === want;

// ── Fonctions simulées : chacune rend la valeur d'Oracle ─────────────────────
const simulated = Object.entries(FUNCTIONS).filter(([, f]) => f.simulated);
check("au moins 60 fonctions simulées", simulated.length >= 60, String(simulated.length));
for (const [name, f] of simulated) {
  check(`${name} : exemple et valeur Oracle`, Array.isArray(f.example) && f.example.length === 2);
  if (!Array.isArray(f.example)) continue;
  const [call, want] = f.example;
  const got = last(`SELECT ${call} FROM DUAL;`);
  check(`${name} : ${call} = ${JSON.stringify(want)}`, Array.isArray(got) && same(got[0][0], want), JSON.stringify(got));
  check(`${name} : nombre d'arguments`, Number.isInteger(f.min) && f.max >= f.min && typeof f.usage === "string");
}

// ── Fonctions d'autres SGBD : refusées comme par Oracle, avec l'équivalent ───
for (const [call, fn, hint] of [["IFNULL(a, 1)", "IFNULL", "NVL"], ["GROUP_CONCAT(b)", "GROUP_CONCAT", "LISTAGG"],
  ["IIF(a > 1, 'o', 'n')", "IIF", "CASE"], ["SUBSTRING(b, 1, 1)", "SUBSTRING", "SUBSTR"], ["STRFTIME('%Y', 'now')", "STRFTIME", "TO_CHAR"]]) {
  const got = last(T + `SELECT ${call} FROM T;`);
  check(`${fn} refusée`, typeof got === "string" && got.startsWith(`ORA-00904: "${fn}": invalid identifier`) && got.includes(hint), String(got));
}
for (const call of ["JULIANDAY('2024-01-01')", "TYPEOF(a)", "PRINTF('%d', a)", "ORA_NVL(a, 1)"]) {
  const got = last(T + `SELECT ${call} FROM T;`);
  check(`${call} refusée`, typeof got === "string" && got.startsWith("ORA-00904:") && got.includes("n'est pas une fonction courante d'Oracle"), String(got));
}
check("refus aussi sans ligne à lire", String(last(T + "SELECT IFNULL(a, 1) FROM T WHERE 1 = 0;")).startsWith("ORA-00904"));
check("refus dans WHERE", String(last(T + "SELECT a FROM T WHERE IFNULL(a, 0) > 0;")).startsWith("ORA-00904"));
check("refus dans une sous-requête", String(last(T + "SELECT a FROM T WHERE a IN (SELECT IFNULL(a, 0) FROM T);")).startsWith("ORA-00904"));
check("contrôle strict seul (checkOracle)", String(checkOracle("SELECT IFNULL(a, 1) FROM T")).startsWith("ORA-00904"));

// ── Fonctions Oracle non simulées : dites telles ─────────────────────────────
for (const fn of ["STDDEV", "CHR", "ASCII", "TRANSLATE", "SOUNDEX"]) {
  check(`${fn} au catalogue, non simulée`, FUNCTIONS[fn] && !FUNCTIONS[fn].simulated);
  const got = last(T + `SELECT ${fn}(a) FROM T;`);
  check(`${fn} : non simulée`, typeof got === "string" && got.includes(`${fn} est une fonction Oracle`) && got.includes("ne simule pas"), String(got));
}

// ── Nombre d'arguments, contrôlé avant l'exécution ───────────────────────────
for (const [call, code] of [["LOG(100)", "ORA-00909"], ["CONCAT(b, b, b)", "ORA-00909"], ["NVL(a)", "ORA-00909"],
  ["SUBSTR(b)", "ORA-00938"], ["ROUND(a, 1, 2)", "ORA-00939"], ["RANK(a) OVER (ORDER BY a)", "ORA-00909"]]) {
  const got = last(T + `SELECT ${call} FROM T;`);
  check(`${call} : ${code}`, typeof got === "string" && got.startsWith(code), String(got));
}
check("REPLACE à deux arguments", JSON.stringify(last("SELECT REPLACE('abc', 'b') FROM DUAL;")) === '[["ac"]]',
  JSON.stringify(last("SELECT REPLACE('abc', 'b') FROM DUAL;")));

// ── Ce qui ressemble à un appel sans en être un ──────────────────────────────
for (const script of [
  "CREATE TABLE U (a NUMBER(5), b VARCHAR2(10) CHECK (UPPER(b) = b), c CHAR(2), PRIMARY KEY (a), UNIQUE (b));",
  "CREATE TABLE U (a NUMBER(5) PRIMARY KEY); INSERT INTO U (a) VALUES (1);",
  "CREATE TABLE U (a NUMBER PRIMARY KEY); CREATE TABLE V (b NUMBER REFERENCES U (a));",
  "CREATE TABLE U (a NUMBER); ALTER TABLE U MODIFY (a NUMBER(4)); ALTER TABLE U ADD (b DATE);",
  "CREATE VIEW W (x, y) AS SELECT a, b FROM T;",
  "WITH w (x) AS (SELECT a FROM T), v (y) AS (SELECT x FROM w) SELECT y FROM v;",
  "SELECT COUNT(DISTINCT a) AS n, NVL(MAX(a), 0) AS m FROM T;",
  "SELECT a FROM T WHERE EXISTS (SELECT 1 FROM T u WHERE u.a = T.a) AND a IN (1, 2);",
  "SELECT a, RANK() OVER (PARTITION BY b ORDER BY a) FROM T;",
  "SELECT CAST(a AS NUMBER(5, 2)), EXTRACT(YEAR FROM DATE '2024-01-01') FROM T;",
  "SELECT a FROM T t1 JOIN T t2 USING (a);",
]) {
  const got = new Session(SQL).run(T + script).find((r) => r.error);
  check(`pas un appel : ${script}`, !got, got && got.error);
}

check("pas un appel : CREATE INDEX i ON U (a)", checkOracle("CREATE INDEX i ON U (a)") === null);
check("pas un appel : CREATE UNIQUE INDEX i ON U (a, b)", checkOracle("CREATE UNIQUE INDEX i ON U (a, b)") === null);
for (const sql of [
  "SELECT CASE (SELECT b FROM U) WHEN 1 THEN 2 END FROM T",
  "SELECT a, b, SUM(a) FROM T GROUP BY ROLLUP (a, b)",
  "SELECT a, b, SUM(a) FROM T GROUP BY CUBE (a, b)",
  "SELECT a, b, SUM(a) FROM T GROUP BY GROUPING SETS ((a), (b))",
  "WITH r (n) AS (SELECT 1 FROM T) SELECT n FROM r",
  "SELECT d + INTERVAL '1' DAY(2) FROM T",
  "CREATE TABLE V (d INTERVAL DAY(2) TO SECOND(6), id NUMBER GENERATED ALWAYS AS IDENTITY (START WITH 1))",
]) check(`pas un appel : ${sql}`, checkOracle(sql) === null);
check("appel après ON dans une jointure", String(checkOracle("SELECT 1 FROM T JOIN U ON IFNULL(T.a, 0) = U.a")).startsWith("ORA-00904"));
// Relecture #101 : formes d'Oracle plus larges que la forme simulée, vraies fonctions Oracle
// hors catalogue, constructions rares qui ne sont pas des appels.
for (const sql of ["SELECT TO_NUMBER('12.5', '999.99') FROM T"]) {
  const e = String(checkOracle(sql));
  check(`forme d'Oracle non simulée : ${sql}`, e.includes("forme d'Oracle que cette page ne simule pas") && !e.startsWith("ORA-009"));
}
// TO_CHAR et TO_DATE à trois arguments (NLS_DATE_LANGUAGE) : simulés ; quatre : ORA-00939.
for (const sql of ["SELECT TO_CHAR(a, 'Month', 'NLS_DATE_LANGUAGE=FRENCH') FROM T",
  "SELECT TO_DATE('01/02/2024', 'DD/MM/YYYY', 'NLS_DATE_LANGUAGE=FRENCH') FROM T"]) {
  check(`forme à trois arguments simulée : ${sql}`, checkOracle(sql) === null);
}
check("TO_CHAR à 4 arguments : ORA-00939", String(checkOracle("SELECT TO_CHAR(a, 'DD', 'x', 'y') FROM T")).startsWith("ORA-00939"));
check("TO_NUMBER à 4 arguments : ORA-00939", String(checkOracle("SELECT TO_NUMBER('1', '9', 'x', 'y') FROM T")).startsWith("ORA-00939"));
for (const name of ["BITAND(6, 3)", "REMAINDER(7, 3)", "NANVL(1, 2)",
  "LENGTHB('a')", "TO_NCHAR(1)", "DUMP(1)", "ANY_VALUE(a)", "APPROX_COUNT_DISTINCT(a)", "JSON_VALUE(a, '$.x')"]) {
  check(`fonction Oracle non simulée : ${name}`, String(checkOracle(`SELECT ${name} FROM T`)).includes("ne simule pas"));
}
check("nom inconnu : pas d'affirmation trop forte",
  String(checkOracle("SELECT FOOBARBAZ(a) FROM T")).includes("n'est pas une fonction courante d'Oracle."));
check("SYS_CONNECT_BY_PATH : message des requêtes hiérarchiques",
  !String(checkOracle("SELECT SYS_CONNECT_BY_PATH(a, '/') FROM T START WITH b IS NULL CONNECT BY PRIOR a = b")).includes("ORA-00904"));
for (const sql of [
  "CREATE TABLE V (a NUMBER) TABLESPACE users STORAGE (INITIAL 1M)",
  "SELECT a FROM T START WITH b IS NULL CONNECT BY NOCYCLE (PRIOR a) = b",
  "SELECT * FROM T t1 CROSS APPLY (SELECT 1 FROM DUAL) x",
  "SELECT * FROM T SAMPLE (10)",
  "CREATE TABLE V (c CHARACTER VARYING(10), r UROWID(10))",
]) check(`pas un appel : ${sql}`, !/ORA-009(04|09|38|39)/.test(String(checkOracle(sql))));
for (const sql of ["SELECT TRIM(LEADING (SELECT b FROM U) FROM a) FROM T",
  "CREATE TABLE IF NOT EXISTS trim (a INTEGER, b INTEGER)"]) {
  check(`pas un appel : ${sql}`, !/ORA-009(04|09|38|39)/.test(String(checkOracle(sql))));
}
// Mots réservés d'Oracle 23ai : V$RESERVED_WORDS, réservés ou semi-réservés (109 mots).
check("RESERVED : 109 mots", RESERVED.size === 109, String(RESERVED.size));
check("RESERVED : ROWS, COMMENT, SESSION, SYSDATE", ["ROWS", "COMMENT", "SESSION", "SYSDATE"].every((w) => RESERVED.has(w)));
check("RESERVED : ni FIRST, ni KEY, ni NEXT", !["FIRST", "KEY", "NEXT"].some((w) => RESERVED.has(w)));
for (const [script, code] of [
  ["CREATE TABLE Z (comment NUMBER);", "ORA-03050"],
  ["CREATE TABLE session (a NUMBER);", "ORA-00903"],
  ["CREATE TABLE Z (rows NUMBER);", "ORA-03050"],
  ["CREATE TABLE Z (first NUMBER, key NUMBER, next NUMBER);", null],
]) {
  const got = new Session(SQL).run(script).find((r) => r.error);
  check(`LDD : ${script}`, code ? String(got?.error).startsWith(code) : !got, got?.error);
}
check("message : alias réservé expliqué",
  String(checkOracle("SELECT a AS rows FROM T")).includes('"ROWS"'));
check("faute de frappe : suggestion", String(checkOracle("SELECT NVLL(a, 0) FROM T")).includes("vouliez-vous dire NVL"));
check("COUNT(DISTINCT a, b) expliqué", String(checkOracle("SELECT COUNT(DISTINCT a, b) FROM T")).includes("COUNT(DISTINCT …) ne prend qu'une colonne"));

// Conseil d'une forme non simulée : n'importe quelle base Oracle, sans nommer de service en ligne.
for (const call of ["LISTAGG(a, ',')", "TO_NUMBER('1', '9', 'x')"]) {
  const message = String(checkOracle(`SELECT ${call} FROM T`));
  check(`conseil : ${call}`, /xécutez cette requête sur une base Oracle ou écrivez-la autrement\.$/.test(message), message);
}

// ── Lecteurs du catalogue ────────────────────────────────────────────────────
check("AGGREGATES vient du catalogue", AGGREGATES === CATALOG_AGGREGATES && AGGREGATES.has("COUNT") && AGGREGATES.has("STDDEV"));
const labels = (text) => suggest("sql", text, { T: ["A", "B"] }, true).items.map((i) => i.label);
for (const [text, fn] of [["SELECT NV", "NVL"], ["SELECT TO_", "TO_CHAR"], ["SELECT TO_", "TO_DATE"], ["SELECT ADD", "ADD_MONTHS"]]) {
  check(`autocomplétion : ${text} → ${fn}`, labels(text).includes(fn), labels(text).join(" "));
}
check("autocomplétion : pas IFNULL", !labels("SELECT IF").includes("IFNULL"));
check("autocomplétion : pas de RANK dans WHERE", !labels("SELECT a FROM T WHERE RA").includes("RANK"));
check("coloration : NVL est une fonction", highlightSQL("SELECT NVL(a, 0) FROM T").includes('<span class="tok-function">NVL</span>'));

console.log(failed ? `${n - failed}/${n} vérifications réussies` : `✓ ${n} vérifications réussies`);
process.exit(failed ? 1 : 0);
