// sandbox.js - page d'un bac à sable : essais libres, en SQL ou en algèbre relationnelle,
// réglée par sandbox.json. L'exécution se fait à part (remote.js) sur une base dont workspace.js garde l'état.

import { connect } from "./remote.js";
import { el, debounce, selectedPart, bindRunLabel, renderTable, renderSteps } from "./ui.js";
import { highlightSQL, highlightAlgebra } from "./highlight.js";
import { attachAutocomplete } from "./autocomplete.js";
import { downloadText } from "./store.js";

const ZOOMS = [100, 125, 150, 175, 200]; // taille du texte, en %

// Stockage du navigateur, parfois refusé (navigation privée) : la page marche sans.
const storage = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* ignore */ } },
};

function button(text, onClick, cls = "", attrs = {}) {
  const b = el("button", { class: ("btn " + cls).trim(), text, attrs: { type: "button", ...attrs } });
  b.addEventListener("click", onClick);
  return b;
}

function panel(cls, title, aside, body) {
  return el("section", { class: `panel ${cls}` }, [
    el("div", { class: "panel-head" }, [el("h2", { text: title }), ...aside]), ...body]);
}

const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;

function errorBox(text) { return el("div", { class: "sql-error", text }); }

// ── Taille du texte ─────────────────────────────────────────────────────────

function zoomButtons(key) {
  let level = Math.max(0, ZOOMS.indexOf(Number(storage.get(key))));
  const smaller = button("A−", () => change(-1), "", { title: "Réduire le texte", "aria-label": "Réduire le texte" });
  const larger = button("A+", () => change(1), "", { title: "Agrandir le texte", "aria-label": "Agrandir le texte" });
  function change(step) {
    level = Math.min(ZOOMS.length - 1, Math.max(0, level + step));
    document.documentElement.style.fontSize = ZOOMS[level] + "%";
    smaller.disabled = level === 0;
    larger.disabled = level === ZOOMS.length - 1;
    if (step) storage.set(key, ZOOMS[level]);
  }
  change(0);
  return el("div", { class: "btn-group" }, [smaller, larger]);
}

// ── Tables de la base ───────────────────────────────────────────────────────

// Colonnes en notation du cours : clé primaire soulignée, clé étrangère suivie de « # ».
function columnsNode(table) {
  const node = el("span", { class: "table-cols" });
  table.cols.forEach((name, i) => {
    if (i) node.append(", ");
    const text = name + (table.foreign.includes(name) ? "#" : "");
    node.append(table.primary.includes(name) ? el("u", { text }) : text);
  });
  return node;
}

function tablesPanel(workspace, key, actions) {
  const list = el("div", { class: "tables-list" });
  const open = new Set(); // tables dépliées, conservées d'une exécution à l'autre
  function refresh() {
    list.replaceChildren(...workspace.tables().map((t) => {
      const details = el("details", { class: "table-item", attrs: open.has(t.name) ? { open: "" } : {} });
      details.append(
        el("summary", {}, [
          el("span", { class: "table-head" }, [
            el("span", { text: t.name }),
            el("span", { class: "table-count", text: (t.kind === "view" ? "vue, " : "") + plural(t.rows.length, "ligne") }),
          ]),
          columnsNode(t),
        ]),
        t.error ? errorBox(t.error) : renderTable(t));
      details.addEventListener("toggle", () => { if (details.open) open.add(t.name); else open.delete(t.name); });
      return details;
    }));
  }
  refresh();
  const tools = el("div", { class: "panel-tools" }, actions);
  const node = panel("sandbox-tables", "Tables", [tools], [list]);
  tools.append(collapseToggle(node, key));
  return { node, refresh };
}

