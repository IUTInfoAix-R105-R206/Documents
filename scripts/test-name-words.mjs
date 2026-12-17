// test-name-words.mjs - noms qu'Oracle admet et que SQLite réserve (LIMIT, USING, CASE…) :
// quoteNames (name-words.js) ne met entre guillemets que les mots employés comme noms, et la session
// rend le texte de l'étudiant (en-têtes, dictionnaire, messages). Le comportement d'Oracle 23ai
// est dans la sonde « Colonnes et tables nommées par un mot réservé de SQLite ».
//   node scripts/test-name-words.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });
const { Session } = await import(join(ROOT, "templates/web-td/js/oracle-session.js"));
const { quoteNames } = await import(join(ROOT, "templates/web-td/js/name-words.js"));

const ALL = new Set(["LIMIT", "OFFSET", "USING", "CASE", "WHEN", "CAST", "JOIN", "PARTITION", "UNBOUNDED", "KEY",
  "FIRST", "FETCH", "COMMIT", "PRIMARY", "FOREIGN", "CONSTRAINT", "ESCAPE", "REFERENCES", "DEFERRABLE"]);

// Mots-clés : instruction inchangée, même si une table a des colonnes de ces noms.
for (const sql of [
  "SELECT a FROM t LIMIT 1",
  "SELECT a FROM t WHERE LIMIT 1",
  "SELECT a FROM t ORDER BY a OFFSET 1 ROWS FETCH FIRST 2 ROWS ONLY",
  "SELECT * FROM t JOIN u USING (a) WHERE b LIKE 'x!%' ESCAPE '!'",
  "SELECT CASE WHEN a = 1 THEN 2 END, CASE a WHEN 1 THEN 2 END, CAST(a AS NUMBER) FROM t",
  "SELECT SUM(a) OVER (PARTITION BY b ORDER BY c ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) FROM t",
  "INSERT ALL WHEN a > 1 THEN INTO t VALUES (a) SELECT a FROM u",
  "CREATE TABLE t (a NUMBER PRIMARY KEY, b NUMBER REFERENCES u, PRIMARY KEY (a), CONSTRAINT k FOREIGN KEY (b) REFERENCES u (a) NOT DEFERRABLE)",
  "CREATE TABLE t (a NUMBER UNIQUE REFERENCES u (a), b NUMBER NOT NULL UNIQUE REFERENCES u DEFERRABLE)",
  "CREATE TABLE t (a NUMBER, CONSTRAINT int PRIMARY KEY (a))",
  "SELECT EXTRACT(YEAR FROM CASE WHEN a = 1 THEN b END) FROM t",
  "ALTER TABLE t ADD CONSTRAINT k PRIMARY KEY (a)",
  "ALTER TABLE t DROP PRIMARY KEY",
  "ALTER TABLE t DROP CONSTRAINT k",
  "SELECT 'limit' FROM t -- , limit",
]) assert.equal(quoteNames(sql, ALL).sql, sql);

// Noms.
for (const [sql, out] of [
  ["SELECT limit, t.using FROM t ORDER BY limit LIMIT 1", 'SELECT "LIMIT", t."USING" FROM t ORDER BY "LIMIT" LIMIT 1'],
  ["SELECT CASE WHEN when > 1 THEN case ELSE -limit END FROM t", 'SELECT CASE WHEN "WHEN" > 1 THEN "CASE" ELSE -"LIMIT" END FROM t'],
  ["UPDATE t SET limit = 1, cast = 2 WHERE limit IN (1, 2)", 'UPDATE t SET "LIMIT" = 1, "CAST" = 2 WHERE "LIMIT" IN (1, 2)'],
  ["INSERT INTO t (limit, primary) VALUES (1, 2)", 'INSERT INTO t ("LIMIT", "PRIMARY") VALUES (1, 2)'],
  ["SELECT c.a FROM case c JOIN case ON 1 = 1", 'SELECT c.a FROM "CASE" c JOIN "CASE" ON 1 = 1'],
  ["SELECT * FROM t JOIN u ON t.limit = u.join", 'SELECT * FROM t JOIN u ON t."LIMIT" = u."JOIN"'],
]) assert.equal(quoteNames(sql, ALL).sql, out);

// Un nom absent de la base reste un mot-clé ; un LDD peut le créer.
assert.equal(quoteNames("SELECT limit FROM t", new Set()).sql, "SELECT limit FROM t");
assert.equal(quoteNames("ALTER TABLE t ADD CHECK (limit > 0)", new Set()).sql, 'ALTER TABLE t ADD CHECK ("LIMIT" > 0)');

// Session : texte de l'étudiant.
const s = new Session(SQL);
const run = (sql) => s.run(sql).at(-1);
run(`CREATE TABLE q (id NUMBER, limit NUMBER CHECK (Limit > 0), Using NUMBER, u NUMBER UNIQUE);
  CREATE TABLE r (u NUMBER REFERENCES q (u)); INSERT INTO q VALUES (1, 2, 3, 4); INSERT INTO r VALUES (4);
  CREATE VIEW v AS SELECT u AS k, limit FROM q WHERE limit > 0`);
assert.deepEqual(run("SELECT limit, limit + 1, MAX(limit) FROM q GROUP BY limit").cols, ["LIMIT", "LIMIT+1", "MAX(LIMIT)"]);
assert.deepEqual(run('SELECT "LIMIT" + 1 FROM q').cols, ['"LIMIT"+1']);
assert.deepEqual(run("SELECT limit AS using FROM q ORDER BY using").cols, ["USING"]);
assert.deepEqual(run("SELECT search_condition FROM user_constraints WHERE constraint_type = 'C'").rows, [["Limit > 0"]]);
assert.deepEqual(s.objects().find((o) => o.name === "q").cols, ["id", "limit", "Using", "u"]);
assert.match(run("SELECT limit FROM r").error, /^ORA-00904: "LIMIT": invalid identifier(?!.*apostrophes)/);
assert.match(run("SELECT id FROM q WHERE limit 1").error, /^ORA-03047: number '1'.*FETCH FIRST n ROWS ONLY/);
assert.match(run("UPDATE q SET limit = 5 WHERE id = 1 LIMIT 1").error, /^ORA-03049.*SET limit = 5/);
assert.match(run("SELECT limit, id FROM q LIMIT 5").error, /^ORA-03047[^"]*$/);
assert.equal(run("SELECT text FROM user_views").rows[0][0], "SELECT u AS k, limit FROM q WHERE limit > 0");
assert.doesNotMatch(run("CREATE TABLE c AS SELECT limit FROM r").error, /apostrophes/);
// Clé référencée modifiée à travers une vue, sous un autre nom : ligne fille (ORA-02292).
assert.match(run("UPDATE v SET k = 9").error, /^ORA-02292: .*R \(U\)/);

console.log("name-words : ok");
