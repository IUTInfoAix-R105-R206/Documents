// check-editor-browser.mjs - vérification, dans Chrome, des pages, de l'éditeur et de la complétion.
// Ce que les tests Node ne voient pas : l'historique d'annulation (Ctrl+Z) du navigateur, le
// curseur, la liste de complétion à l'écran, la page entière (app.js). Il faut Chrome et
// Playwright ; la CI le lance (tâche « navigateur » de web-td.yml).
//
// Usage :
//   make web-td7 web-td1-algebre bac-a-sable-r105
//   npm install --no-save playwright        # une fois, n'importe où dans un dossier parent
//   node scripts/check-editor-browser.mjs [output/web]
// Chrome : CHROME=/chemin/vers/chrome (par défaut /usr/bin/google-chrome s'il existe, sinon le
// Chromium de Playwright, après « npx playwright install chromium »).
//
// Scénarios (PR #72, #73, #76, #78) :
//  - TD7 (SQL) : liste périmée (curseur déplacé puis Entrée), fermeture par ←, clic, molette,
//    Maj+Tab ; Tab accepte ; Ctrl+Z annule l'acceptation ; Ctrl+Espace, Échap, ↓ puis Entrée ;
//  - question du TD7 : erreur, réponse fausse, réponse exacte, compteur, feuille gardée au
//    rechargement ;
//  - TD7, base lente à charger : une exécution demandée trop tôt part dès que la base est prête ;
//    base qui ne se charge pas : la carte le dit ; verdict et résultats annoncés aux lecteurs d'écran ;
//  - module, questions ou exécutant non reçus (réseau coupé) : message et bouton pour recharger ;
//  - TD1 (algèbre) : Tab et Ctrl+Espace insèrent le séparateur, Ctrl+Z l'annule ;
//  - bac à sable R1.05 : ouvrir un fichier s'annule (Ctrl+Z) et se rétablit (Ctrl+Maj+Z),
//    fichier vide, fichier fini en plein mot (la liste ne s'ouvre pas).

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  console.error("Playwright introuvable : npm install --no-save playwright (puis relancer).");
  process.exit(2);
}

const web = path.resolve(process.argv[2] || "output/web");
const sites = { sql: "td7", algebra: "td1-algebre", sandbox: "bac-a-sable-r105" };
for (const dir of Object.values(sites)) {
  if (!fs.existsSync(path.join(web, dir, "index.html"))) {
    console.error(`Site absent : ${path.join(web, dir)} (make web-td7 web-td1-algebre bac-a-sable-r105).`);
    process.exit(2);
  }
}

// Petit serveur statique (les pages ne marchent pas en file://).
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm", ".sql": "text/plain",
  ".pdf": "application/pdf", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
// Ne sert que des fichiers réellement dans le dossier des sites (liens symboliques résolus).
const webReal = fs.realpathSync(web);
const inside = (file) => {
  const rel = path.relative(webReal, file);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
};
// Fichiers retenus : { fin de l'adresse, attente (promesse) } ; attente absente : 404.
let held = null;
const server = http.createServer(async (req, res) => {
  const end = (status) => { res.writeHead(status); res.end(); };
  let file;
  try { file = path.join(webReal, decodeURIComponent(new URL(req.url, "http://x").pathname)); }
  catch { return end(400); } // URL mal encodée
  try {
    if (fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    file = fs.realpathSync(file);
  } catch { return end(404); }
  if (!inside(file)) return end(403);
  if (!fs.statSync(file).isFile()) return end(404);
  if (held && file.endsWith(held.suffix)) {
    if (!held.until) return end(404);
    await held.until;
  }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}`;

const chrome = process.env.CHROME || (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined);
const browser = await chromium.launch(chrome ? { executablePath: chrome } : {});

let failures = 0, count = 0;
function check(name, actual, expected) {
  count++;
  if (JSON.stringify(actual) === JSON.stringify(expected)) return;
  failures++;
  console.error(`✗ ${name} : obtenu ${JSON.stringify(actual)}, attendu ${JSON.stringify(expected)}`);
}

// Ouvre une page et rend la première zone de saisie visible, une fois la complétion prête
// (la base et son schéma se chargent après l'affichage).
async function open(site, probe) {
  const page = await browser.newPage();
  page.on("pageerror", (e) => { failures++; console.error(`✗ ${site} : erreur JavaScript ${e.message}`); });
  page.on("dialog", (d) => d.accept());
  await page.goto(`${base}/${site}/`);
  const ta = page.locator("textarea.q-input:visible").first();
  await ta.waitFor();
  const listOpen = () => page.evaluate(() => [...document.querySelectorAll(".ac-popup")].some((e) => e.style.display !== "none"));
  if (probe) {
    let ready = false;
    for (let i = 0; i < 40 && !ready; i++) {
      await ta.fill(""); await ta.click(); await page.keyboard.type(probe);
      ready = await listOpen();
      if (!ready) await page.waitForTimeout(250);
    }
    if (!ready) {
      console.error(`✗ ${site} : la complétion ne s'ouvre pas sur « ${probe} » (base non chargée ?).`);
      await browser.close(); server.close(); process.exit(1);
    }
    await page.keyboard.press("Escape");
  }
  const reset = async () => { await ta.fill(""); await ta.click(); };
  return { page, ta, listOpen, reset, value: () => ta.inputValue() };
}