// Replie le panneau des tables en une bande, ou le déplie ; le choix est gardé d'une visite à l'autre.
function collapseToggle(node, key) {
  const toggle = button("", () => {
    const collapsed = !node.classList.contains("collapsed");
    show(collapsed);
    storage.set(key, collapsed ? "1" : "0");
  }, "btn-collapse");
  function show(collapsed) {
    node.classList.toggle("collapsed", collapsed);
    toggle.textContent = collapsed ? "Afficher les tables" : "Masquer";
    toggle.setAttribute("aria-label", collapsed ? "Afficher les tables" : "Masquer les tables");
    toggle.setAttribute("aria-expanded", String(!collapsed));
  }
  show(storage.get(key) === "1");
  return toggle;
}

// ── Éditeur ─────────────────────────────────────────────────────────────────

function createEditor({ algebra, key, getSchema, onRun }) {
  const textarea = el("textarea", { class: "q-input", attrs: {
    spellcheck: "false", rows: "8", "aria-label": algebra ? "Expression algébrique" : "Instructions SQL",
    placeholder: algebra ? "R1 = SÉLECTION (Etudiant / annee < 3)" : "SELECT * FROM Etudiant;",
  } });
  const code = el("code");
  const pre = el("pre", { class: "q-highlight", attrs: { "aria-hidden": "true" } }, [code]);
  // Numéros de ligne : le texte, invisible, répète les mêmes retours à la ligne.
  const gutter = el("div", { class: "q-highlight q-gutter", attrs: { "aria-hidden": "true" } });
  const highlight = algebra ? highlightAlgebra : highlightSQL;
  const scroll = () => { pre.scrollTop = gutter.scrollTop = textarea.scrollTop; };
  const save = () => storage.set(key, textarea.value);
  const saveSoon = debounce(save, 400);
  const changed = () => {
    code.innerHTML = highlight(textarea.value + "\n");
    gutter.replaceChildren(...textarea.value.split("\n").map((line) => el("div", { text: line })));
    scroll();
    saveSoon();
  };

  const completion = attachAutocomplete(textarea, {
    getMode: () => (algebra ? "algebra" : "sql"), getSchema, onInsert: changed,
  });
  textarea.addEventListener("input", changed);
  textarea.addEventListener("scroll", scroll);
  textarea.addEventListener("keydown", (e) => {
    if (completion.handleKeydown(e)) return;
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); onRun(); }
    else if (e.key === "Tab" && !e.shiftKey) {
      e.preventDefault();
      textarea.setRangeText("    ", textarea.selectionStart, textarea.selectionEnd, "end");
      changed();
    }
  });
  window.addEventListener("pagehide", save);

  textarea.value = storage.get(key) || "";
  changed();
  return {
    node: el("div", { class: "q-editor" }, [gutter, pre, textarea]),
    textarea,
    setText(text) { textarea.value = text; changed(); textarea.focus(); },
  };
}

// ── Page ────────────────────────────────────────────────────────────────────

