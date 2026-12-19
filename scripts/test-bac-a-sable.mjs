// test-bac-a-sable.mjs - bacs à sable en algèbre (CM2, R1.05) et en SQL (CM5, R2.06) :
// chargement des bases, puis exécution libre avec état conservé (workspace.js).
// Avec un site généré en argument, vérifie aussi qu'il est complet.
//   node scripts/test-bac-a-sable.mjs [output/web/bac-a-sable-r105]
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { Worker } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
// Modules réunis dans un même dossier, comme dans le site généré.
const JS = mkdtempSync(join(tmpdir(), "bac-a-sable-"));
for (const dir of ["web-td", "bac-a-sable"]) cpSync(join(ROOT, "templates", dir, "js"), JS, { recursive: true });
process.on("exit", () => rmSync(JS, { recursive: true, force: true }));
const { Session } = await import(join(JS, "oracle-session.js"));
const { createWorkspace } = await import(join(JS, "workspace.js"));

const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });
const data = (db) => readFileSync(join(ROOT, "docs/shared/data", db, "oracle.sql"), "utf8");

let pass = 0, fail = 0;
function check(name, got, want = true) {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) pass++;
  else { fail++; console.log(`  ✗ ${name}\n      obtenu  ${a}\n      attendu ${b}`); }
}

// ── Les deux bases ──
const ROWS = {
  "cm2-etudiants": { ETUDIANT: 6, SOCIETE: 4, PERSONNEL: 7, CONVENTION: 8, STAGIAIRE: 4 },
  "cm5-conventions": { ETUDIANT: 6, SOCIETE: 4, PERSONNEL: 8, CONVENTION: 8, ORGANIGRAMME: 8 },
};
for (const [db, want] of Object.entries(ROWS)) {
  const session = new Session(SQL);
  check(`${db} : aucune erreur`, session.run(data(db)).filter((s) => s.error).map((s) => s.error), []);
  session.execute("ROLLBACK"); // le script valide lui-même ses données
  check(`${db} : lignes par table`, Object.fromEntries(Object.entries(session.state()).map(([t, r]) => [t, r.length])), want);
  session.close();
}

// ── Algèbre : expressions du CM2 ──
const alg = createWorkspace(SQL, { mode: "algebra", dataScript: data("cm2-etudiants") });
const last = (text) => { const steps = alg.run(text); check(`une seule étape : ${text}`, steps.length, 1); return steps[0]; };
for (const [text, rows] of [
  ["R1 = SÉLECTION (Etudiant / annee < 3)", 3],
  ["R1 = PROJECTION (Etudiant / nom)", 5], // sans doublons, comme en TD
  ["R1 = UNION (Etudiant, Stagiaire)", 7],
  ["R1 = DIFFÉRENCE (Etudiant, Stagiaire)", 3],
  ["R1 = INTERSECTION (Etudiant, Stagiaire)", 3],
  ["R1 = PRODUIT (Stagiaire, Societe)", 16],
  ["R1 = JOINTURE (Societe, Personnel / idS = idS)", 7],
  ["R1 = SÉLECTION (Etudiant / annee < 3 ET\n prenom = 'Lulu')", 0],
  ["R1 = SÉLECTION (Etudiant / annee < 3 OU\n prenom = 'Lulu')", 5],
  ["R1 = SÉLECTION (Etudiant / NON sexe = 'M')", 1],
  ["R1 = SÉLECTION (Etudiant / dateN > '1982-01-01')", 3],
  ["R1 = Etudiant", 6],
]) {
  const step = last(text);
  check(text, step.error ?? step.rows.length, rows);
}
const ren = last("R1 = RENOMMAGE (Etudiant / nom → patronyme)");
check("RENOMMAGE : 6 lignes, colonne patronyme", [ren.rows.length, ren.cols[1]], [6, "patronyme"]);
const div = last("R0 = SÉLECTION (Etudiant / prenom = 'Lulu')\nR1 = PROJECTION (R0 / idE)\n" +
  "R2 = PROJECTION (Convention / idS, idE)\nR3 = DIVISION (R2, R1 / idE, idE)");
