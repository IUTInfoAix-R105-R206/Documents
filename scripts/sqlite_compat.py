#!/usr/bin/env python3
"""Filtres de compatibilité SQLite pour les fichiers de données partagés.

Les fichiers `docs/shared/data/<bd>/{schema,insert}.sql` sont écrits pour être
compatibles PostgreSQL/SQLite, mais deux constructions ne sont pas acceptées par
SQLite et doivent être filtrées avant chargement :

    - ` CASCADE` sur les `DROP TABLE IF EXISTS x CASCADE;`
    - les blocs `ALTER TABLE … ADD CONSTRAINT … ;` : les clés étrangères qu'ils ajoutent
      (références circulaires) sont reportées dans le CREATE TABLE, où SQLite accepte
      qu'une clé référence une table créée plus loin.

Ce module fournit ces deux filtres comme fonctions pures, réutilisées par :
    - scripts/test-sql.py       (moteur SQLite des tests automatisés)
    - scripts/generate-web-td.py (construction de la base pour le site web)
"""

import re

RE_ADDED_KEY = re.compile(
    r"^\s*ALTER\s+TABLE\s+(\w+)\s+ADD\s+(CONSTRAINT\s+\w+\s+FOREIGN\s+KEY[^;]+);",
    re.IGNORECASE | re.MULTILINE,
)


def filter_schema(text: str, insert_text: str = "") -> str:
    """Retire ` CASCADE` (non supporté par SQLite sur DROP TABLE) et reporte dans le
    CREATE TABLE les clés étrangères ajoutées par insert.sql après les données."""
    text = re.sub(r" CASCADE", "", text, flags=re.IGNORECASE)
    for table, key in RE_ADDED_KEY.findall(insert_text):
        key = " ".join(key.split())
        text, n = re.subn(rf"(CREATE\s+TABLE\s+{table}\s*\([^;]*?)\s*\);",
                          rf"\g<1>,\n    {key}\n);", text, count=1, flags=re.IGNORECASE)
        if not n:
            raise ValueError(f"CREATE TABLE {table} introuvable pour reporter « {key} »")
    return text


def filter_insert(text: str) -> str:
    """Retire les blocs `ALTER TABLE … ADD CONSTRAINT … ;` (non supportés par SQLite)."""
    lines = text.splitlines(keepends=True)
    filtered = []
    skip = False
    for line in lines:
        if re.match(r"^\s*ALTER\s+TABLE.*ADD\s+CONSTRAINT", line, re.IGNORECASE):
            skip = True
        if skip:
            if ";" in line:
                skip = False
            continue
        filtered.append(line)
    return "".join(filtered)


def oracle_times(schema: str, insert: str) -> tuple[str, str]:
    """Version web (Oracle simulé) : les colonnes TIME deviennent des DATE, comme dans
    oracle.sql, et leurs valeurs 'HH:MM' des TO_DATE('HH:MM', 'HH24:MI') évalués au
    chargement de la page (1er du mois courant, comme TO_DATE('18', 'HH24'))."""
    schema, n = re.subn(r"\bTIME\b", "DATE", schema)
    if n:
        insert = re.sub(r"'(\d\d:\d\d)'", r"ORA_TO_DATE('\1', 'HH24:MI')", insert)
    return schema, insert