function build(root, config, workspace) {
  const algebra = config.mode === "algebra";
  const [module, name] = config.label.split(" - "); // « R1.05 - Bac à sable »
  const key = (item) => `bac:${config.id}:${item}`;
  const result = el("div", { class: "q-result result-body", attrs: { "aria-live": "polite" } });
  const count = el("span", { class: "panel-note" });
  const note = (text) => { count.textContent = ""; result.replaceChildren(el("p", { class: "result-empty", text })); };
  const EMPTY = `Le résultat de ${algebra ? "votre expression" : "vos instructions"} s'affiche ici.`;

  const tables = tablesPanel(workspace, key("tables-hidden"), algebra ? [] : [button("Réinitialiser la base", () => busy(async () => {
    await workspace.reset();
    tables.refresh();
    note("La base est revenue à ses données de départ.");
  }))]);

  // Une seule exécution à la fois ; l'attente n'est signalée que si elle se remarque.
  let running = false;
  async function busy(action) {
    if (running) return;
    running = true;
    const slow = setTimeout(() => note("Exécution en cours…"), 300);
    try {
      await action();
    } catch (e) {
      count.textContent = "";
      result.replaceChildren(errorBox(`${e.message || e} - Rechargez la page.`));
    } finally {
      clearTimeout(slow);
      running = false;
    }
  }

  const run = () => busy(async () => {
    const steps = await workspace.run(selectedPart(editor.textarea) ?? editor.textarea.value);
    if (!steps.length) return note(EMPTY);
    const [step] = steps;
    count.textContent = steps.length > 1 ? plural(steps.length, "instruction") : step.rows ? plural(step.rows.length, "ligne") : "";
    // Une seule instruction : son résultat suffit, sans la répéter.
    if (steps.length > 1) result.replaceChildren(renderSteps(steps));
    else if (step.error !== undefined) result.replaceChildren(errorBox(step.error));
    else if (step.rows) result.replaceChildren(renderTable(step));
    else result.replaceChildren(renderSteps(steps)); // « ✓ INSERT … »
    result.scrollTop = 0;
    if (!algebra) tables.refresh(); // en algèbre, les données ne changent jamais
  });
  const editor = createEditor({ algebra, key: key("text"), getSchema: workspace.schema, onRun: run });
  note(EMPTY);

  const runButton = button("Exécuter ▶", run, "btn-run");
  bindRunLabel(editor.textarea, runButton);

  const extension = algebra ? ".algebre" : ".sql";
  const picker = el("input", { attrs: { type: "file", accept: `${extension},.txt`, hidden: "" } });
  picker.addEventListener("change", async () => {
    const [file] = picker.files;
    if (!file) return;
    const text = (await file.text()).replace(/^﻿/, "").replace(/\r\n?/g, "\n");
    picker.value = ""; // permet de reprendre deux fois le même fichier
    if (editor.textarea.value.trim() && !confirm(`Remplacer le texte de l'éditeur par « ${file.name} » ?`)) return;
    editor.setText(text);
  });

  root.replaceChildren(el("div", { class: "page" }, [
    el("header", { class: "bar" }, [
      el("h1", {}, [
        el("span", { class: "bar-module", text: module }), el("span", { text: name }),
        el("span", { class: "bar-label", text: config.title }),
      ]),
      el("div", { class: "bar-tools" }, [
        zoomButtons(key("zoom")),
        button("Enregistrer", () => downloadText(config.id + extension, editor.textarea.value)),
        button("Reprendre un fichier", () => picker.click()),
        picker,
      ]),
    ]),
    el("div", { class: "sandbox" }, [
      el("main", { class: "sandbox-work" }, [
        panel("editor-panel", algebra ? "Expression" : "Instructions",
          [el("div", { class: "run-tools" }, [el("span", { class: "run-hint", text: "Ctrl/Cmd + Entrée" }), runButton])], [editor.node]),
        panel("result-panel", "Résultat", [count], [result]),
      ]),
      tables.node,
    ]),
    el("footer", { class: "sandbox-footer", text: (algebra
      ? "Essais libres : rien n'est noté ni envoyé."
      : "Essais libres : rien n'est noté ni envoyé. La base garde vos modifications jusqu'à la réinitialisation ou au rechargement de la page.")
      + " Base des cours de Mickaël Martin-Nevot. Contenu sous licence CC BY-NC-SA." }),
  ]));
  editor.textarea.focus();
}

async function main() {
  const root = document.getElementById("app");
  root.replaceChildren(el("p", { class: "engine-status", text: "Chargement de la base…" }));
  const load = async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} : ${response.status}`);
    return response;
  };
  try {
    const config = await (await load("sandbox.json")).json();
    document.title = `${config.label} - ${config.title}`;
    const dataScript = await (await load(config.dataFile)).text();
    const spawn = () => new Worker("js/worker.js", { name: "serve.js" });
    build(root, config, await connect(spawn, { mode: config.mode, dataScript }));
  } catch (e) {
    root.replaceChildren(el("p", { class: "engine-status fatal", text: `Échec du chargement : ${e.message || e} (la page doit être servie en http(s)).` }));
  }
}

main();
