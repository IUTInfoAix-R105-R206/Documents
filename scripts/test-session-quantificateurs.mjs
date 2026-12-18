// test-session-quantificateurs.mjs - comparaisons quantifiées (ALL, ANY, SOME) comme Oracle 23ai :
// = ALL, <> ANY, listes de valeurs, n-uplets, NOT, CASE, ensemble vide (vrai, même pour un
// opérande NULL) et NULL dans l'ensemble, UPDATE et DELETE. Valeurs relevées sous Oracle.
//   node scripts/test-session-quantificateurs.mjs
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });
const { Session } = await import(join(ROOT, "templates/web-td/js/oracle-session.js"));

let pass = 0, fail = 0;
const session = new Session(SQL);
const same = (label, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) pass++;
  else { fail++; console.log(`  ✗ ${label}\n      attendu : ${JSON.stringify(want)}\n      obtenu  : ${JSON.stringify(got)}`); }
};
const done = (sql) => same(sql, session.execute(sql).error ?? null, null);
// Lignes comme SQL*Plus les affiche : cellules jointes par « | », NULL vide.
const rows = (sql, want) => {
  const r = session.execute(sql);
  same(sql, r.error ?? r.rows.map((row) => row.map((v) => v ?? "").join("|")), want);
};

// q2 : deux fois la même ligne ; q3 : une valeur et un NULL.
for (const sql of [
  "create table q1 (k number, s varchar2(5))",
  "create table q2 (k number, s varchar2(5))",
  "create table q3 (k number, s varchar2(5))",
  "insert into q1 values (1, 'a')",
  "insert into q1 values (2, 'b')",
  "insert into q1 values (null, 'n')",
  "insert into q2 values (1, 'a')",
  "insert into q2 values (1, 'a')",
  "insert into q3 values (1, 'a')",
  "insert into q3 values (null, 'z')",
]) done(sql);

