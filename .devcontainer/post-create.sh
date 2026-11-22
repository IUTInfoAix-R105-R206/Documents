#!/bin/bash
set -e

# Installer les hooks Git (pre-commit SQLFluff)
make install-hooks

# Pré-installer oracledb pour l'extension SQLTools Oracle : version exacte exigée par
# l'extension (0.1.17 -> 6.10.0), ne pas suivre la dernière version de npm.
mkdir -p ~/.local/share/vscode-sqltools
cd ~/.local/share/vscode-sqltools && npm install oracledb@6.10.0