check("DIVISION du CM2", div.rows.map((r) => r[0]).sort((a, b) => a - b), [8, 34]);
check("ligne isolée : R1 non définie", /« R1 » non définie/.test(last("R2 = PROJECTION (R1 / nom)").error));
check("erreur avec numéro de ligne", /^Ligne 2 : /.test(last("R1 = Etudiant\nR2 = PROJECTION (R1 / ville)").error));
check("apostrophe non fermée (algèbre)", /non terminée/.test(last("R1 = SÉLECTION (Etudiant / nom = 'Du").error));
check("texte vide : rien à montrer", alg.run("  \n "), []);
check("algèbre : tables et types", alg.tables().map((t) => [t.name, t.kind, t.rows.length]),
  [["Etudiant", "table", 6], ["Societe", "table", 4], ["Personnel", "table", 7], ["Convention", "table", 8], ["Stagiaire", "table", 4]]);

// ── SQL : l'état est conservé entre deux exécutions ──
const ws = createWorkspace(SQL, { mode: "sql", dataScript: data("cm5-conventions") });
const value = (text) => { const s = ws.run(text).pop(); return s.error ?? s.rows[0][0]; };
const names = () => ws.tables().map((t) => t.name);
const COUNT = "SELECT COUNT(*) FROM Etudiant;";
const INSERT = "INSERT INTO Etudiant (idE, nom) VALUES (99, 'Nouveau');";
const START = ["Etudiant", "Societe", "Personnel", "Convention", "Organigramme"];
check("tables au départ", names(), START);
check("clés (notation du cours)", ws.tables().map((t) => [t.name, t.primary, t.foreign]), [
  ["Etudiant", ["idE"], []], ["Societe", ["idS"], []], ["Personnel", ["idP"], ["idS"]],
  ["Convention", ["idE", "idS", "idP"], ["idE", "idS", "idP"]], ["Organigramme", ["employe"], ["employe", "responsable"]]]);
check("colonnes d'une table", ws.tables()[1].cols, ["idS", "nom", "raisonS", "activite", "adresse"]);
ws.run(INSERT);
check("INSERT puis SELECT", value(COUNT), 7);
check("la liste des tables suit", ws.tables()[0].rows.length, 7);
check("lire les tables ne valide pas la transaction", (ws.run("ROLLBACK;"), value(COUNT)), 6);
ws.run(INSERT + "\nCOMMIT;"); ws.run("ROLLBACK;");
check("COMMIT conservé", value(COUNT), 7);
ws.reset();
check("réinitialisation", value(COUNT), 6);
ws.run("DROP TABLE Organigramme;\nCREATE VIEW Riches AS SELECT nom FROM Personnel WHERE salaire > 3000;");
check("table supprimée, vue ajoutée", ws.tables().map((t) => [t.name, t.kind]).slice(-2), [["Convention", "table"], ["Riches", "view"]]);
check("schéma pour la complétion", ws.schema().columns.Riches.map((c) => c.toUpperCase()), ["NOM"]);
ws.reset();
check("tables d'origine après réinitialisation", names(), START);
check("une erreur n'arrête pas la suite", ws.run(`SELECT x FROM Societe;\n${COUNT}`).map((s) => !!s.error), [true, false]);
check("apostrophe non fermée (SQL)", !!ws.run("SELECT 'a").pop().error);
check("texte quelconque", !!ws.run("bonjour tout le monde").pop().error);
check("requête sans fin interrompue",
  /interrompue/i.test(ws.run("WITH r (n) AS (SELECT 1 FROM DUAL UNION ALL SELECT n + 1 FROM r) SELECT n FROM r;").pop().error));