// ── TD7 (SQL) ────────────────────────────────────────────────────────────────
{
  const { page, ta, listOpen, reset, value } = await open(sites.sql, "SELECT * FROM CL");
  const kb = page.keyboard;

  await reset(); await kb.type("SELECT nom"); await kb.press("Enter"); await kb.type("FROM CL");
  check("SQL : liste ouverte sur FROM CL", await listOpen(), true);
  await ta.evaluate((t) => t.setSelectionRange(3, 3)); // curseur déplacé sans clic ni touche
  await kb.press("Enter");
  check("SQL : liste périmée, Entrée passe à la ligne au curseur", await value(), "SEL\nECT nom\nFROM CL");

  await reset(); await kb.type("SELECT * FROM CL"); await kb.press("ArrowLeft");
  check("SQL : ← ferme la liste", await listOpen(), false);
  await kb.press("End"); await kb.type("I");
  check("SQL : la frappe rouvre la liste", await listOpen(), true);
  const box = await ta.boundingBox();
  await page.mouse.click(box.x + 15, box.y + 10);
  check("SQL : un clic ferme la liste", await listOpen(), false);

  await reset(); await kb.type("SELECT * FROM CL"); await kb.press("Enter");
  check("SQL : Entrée accepte", await value(), "SELECT * FROM CLIENT");
  await kb.press("Control+z");
  check("SQL : Ctrl+Z annule l'acceptation", await value(), "SELECT * FROM CL");

  await reset(); await kb.type("SELECT * FROM CL"); await kb.press("Shift+Tab");
  check("SQL : Maj+Tab n'accepte pas", await value(), "SELECT * FROM CL");
  check("SQL : Maj+Tab ferme la liste", await listOpen(), false);
  // Revenu aussitôt dans la zone : la fermeture différée (120 ms après l'avoir quittée) ne doit
  // pas fermer la nouvelle liste.
  await reset(); await kb.type("SELECT * FROM CL"); await page.waitForTimeout(200);
  check("SQL : quitter la zone et y revenir garde la nouvelle liste", await listOpen(), true);
  await reset(); await kb.type("SELECT * FROM CL"); await kb.press("Tab");
  check("SQL : Tab accepte", await value(), "SELECT * FROM CLIENT");

  await reset(); await kb.type("SELECT * FROM ");
  check("SQL : pas de liste sans mot", await listOpen(), false);
  await kb.press("Control+Space");
  check("SQL : Ctrl+Espace ouvre la liste", await listOpen(), true);
  await kb.press("Escape");
  check("SQL : Échap ferme sans écrire", [await listOpen(), await value()], [false, "SELECT * FROM "]);
  await kb.press("Control+Space");
  const second = await page.evaluate(() => [...document.querySelectorAll(".ac-popup")]
    .find((e) => e.style.display !== "none").querySelectorAll(".ac-label")[1].textContent);
  await kb.press("ArrowDown"); await kb.press("Enter");
  check("SQL : ↓ puis Entrée insère la deuxième proposition", await value(), "SELECT * FROM " + second);

  await reset(); await kb.type("SELECT *\n\n\n\n\n\n\n\n\nFROM CL");
  check("SQL : liste ouverte en bas d'une longue requête", await listOpen(), true);
  const b2 = await ta.boundingBox();
  await page.mouse.move(b2.x + 20, b2.y + 10); await page.mouse.wheel(0, -60);
  // L'événement arrive quand le navigateur le traite : attendu, pas supposé fini après un délai.
  for (let n = 0; n < 50 && await listOpen(); n++) await page.waitForTimeout(100);
  check("SQL : la molette ferme la liste", await listOpen(), false);
  check("SQL : la molette ne change pas le texte", (await value()).endsWith("FROM CL"), true);
  await page.close();
}