for (const [sql, want] of [
  ["select nvl(to_char(k), '-') from q1 where k = all (select k from q2) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where k = all (select k from q2 where k > 5) order by k",
   ["1", "2", "-"]],
  ["select nvl(to_char(k), '-') from q1 where k != all (select k from q2) order by k",
   ["2"]],
  ["select nvl(to_char(k), '-') from q1 where k <> all (select k from q2) order by k",
   ["2"]],
  ["select nvl(to_char(k), '-') from q1 where k = any (select k from q2) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where k = some (select k from q2) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where k <> any (select k from q2) order by k",
   ["2"]],
  ["select nvl(to_char(k), '-') from q1 where k = all (1, 1) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where k = all (1, 2) order by k",
   []],
  ["select nvl(to_char(k), '-') from q1 where k <> all (1, 2) order by k",
   []],
  ["select nvl(to_char(k), '-') from q1 where k = any (1, 2) order by k",
   ["1", "2"]],
  ["select nvl(to_char(k), '-') from q1 where s = all (select s from q2) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where (k, s) = all (select k, s from q2) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where (k, s) = any (select k, s from q2) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where (k, s) <> all (select k, s from q2) order by k",
   ["2", "-"]],
  ["select nvl(to_char(k), '-') from q1 where not k = all (select k from q2) order by k",
   ["2"]],
  ["select nvl(to_char(k), '-') from q1 where k = all (select k from q2 union select 1 from dual) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where k = all (select null from dual) order by k",
   []],
  ["select nvl(to_char(k), '-') from q1 where k = all (select k from q2 where q2.s = q1.s) order by k",
   ["1", "2", "-"]],
  ["select nvl(to_char(k), '-') from q1 where 1 = all (select k from q2) order by k",
   ["1", "2", "-"]],
  ["select nvl(to_char(k), '-'), case when k = all (select k from q2) then 'o' else 'n' end r from q1 order by k",
   ["1|o", "2|n", "-|n"]],
  ["select nvl(to_char(k), '-') from q1 where k > all (select k from q2) order by k",
   ["2"]],
  ["select nvl(to_char(k), '-') from q1 where k >= all (select k from q2) order by k",
   ["1", "2"]],
  ["select nvl(to_char(k), '-') from q1 where k = all (select k from q2 where k is not null) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where k > all (1, 0) order by k",
   ["2"]],
  ["select nvl(to_char(k), '-') from q1 where k < any (2, 3) order by k",
   ["1", "2"]],
  ["select nvl(to_char(k), '-') from q1 where k >= all (2, null) order by k",
   []],
  ["select nvl(to_char(k), '-') from q1 where not (k >= all (2, null)) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where k = any (1, null) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where not (k = all (select k from q3)) order by k",
   ["2"]],
  ["select nvl(to_char(k), '-') from q1 where not (k <> any (select k from q3)) order by k",
   []],
  ["select nvl(to_char(k), '-') from q1 where k <> any (select k from q3) order by k",
   ["2"]],
  ["select nvl(to_char(k), '-') from q1 where not (k = all (1, null)) order by k",
   ["2"]],
  ["select nvl(to_char(k), '-') from q1 where k + 0 = all (select k from q2) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where k = all (select k from q2) or s = 'b' order by k",
   ["1", "2"]],
  ["select nvl(to_char(k), '-') from q1 where s = 'n' or not k = all (select k from q2) order by k",
   ["2", "-"]],
  ["select nvl(to_char(k), '-') from q1 where (k, s) = all ((1, 'a'), (1, 'a')) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where (k, s) <> any (select k, s from q2) order by k",
   ["2", "-"]],
  ["select nvl(to_char(k), '-') from q1 where (k, s) = all (select k, s from q2 where k > 5) order by k",
   ["1", "2", "-"]],
  ["select nvl(to_char(k), '-') from q1 where not ((k, s) = all (select k, s from q3)) order by k",
   ["1", "2", "-"]],
  ["select nvl(to_char(k), '-'), case when k = all (select k from q3) then 'o' when not k = all (select k from q3) then 'n' else 'u' end r from q1 order by k",
   ["1|u", "2|n", "-|u"]],
  ["select nvl(to_char(k), '-'), case when k <> any (select k from q2) then 'o' when not k <> any (select k from q2) then 'n' else 'u' end r from q1 order by k",
   ["1|n", "2|o", "-|u"]],
  ["select nvl(to_char(k), '-'), case when k = all (select k from q2 where k > 5) then 'o' when not k = all (select k from q2 where k > 5) then 'n' else 'u' end r from q1 order by k",
   ["1|o", "2|o", "-|o"]],
  ["select nvl(s, '-') from q1 where s = all (select s from q2 where q2.k = q1.k) order by s",
   ["a", "b", "n"]],
  ["select nvl(to_char(k), '-') from q1 group by k having k = all (select k from q2) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where k = all (select max(k) from q2) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where k = all (select k from q2 union all select k from q2) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where s <> any ('a', 'b') order by k",
   ["1", "2", "-"]],
  ["select nvl(to_char(k), '-') from q1 where k = all (select k from q2 where k = 1 fetch first 1 rows only) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where k = all (select * from (select k from q2)) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where k >= all (select k from q2 where k > 5) order by k",
   ["1", "2", "-"]],
  ["select nvl(to_char(k), '-') from q1 where k > all (select k from q2 where k > 5) order by k",
   ["1", "2", "-"]],
  ["select nvl(to_char(k), '-') from q1 where k < all (select k from q2 where k > 5) order by k",
   ["1", "2", "-"]],
  ["select nvl(to_char(k), '-') from q1 where not (k < any (select k from q2 where k > 5)) order by k",
   ["1", "2", "-"]],
  ["select nvl(to_char(k), '-') from q1 where k <> all (select k from q2 where k > 5) order by k",
   ["1", "2", "-"]],
  ["select nvl(to_char(k), '-') from q1 where not (k >= all (select k from q3)) order by k",
   []],
  ["select nvl(to_char(k), '-') from q1 where not (k > any (select k from q3)) order by k",
   []],
  ["select nvl(to_char(k), '-') from q1 where k = all (select k from q3 where k is not null) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where k <> all (select k from q3 where k is not null) order by k",
   ["2"]],
  ["select nvl(to_char(k), '-') from q1 where k = all (select k from q3) order by k",
   []],
  ["select nvl(to_char(k), '-') from q1 where k <> all (select k from q3) order by k",
   []],
  ["select nvl(to_char(k), '-') from q1 where k = any (select k from q3) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where k < any (select k from q3) order by k",
   []],
  ["select nvl(to_char(k), '-') from q1 where not (k < any (select k from q3)) order by k",
   []],
  ["select nvl(to_char(k), '-') from q1 where not (k >= any (select k from q3)) order by k",
   []],
  ["select nvl(to_char(k), '-') from q1 where k >= all (select k from q2) and k <= all (select k from q2) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where upper(s) = all (select upper(s) from q2) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where k = all (select k from q2 where k = all (select k from q2)) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where k = all (select k + 0 from q2) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where -k = all (select -k from q2) order by k",
   ["1"]],
  ["select nvl(to_char(k), '-') from q1 where k <> any (1) order by k",
   ["2"]],
  ["select nvl(to_char(k), '-') from q1 where k <= all (2, 3) order by k",
   ["1", "2"]],
  ["select nvl(to_char(k), '-') from q1 where k >= any (2, 3) order by k",
   ["2"]],
]) rows(sql, want);