check("base utilisable après une interruption", value(COUNT), 6);
check("ROWNUM : explication", /FETCH FIRST/.test(ws.run("SELECT * FROM Personnel WHERE ROWNUM < 3;").pop().error));
check("contrainte du CM5", /ORA-02290/.test(ws.run("INSERT INTO Etudiant (idE, nom, tel) VALUES (99, 'X', 'abc');").pop().error));
check("schema() : forme de getSchema()", Object.keys(ws.schema()), ["tables", "columns", "allColumns", "quoted"]);
ws.run('CREATE TABLE "d e" ("c d" NUMBER, x NUMBER);');
check("noms entre guillemets pour la complétion", [ws.schema().quoted, ws.schema().columns["d e"]], [["d e", "c d"], ["c d", "x"]]);
ws.reset();
check("DESC", ws.run("DESC Societe").pop().rows.length, 5);

check("commentaire non fermé : expliqué", /commentaire/.test(ws.run("/* ouvert\nSELECT * FROM Societe;").pop()?.error));
check("commentaire seul : rien à exécuter", /Aucune instruction/.test(ws.run("-- rien").pop()?.error));

// ── Panneau des tables : vue invalide, grande table (une exécution commune, execute.js) ──
ws.run("CREATE TABLE Tmp (a NUMBER);\nCREATE VIEW VTmp AS SELECT a FROM Tmp;\nDROP TABLE Tmp;");
const vtmp = ws.tables().find((t) => t.name === "VTmp");
check("vue invalide : ORA-04063 dans le panneau", [/ORA-04063/.test(vtmp.error), vtmp.count, vtmp.rows.length], [true, 0, 0]);
check("vue invalide : ORA-04063 à la lecture", /ORA-04063/.test(ws.run("SELECT * FROM VTmp;").pop().error));
ws.reset();
ws.run("CREATE TABLE Big (n NUMBER);\nINSERT INTO Big WITH r (n) AS (SELECT 1 FROM DUAL UNION ALL SELECT n + 1 FROM r WHERE n < 100001) SELECT n FROM r;\nCOMMIT;");
const big = ws.tables().find((t) => t.name === "Big");
check("grande table : compte exact, 200 lignes montrées", [big.error ?? null, big.count, big.rows.length], [null, 100001, 200]);
const flood = ws.run("SELECT * FROM Big;").pop();
check("grande table : lecture entière interrompue", [/interrompue/i.test(flood.error), flood.interrupted], [true, true]);
check("grande table : agrégat possible", value("SELECT COUNT(*) FROM Big;"), 100001);
check("ROWNUM dans une modification : expliqué", /FETCH FIRST/.test(ws.run("DELETE FROM Etudiant WHERE ROWNUM < 2;").pop().error));
check("ROWNUM : rien de modifié", value(COUNT), 6);
ws.reset();
// Une vue peut être sans fin ou très longue : le panneau ne la compte pas (COUNT(*) ne produit
// qu'une ligne et échapperait aux garde-fous), il en lit au plus 201 lignes.
ws.run("CREATE VIEW VLong AS WITH r (n) AS (SELECT 1 FROM DUAL UNION ALL SELECT n + 1 FROM r WHERE n < 300000) SELECT n FROM r;");
const vlong = ws.tables().find((t) => t.name === "VLong");
check("vue longue : 200 lignes, total non compté", [vlong.error ?? null, vlong.count, vlong.rows.length], [null, null, 200]);
ws.run("CREATE VIEW VCourte AS SELECT nom FROM Etudiant;");
check("vue courte : total exact", ws.tables().find((t) => t.name === "VCourte").count, 6);
ws.reset();
// ORA-04063 nomme la vue dont la lecture échoue, pas la première vue nommée par la requête.
ws.run("CREATE TABLE T1 (a NUMBER);\nCREATE TABLE T2 (b NUMBER);\nCREATE VIEW VGood AS SELECT a FROM T1;\n" +
  "CREATE VIEW VBad AS SELECT b FROM T2;\nCREATE VIEW VTop AS SELECT b FROM VBad;\nDROP TABLE T2;");