// ── TD7 : une question, de la réponse au verdict ─────────────────────────────
{
  const { page } = await open(sites.sql, "SELECT * FROM CL"); // base chargée
  const card = page.locator("#q1");
  const ta = card.locator("textarea.q-input"), status = card.locator(".q-status");
  // Répond, exécute, et attend l'affichage que cette réponse doit produire.
  const answer = async (sql, sign) => {
    await ta.fill(sql); await ta.press("Control+Enter");
    await sign.waitFor({ timeout: 10000 }).catch(() => {});
  };
  const row = (text) => card.locator(".q-result td", { hasText: text }).first();

  await answer("SELECT villeArr FROM Voyages", card.locator("text=ORA-00942").first());
  check("question : table inconnue, code d'Oracle", (await card.innerText()).includes("ORA-00942"), true);
  await answer("SELECT idV AS faux FROM Voyage WHERE idV = 122", row("122"));
  check("question : réponse fausse, résultat affiché", await row("122").count(), 1);
  check("question : réponse fausse, pas exacte", await status.innerText(), "");
  await answer("SELECT DISTINCT villeArr FROM Voyage WHERE paysArr = 'MAROC'", status.filter({ hasText: "Exacte" }));
  check("question : réponse exacte", await status.innerText(), "✓ Exacte");
  check("question : compteur", /Exactes : 1\/23/.test(await page.locator("body").innerText()), true);
  await page.reload(); await ta.waitFor();
  check("question : réponse gardée au rechargement", await ta.inputValue(), "SELECT DISTINCT villeArr FROM Voyage WHERE paysArr = 'MAROC'");
  await page.close();
}