// Formes refusées par Oracle : code d'erreur.
const code = (sql, want) => same(sql, (session.execute(sql).error ?? "").slice(0, 9), want);
for (const [sql, want] of [
  ["select k from q1 where k in ()", "ORA-00936"],
  ["select k from q1 where k not in ()", "ORA-00936"],
  ["select k from q1 where k > any ()", "ORA-00936"],
  ["select k from q1 where k = all ()", "ORA-00936"],
  ["select k from q1 where (k, s) > (select k, s from q2)", "ORA-01796"],
  ["select k from q1 where (k, s) > all ((1, 'a'))", "ORA-01796"],
  ["select k from q1 where (k, s) <= any (select k, s from q2)", "ORA-01796"],
  ["select k from q1 where k = any (select k, s from q2)", "ORA-00913"],
  ["select k from q1 where k <> all (select k, s from q2)", "ORA-00913"],
  ["select k from q1 where k > all (select k, s from q2)", "ORA-00913"],
  ["select k from q1 where k = all (select k, s from q2)", "ORA-00913"],
  ["select k from q1 where k >= all (select * from q2)", "ORA-00913"],
  ["select k from q1 where (k, s) = all (select k from q2)", "ORA-00947"],
]) code(sql, want);
// Formes admises : n-uplet comparé par <> ALL, ou par > à une liste ; colonne nommée q_.
rows("select k from q1 where (k, s) != all (select k, s from q2) order by k", ["2", ""]);
rows("select k from q1 where (k, s) = all (select * from q2 q) order by k", ["1"]);
rows("select k q_ from q1 where k = all (select k from q2) order by k", ["1"]);
rows("select nvl(to_char(k), '-') from q1 where case when k > 0 then k end = all (select k from q2) order by k", ["1"]);

// Sous-requête entre parenthèses doublées : l'ensemble ; dans une liste : valeur scalaire.
rows("select k from q1 where k > all ((select k from q3)) order by k", []);
rows("select k from q1 where k = any ((select k from q3)) order by k", ["1"]);
rows("select k from q1 where k > all ((select max(k) from q2), 0) order by k", ["2"]);
code("select k from q1 where k > all ((select k from q3), 0) order by k", "ORA-01427");
// Sous-requête qui commence par WITH.
rows("select k from q1 where k > all (with t as (select k from q2) select k from t) order by k", ["2"]);
rows("select k from q1 where k = all (with t as (select k from q2) select k from t) order by k", ["1"]);
rows("select k from q1 where k <> any (with t as (select k from q2) select k from t) order by k", ["2"]);

done("update q1 set s = 'u' where k = all (select k from q3 where k is not null)");
rows("select nvl(to_char(k), '-') || s from q1 order by k", ["1u", "2b", "-n"]);
done("delete from q1 where k <> any (select k from q3 where k is not null)");
rows("select nvl(to_char(k), '-') || s from q1 order by k", ["1u", "-n"]);
session.close();

console.log(`${fail ? "\x1b[31m" : "\x1b[32m"}${pass}/${pass + fail} OK\x1b[0m - comparaisons quantifiées (= ALL, <> ANY, listes, NULL, ensemble vide)`);
process.exit(fail ? 1 : 0);