const cross = ws.run("SELECT * FROM VGood g CROSS JOIN VBad b;").pop().error ?? "";
check("ORA-04063 : vue fautive nommée", [/ORA-04063/.test(cross), /"VBAD"/.test(cross), /VGOOD/.test(cross)], [true, true, false]);
const top = ws.run("SELECT * FROM VGood g CROSS JOIN VTop t;").pop().error ?? "";
check("ORA-04063 : vue qui lit une vue invalide", [/"VTOP"/.test(top), /VGOOD/.test(top)], [true, false]);
const both = ws.run("SELECT * FROM VBad b CROSS JOIN VTop t;").pop().error ?? "";
check("ORA-04063 : deux vues fautives, message générique", [/ORA-04063/.test(both), /"VBAD"|"VTOP"/.test(both)], [true, false]);
ws.reset();
// Les noms sont cherchés parmi les identifiants de la requête et des vues, jamais dans une
// chaîne ou un commentaire.
ws.run("CREATE TABLE T (a VARCHAR2(5));\nCREATE VIEW W AS SELECT a FROM T;\n" +
  "CREATE VIEW V AS SELECT a FROM T WHERE a <> 'W';\nDROP TABLE T;");
const viewError = (sql) => ws.run(sql).pop().error ?? "";
check("ORA-04063 : table disparue citée dans une chaîne", /ORA-04063: view "W"/.test(viewError("SELECT * FROM W WHERE a = 'T';")), true);
check("ORA-04063 : table disparue citée dans un commentaire", /ORA-04063: view "W"/.test(viewError("SELECT * FROM W -- lit T\n;")), true);
check("ORA-04063 : autre vue citée dans une chaîne", /ORA-04063: view "W"/.test(viewError("SELECT * FROM W WHERE a = 'V';")), true);
check("ORA-04063 : vue citée dans la chaîne d'une vue", /ORA-04063: view "V"/.test(viewError("SELECT * FROM V;")), true);
// Un alias (de colonne ou de table) qui porte le nom de la table disparue n'est pas une lecture.
check("ORA-04063 : alias AS au nom de la table disparue", /ORA-04063: view "W"/.test(viewError("SELECT a AS T FROM W;")), true);
check("ORA-04063 : alias sans AS au nom de la table disparue", /ORA-04063: view "W"/.test(viewError("SELECT a T FROM W;")), true);
check("ORA-04063 : alias de table au nom de la table disparue", /ORA-04063: view "W"/.test(viewError("SELECT T.a FROM W T;")), true);
check("ORA-00942 : la requête lit elle-même la table disparue", /ORA-00942/.test(viewError("SELECT a FROM W, T;")), true);
ws.reset();
// Sous-requête après un mot-clé (SELECT, WHERE, AND) : sa table est lue (pas un appel de fonction).
for (const [label, body] of [["liste du SELECT", "SELECT (SELECT COUNT(*) FROM T) n FROM DUAL"],
  ["après WHERE", "SELECT 1 n FROM DUAL WHERE (SELECT COUNT(*) FROM T) >= 0"],
  ["après AND", "SELECT 1 n FROM DUAL WHERE 1 = 1 AND (SELECT COUNT(*) FROM T) >= 0"]]) {
  ws.run(`CREATE TABLE T (x NUMBER);\nCREATE VIEW V AS ${body};\nDROP TABLE T;`);
  check(`ORA-04063 : sous-requête ${label} nomme la vue`, /ORA-04063: view "V"/.test(ws.run("SELECT * FROM V;").pop().error ?? ""), true);
  ws.reset();
}
ws.run("CREATE TABLE T (a VARCHAR2(5));\nCREATE VIEW W AS SELECT a FROM T;\nDROP TABLE T;");
check("ORA-00942 : table disparue après une jointure", /ORA-00942/.test(viewError("SELECT W.a FROM W JOIN W W2 ON W.a = W2.a, T;")), true);
ws.reset();
// Noms créés entre guillemets avec leur casse : la session les connaît ensuite.
ws.run('CREATE TABLE "Tq" ("Col" NUMBER, b NUMBER);\nINSERT INTO "Tq" VALUES (1, 2);');
check("guillemets : table créée avec sa casse, lue", ws.run('SELECT "Col", b FROM "Tq";').pop().rows, [[1, 2]]);
check("guillemets : vue sur cette table", ws.run('CREATE VIEW "Vq" AS SELECT "Col" FROM "Tq";').pop().error ?? null, null);
check("guillemets : vue lue", ws.run('SELECT * FROM "Vq";').pop().rows, [[1]]);
check("guillemets : nom inconnu toujours refusé", /ORA-00904: "Nope"/.test(ws.run('SELECT "Nope" FROM "Tq";').pop().error ?? ""), true);
ws.run('ALTER TABLE "Tq" ADD ("Autre" NUMBER);');
check("guillemets : colonne ajoutée par ALTER", ws.run('SELECT "Autre" FROM "Tq";').pop().error ?? null, null);
// Seuls les noms créés sont retenus, pas un alias du corps d'une vue.
ws.run('CREATE VIEW Va AS SELECT "t".b FROM "Tq" "t";');
check("guillemets : alias d'une vue non retenu", /ORA-00904: "t".*entre guillemets doubles/.test(ws.run('SELECT "t".b FROM "Tq";').pop().error ?? ""), true);
ws.run('DROP VIEW Va;');
ws.run('DROP TABLE "Tq";');
check("guillemets : vue invalide, ORA-04063", /ORA-04063: view "Vq"/.test(ws.run('SELECT * FROM "Vq";').pop().error ?? ""), true);
// Un nom supprimé (DROP TABLE, DROP VIEW, ALTER TABLE … DROP COLUMN) n'est plus connu.
check("guillemets : table supprimée, ORA-00942 sur son nom exact",
  ws.run('SELECT 1 FROM "Tq";').pop().error ?? "", 'ORA-00942: table or view "Tq" does not exist - entre guillemets doubles, ' +
  "un nom respecte la casse ; les chaînes s'écrivent entre apostrophes ('…')");