// ── TD7 : base lente à charger, ou absente ; annonces aux lecteurs d'écran ────
{
  const errors = [];
  const load = async (wait) => {
    const page = await browser.newPage();
    if (wait) page.on("pageerror", (e) => errors.push(e.message)); // sans la base, sql.js en lève une
    held = { suffix: "sql-wasm.wasm", until: wait };
    await page.goto(`${base}/${sites.sql}/`);
    await page.locator("#q1 textarea.q-input").waitFor();
    return page;
  };
  // Annonces présentes (chacune reste 10 s) ; la dernière, une fois qu'elle contient `part`.
  const lines = (page) => page.locator("[role=status] > p");
  const announced = async (page, part) => {
    await lines(page).filter({ hasText: part }).first().waitFor({ state: "attached", timeout: 10000 }).catch(() => {});
    return (await lines(page).allTextContents()).at(-1) ?? "(aucune annonce)";
  };
  const right = "SELECT DISTINCT villeArr FROM Voyage WHERE paysArr = 'MAROC'";

  let release;
  let page = await load(new Promise((ok) => { release = ok; }));
  let q1 = page.locator("#q1"), q2 = page.locator("#q2");
  await q1.locator("textarea.q-input").fill(right);
  await q1.locator(".btn-run").click();
  await q2.locator("textarea.q-input").fill("SELECT 1 FROM Voyages");
  await q2.locator(".btn-run").click();
  await page.locator(".howto-panel > summary").click();
  const draft = page.locator(".howto-panel");
  await draft.locator("textarea.q-input").fill("SELECT idV FROM Voyage WHERE idV = 122");
  await draft.locator(".btn-run").click();
  await q1.locator(".q-partial").waitFor({ timeout: 5000 }).catch(() => {});
  check("chargement : la carte dit que la requête attend", await q1.locator(".q-result").innerText(),
    "Chargement de la base… Votre requête partira dès qu'elle sera prête.");
  check("chargement : pas de verdict avant l'heure", await q1.locator(".q-feedback").innerText(), "");
  release();
  await q1.locator(".q-status", { hasText: "Exacte" }).waitFor({ timeout: 15000 }).catch(() => {});
  check("chargement : la requête part ensuite seule", await q1.locator(".q-status").innerText(), "✓ Exacte");
  await q2.locator(".chip").first().waitFor({ timeout: 10000 }).catch(() => {});
  check("chargement : la deuxième aussi", (await q2.locator(".q-feedback").innerText()).includes("ORA-00942"), true);
  await draft.locator("td").first().waitFor({ timeout: 10000 }).catch(() => {});
  check("chargement : le terrain d'essai aussi", await draft.locator(".q-result td").allInnerTexts(), ["122"]);

  // Annonces : un résumé, pas la table entière ; aucune ne remplace l'autre, même identique.
  check("annonce : les trois exécutions finies ensemble",
    (await lines(page).allTextContents()).map((t) => t.split(" : ")[0]).sort(), ["Question 1", "Question 2", "Terrain d'essai"]);
  await page.waitForFunction(() => !document.querySelector("[role=status] > p"), null, { timeout: 15000 }).catch(() => {});
  check("annonce : retirée après lecture", await lines(page).count(), 0);
  for (const n of [1, 2]) {
    await q1.locator(".btn-run").click();
    await page.waitForFunction((n) => document.querySelectorAll("[role=status] > p").length >= n, n, { timeout: 8000 }).catch(() => {});
    const texts = await lines(page).allTextContents();
    check(`annonce : verdict de la question, passage ${n}`, [texts.length, texts.at(-1)?.startsWith("Question 1 : Colonnes (attendu 1, obtenu 1). ")], [n, true]);
  }
  await draft.locator(".btn-run").click();
  check("annonce : terrain d'essai", await announced(page, "Terrain"), "Terrain d'essai : 1 ligne, 1 colonne.");
  await q2.locator("textarea.q-input").fill(`${right};\nSELECT 1 FROM Voyages`);
  await q2.locator("textarea.q-input").evaluate((t, n) => { t.focus(); t.setSelectionRange(0, n); }, right.length);
  await page.keyboard.press("Control+Enter");
  check("annonce : sélection sans évaluation", /^Question 2 : \d+ lignes?, 1 colonne\. Sélection exécutée seule/.test(await announced(page, "Sélection")), true);
  check("accessibilité : nom de la zone de saisie", await q1.locator("textarea.q-input").getAttribute("aria-label"), "Réponse à la question 1");
  check("accessibilité : la zone d'annonce ne se voit pas",
    await page.locator("[role=status]").evaluateAll((l) => l.map((e) => e.getBoundingClientRect().width <= 1)), [true]);
  await page.close();

  page = await load(null);
  q1 = page.locator("#q1");
  await page.locator(".engine-status.fatal").waitFor({ timeout: 15000 }).catch(() => {});
  await q1.locator("textarea.q-input").fill(right);
  await q1.locator(".btn-run").click();
  await q1.locator(".q-feedback .chip, .q-result .sql-error").first().waitFor({ timeout: 5000 }).catch(() => {});
  check("base absente : la carte le dit", await q1.locator(".q-result, .q-feedback").allInnerTexts().then((t) => t.join("").trim()),
    "✗ La base n'a pas pu être chargée : rechargez la page.");
  check("base absente : annoncée", await announced(page, "rechargez"), "Question 1 : La base n'a pas pu être chargée : rechargez la page.");
  await page.close();
  held = null;
  check("chargement : aucune erreur JavaScript", errors, []);
}

