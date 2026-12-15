#!/usr/bin/env python3
"""test-verify-oracle-parity.py - lecture de la sortie CSV de sqlplus par
verify-oracle-parity.py (et verify-oracle-session.py, qui la partage), sans Oracle.

Blocs relevés sous Oracle 23ai avec les réglages SQLPLUS_SETTINGS : un résultat vide
n'affiche rien, pas même l'en-tête ; une ligne dont toutes les colonnes sont NULL
s'affiche comme une ligne vide, qui doit rester une ligne."""
import importlib.util
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))
spec = importlib.util.spec_from_file_location("verify_parity", SCRIPT_DIR / "verify-oracle-parity.py")
parity = importlib.util.module_from_spec(spec)
spec.loader.exec_module(parity)

CASES = [
    # (requête, bloc sqlplus, résultat attendu)
    ("SELECT NULL x FROM DUAL UNION ALL SELECT 'a' FROM DUAL", '"X"\n\n"a"\n',
     {"ncols": 1, "rows": [[None], ["a"]]}),
    ("SELECT AVG(1) FROM DUAL WHERE 1 = 0", '"AVG(1)"\n\n', {"ncols": 1, "rows": [[None]]}),
    ("SELECT 1 FROM DUAL WHERE 1 = 0", "", {"ncols": None, "rows": []}),
    ("SELECT 1 a, NULL b FROM DUAL", '"A","B"\n1,\n', {"ncols": 2, "rows": [[1, None]]}),
    ("SELECT 'x' FROM DUAL", "\"'X'\"\n\"x\"\n", {"ncols": 1, "rows": [["x"]]}),
    ("dernière ligne NULL", '"X"\n"a"\n\n', {"ncols": 1, "rows": [["a"], [None]]}),
    ("ligne vide avant l'en-tête", '\n"X"\n\n', {"ncols": 1, "rows": [[None]]}),
    ("instruction sans résultat", "\n", {"ncols": None, "rows": []}),
    ("message de sqlplus", "\nWarning: View created with compilation errors.\n\n", {"ncols": None, "rows": []}),
    ("erreur", "SELECT x FROM t\n       *\nERROR at line 1:\nORA-00942: table or view does not exist\n",
     {"error": "ORA-00942: table or view does not exist"}),
]

fail = 0
for sql, block, want in CASES:
    got = parity.parse_csv_block(block)
    if got != want:
        fail += 1
        print(f"  ✗ {sql} : {got}, attendu {want}")
print(f"{len(CASES) - fail}/{len(CASES)} OK - lecture de la sortie sqlplus")
sys.exit(1 if fail else 0)