ws.run('DROP VIEW "Vq";\nCREATE TABLE "Tr" ("Garde" NUMBER, "Part" NUMBER);\nALTER TABLE "Tr" DROP COLUMN "Part";');
check("guillemets : colonne supprimée, plus connue",
  /^ORA-00904: "Part": invalid identifier - entre guillemets/.test(ws.run('SELECT "Part" FROM dual;').pop().error ?? ""), true);
check("guillemets : vue supprimée, plus connue", /^ORA-00942: table or view "Vq"/.test(ws.run('SELECT 1 FROM "Vq";').pop().error ?? ""), true);
check("guillemets : colonne gardée", ws.run('SELECT "Garde" FROM "Tr";').pop().error ?? null, null);
ws.reset();

// ── Exécution à part : une requête qui ne rend pas la main est interrompue ──
const { connect } = await import(join(JS, "remote.js"));
let workers = 0;
function spawn() { // équivalent Node de worker.js
  workers++;
  const worker = new Worker(`
    const { parentPort, workerData: w } = require("node:worker_threads");
    const ready = Promise.all([import(w.serve), require(w.sql)({ locateFile: () => w.wasm })])
      .then(([m, SQL]) => m.serve(SQL));
    parentPort.on("message", async ({ id, ...message }) => {
      try { parentPort.postMessage({ ...await (await ready)(message), id }); }
      catch (e) { parentPort.postMessage({ id, failure: String(e.message || e) }); }
    });`,
  { eval: true, workerData: { serve: join(JS, "serve.js"), sql: join(VENDOR, "sql-wasm.js"), wasm: join(VENDOR, "sql-wasm.wasm") } });
  const port = { postMessage: (m) => worker.postMessage(m), terminate: () => worker.terminate() };
  worker.on("message", (data) => port.onmessage({ data }));
  worker.on("error", (e) => port.onerror(e));
  return port;
}
const far = await connect(spawn, { mode: "sql", dataScript: data("cm5-conventions") }, 700);
const ask = async (text) => { const s = (await far.run(text)).pop(); return s.error ?? s.rows?.[0][0]; };
check("à part : tables et schéma", [far.tables().map((t) => t.name), far.schema().tables], [START, START]);
await far.run(INSERT);
check("à part : état conservé", [await ask(COUNT), far.tables()[0].rows.length], [7, 7]);
await far.run("COMMIT;");
await far.run("INSERT INTO Etudiant (idE, nom) VALUES (100, 'Non validé');");
const LOOP = "WITH r (n) AS (SELECT 1 FROM DUAL UNION ALL SELECT n + 1 FROM r) ";
for (const text of [
  LOOP + "SELECT COUNT(*) FROM r;",
  LOOP + "SELECT n FROM r ORDER BY n DESC;",
  LOOP + "SELECT n FROM r WHERE n < 0;",
  "SELECT COUNT(*) FROM " + [..."abcdefghijkl"].map((a) => `Convention ${a}`).join(", ") + ";",
  "DELETE FROM Organigramme;\n" + LOOP + "SELECT COUNT(*) FROM r;",
]) check(`interrompue : ${text.slice(0, 110)}`, /^Requête interrompue/.test(await ask(text)));
check("base retrouvée après interruption", [await ask(COUNT), far.tables().at(-1).rows.length], [8, 8]);
await far.run("ROLLBACK;");
check("transaction retrouvée aussi", await ask(COUNT), 7);
await far.reset();
check("à part : réinitialisation", await ask(COUNT), 6);
check("un exécutant neuf par interruption", workers, 6);
await ask(LOOP + "SELECT COUNT(*) FROM r;");
check("rien de rejoué après réinitialisation", await ask(COUNT), 6);
// Une modification suivie d'une requête coupée par la session (plus de 100 000 lignes) : seule
// la modification est rejouée ensuite.
const FLOOD = LOOP + "SELECT n FROM r;";
check("modification puis requête coupée", (await far.run(`${INSERT}\n${FLOOD}`)).map((s) => !!s.error), [false, true]);
await ask(LOOP + "SELECT COUNT(*) FROM r;");
check("modification retrouvée", await ask(COUNT), 7);
const sent = [];
const spy = await connect(() => { const port = spawn(), post = port.postMessage; port.postMessage = (m) => { if (m.journal) sent.push(m.journal); post(m); }; return port; },
  { mode: "sql", dataScript: data("cm5-conventions") }, 4000);