// ── Fichier non reçu au chargement (réseau coupé ou changé) : jamais de page vide ─
{
  for (const [site, suffix] of [[sites.sql, "js/ui.js"], [sites.sql, "js/app.js"], [sites.sql, "questions.json"], [sites.sql, "js/serve-td.js"],
    [sites.sql, "js/worker.js"], [sites.sql, "data/schema.sql"], [sites.sql, "data/oracle.sql"], [sites.sql, "sql-wasm.wasm"],
    [sites.sandbox, "js/ui.js"], [sites.sandbox, "sandbox.json"], [sites.sandbox, "js/serve.js"], [sites.sandbox, "js/worker.js"], [sites.sandbox, ".sql"]]) {
    const page = await browser.newPage();
    held = { suffix };
    await page.goto(`${base}/${site}/`);
    const notice = page.locator("[role=alert]", { hasText: "Vérifiez votre connexion, puis rechargez la page." });
    await notice.waitFor({ timeout: 15000 }).catch(() => {});
    check(`${site}, ${suffix} non reçu : la page le dit`, await notice.count(), 1);
    held = null;
    if (await notice.count()) await notice.getByRole("button", { name: "Recharger la page" }).click();
    await page.locator("textarea.q-input:visible").first().waitFor({ timeout: 15000 }).catch(() => {});
    check(`${site}, ${suffix} non reçu : le bouton recharge`, [await page.locator("textarea.q-input:visible").count() > 0, await page.locator("[role=alert]").count()], [true, 0]);
    await page.close();
  }
}

// ── TD1 (algèbre) ────────────────────────────────────────────────────────────
{
  const { page, reset, value } = await open(sites.algebra, "R1 = SELECTION(PIL");
  const kb = page.keyboard;
  await reset(); await kb.type("R1 = SELECTION(PIL"); await kb.press("Tab");
  check("algèbre : Tab insère la relation et son séparateur", await value(), "R1 = SELECTION(PILOTE/");
  await kb.press("Control+z");
  check("algèbre : Ctrl+Z annule", await value(), "R1 = SELECTION(PIL");
  await reset(); await kb.type("R1 = SELECTION(PILOTE"); await kb.press("Control+Space");
  check("algèbre : Ctrl+Espace insère le séparateur", await value(), "R1 = SELECTION(PILOTE/");
  await kb.press("Control+z");
  check("algèbre : Ctrl+Z annule le séparateur", await value(), "R1 = SELECTION(PILOTE");
  await page.close();
}

// ── Bac à sable R1.05 : ouvrir un fichier ────────────────────────────────────
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "editeur-"));
  const file = (name, text) => { const f = path.join(tmp, name); fs.writeFileSync(f, text); return f; };
  const { page, ta, listOpen, reset, value } = await open(sites.sandbox, null);
  const picker = page.locator("input[type=file]");
  const kb = page.keyboard;
  await reset(); await kb.type("mon essai"); await kb.press("Escape");
  await picker.setInputFiles(file("essai.algebre", "R1 = PROJECTION(ETUDIANT / nom)\r\n"));
  await page.waitForTimeout(300);
  check("bac : fichier ouvert (fins de ligne CRLF normalisées)", await value(), "R1 = PROJECTION(ETUDIANT / nom)\n");
  await ta.press("Control+z");
  check("bac : Ctrl+Z ramène le texte remplacé", await value(), "mon essai");
  await ta.press("Control+Shift+z");
  check("bac : Ctrl+Maj+Z rétablit le fichier", await value(), "R1 = PROJECTION(ETUDIANT / nom)\n");
  await picker.setInputFiles(file("milieu.algebre", "R1 = PROJECTION(ETU"));
  await page.waitForTimeout(400);
  check("bac : un fichier fini en plein mot n'ouvre pas la liste", await listOpen(), false);
  await picker.setInputFiles(file("vide.algebre", ""));
  await page.waitForTimeout(300);
  check("bac : un fichier vide vide l'éditeur", await value(), "");
  await page.reload(); await ta.waitFor(); await page.waitForTimeout(500);
  check("bac : l'éditeur vide est enregistré", await value(), "");
  await page.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

await browser.close();
server.close();
if (failures) {
  console.error(`\n${failures}/${count} échec(s).`);
  process.exit(1);
}
console.log(`\x1b[32m${count}/${count} OK\x1b[0m - pages, éditeur et complétion dans Chrome.`);
