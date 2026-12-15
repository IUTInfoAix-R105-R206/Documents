// canon-strict.mjs - valeurs que le générateur refuse de publier dans une empreinte : BLOB,
// nombre non fini ou hors plage (|v| ≥ 1e9, au-delà l'arrondi de canon.js n'est plus sûr).
// Utilisé par webtd-run.mjs et session-expect.mjs.

const NUMERIC_LIMIT = 1e9;

// Message d'erreur, ou null si toutes les cellules sont publiables.
export function canonProblem(rows) {
  for (const row of rows) {
    for (const v of row) {
      if (v instanceof Uint8Array) return "BLOB non supporté";
      if (typeof v === "number") {
        if (!Number.isFinite(v)) return `valeur numérique non finie : ${v}`;
        if (Math.abs(v) >= NUMERIC_LIMIT) return `valeur numérique hors plage (|v| >= 1e+09) : ${v}`;
      }
    }
  }
  return null;
}