await spy.run(`${INSERT}\n${FLOOD}`);
await spy.run("UPDATE Etudiant SET nom = 'a;b' WHERE idE = 99;");
await spy.run(LOOP + "SELECT COUNT(*) FROM r;");
check("journal sans la requête coupée", sent.at(-1).join("\n").includes("WITH r"), false);
check("journal rejoué : même état", (await spy.run("SELECT nom FROM Etudiant WHERE idE = 99;"))[0].rows, [["a;b"]]);
spy.close();
far.close();
check("base illisible : erreur transmise", await connect(spawn, { mode: "sql", dataScript: "CREATE TABLE;" }, 700).then(() => "", (e) => e.message !== ""));

// ── Site généré ──
// ── Préfixe de schéma : ORA-01918 à la création, ORA-00942 ailleurs, comme sous Oracle ──
{
  const session = new Session(SQL);
  session.run(data("cm5-conventions"));
  const error = (statement) => (session.run(statement + ";").at(-1).error ?? "").split(" - ")[0];
  check("schéma : CREATE TABLE \"App\".\"Tq\"", error('CREATE TABLE "App"."Tq" (a INTEGER)'), "ORA-01918: user 'App' does not exist");
  check("schéma : CREATE TABLE app.Tq", error("CREATE TABLE app.Tq (a INTEGER)"), "ORA-01918: user 'APP' does not exist");
  check("schéma : CREATE VIEW", error('CREATE VIEW "App"."V" AS SELECT 1 x FROM dual'), "ORA-01918: user 'App' does not exist");
  check("schéma : DROP TABLE", error('DROP TABLE "App"."Tq"'), 'ORA-00942: table or view "App"."Tq" does not exist');
  check("schéma : ALTER TABLE", error("ALTER TABLE app.Etudiant ADD (x INTEGER)"), 'ORA-00942: table or view "APP"."ETUDIANT" does not exist');
  check("schéma : TRUNCATE", error("TRUNCATE TABLE app.Etudiant"), 'ORA-00942: table or view "APP"."ETUDIANT" does not exist');
  check("schéma : SELECT", error('SELECT * FROM "App".Etudiant'), 'ORA-00942: table or view "App"."ETUDIANT" does not exist');
  check("schéma : INSERT", error('INSERT INTO "App"."Tq" VALUES (1)'), 'ORA-00942: table or view "App"."Tq" does not exist');
  check("schéma : CREATE IF NOT EXISTS", error("CREATE TABLE IF NOT EXISTS app.T2 (n INTEGER)"), "ORA-01918: user 'APP' does not exist");
  check("schéma : DELETE sans FROM", error("DELETE app.Etudiant WHERE 1 = 0"), 'ORA-00942: table or view "APP"."ETUDIANT" does not exist');
  check("schéma : CREATE VIEW IF NOT EXISTS", error("CREATE VIEW IF NOT EXISTS app.V AS SELECT 1 x FROM dual"), "ORA-01917: user or role 'APP' does not exist");
  check("schéma : DROP TABLE IF EXISTS", error("DROP TABLE IF EXISTS app.T2"), "");
  check("schéma : DROP VIEW IF EXISTS", error("DROP VIEW IF EXISTS app.V"), "");
  check("schéma : DROP VIEW", error("DROP VIEW app.V"), 'ORA-00942: table or view "APP"."V" does not exist');
  check("schéma : REFERENCES", error("CREATE TABLE Tr (a INTEGER REFERENCES app.Etudiant)").slice(0, 9), "ORA-00942");
}

