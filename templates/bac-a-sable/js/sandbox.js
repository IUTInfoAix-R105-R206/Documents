// sandbox.js - page d'un bac à sable : essais libres, en SQL ou en algèbre relationnelle,
// réglée par sandbox.json. L'exécution et l'état de la base sont dans workspace.js.

import { createWorkspace } from "./workspace.js";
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
  return [smaller, larger];
}

// ── Tables de la base ───────────────────────────────────────────────────────

function tablesPanel(workspace) {
  const list = el("div");
  const open = new Set(); // tables dépliées, conservées d'une exécution à l'autre
  function refresh() {
    list.replaceChildren(...workspace.tables().map((t) => {
      const details = el("details", { class: "table-item", attrs: open.has(t.name) ? { open: "" } : {} });
      const n = t.rows.length;
      details.append(
        el("summary", {}, [
          el("span", { text: t.name }),
          el("span", { class: "table-count", text: `${t.kind === "view" ? " (vue)" : ""} · ${n} ligne${n > 1 ? "s" : ""}` }),
        ]),
        t.error ? errorBox(t.error) : renderTable(t));
      details.addEventListener("toggle", () => { if (details.open) open.add(t.name); else open.delete(t.name); });
      return details;
    }));
  }
  refresh();
  return { node: el("aside", { class: "sandbox-tables" }, [el("h2", { text: "Tables" }), list]), refresh };
}

// ── Éditeur ─────────────────────────────────────────────────────────────────

function createEditor({ algebra, key, getSchema, onRun }) {
  const textarea = el("textarea", { class: "q-input", attrs: {
    spellcheck: "false", rows: "8", "aria-label": algebra ? "Expression algébrique" : "Instructions SQL",
    placeholder: algebra ? "R1 = SÉLECTION (Etudiant / annee < 3)" : "SELECT * FROM Etudiant;",
  } });
  const code = el("code");
  const pre = el("pre", { class: "q-highlight", attrs: { "aria-hidden": "true" } }, [code]);
  const highlight = algebra ? highlightAlgebra : highlightSQL;
  const scroll = () => { pre.scrollTop = textarea.scrollTop; pre.scrollLeft = textarea.scrollLeft; };
  const save = () => storage.set(key, textarea.value);
  const saveSoon = debounce(save, 400);
  const changed = () => { code.innerHTML = highlight(textarea.value + "\n"); scroll(); saveSoon(); };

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
    node: el("div", { class: "q-editor" }, [pre, textarea]),
    textarea,
    setText(text) { textarea.value = text; changed(); textarea.focus(); },
  };
}

// ── Page ────────────────────────────────────────────────────────────────────

function build(root, config, workspace) {
  const algebra = config.mode === "algebra";
  const key = (name) => `bac:${config.id}:${name}`;
  const result = el("div", { class: "q-result", attrs: { "aria-live": "polite" } });
  const tables = tablesPanel(workspace);

  function run() {
    const steps = workspace.run(selectedPart(editor.textarea) ?? editor.textarea.value);
    if (!steps.length) result.replaceChildren();
    else if (!algebra) result.replaceChildren(renderSteps(steps));
    else result.replaceChildren(steps[0].error !== undefined ? errorBox(steps[0].error) : renderTable(steps[0]));
    if (!algebra) tables.refresh(); // en algèbre, les données ne changent jamais
  }
  const editor = createEditor({ algebra, key: key("text"), getSchema: workspace.schema, onRun: run });

  const runButton = button("Exécuter ▶", run, "btn-run");
  bindRunLabel(editor.textarea, runButton);
  const actions = [runButton, el("span", { class: "run-hint", text: "Ctrl/Cmd + Entrée" })];
  if (!algebra) {
    actions.push(button("Réinitialiser la base", () => {
      workspace.reset();
      tables.refresh();
      result.replaceChildren(el("p", { class: "table-more", text: "La base est revenue à ses données de départ." }));
    }));
  }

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

  root.replaceChildren(
    el("header", { class: "app-header" }, [el("div", { class: "title-row" }, [
      el("h1", { text: document.title }),
      el("div", { class: "sandbox-tools" }, [
        ...zoomButtons(key("zoom")),
        button("Enregistrer", () => downloadText(config.id + extension, editor.textarea.value)),
        button("Reprendre un fichier", () => picker.click()),
        picker,
      ]),
    ])]),
    el("div", { class: "sandbox" }, [
      el("main", { class: "sandbox-work" }, [editor.node, el("div", { class: "q-actions" }, actions), result]),
      tables.node,
    ]),
    el("footer", { class: "sandbox-footer", text: (algebra
      ? "Essais libres : rien n'est noté ni envoyé."
      : "Essais libres : rien n'est noté ni envoyé. La base garde vos modifications jusqu'à la réinitialisation ou au rechargement de la page.")
      + " Base des cours de Mickaël Martin-Nevot. Contenu sous licence CC BY-NC-SA." }),
  );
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
    const [dataScript, SQL] = await Promise.all([
      load(config.dataFile).then((r) => r.text()),
      initSqlJs({ locateFile: (f) => "vendor/sqljs/" + f }),
    ]);
    build(root, config, createWorkspace(SQL, { mode: config.mode, dataScript }));
  } catch (e) {
    root.replaceChildren(el("p", { class: "engine-status fatal", text: `Échec du chargement : ${e.message || e} (la page doit être servie en http(s)).` }));
  }
}

main();