if (process.argv[2]) {
  const site = process.argv[2];
  const file = (f) => join(site, f);
  const config = JSON.parse(readFileSync(file("sandbox.json"), "utf8"));
  check("sandbox.json : clés", Object.keys(config), ["id", "label", "title", "mode", "dataFile"]);
  check("sandbox.json : mode", ["sql", "algebra"].includes(config.mode));
  check("sandbox.json : aucune valeur vide", Object.values(config).every((v) => typeof v === "string" && v));
  for (const f of ["index.html", ".nojekyll", ".github/workflows/deploy-pages.yml", config.dataFile]) check(`présent : ${f}`, existsSync(file(f)));
  const scripts = readdirSync(file("js"));
  for (const f of scripts) {
    for (const [, dep] of readFileSync(file(join("js", f)), "utf8").matchAll(/from "\.\/([^"]+)"/g)) {
      check(`${f} importe ${dep}`, existsSync(file(join("js", dep))));
    }
  }
  for (const [, ref] of readFileSync(file("index.html"), "utf8").matchAll(/(?:src|href)="([^":]+)"/g)) check(`index.html : ${ref}`, existsSync(file(ref)));
  check("pas de module de TD", scripts.filter((f) => ["app.js", "engine.js", "engine-client.js", "serve-td.js", "session-grade.js"].includes(f)), []);
  const steps = createWorkspace(SQL, { mode: config.mode, dataScript: readFileSync(file(config.dataFile), "utf8") }).tables();
  check("cinq tables chargées", steps.length, 5);
}

console.log(`${pass}/${pass + fail} OK - bacs à sable`);
process.exit(fail === 0 ? 0 : 1);
