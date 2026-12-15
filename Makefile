# Makefile pour le projet "Bases de données"
# Génère les PDF des TD à partir des sources Markdown via Pandoc + LaTeX
# Ressources : R1.05 (Introduction aux BD et SQL), R2.06 (Exploitation d'une BD)

PANDOC = pandoc
PDFLATEX = pdflatex
PYTHON = python3
MOCODO = mocodo
INKSCAPE = inkscape
TEMPLATE_DIR = templates
FILTER_DIR = $(TEMPLATE_DIR)/filters
OUTPUT_DIR = output
DOCKER_PG_CONTAINER     = exploitation-bd-test-pg
DOCKER_SQLITE_CONTAINER = exploitation-bd-test-sqlite
DOCKER_ORACLE_CONTAINER = exploitation-bd-test-oracle

# Variables optionnelles pour les tests SQL (passées sur la ligne de commande)
# Usage : make test-sql-sqlite-local REPORT=results.csv TD=td3
REPORT =
TD =
_TEST_SQL_FLAGS = $(if $(REPORT),--report $(REPORT)) $(if $(TD),--td $(TD))

# Version : tag exact si le commit courant en a un, sinon SHA1 court
GIT_VERSION := $(shell git describe --exact-match --tags HEAD 2>/dev/null || git rev-parse --short HEAD)

# Options Pandoc communes
PANDOC_OPTS = \
	--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
	--pdf-engine=pdflatex \
	--pdf-engine-opt=-shell-escape \
	--template=$(TEMPLATE_DIR)/template.tex \
	--lua-filter=$(FILTER_DIR)/custom-styles.lua \
	--resource-path=.:$(TEMPLATE_DIR) \
	--variable=license-badge:$(TEMPLATE_DIR)/cc-by-nc-sa \
	--variable=version:$(GIT_VERSION) \
	--number-sections

# Lister tous les TD (sources Markdown) dans docs/r*/td*/
TD_SOURCES = $(shell find docs/r*/td* -name 'td*.md' ! -name '*.gen.md' 2>/dev/null)
TD_PDFS = $(patsubst docs/%,$(OUTPUT_DIR)/%,$(TD_SOURCES:.md=.pdf))

# Corrections PDF (générées depuis le SQL annoté)
R105_CORRECTION_PDFS = \
	$(OUTPUT_DIR)/r1.05/td1/td1-correction.pdf \
	$(OUTPUT_DIR)/r1.05/td2/td2-correction.pdf \
	$(OUTPUT_DIR)/r1.05/td3/td3-correction.pdf \
	$(OUTPUT_DIR)/r1.05/td4/td4-correction.pdf \
	$(OUTPUT_DIR)/r1.05/td5/td5-correction.pdf \
	$(OUTPUT_DIR)/r1.05/td6/td6-correction.pdf \
	$(OUTPUT_DIR)/r1.05/td7/td7-correction.pdf

R206_CORRECTION_PDFS = \
	$(OUTPUT_DIR)/r2.06/td1/td1-correction.pdf \
	$(OUTPUT_DIR)/r2.06/td2/td2-correction.pdf \
	$(OUTPUT_DIR)/r2.06/td3/td3-correction.pdf \
	$(OUTPUT_DIR)/r2.06/td4/td4-correction.pdf \
	$(OUTPUT_DIR)/r2.06/td5/td5-correction.pdf \
	$(OUTPUT_DIR)/r2.06/td6/td6-correction.pdf

# Corrigés enseignant (avec remarques @remark_teacher)
R105_TEACHER_PDFS = \
	$(OUTPUT_DIR)/r1.05/td6/td6-teacher.pdf \
	$(OUTPUT_DIR)/r1.05/td7/td7-teacher.pdf

R206_TEACHER_PDFS = \
	$(OUTPUT_DIR)/r2.06/td1/td1-teacher.pdf \
	$(OUTPUT_DIR)/r2.06/td2/td2-teacher.pdf \
	$(OUTPUT_DIR)/r2.06/td3/td3-teacher.pdf \
	$(OUTPUT_DIR)/r2.06/td4/td4-teacher.pdf \
	$(OUTPUT_DIR)/r2.06/td5/td5-teacher.pdf \
	$(OUTPUT_DIR)/r2.06/td6/td6-teacher.pdf

.PHONY: all clean r105 r206 r105-corrections r206-corrections teacher guide \
	test-sql-postgresql-local test-sql-postgresql-docker \
	test-sql-sqlite-local    test-sql-sqlite-docker    \
	test-sql-oracle-local    test-sql-oracle-docker    \
	test-sql-local test-sql-docker \
	verify-oracle-parity-local verify-oracle-parity-docker \
	verify-oracle-scripts-local verify-oracle-scripts-docker \
	verify-oracle-session-local verify-oracle-session-docker \
	web-td7 verify-web-td7 serve-web-td7 publish-web-td7 \
	web-td6 verify-web-td6 serve-web-td6 publish-web-td6 \
	web-td1-algebre verify-web-td1-algebre serve-web-td1-algebre publish-web-td1-algebre \
	web-td2-immobilier verify-web-td2-immobilier serve-web-td2-immobilier publish-web-td2-immobilier \
	web-td2-airbase verify-web-td2-airbase serve-web-td2-airbase publish-web-td2-airbase \
	web-td2-accueil publish-web-td2-accueil \
	bac-a-sable-r105 verify-bac-a-sable-r105 serve-bac-a-sable-r105 publish-bac-a-sable-r105 \
	bac-a-sable-r206 verify-bac-a-sable-r206 serve-bac-a-sable-r206 publish-bac-a-sable-r206 \
	clean-corrections bump help

help: ## Affiche cette aide
	@grep -E '^[a-zA-Z0-9_-]+:.*?## .*$$' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-30s\033[0m %s\n", $$1, $$2}'
	@echo ""
	@echo "Variables optionnelles pour les tests SQL :"
	@echo "  \033[36mREPORT=file.csv\033[0m   Génère un rapport CSV (ex: make test-sql-sqlite-local REPORT=results.csv)"
	@echo "  \033[36mTD=tdN\033[0m            Filtre sur un TD spécifique (ex: make test-sql-oracle-docker TD=td3)"

all: r105 r206 guide ## Compile tous les TD (sujets + corrigés) et le guide

# --- Cibles par ressource ---

r105: $(filter $(OUTPUT_DIR)/r1.05/%,$(TD_PDFS)) $(R105_CORRECTION_PDFS) ## Compile tous les TD de R1.05 (sujets + corrigés)

r206: $(filter $(OUTPUT_DIR)/r2.06/%,$(TD_PDFS)) $(R206_CORRECTION_PDFS) ## Compile tous les TD de R2.06 (sujets + corrigés)

r105-corrections: $(R105_CORRECTION_PDFS) ## Compile uniquement les corrigés de R1.05

r206-corrections: $(R206_CORRECTION_PDFS) ## Compile uniquement les corrigés de R2.06

teacher: $(R105_TEACHER_PDFS) $(R206_TEACHER_PDFS) ## Compile les corrigés enseignant (avec @remark_teacher)

# ==============================================================================
# R2.06 - Exploitation d'une base de données
# ==============================================================================

# --- TD1 : Opérateurs ensemblistes, LDD et LCT (BD Voyages) ---

R206_TD1_FIGURES = docs/r2.06/td1/figures/mcd.pdf

docs/r2.06/td1/figures/mcd.pdf: docs/r2.06/td1/figures/mcd.tex
	cd docs/r2.06/td1/figures && TEXINPUTS="$(CURDIR)/$(TEMPLATE_DIR):" $(PDFLATEX) -interaction=nonstopmode mcd.tex

# Génération du Markdown depuis le SQL annoté
R206_TD1_SQL = docs/r2.06/td1/td1-correction.sql
R206_TD1_TEMPLATE = docs/r2.06/td1/td1.md
R206_TD1_GEN = scripts/generate-questions.py

docs/r2.06/td1/td1.gen.md: $(R206_TD1_TEMPLATE) $(R206_TD1_SQL) $(R206_TD1_GEN)
	$(PYTHON) $(R206_TD1_GEN) --mode subject --template $< --output $@ $(word 2,$^)

docs/r2.06/td1/td1-correction.gen.md: $(R206_TD1_TEMPLATE) $(R206_TD1_SQL) $(R206_TD1_GEN)
	$(PYTHON) $(R206_TD1_GEN) --mode correction --template $< --output $@ $(word 2,$^)

docs/r2.06/td1/td1-teacher.gen.md: $(R206_TD1_TEMPLATE) $(R206_TD1_SQL) $(R206_TD1_GEN)
	$(PYTHON) $(R206_TD1_GEN) --mode teacher --template $< --output $@ $(word 2,$^)

$(OUTPUT_DIR)/r2.06/td1/td1.pdf: docs/r2.06/td1/td1.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R206_TD1_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r2.06/td1
	cd docs/r2.06/td1 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td1.gen.md \
		-o ../../../$@

$(OUTPUT_DIR)/r2.06/td1/td1-correction.pdf: docs/r2.06/td1/td1-correction.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R206_TD1_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r2.06/td1
	cd docs/r2.06/td1 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td1-correction.gen.md \
		-o ../../../$@

$(OUTPUT_DIR)/r2.06/td1/td1-teacher.pdf: docs/r2.06/td1/td1-teacher.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R206_TD1_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r2.06/td1
	cd docs/r2.06/td1 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td1-teacher.gen.md \
		-o ../../../$@

# --- TD2 : Jointures externes, partitionnement et synthèse (BD Voyages) ---

R206_TD2_FIGURES = docs/r2.06/td2/figures/mcd.pdf

docs/r2.06/td2/figures/mcd.pdf: docs/r2.06/td2/figures/mcd.tex
	cd docs/r2.06/td2/figures && TEXINPUTS="$(CURDIR)/$(TEMPLATE_DIR):" $(PDFLATEX) -interaction=nonstopmode mcd.tex

# Génération du Markdown depuis le SQL annoté
R206_TD2_SQL = docs/r2.06/td2/td2-correction.sql
R206_TD2_TEMPLATE = docs/r2.06/td2/td2.md
R206_TD2_GEN = scripts/generate-questions.py

docs/r2.06/td2/td2.gen.md: $(R206_TD2_TEMPLATE) $(R206_TD2_SQL) $(R206_TD2_GEN)
	$(PYTHON) $(R206_TD2_GEN) --mode subject --template $< --output $@ $(word 2,$^)

docs/r2.06/td2/td2-correction.gen.md: $(R206_TD2_TEMPLATE) $(R206_TD2_SQL) $(R206_TD2_GEN)
	$(PYTHON) $(R206_TD2_GEN) --mode correction --template $< --output $@ $(word 2,$^)

docs/r2.06/td2/td2-teacher.gen.md: $(R206_TD2_TEMPLATE) $(R206_TD2_SQL) $(R206_TD2_GEN)
	$(PYTHON) $(R206_TD2_GEN) --mode teacher --template $< --output $@ $(word 2,$^)

$(OUTPUT_DIR)/r2.06/td2/td2.pdf: docs/r2.06/td2/td2.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R206_TD2_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r2.06/td2
	cd docs/r2.06/td2 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td2.gen.md \
		-o ../../../$@

$(OUTPUT_DIR)/r2.06/td2/td2-correction.pdf: docs/r2.06/td2/td2-correction.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R206_TD2_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r2.06/td2
	cd docs/r2.06/td2 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td2-correction.gen.md \
		-o ../../../$@

$(OUTPUT_DIR)/r2.06/td2/td2-teacher.pdf: docs/r2.06/td2/td2-teacher.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R206_TD2_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r2.06/td2
	cd docs/r2.06/td2 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td2-teacher.gen.md \
		-o ../../../$@

# --- TD3 : Interrogations en SQL (BD Gestion pédagogique) ---

R206_TD3_FIGURES = docs/r2.06/td3/figures/hierarchie-modules.pdf docs/r2.06/td3/figures/mcd.pdf

docs/r2.06/td3/figures/hierarchie-modules.pdf: docs/r2.06/td3/figures/hierarchie-modules.tex
	cd docs/r2.06/td3/figures && TEXINPUTS="$(CURDIR)/$(TEMPLATE_DIR):" $(PDFLATEX) -interaction=nonstopmode hierarchie-modules.tex

docs/r2.06/td3/figures/mcd.pdf: docs/r2.06/td3/figures/mcd.tex
	cd docs/r2.06/td3/figures && TEXINPUTS="$(CURDIR)/$(TEMPLATE_DIR):" $(PDFLATEX) -interaction=nonstopmode mcd.tex

# Génération du Markdown depuis le SQL annoté
R206_TD3_SQL = docs/r2.06/td3/td3-correction.sql
R206_TD3_TEMPLATE = docs/r2.06/td3/td3.md
R206_TD3_GEN = scripts/generate-questions.py

docs/r2.06/td3/td3.gen.md: $(R206_TD3_TEMPLATE) $(R206_TD3_SQL) $(R206_TD3_GEN)
	$(PYTHON) $(R206_TD3_GEN) --mode subject --template $< --output $@ $(word 2,$^)

docs/r2.06/td3/td3-correction.gen.md: $(R206_TD3_TEMPLATE) $(R206_TD3_SQL) $(R206_TD3_GEN)
	$(PYTHON) $(R206_TD3_GEN) --mode correction --template $< --output $@ $(word 2,$^)

docs/r2.06/td3/td3-teacher.gen.md: $(R206_TD3_TEMPLATE) $(R206_TD3_SQL) $(R206_TD3_GEN)
	$(PYTHON) $(R206_TD3_GEN) --mode teacher --template $< --output $@ $(word 2,$^)

$(OUTPUT_DIR)/r2.06/td3/td3.pdf: docs/r2.06/td3/td3.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R206_TD3_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r2.06/td3
	cd docs/r2.06/td3 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td3.gen.md \
		-o ../../../$@

$(OUTPUT_DIR)/r2.06/td3/td3-correction.pdf: docs/r2.06/td3/td3-correction.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R206_TD3_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r2.06/td3
	cd docs/r2.06/td3 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td3-correction.gen.md \
		-o ../../../$@

$(OUTPUT_DIR)/r2.06/td3/td3-teacher.pdf: docs/r2.06/td3/td3-teacher.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R206_TD3_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r2.06/td3
	cd docs/r2.06/td3 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td3-teacher.gen.md \
		-o ../../../$@

# --- TD4 : Recherche récursive, division et requêtes complexes (BD Questionnaire) ---

R206_TD4_FIGURES = docs/r2.06/td4/figures/mcd.pdf docs/r2.06/td4/figures/hierarchie-themes.pdf

docs/r2.06/td4/figures/mcd.pdf: docs/r2.06/td4/figures/mcd.tex
	cd docs/r2.06/td4/figures && TEXINPUTS="$(CURDIR)/$(TEMPLATE_DIR):" $(PDFLATEX) -interaction=nonstopmode mcd.tex

docs/r2.06/td4/figures/hierarchie-themes.pdf: docs/r2.06/td4/figures/hierarchie-themes.tex
	cd docs/r2.06/td4/figures && TEXINPUTS="$(CURDIR)/$(TEMPLATE_DIR):" $(PDFLATEX) -interaction=nonstopmode hierarchie-themes.tex

# Génération du Markdown depuis le SQL annoté
R206_TD4_SQL = docs/r2.06/td4/td4-correction.sql
R206_TD4_TEMPLATE = docs/r2.06/td4/td4.md
R206_TD4_GEN = scripts/generate-questions.py

docs/r2.06/td4/td4.gen.md: $(R206_TD4_TEMPLATE) $(R206_TD4_SQL) $(R206_TD4_GEN)
	$(PYTHON) $(R206_TD4_GEN) --mode subject --template $< --output $@ $(word 2,$^)

docs/r2.06/td4/td4-correction.gen.md: $(R206_TD4_TEMPLATE) $(R206_TD4_SQL) $(R206_TD4_GEN)
	$(PYTHON) $(R206_TD4_GEN) --mode correction --template $< --output $@ $(word 2,$^)

docs/r2.06/td4/td4-teacher.gen.md: $(R206_TD4_TEMPLATE) $(R206_TD4_SQL) $(R206_TD4_GEN)
	$(PYTHON) $(R206_TD4_GEN) --mode teacher --template $< --output $@ $(word 2,$^)

$(OUTPUT_DIR)/r2.06/td4/td4.pdf: docs/r2.06/td4/td4.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R206_TD4_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r2.06/td4
	cd docs/r2.06/td4 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td4.gen.md \
		-o ../../../$@

$(OUTPUT_DIR)/r2.06/td4/td4-correction.pdf: docs/r2.06/td4/td4-correction.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R206_TD4_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r2.06/td4
	cd docs/r2.06/td4 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td4-correction.gen.md \
		-o ../../../$@

$(OUTPUT_DIR)/r2.06/td4/td4-teacher.pdf: docs/r2.06/td4/td4-teacher.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R206_TD4_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r2.06/td4
	cd docs/r2.06/td4 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td4-teacher.gen.md \
		-o ../../../$@

# --- TD5 : Interrogations avancées en SQL (BD Gestion pédagogique) ---

R206_TD5_FIGURES = docs/r2.06/td5/figures/mcd.pdf docs/r2.06/td5/figures/hierarchie-modules.pdf

docs/r2.06/td5/figures/mcd.pdf: docs/r2.06/td5/figures/mcd.tex
	cd docs/r2.06/td5/figures && TEXINPUTS="$(CURDIR)/$(TEMPLATE_DIR):" $(PDFLATEX) -interaction=nonstopmode mcd.tex

docs/r2.06/td5/figures/hierarchie-modules.pdf: docs/r2.06/td5/figures/hierarchie-modules.tex
	cd docs/r2.06/td5/figures && TEXINPUTS="$(CURDIR)/$(TEMPLATE_DIR):" $(PDFLATEX) -interaction=nonstopmode hierarchie-modules.tex

# Génération du Markdown depuis le SQL annoté
R206_TD5_SQL = docs/r2.06/td5/td5-correction.sql
R206_TD5_TEMPLATE = docs/r2.06/td5/td5.md
R206_TD5_GEN = scripts/generate-questions.py

docs/r2.06/td5/td5.gen.md: $(R206_TD5_TEMPLATE) $(R206_TD5_SQL) $(R206_TD5_GEN)
	$(PYTHON) $(R206_TD5_GEN) --mode subject --template $< --output $@ $(word 2,$^)

docs/r2.06/td5/td5-correction.gen.md: $(R206_TD5_TEMPLATE) $(R206_TD5_SQL) $(R206_TD5_GEN)
	$(PYTHON) $(R206_TD5_GEN) --mode correction --template $< --output $@ $(word 2,$^)

docs/r2.06/td5/td5-teacher.gen.md: $(R206_TD5_TEMPLATE) $(R206_TD5_SQL) $(R206_TD5_GEN)
	$(PYTHON) $(R206_TD5_GEN) --mode teacher --template $< --output $@ $(word 2,$^)

$(OUTPUT_DIR)/r2.06/td5/td5.pdf: docs/r2.06/td5/td5.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R206_TD5_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r2.06/td5
	cd docs/r2.06/td5 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td5.gen.md \
		-o ../../../$@

$(OUTPUT_DIR)/r2.06/td5/td5-correction.pdf: docs/r2.06/td5/td5-correction.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R206_TD5_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r2.06/td5
	cd docs/r2.06/td5 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td5-correction.gen.md \
		-o ../../../$@

$(OUTPUT_DIR)/r2.06/td5/td5-teacher.pdf: docs/r2.06/td5/td5-teacher.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R206_TD5_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r2.06/td5
	cd docs/r2.06/td5 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td5-teacher.gen.md \
		-o ../../../$@

# --- TD6 : Vues, tables système et rappels SQL (BD Gestion pédagogique) ---

R206_TD6_FIGURES = docs/r2.06/td6/figures/mcd.pdf docs/r2.06/td6/figures/hierarchie-modules.pdf

docs/r2.06/td6/figures/mcd.pdf: docs/r2.06/td6/figures/mcd.tex
	cd docs/r2.06/td6/figures && TEXINPUTS="$(CURDIR)/$(TEMPLATE_DIR):" $(PDFLATEX) -interaction=nonstopmode mcd.tex

docs/r2.06/td6/figures/hierarchie-modules.pdf: docs/r2.06/td6/figures/hierarchie-modules.tex
	cd docs/r2.06/td6/figures && TEXINPUTS="$(CURDIR)/$(TEMPLATE_DIR):" $(PDFLATEX) -interaction=nonstopmode hierarchie-modules.tex

# Génération du Markdown depuis le SQL annoté
R206_TD6_SQL = docs/r2.06/td6/td6-correction.sql
R206_TD6_TEMPLATE = docs/r2.06/td6/td6.md
R206_TD6_GEN = scripts/generate-questions.py

docs/r2.06/td6/td6.gen.md: $(R206_TD6_TEMPLATE) $(R206_TD6_SQL) $(R206_TD6_GEN)
	$(PYTHON) $(R206_TD6_GEN) --mode subject --template $< --output $@ $(word 2,$^)

docs/r2.06/td6/td6-correction.gen.md: $(R206_TD6_TEMPLATE) $(R206_TD6_SQL) $(R206_TD6_GEN)
	$(PYTHON) $(R206_TD6_GEN) --mode correction --template $< --output $@ $(word 2,$^)

docs/r2.06/td6/td6-teacher.gen.md: $(R206_TD6_TEMPLATE) $(R206_TD6_SQL) $(R206_TD6_GEN)
	$(PYTHON) $(R206_TD6_GEN) --mode teacher --template $< --output $@ $(word 2,$^)

$(OUTPUT_DIR)/r2.06/td6/td6.pdf: docs/r2.06/td6/td6.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R206_TD6_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r2.06/td6
	cd docs/r2.06/td6 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td6.gen.md \
		-o ../../../$@

$(OUTPUT_DIR)/r2.06/td6/td6-correction.pdf: docs/r2.06/td6/td6-correction.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R206_TD6_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r2.06/td6
	cd docs/r2.06/td6 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td6-correction.gen.md \
		-o ../../../$@

$(OUTPUT_DIR)/r2.06/td6/td6-teacher.pdf: docs/r2.06/td6/td6-teacher.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R206_TD6_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r2.06/td6
	cd docs/r2.06/td6 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td6-teacher.gen.md \
		-o ../../../$@

# ==============================================================================
# R1.05 - Introduction aux bases de données et SQL
# ==============================================================================

# --- TD1 : L'algèbre relationnelle ---

$(OUTPUT_DIR)/r1.05/td1/td1.pdf: docs/r1.05/td1/td1.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua
	@mkdir -p $(OUTPUT_DIR)/r1.05/td1
	cd docs/r1.05/td1 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR) \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td1.md \
		-o ../../../$@

$(OUTPUT_DIR)/r1.05/td1/td1-correction.pdf: docs/r1.05/td1/td1-correction.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua
	@mkdir -p $(OUTPUT_DIR)/r1.05/td1
	cd docs/r1.05/td1 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR) \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td1-correction.md \
		-o ../../../$@

# --- TD2 : Concepts relationnels et langage algébrique ---

$(OUTPUT_DIR)/r1.05/td2/td2.pdf: docs/r1.05/td2/td2.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua
	@mkdir -p $(OUTPUT_DIR)/r1.05/td2
	cd docs/r1.05/td2 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR) \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		td2.md \
		-o ../../../$@

$(OUTPUT_DIR)/r1.05/td2/td2-correction.pdf: docs/r1.05/td2/td2-correction.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua
	@mkdir -p $(OUTPUT_DIR)/r1.05/td2
	cd docs/r1.05/td2 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR) \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		td2-correction.md \
		-o ../../../$@

# --- TD3 : Dépendances fonctionnelles et normalisation ---

$(OUTPUT_DIR)/r1.05/td3/td3.pdf: docs/r1.05/td3/td3.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua
	@mkdir -p $(OUTPUT_DIR)/r1.05/td3
	cd docs/r1.05/td3 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR) \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		td3.md \
		-o ../../../$@

$(OUTPUT_DIR)/r1.05/td3/td3-correction.pdf: docs/r1.05/td3/td3-correction.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua
	@mkdir -p $(OUTPUT_DIR)/r1.05/td3
	cd docs/r1.05/td3 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR) \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		td3-correction.md \
		-o ../../../$@

# --- TD4 : Modèle Entité/Association et traduction relationnelle ---

R105_TD4_FIGURES = docs/r1.05/td4/figures/gestion-artistique-1.pdf \
	docs/r1.05/td4/figures/gestion-artistique-2.pdf \
	docs/r1.05/td4/figures/gestion-sportive-1.pdf \
	docs/r1.05/td4/figures/gestion-sportive-2.pdf

R105_TD4_CORRECTION_FIGURES = docs/r1.05/td4/figures/correction-automobiles.pdf \
	docs/r1.05/td4/figures/correction-livraisons.pdf \
	docs/r1.05/td4/figures/correction-botanique.pdf \
	docs/r1.05/td4/figures/correction-botanique-sol.pdf

# Figures MCD générées par Mocodo : .mcd -> .svg (mocodo) -> .pdf (inkscape).
# La disposition est figée par le fichier <figure>_geo.json (versionné, lu via
# --reuse_geo). Après modification d'un .mcd : relancer mocodo SANS --reuse_geo
# pour recalculer la géométrie, l'ajuster à la main si besoin, puis la committer.
docs/r1.05/td4/figures/%.svg: docs/r1.05/td4/figures/%.mcd docs/r1.05/td4/figures/%_geo.json $(TEMPLATE_DIR)/mocodo-colors.json $(TEMPLATE_DIR)/mocodo-shapes.json scripts/mocodo-static-notes.py
	cd docs/r1.05/td4/figures && $(MOCODO) --input $*.mcd --reuse_geo \
		--colors $(CURDIR)/$(TEMPLATE_DIR)/mocodo-colors.json \
		--shapes $(CURDIR)/$(TEMPLATE_DIR)/mocodo-shapes.json \
		--card_format "({min_card},{max_card})"
	$(PYTHON) scripts/mocodo-static-notes.py $@
	rm -f docs/r1.05/td4/figures/$*_static.svg

# --export-area-page : sans lui, l'export PDF d'Inkscape recadre sur la boîte
# englobante du dessin et les bordures des entités sont rognées dans le PDF
docs/r1.05/td4/figures/%.pdf: docs/r1.05/td4/figures/%.svg
	$(INKSCAPE) $< --export-type=pdf --export-area-page --export-filename=$@

$(OUTPUT_DIR)/r1.05/td4/td4.pdf: docs/r1.05/td4/td4.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R105_TD4_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r1.05/td4
	cd docs/r1.05/td4 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		td4.md \
		-o ../../../$@

$(OUTPUT_DIR)/r1.05/td4/td4-correction.pdf: docs/r1.05/td4/td4-correction.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R105_TD4_FIGURES) $(R105_TD4_CORRECTION_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r1.05/td4
	cd docs/r1.05/td4 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		td4-correction.md \
		-o ../../../$@

# --- TD5 : Conception avec le modèle Entité/Association ---

R105_TD5_CORRECTION_FIGURES = docs/r1.05/td5/figures/correction-vpc.pdf \
	docs/r1.05/td5/figures/correction-vpc-historique.pdf \
	docs/r1.05/td5/figures/correction-immobilier.pdf \
	docs/r1.05/td5/figures/correction-course.pdf \
	docs/r1.05/td5/figures/correction-congres.pdf \
	docs/r1.05/td5/figures/correction-congres-a.pdf \
	docs/r1.05/td5/figures/correction-congres-b.pdf \
	docs/r1.05/td5/figures/correction-congres-c.pdf \
	docs/r1.05/td5/figures/correction-congres-d.pdf \
	docs/r1.05/td5/figures/correction-outils.pdf

# Figures Mocodo du corrigé du TD5 : même chaîne que celles du TD4.
docs/r1.05/td5/figures/%.svg: docs/r1.05/td5/figures/%.mcd docs/r1.05/td5/figures/%_geo.json $(TEMPLATE_DIR)/mocodo-colors.json $(TEMPLATE_DIR)/mocodo-shapes.json scripts/mocodo-static-notes.py
	cd docs/r1.05/td5/figures && $(MOCODO) --input $*.mcd --reuse_geo \
		--colors $(CURDIR)/$(TEMPLATE_DIR)/mocodo-colors.json \
		--shapes $(CURDIR)/$(TEMPLATE_DIR)/mocodo-shapes.json \
		--card_format "({min_card},{max_card})"
	$(PYTHON) scripts/mocodo-static-notes.py $@
	rm -f docs/r1.05/td5/figures/$*_static.svg

docs/r1.05/td5/figures/%.pdf: docs/r1.05/td5/figures/%.svg
	$(INKSCAPE) $< --export-type=pdf --export-area-page --export-filename=$@

$(OUTPUT_DIR)/r1.05/td5/td5-correction.pdf: docs/r1.05/td5/td5-correction.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R105_TD5_CORRECTION_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r1.05/td5
	cd docs/r1.05/td5 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		td5-correction.md \
		-o ../../../$@

$(OUTPUT_DIR)/r1.05/td5/td5.pdf: docs/r1.05/td5/td5.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua
	@mkdir -p $(OUTPUT_DIR)/r1.05/td5
	cd docs/r1.05/td5 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR) \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		td5.md \
		-o ../../../$@

# --- TD6 : Interrogation en SQL (BD Airbase) ---

R105_TD6_FIGURES = docs/r1.05/td6/figures/mcd.pdf

docs/r1.05/td6/figures/mcd.pdf: docs/r1.05/td6/figures/mcd.tex
	cd docs/r1.05/td6/figures && TEXINPUTS="$(CURDIR)/$(TEMPLATE_DIR):" $(PDFLATEX) -interaction=nonstopmode mcd.tex

# Génération du Markdown depuis le SQL annoté
R105_TD6_SQL = docs/r1.05/td6/td6-correction.sql
R105_TD6_TEMPLATE = docs/r1.05/td6/td6.md
R105_TD6_GEN = scripts/generate-questions.py

docs/r1.05/td6/td6.gen.md: $(R105_TD6_TEMPLATE) $(R105_TD6_SQL) $(R105_TD6_GEN)
	$(PYTHON) $(R105_TD6_GEN) --mode subject --template $< --output $@ $(word 2,$^)

docs/r1.05/td6/td6-correction.gen.md: $(R105_TD6_TEMPLATE) $(R105_TD6_SQL) $(R105_TD6_GEN)
	$(PYTHON) $(R105_TD6_GEN) --mode correction --template $< --output $@ $(word 2,$^)

docs/r1.05/td6/td6-teacher.gen.md: $(R105_TD6_TEMPLATE) $(R105_TD6_SQL) $(R105_TD6_GEN)
	$(PYTHON) $(R105_TD6_GEN) --mode teacher --template $< --output $@ $(word 2,$^)

$(OUTPUT_DIR)/r1.05/td6/td6.pdf: docs/r1.05/td6/td6.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R105_TD6_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r1.05/td6
	cd docs/r1.05/td6 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td6.gen.md \
		-o ../../../$@

$(OUTPUT_DIR)/r1.05/td6/td6-correction.pdf: docs/r1.05/td6/td6-correction.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R105_TD6_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r1.05/td6
	cd docs/r1.05/td6 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td6-correction.gen.md \
		-o ../../../$@

$(OUTPUT_DIR)/r1.05/td6/td6-teacher.pdf: docs/r1.05/td6/td6-teacher.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R105_TD6_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r1.05/td6
	cd docs/r1.05/td6 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td6-teacher.gen.md \
		-o ../../../$@

# --- TD7 : Interrogation en SQL interprété (BD Voyages) ---

R105_TD7_FIGURES = docs/r1.05/td7/figures/mcd.pdf

docs/r1.05/td7/figures/mcd.pdf: docs/r1.05/td7/figures/mcd.tex
	cd docs/r1.05/td7/figures && TEXINPUTS="$(CURDIR)/$(TEMPLATE_DIR):" $(PDFLATEX) -interaction=nonstopmode mcd.tex

# Génération du Markdown depuis le SQL annoté
R105_TD7_SQL = docs/r1.05/td7/td7-correction.sql
R105_TD7_TEMPLATE = docs/r1.05/td7/td7.md
R105_TD7_GEN = scripts/generate-questions.py

docs/r1.05/td7/td7.gen.md: $(R105_TD7_TEMPLATE) $(R105_TD7_SQL) $(R105_TD7_GEN)
	$(PYTHON) $(R105_TD7_GEN) --mode subject --template $< --output $@ $(word 2,$^)

docs/r1.05/td7/td7-correction.gen.md: $(R105_TD7_TEMPLATE) $(R105_TD7_SQL) $(R105_TD7_GEN)
	$(PYTHON) $(R105_TD7_GEN) --mode correction --template $< --output $@ $(word 2,$^)

docs/r1.05/td7/td7-teacher.gen.md: $(R105_TD7_TEMPLATE) $(R105_TD7_SQL) $(R105_TD7_GEN)
	$(PYTHON) $(R105_TD7_GEN) --mode teacher --template $< --output $@ $(word 2,$^)

$(OUTPUT_DIR)/r1.05/td7/td7.pdf: docs/r1.05/td7/td7.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R105_TD7_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r1.05/td7
	cd docs/r1.05/td7 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td7.gen.md \
		-o ../../../$@

$(OUTPUT_DIR)/r1.05/td7/td7-correction.pdf: docs/r1.05/td7/td7-correction.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R105_TD7_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r1.05/td7
	cd docs/r1.05/td7 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td7-correction.gen.md \
		-o ../../../$@

$(OUTPUT_DIR)/r1.05/td7/td7-teacher.pdf: docs/r1.05/td7/td7-teacher.gen.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua $(R105_TD7_FIGURES)
	@mkdir -p $(OUTPUT_DIR)/r1.05/td7
	cd docs/r1.05/td7 && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../../$(TEMPLATE_DIR):figures \
		--variable=license-badge:../../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		td7-teacher.gen.md \
		-o ../../../$@

# ==============================================================================
# Guide de bonnes pratiques SQL
# ==============================================================================

guide: $(OUTPUT_DIR)/guide-bonnes-pratiques-sql.pdf ## Compile le guide de bonnes pratiques SQL

$(OUTPUT_DIR)/guide-bonnes-pratiques-sql.pdf: docs/shared/guide-bonnes-pratiques-sql.md $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua
	@mkdir -p $(OUTPUT_DIR)
	cd docs/shared && $(PANDOC) \
		--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
		--pdf-engine=pdflatex \
		--pdf-engine-opt=-shell-escape \
		--template=../../$(TEMPLATE_DIR)/template.tex \
		--lua-filter=../../$(FILTER_DIR)/custom-styles.lua \
		--resource-path=.:../../$(TEMPLATE_DIR) \
		--variable=license-badge:../../$(TEMPLATE_DIR)/cc-by-nc-sa \
		--variable=version:$(GIT_VERSION) \
		--number-sections \
		guide-bonnes-pratiques-sql.md \
		-o ../../$@

# ==============================================================================
# Validation SQL
# ==============================================================================

lint-sql: ## Vérifie le style des corrections SQL avec SQLFluff
	sqlfluff lint docs/

fix-sql: ## Corrige automatiquement le style des corrections SQL avec SQLFluff
	sqlfluff fix docs/

install-hooks: ## Installe les hooks Git du projet (pre-commit SQLFluff)
	git config core.hooksPath .githooks
	@echo "Hooks Git installés (.githooks/). Le pre-commit lancera sqlfluff fix automatiquement."

test-sql-postgresql-local: ## Exécute les corrections SQL avec PostgreSQL local
	@echo "=== Validation des corrections SQL (PostgreSQL local) ==="
	$(PYTHON) scripts/test-sql.py postgres $(_TEST_SQL_FLAGS)

test-sql-postgresql-docker: ## Exécute les corrections SQL via un conteneur PostgreSQL Docker (sans PostgreSQL local requis)
	@command -v docker > /dev/null 2>&1 || { echo "Erreur : Docker n'est pas installé."; exit 1; }; \
	CONTAINER=$(DOCKER_PG_CONTAINER); \
	trap "docker stop $$CONTAINER > /dev/null 2>&1 || true" EXIT INT TERM; \
	docker rm -f $$CONTAINER > /dev/null 2>&1 || true; \
	echo "=== Démarrage du conteneur PostgreSQL ==="; \
	docker run --rm -d \
		--name $$CONTAINER \
		-e POSTGRES_USER=test \
		-e POSTGRES_PASSWORD=test \
		-e POSTGRES_DB=gestion_pedagogique \
		docker.io/library/postgres:19 > /dev/null; \
	echo "En attente de PostgreSQL..."; \
	i=0; \
	until docker exec $$CONTAINER pg_isready -U test -d gestion_pedagogique > /dev/null 2>&1; do \
		sleep 1; i=$$((i+1)); \
		if [ $$i -ge 30 ]; then echo "Timeout : PostgreSQL ne répond pas."; exit 1; fi; \
	done; \
	echo "PostgreSQL prêt."; \
	PGHOST=localhost \
	PGUSER=test \
	PGPASSWORD=test \
	PGDATABASE=gestion_pedagogique \
	PG_DOCKER_CONTAINER=$$CONTAINER \
	$(PYTHON) scripts/test-sql.py postgres $(_TEST_SQL_FLAGS)

test-sql-sqlite-local: ## Exécute les corrections SQL avec SQLite local (aucune dépendance externe)
	@command -v sqlite3 > /dev/null 2>&1 || { echo "Erreur : sqlite3 n'est pas installé."; exit 1; }; \
	echo "=== Validation des corrections SQL (SQLite local) ==="; \
	SQLITE_DB=$$(mktemp /tmp/gestion_pedagogique_XXXXXX.db); \
	trap "rm -f $$SQLITE_DB" EXIT; \
	SQLITE_DB=$$SQLITE_DB $(PYTHON) scripts/test-sql.py sqlite $(_TEST_SQL_FLAGS)

test-sql-sqlite-docker: ## Exécute les corrections SQL avec SQLite dans un conteneur Docker
	@command -v docker > /dev/null 2>&1 || { echo "Erreur : Docker n'est pas installé."; exit 1; }; \
	CONTAINER=$(DOCKER_SQLITE_CONTAINER); \
	trap "docker stop $$CONTAINER > /dev/null 2>&1 || true" EXIT INT TERM; \
	docker rm -f $$CONTAINER > /dev/null 2>&1 || true; \
	echo "=== Validation des corrections SQL (SQLite dans Docker) ==="; \
	docker run --rm -d --name $$CONTAINER docker.io/library/debian:trixie-slim sleep infinity > /dev/null; \
	docker exec $$CONTAINER sh -c "apt-get update -qq && apt-get install -y -qq sqlite3 > /dev/null 2>&1"; \
	SQLITE_DOCKER_CONTAINER=$$CONTAINER \
	SQLITE_DB=/tmp/gestion_pedagogique.db \
	$(PYTHON) scripts/test-sql.py sqlite $(_TEST_SQL_FLAGS)

test-sql-oracle-local: ## Exécute les corrections SQL avec Oracle (local ou docker exec)
	@if [ -z "$$ORACLE_DOCKER_CONTAINER" ]; then \
		command -v sqlplus > /dev/null 2>&1 || { echo "Erreur : sqlplus n'est pas installé."; exit 1; }; \
	fi; \
	echo "=== Validation des corrections SQL (Oracle) ==="; \
	$(PYTHON) scripts/test-sql.py oracle $(_TEST_SQL_FLAGS)

test-sql-oracle-docker: ## Exécute les corrections SQL via un conteneur Oracle Free Docker
	@command -v docker > /dev/null 2>&1 || { echo "Erreur : Docker n'est pas installé."; exit 1; }; \
	CONTAINER=$(DOCKER_ORACLE_CONTAINER); \
	trap "docker stop $$CONTAINER > /dev/null 2>&1 || true" EXIT INT TERM; \
	docker rm -f $$CONTAINER > /dev/null 2>&1 || true; \
	echo "=== Démarrage du conteneur Oracle Free (peut prendre 1-2 minutes) ==="; \
	docker run --rm -d \
		--name $$CONTAINER \
		-e ORACLE_PASSWORD=test \
		-e APP_USER=testuser \
		-e APP_USER_PASSWORD=test \
		docker.io/gvenzl/oracle-free:23.26.4 > /dev/null; \
	echo "En attente d'Oracle Free..."; \
	i=0; \
	until docker exec $$CONTAINER healthcheck.sh > /dev/null 2>&1; do \
		sleep 5; i=$$((i+5)); \
		if [ $$i -ge 180 ]; then echo "Timeout : Oracle Free ne répond pas."; exit 1; fi; \
		printf "  %ds/180s\r" $$i; \
	done; \
	echo "Oracle Free prêt."; \
	ORACLE_USER=testuser \
	ORACLE_PASS=test \
	ORACLE_SID=FREEPDB1 \
	ORACLE_DOCKER_CONTAINER=$$CONTAINER \
	$(PYTHON) scripts/test-sql.py oracle $(_TEST_SQL_FLAGS)

# Parité des VALEURS entre Oracle et la version web (SQLite + couche de compatibilité) :
# test-sql-* ne compare que le nombre de colonnes et de lignes. Divergences tolérées :
# scripts/oracle-parity-known.json.
verify-oracle-parity-local: ## Compare les valeurs Oracle et version web (SQLite) de chaque requête
	@if [ -z "$$ORACLE_DOCKER_CONTAINER" ]; then \
		command -v sqlplus > /dev/null 2>&1 || { echo "Erreur : sqlplus n'est pas installé."; exit 1; }; \
	fi; \
	$(PYTHON) scripts/verify-oracle-parity.py $(_TEST_SQL_FLAGS)

verify-oracle-parity-docker: ## Compare les valeurs Oracle et version web via un conteneur Oracle Free
	@command -v docker > /dev/null 2>&1 || { echo "Erreur : Docker n'est pas installé."; exit 1; }; \
	CONTAINER=$(DOCKER_ORACLE_CONTAINER); \
	trap "docker stop $$CONTAINER > /dev/null 2>&1 || true" EXIT INT TERM; \
	docker rm -f $$CONTAINER > /dev/null 2>&1 || true; \
	echo "=== Démarrage du conteneur Oracle Free (peut prendre 1-2 minutes) ==="; \
	docker run --rm -d \
		--name $$CONTAINER \
		-e ORACLE_PASSWORD=test \
		-e APP_USER=testuser \
		-e APP_USER_PASSWORD=test \
		docker.io/gvenzl/oracle-free:23.26.4 > /dev/null; \
	echo "En attente d'Oracle Free..."; \
	i=0; \
	until docker exec $$CONTAINER healthcheck.sh > /dev/null 2>&1; do \
		sleep 5; i=$$((i+5)); \
		if [ $$i -ge 180 ]; then echo "Timeout : Oracle Free ne répond pas."; exit 1; fi; \
		printf "  %ds/180s\r" $$i; \
	done; \
	echo "Oracle Free prêt."; \
	ORACLE_USER=testuser \
	ORACLE_PASS=test \
	ORACLE_SID=FREEPDB1 \
	ORACLE_DOCKER_CONTAINER=$$CONTAINER \
	$(PYTHON) scripts/verify-oracle-parity.py $(_TEST_SQL_FLAGS)

# test-sql-* découpe les corrigés : ici, scripts entiers, aucune erreur ORA/SP2 inattendue.
verify-oracle-scripts-local: ## Exécute les corrigés et les données entiers, tels quels, sous Oracle
	@if [ -z "$$ORACLE_DOCKER_CONTAINER" ]; then \
		command -v sqlplus > /dev/null 2>&1 || { echo "Erreur : sqlplus n'est pas installé."; exit 1; }; \
	fi; \
	$(PYTHON) scripts/verify-oracle-scripts.py $(if $(TD),--td $(TD))

verify-oracle-scripts-docker: ## Exécute les corrigés tels quels via un conteneur Oracle Free
	@command -v docker > /dev/null 2>&1 || { echo "Erreur : Docker n'est pas installé."; exit 1; }; \
	CONTAINER=$(DOCKER_ORACLE_CONTAINER); \
	trap "docker stop $$CONTAINER > /dev/null 2>&1 || true" EXIT INT TERM; \
	docker rm -f $$CONTAINER > /dev/null 2>&1 || true; \
	echo "=== Démarrage du conteneur Oracle Free (peut prendre 1-2 minutes) ==="; \
	docker run --rm -d \
		--name $$CONTAINER \
		-e ORACLE_PASSWORD=test \
		-e APP_USER=testuser \
		-e APP_USER_PASSWORD=test \
		docker.io/gvenzl/oracle-free:23.26.4 > /dev/null; \
	echo "En attente d'Oracle Free..."; \
	i=0; \
	until docker exec $$CONTAINER healthcheck.sh > /dev/null 2>&1; do \
		sleep 5; i=$$((i+5)); \
		if [ $$i -ge 180 ]; then echo "Timeout : Oracle Free ne répond pas."; exit 1; fi; \
		printf "  %ds/180s\r" $$i; \
	done; \
	echo "Oracle Free prêt."; \
	ORACLE_USER=testuser \
	ORACLE_PASS=test \
	ORACLE_SID=FREEPDB1 \
	ORACLE_DOCKER_CONTAINER=$$CONTAINER \
	$(PYTHON) scripts/verify-oracle-scripts.py $(if $(TD),--td $(TD))

# Session simulée (LDD, LMD, transactions, dictionnaire) : scripts/oracle_session.py.
verify-oracle-session-local: ## Compare la session LDD/LMD simulée à Oracle, instruction par instruction
	@if [ -z "$$ORACLE_DOCKER_CONTAINER" ]; then \
		command -v sqlplus > /dev/null 2>&1 || { echo "Erreur : sqlplus n'est pas installé."; exit 1; }; \
	fi; \
	$(PYTHON) scripts/verify-oracle-session.py $(if $(ONLY),--only "$(ONLY)")

verify-oracle-session-docker: ## Compare la session LDD/LMD simulée via un conteneur Oracle Free
	@command -v docker > /dev/null 2>&1 || { echo "Erreur : Docker n'est pas installé."; exit 1; }; \
	CONTAINER=$(DOCKER_ORACLE_CONTAINER); \
	trap "docker stop $$CONTAINER > /dev/null 2>&1 || true" EXIT INT TERM; \
	docker rm -f $$CONTAINER > /dev/null 2>&1 || true; \
	echo "=== Démarrage du conteneur Oracle Free (peut prendre 1-2 minutes) ==="; \
	docker run --rm -d \
		--name $$CONTAINER \
		-e ORACLE_PASSWORD=test \
		-e APP_USER=testuser \
		-e APP_USER_PASSWORD=test \
		docker.io/gvenzl/oracle-free:23.26.4 > /dev/null; \
	echo "En attente d'Oracle Free..."; \
	i=0; \
	until docker exec $$CONTAINER healthcheck.sh > /dev/null 2>&1; do \
		sleep 5; i=$$((i+5)); \
		if [ $$i -ge 180 ]; then echo "Timeout : Oracle Free ne répond pas."; exit 1; fi; \
		printf "  %ds/180s\r" $$i; \
	done; \
	echo "Oracle Free prêt."; \
	ORACLE_USER=testuser \
	ORACLE_PASS=test \
	ORACLE_SID=FREEPDB1 \
	ORACLE_DOCKER_CONTAINER=$$CONTAINER \
	$(PYTHON) scripts/verify-oracle-session.py $(if $(ONLY),--only "$(ONLY)")

test-sql-local: ## Exécute les corrections SQL avec tous les SGBD locaux (continue même en cas d'échec)
	@rc=0; \
	$(MAKE) test-sql-postgresql-local || rc=1; \
	$(MAKE) test-sql-sqlite-local     || rc=1; \
	$(MAKE) test-sql-oracle-local     || rc=1; \
	exit $$rc

test-sql-docker: ## Exécute les corrections SQL avec tous les SGBD via Docker (continue même en cas d'échec)
	@rc=0; \
	$(MAKE) test-sql-postgresql-docker || rc=1; \
	$(MAKE) test-sql-sqlite-docker     || rc=1; \
	$(MAKE) test-sql-oracle-docker     || rc=1; \
	exit $$rc

# ==============================================================================
# Corrections nettoyées (pour la release)
# ==============================================================================

CORRECTION_SQLS = $(shell find docs -name '*-correction.sql' 2>/dev/null)
CLEAN_CORRECTIONS = $(patsubst docs/%,$(OUTPUT_DIR)/%,$(CORRECTION_SQLS))

$(OUTPUT_DIR)/%-correction.sql: docs/%-correction.sql scripts/strip-sql-annotations.py
	@mkdir -p $(dir $@)
	$(PYTHON) scripts/strip-sql-annotations.py $< -o $@

clean-corrections: $(CLEAN_CORRECTIONS) ## Génère les corrections SQL nettoyées (sans annotations)

# ==============================================================================
# Sites web des TD (SQLite WASM)
# ==============================================================================
# Génère un site statique par TP : sql.js exécute les requêtes des étudiants dans
# le navigateur, le résultat est comparé à un hash SHA-256 précalculé (la correction
# n'est jamais embarquée). Le générateur émet aussi un sidecar output/web-verify/
# (solutions + fixtures) qui NE DOIT PAS être publié.

NODE ?= node
WEB_TD_TEMPLATE = $(TEMPLATE_DIR)/web-td

# PDF sujets consommés par les pages web (copiés dans le site + lien « Ouvrir le sujet »).
# Absents en local (non compilés) → --pdf omis via $(wildcard), la page est générée sans
# lien (dégradation propre). En CI, l'artefact « td-pdfs » de build.yml les fournit.
WEB_TD6_PDF          = $(OUTPUT_DIR)/r1.05/td6/td6.pdf
WEB_TD7_PDF          = $(OUTPUT_DIR)/r1.05/td7/td7.pdf
WEB_TD1_ALGEBRE_PDF  = $(OUTPUT_DIR)/r1.05/td1/td1.pdf
WEB_TD2_PDF          = $(OUTPUT_DIR)/r1.05/td2/td2.pdf
pdf-arg = $(if $(wildcard $(1)),--pdf $(1),)
# Titre d'un sujet (« title: "TD6 : Vues, tables système et rappels SQL" » → texte après « : »),
# pour les pages dont le @title du corrigé est l'intitulé d'une partie (R2.06 : « Requêtes avec SQL »).
subject-title = $(shell sed -n 's/^title: "TD[0-9]* : \(.*\)"$$/\1/p' $(1))

web-td7: ## Génère le site web du TD7 R1.05 (output/web/td7)
	$(PYTHON) scripts/generate-web-td.py docs/r1.05/td7/td7-correction.sql \
		--data-dir docs/shared/data/voyages \
		--output $(OUTPUT_DIR)/web/td7 --verify-out $(OUTPUT_DIR)/web-verify/td7 \
		--td-id r1.05-td7 --td-label "R1.05 - TD7" --template-dir $(WEB_TD_TEMPLATE) \
		$(call pdf-arg,$(WEB_TD7_PDF))

verify-web-td7: web-td7 ## Vérifie hash Python == hash WASM pour toutes les questions du TD7
	$(NODE) scripts/verify-web-td.mjs $(OUTPUT_DIR)/web/td7 $(OUTPUT_DIR)/web-verify/td7

serve-web-td7: web-td7 ## Sert le site du TD7 en local (http://localhost:8000)
	@echo "→ http://localhost:8000  (Ctrl-C pour arrêter)"
	@cd $(OUTPUT_DIR)/web/td7 && $(PYTHON) -m http.server 8000

publish-web-td7: verify-web-td7 ## Publie le site du TD7 dans le dépôt étudiant (WEB_TD7_REPO=chemin)
	@if [ -z "$(WEB_TD7_REPO)" ]; then \
		echo "Erreur : définissez WEB_TD7_REPO=chemin/vers/depot"; exit 1; fi
	scripts/publish-web-td.sh $(OUTPUT_DIR)/web/td7 $(WEB_TD7_REPO)

web-td6: ## Génère le site web du TD6 R1.05 (output/web/td6)
	$(PYTHON) scripts/generate-web-td.py docs/r1.05/td6/td6-correction.sql \
		--data-dir docs/shared/data/airbase \
		--output $(OUTPUT_DIR)/web/td6 --verify-out $(OUTPUT_DIR)/web-verify/td6 \
		--td-id r1.05-td6 --td-label "R1.05 - TD6" --template-dir $(WEB_TD_TEMPLATE) \
		$(call pdf-arg,$(WEB_TD6_PDF))

verify-web-td6: web-td6 ## Vérifie hash Python == hash WASM pour toutes les questions du TD6
	$(NODE) scripts/verify-web-td.mjs $(OUTPUT_DIR)/web/td6 $(OUTPUT_DIR)/web-verify/td6

serve-web-td6: web-td6 ## Sert le site du TD6 en local (http://localhost:8000)
	@echo "→ http://localhost:8000  (Ctrl-C pour arrêter)"
	@cd $(OUTPUT_DIR)/web/td6 && $(PYTHON) -m http.server 8000

publish-web-td6: verify-web-td6 ## Publie le site du TD6 dans le dépôt étudiant (WEB_TD6_REPO=chemin)
	@if [ -z "$(WEB_TD6_REPO)" ]; then \
		echo "Erreur : définissez WEB_TD6_REPO=chemin/vers/depot"; exit 1; fi
	scripts/publish-web-td.sh $(OUTPUT_DIR)/web/td6 $(WEB_TD6_REPO)

web-td1-algebre: ## Génère le site web d'algèbre du TD1 R1.05 (output/web/td1-algebre)
	$(PYTHON) scripts/generate-web-td-algebra.py docs/r1.05/td1/td1-correction.md \
		--data-dir docs/shared/data/airbase \
		--output $(OUTPUT_DIR)/web/td1-algebre --verify-out $(OUTPUT_DIR)/web-verify/td1-algebre \
		--td-id r1.05-td1-algebre --td-label "R1.05 - TD1 (algèbre)" \
		--title "L'algèbre relationnelle" \
		--manifest docs/r1.05/td1/web-td.json --template-dir $(WEB_TD_TEMPLATE) \
		$(call pdf-arg,$(WEB_TD1_ALGEBRE_PDF))

verify-web-td1-algebre: web-td1-algebre ## Vérifie hash Python == hash WASM pour le TD1 algèbre
	$(NODE) scripts/verify-web-td-algebra.mjs $(OUTPUT_DIR)/web/td1-algebre $(OUTPUT_DIR)/web-verify/td1-algebre

serve-web-td1-algebre: web-td1-algebre ## Sert le site du TD1 algèbre en local (http://localhost:8000)
	@echo "→ http://localhost:8000  (Ctrl-C pour arrêter)"
	@cd $(OUTPUT_DIR)/web/td1-algebre && $(PYTHON) -m http.server 8000

publish-web-td1-algebre: verify-web-td1-algebre ## Publie le TD1 algèbre dans le dépôt étudiant (WEB_TD1_ALGEBRE_REPO=chemin)
	@if [ -z "$(WEB_TD1_ALGEBRE_REPO)" ]; then \
		echo "Erreur : définissez WEB_TD1_ALGEBRE_REPO=chemin/vers/depot"; exit 1; fi
	scripts/publish-web-td.sh $(OUTPUT_DIR)/web/td1-algebre $(WEB_TD1_ALGEBRE_REPO)

web-td2-immobilier: ## Génère le site d'algèbre du TD2 R1.05 exercice 2 (agence immobilière)
	$(PYTHON) scripts/generate-web-td-algebra.py docs/r1.05/td2/td2-correction.md \
		--data-dir docs/shared/data/immobilier \
		--output $(OUTPUT_DIR)/web/td2-immobilier --verify-out $(OUTPUT_DIR)/web-verify/td2-immobilier \
		--td-id r1.05-td2-immobilier --td-label "R1.05 - TD2 (agence immobilière)" \
		--title "Agence immobilière - langage algébrique" \
		--section-marker "Exercice n° 2" --schema-md docs/r1.05/td2/td2.md \
		--intro '' \
		--manifest docs/r1.05/td2/web-td-ex2.json --template-dir $(WEB_TD_TEMPLATE) \
		$(call pdf-arg,$(WEB_TD2_PDF))

verify-web-td2-immobilier: web-td2-immobilier ## Vérifie hash Python == hash WASM pour le TD2 immobilier
	$(NODE) scripts/verify-web-td-algebra.mjs $(OUTPUT_DIR)/web/td2-immobilier $(OUTPUT_DIR)/web-verify/td2-immobilier

serve-web-td2-immobilier: web-td2-immobilier ## Sert le site du TD2 immobilier en local (http://localhost:8000)
	@echo "→ http://localhost:8000  (Ctrl-C pour arrêter)"
	@cd $(OUTPUT_DIR)/web/td2-immobilier && $(PYTHON) -m http.server 8000

publish-web-td2-immobilier: verify-web-td2-immobilier ## Publie le TD2 immobilier dans le sous-dossier immobilier/ (WEB_TD2_REPO=chemin)
	@if [ -z "$(WEB_TD2_REPO)" ]; then \
		echo "Erreur : définissez WEB_TD2_REPO=chemin/vers/depot"; exit 1; fi
	scripts/publish-web-td.sh $(OUTPUT_DIR)/web/td2-immobilier $(WEB_TD2_REPO) immobilier

web-td2-airbase: ## Génère le site d'algèbre du TD2 R1.05 exercice 1 (Airbase, formations)
	$(PYTHON) scripts/generate-web-td-algebra.py docs/r1.05/td2/td2-correction.md \
		--data-dir docs/shared/data/airbase-td2 \
		--output $(OUTPUT_DIR)/web/td2-airbase --verify-out $(OUTPUT_DIR)/web-verify/td2-airbase \
		--td-id r1.05-td2-airbase --td-label "R1.05 - TD2 (Airbase, formations)" \
		--title "Airbase - langage algébrique" \
		--section-marker "Exercice n° 1" --schema-md docs/r1.05/td2/td2.md \
		--intro '' \
		--manifest docs/r1.05/td2/web-td-ex1.json --template-dir $(WEB_TD_TEMPLATE) \
		$(call pdf-arg,$(WEB_TD2_PDF))

verify-web-td2-airbase: web-td2-airbase ## Vérifie hash Python == hash WASM pour le TD2 Airbase
	$(NODE) scripts/verify-web-td-algebra.mjs $(OUTPUT_DIR)/web/td2-airbase $(OUTPUT_DIR)/web-verify/td2-airbase

serve-web-td2-airbase: web-td2-airbase ## Sert le site du TD2 Airbase en local (http://localhost:8000)
	@echo "→ http://localhost:8000  (Ctrl-C pour arrêter)"
	@cd $(OUTPUT_DIR)/web/td2-airbase && $(PYTHON) -m http.server 8000

publish-web-td2-airbase: verify-web-td2-airbase ## Publie le TD2 Airbase dans le sous-dossier airbase/ (WEB_TD2_REPO=chemin)
	@if [ -z "$(WEB_TD2_REPO)" ]; then \
		echo "Erreur : définissez WEB_TD2_REPO=chemin/vers/depot"; exit 1; fi
	scripts/publish-web-td.sh $(OUTPUT_DIR)/web/td2-airbase $(WEB_TD2_REPO) airbase

# Page d'accueil du TD2 : une carte par exercice, publiés dans airbase/ et immobilier/.
web-td2-accueil: ## Génère la page d'accueil du TD2 R1.05 (output/web/td2-accueil)
	$(PYTHON) scripts/generate-web-td-landing.py --output $(OUTPUT_DIR)/web/td2-accueil \
		--td-label "R1.05 - TD2" --title "Concepts relationnels et langage algébrique" \
		--intro "Écrivez vos requêtes en algèbre relationnelle directement dans le navigateur et obtenez un retour automatique. Choisissez un exercice :" \
		--link airbase/ "Exercice 1 - Base Airbase (formations)" "Pilotes, avions, vols, formations et stages. Divisions." \
		--link immobilier/ "Exercice 2 - Agence immobilière" "Propriétaires, locataires et appartements. Jointures, différences, division." \
		--deploy-workflow $(WEB_TD_TEMPLATE)/.github/workflows/deploy-pages.yml

publish-web-td2-accueil: web-td2-accueil ## Publie la page d'accueil à la racine du TD2, sans toucher aux exercices (WEB_TD2_REPO=chemin)
	@if [ -z "$(WEB_TD2_REPO)" ]; then \
		echo "Erreur : définissez WEB_TD2_REPO=chemin/vers/depot"; exit 1; fi
	KEEP="airbase immobilier" scripts/publish-web-td.sh $(OUTPUT_DIR)/web/td2-accueil $(WEB_TD2_REPO)

# ── Pages minimales (lien PDF seul) : R1.05 TD3/TD4/TD5 (sans contenu interactif) ──
# Ces TD se font sur feuille (dépendances fonctionnelles, modèle E/A) : la page ne
# contient qu'un lien vers le PDF du sujet, copié dans le dépôt étudiant pour rester
# accessible quand Documents sera privé. Le PDF doit exister (make r105 / artefact CI).
WEB_TD3_PDF = $(OUTPUT_DIR)/r1.05/td3/td3.pdf
WEB_TD4_PDF = $(OUTPUT_DIR)/r1.05/td4/td4.pdf
WEB_TD5_PDF = $(OUTPUT_DIR)/r1.05/td5/td5.pdf
WEB_LANDING_DEPLOY = $(WEB_TD_TEMPLATE)/.github/workflows/deploy-pages.yml

.PHONY: web-td3 web-td4 web-td5 publish-web-td3 publish-web-td4 publish-web-td5

web-td3: ## Génère la page minimale (lien PDF) du TD3 R1.05
	$(PYTHON) scripts/generate-web-td-landing.py --output $(OUTPUT_DIR)/web/td3 \
		--td-label "R1.05 - TD3" --title "Dépendances fonctionnelles et normalisation" \
		--pdf $(WEB_TD3_PDF) --deploy-workflow $(WEB_LANDING_DEPLOY)

publish-web-td3: web-td3 ## Publie la page du TD3 dans le dépôt étudiant (WEB_TD3_REPO=chemin)
	@if [ -z "$(WEB_TD3_REPO)" ]; then \
		echo "Erreur : définissez WEB_TD3_REPO=chemin/vers/depot"; exit 1; fi
	scripts/publish-web-td.sh $(OUTPUT_DIR)/web/td3 $(WEB_TD3_REPO)

web-td4: ## Génère la page minimale (lien PDF) du TD4 R1.05
	$(PYTHON) scripts/generate-web-td-landing.py --output $(OUTPUT_DIR)/web/td4 \
		--td-label "R1.05 - TD4" --title "Modèle Entité/Association et traduction relationnelle" \
		--pdf $(WEB_TD4_PDF) --deploy-workflow $(WEB_LANDING_DEPLOY)

publish-web-td4: web-td4 ## Publie la page du TD4 dans le dépôt étudiant (WEB_TD4_REPO=chemin)
	@if [ -z "$(WEB_TD4_REPO)" ]; then \
		echo "Erreur : définissez WEB_TD4_REPO=chemin/vers/depot"; exit 1; fi
	scripts/publish-web-td.sh $(OUTPUT_DIR)/web/td4 $(WEB_TD4_REPO)

web-td5: ## Génère la page minimale (lien PDF) du TD5 R1.05
	$(PYTHON) scripts/generate-web-td-landing.py --output $(OUTPUT_DIR)/web/td5 \
		--td-label "R1.05 - TD5" --title "Conception avec le modèle Entité/Association" \
		--pdf $(WEB_TD5_PDF) --deploy-workflow $(WEB_LANDING_DEPLOY)

publish-web-td5: web-td5 ## Publie la page du TD5 dans le dépôt étudiant (WEB_TD5_REPO=chemin)
	@if [ -z "$(WEB_TD5_REPO)" ]; then \
		echo "Erreur : définissez WEB_TD5_REPO=chemin/vers/depot"; exit 1; fi
	scripts/publish-web-td.sh $(OUTPUT_DIR)/web/td5 $(WEB_TD5_REPO)

# ==============================================================================
# Pages web R2.06 (interactif SQL où SQLite le permet, PDF seul sinon)
# ==============================================================================
# Corrections ciblées Oracle : --allow-multiple-hashes tolère l'ordre des colonnes
# entre variantes ; les questions LDD/LCT (non-SELECT) sont auto-rendues « énoncé
# seul » ; --manifest liste les requêtes Oracle-only (ALL/ANY, CONNECT BY, LPAD…)
# rendues non évaluables. Questions LDD/LMD et dictionnaire (TD1, TD6) : session simulée.

# ── R2.06 TD1 (voyages) : opérateurs ensemblistes, LDD et LCT ──
web-r206-td1: ## Génère le site web du TD1 R2.06 (output/web/r206-td1)
	$(PYTHON) scripts/generate-web-td.py docs/r2.06/td1/td1-correction.sql \
		--data-dir docs/shared/data/voyages \
		--output $(OUTPUT_DIR)/web/r206-td1 --verify-out $(OUTPUT_DIR)/web-verify/r206-td1 \
		--td-id r2.06-td1 --td-label "R2.06 - TD1" --template-dir $(WEB_TD_TEMPLATE) \
		--title "$(call subject-title,docs/r2.06/td1/td1.md)" \
		--allow-multiple-hashes $(call pdf-arg,$(OUTPUT_DIR)/r2.06/td1/td1.pdf)

verify-web-r206-td1: web-r206-td1 ## Vérifie hash Python == hash WASM pour le TD1 R2.06
	$(NODE) scripts/verify-web-td.mjs $(OUTPUT_DIR)/web/r206-td1 $(OUTPUT_DIR)/web-verify/r206-td1

serve-web-r206-td1: web-r206-td1 ## Sert le TD1 R2.06 en local (http://localhost:8000)
	@cd $(OUTPUT_DIR)/web/r206-td1 && $(PYTHON) -m http.server 8000

publish-web-r206-td1: verify-web-r206-td1 ## Publie le TD1 R2.06 (WEB_R206_TD1_REPO=chemin)
	@if [ -z "$(WEB_R206_TD1_REPO)" ]; then echo "Erreur : définissez WEB_R206_TD1_REPO=chemin"; exit 1; fi
	scripts/publish-web-td.sh $(OUTPUT_DIR)/web/r206-td1 $(WEB_R206_TD1_REPO)

# ── R2.06 TD2 (voyages) : jointures externes, partitionnement, synthèse ──
web-r206-td2: ## Génère le site web du TD2 R2.06 (output/web/r206-td2)
	$(PYTHON) scripts/generate-web-td.py docs/r2.06/td2/td2-correction.sql \
		--data-dir docs/shared/data/voyages \
		--output $(OUTPUT_DIR)/web/r206-td2 --verify-out $(OUTPUT_DIR)/web-verify/r206-td2 \
		--td-id r2.06-td2 --td-label "R2.06 - TD2" --template-dir $(WEB_TD_TEMPLATE) \
		--title "$(call subject-title,docs/r2.06/td2/td2.md)" \
		--allow-multiple-hashes $(call pdf-arg,$(OUTPUT_DIR)/r2.06/td2/td2.pdf)

verify-web-r206-td2: web-r206-td2 ## Vérifie hash Python == hash WASM pour le TD2 R2.06
	$(NODE) scripts/verify-web-td.mjs $(OUTPUT_DIR)/web/r206-td2 $(OUTPUT_DIR)/web-verify/r206-td2

serve-web-r206-td2: web-r206-td2 ## Sert le TD2 R2.06 en local (http://localhost:8000)
	@cd $(OUTPUT_DIR)/web/r206-td2 && $(PYTHON) -m http.server 8000

publish-web-r206-td2: verify-web-r206-td2 ## Publie le TD2 R2.06 (WEB_R206_TD2_REPO=chemin)
	@if [ -z "$(WEB_R206_TD2_REPO)" ]; then echo "Erreur : définissez WEB_R206_TD2_REPO=chemin"; exit 1; fi
	scripts/publish-web-td.sh $(OUTPUT_DIR)/web/r206-td2 $(WEB_R206_TD2_REPO)

# ── R2.06 TD3 (gestion-pédagogique) : interrogations en SQL ──
web-r206-td3: ## Génère le site web du TD3 R2.06 (output/web/r206-td3)
	$(PYTHON) scripts/generate-web-td.py docs/r2.06/td3/td3-correction.sql \
		--data-dir docs/shared/data/gestion-pedagogique \
		--output $(OUTPUT_DIR)/web/r206-td3 --verify-out $(OUTPUT_DIR)/web-verify/r206-td3 \
		--td-id r2.06-td3 --td-label "R2.06 - TD3" --template-dir $(WEB_TD_TEMPLATE) \
		--title "$(call subject-title,docs/r2.06/td3/td3.md)" \
		--allow-multiple-hashes $(call pdf-arg,$(OUTPUT_DIR)/r2.06/td3/td3.pdf)

verify-web-r206-td3: web-r206-td3 ## Vérifie hash Python == hash WASM pour le TD3 R2.06
	$(NODE) scripts/verify-web-td.mjs $(OUTPUT_DIR)/web/r206-td3 $(OUTPUT_DIR)/web-verify/r206-td3

serve-web-r206-td3: web-r206-td3 ## Sert le TD3 R2.06 en local (http://localhost:8000)
	@cd $(OUTPUT_DIR)/web/r206-td3 && $(PYTHON) -m http.server 8000

publish-web-r206-td3: verify-web-r206-td3 ## Publie le TD3 R2.06 (WEB_R206_TD3_REPO=chemin)
	@if [ -z "$(WEB_R206_TD3_REPO)" ]; then echo "Erreur : définissez WEB_R206_TD3_REPO=chemin"; exit 1; fi
	scripts/publish-web-td.sh $(OUTPUT_DIR)/web/r206-td3 $(WEB_R206_TD3_REPO)

# ── R2.06 TD4 (questionnaire) : recherche récursive, division, requêtes complexes ──
web-r206-td4: ## Génère le site web du TD4 R2.06 (output/web/r206-td4)
	$(PYTHON) scripts/generate-web-td.py docs/r2.06/td4/td4-correction.sql \
		--data-dir docs/shared/data/questionnaire \
		--output $(OUTPUT_DIR)/web/r206-td4 --verify-out $(OUTPUT_DIR)/web-verify/r206-td4 \
		--td-id r2.06-td4 --td-label "R2.06 - TD4" --template-dir $(WEB_TD_TEMPLATE) \
		--title "$(call subject-title,docs/r2.06/td4/td4.md)" \
		--allow-multiple-hashes $(call pdf-arg,$(OUTPUT_DIR)/r2.06/td4/td4.pdf)

verify-web-r206-td4: web-r206-td4 ## Vérifie hash Python == hash WASM pour le TD4 R2.06
	$(NODE) scripts/verify-web-td.mjs $(OUTPUT_DIR)/web/r206-td4 $(OUTPUT_DIR)/web-verify/r206-td4

serve-web-r206-td4: web-r206-td4 ## Sert le TD4 R2.06 en local (http://localhost:8000)
	@cd $(OUTPUT_DIR)/web/r206-td4 && $(PYTHON) -m http.server 8000

publish-web-r206-td4: verify-web-r206-td4 ## Publie le TD4 R2.06 (WEB_R206_TD4_REPO=chemin)
	@if [ -z "$(WEB_R206_TD4_REPO)" ]; then echo "Erreur : définissez WEB_R206_TD4_REPO=chemin"; exit 1; fi
	scripts/publish-web-td.sh $(OUTPUT_DIR)/web/r206-td4 $(WEB_R206_TD4_REPO)

# ── R2.06 TD5 (gestion-pédagogique) : interrogations avancées en SQL ──
web-r206-td5: ## Génère le site web du TD5 R2.06 (output/web/r206-td5)
	$(PYTHON) scripts/generate-web-td.py docs/r2.06/td5/td5-correction.sql \
		--data-dir docs/shared/data/gestion-pedagogique \
		--output $(OUTPUT_DIR)/web/r206-td5 --verify-out $(OUTPUT_DIR)/web-verify/r206-td5 \
		--td-id r2.06-td5 --td-label "R2.06 - TD5" --template-dir $(WEB_TD_TEMPLATE) \
		--title "$(call subject-title,docs/r2.06/td5/td5.md)" \
		--allow-multiple-hashes --manifest docs/r2.06/td5/web-td.json \
		$(call pdf-arg,$(OUTPUT_DIR)/r2.06/td5/td5.pdf)

verify-web-r206-td5: web-r206-td5 ## Vérifie hash Python == hash WASM pour le TD5 R2.06
	$(NODE) scripts/verify-web-td.mjs $(OUTPUT_DIR)/web/r206-td5 $(OUTPUT_DIR)/web-verify/r206-td5

serve-web-r206-td5: web-r206-td5 ## Sert le TD5 R2.06 en local (http://localhost:8000)
	@cd $(OUTPUT_DIR)/web/r206-td5 && $(PYTHON) -m http.server 8000

publish-web-r206-td5: verify-web-r206-td5 ## Publie le TD5 R2.06 (WEB_R206_TD5_REPO=chemin)
	@if [ -z "$(WEB_R206_TD5_REPO)" ]; then echo "Erreur : définissez WEB_R206_TD5_REPO=chemin"; exit 1; fi
	scripts/publish-web-td.sh $(OUTPUT_DIR)/web/r206-td5 $(WEB_R206_TD5_REPO)

# ── R2.06 TD6 (gestion-pédagogique) : vues, dictionnaire de données (session simulée) ──
web-r206-td6: ## Génère le site web du TD6 R2.06 (output/web/r206-td6)
	$(PYTHON) scripts/generate-web-td.py docs/r2.06/td6/td6-correction.sql \
		--data-dir docs/shared/data/gestion-pedagogique \
		--output $(OUTPUT_DIR)/web/r206-td6 --verify-out $(OUTPUT_DIR)/web-verify/r206-td6 \
		--td-id r2.06-td6 --td-label "R2.06 - TD6" --template-dir $(WEB_TD_TEMPLATE) \
		--title "$(call subject-title,docs/r2.06/td6/td6.md)" \
		--allow-multiple-hashes $(call pdf-arg,$(OUTPUT_DIR)/r2.06/td6/td6.pdf)

verify-web-r206-td6: web-r206-td6 ## Vérifie hash Python == hash WASM pour le TD6 R2.06
	$(NODE) scripts/verify-web-td.mjs $(OUTPUT_DIR)/web/r206-td6 $(OUTPUT_DIR)/web-verify/r206-td6

serve-web-r206-td6: web-r206-td6 ## Sert le TD6 R2.06 en local (http://localhost:8000)
	@cd $(OUTPUT_DIR)/web/r206-td6 && $(PYTHON) -m http.server 8000

publish-web-r206-td6: verify-web-r206-td6 ## Publie le TD6 R2.06 (WEB_R206_TD6_REPO=chemin)
	@if [ -z "$(WEB_R206_TD6_REPO)" ]; then echo "Erreur : définissez WEB_R206_TD6_REPO=chemin"; exit 1; fi
	scripts/publish-web-td.sh $(OUTPUT_DIR)/web/r206-td6 $(WEB_R206_TD6_REPO)

# ==============================================================================
# Bacs à sable (essais libres, sans question) : base du CM2 en algèbre, du CM5 en SQL
# ==============================================================================

bac-a-sable-r105: ## Génère le bac à sable R1.05 (output/web/bac-a-sable-r105)
	$(PYTHON) scripts/generate-bac-a-sable.py --mode algebra \
		--id r1.05-bac-a-sable --label "R1.05 - Bac à sable" --title "Algèbre relationnelle" \
		--data docs/shared/data/cm2-etudiants/oracle.sql --output $(OUTPUT_DIR)/web/bac-a-sable-r105

verify-bac-a-sable-r105: bac-a-sable-r105 ## Teste le bac à sable R1.05
	$(NODE) scripts/test-bac-a-sable.mjs $(OUTPUT_DIR)/web/bac-a-sable-r105

serve-bac-a-sable-r105: bac-a-sable-r105 ## Sert le bac à sable R1.05 en local (http://localhost:8000)
	@cd $(OUTPUT_DIR)/web/bac-a-sable-r105 && $(PYTHON) -m http.server 8000

publish-bac-a-sable-r105: verify-bac-a-sable-r105 ## Publie le bac à sable R1.05 (BAC_R105_REPO=chemin)
	@if [ -z "$(BAC_R105_REPO)" ]; then echo "Erreur : définissez BAC_R105_REPO=chemin"; exit 1; fi
	scripts/publish-web-td.sh $(OUTPUT_DIR)/web/bac-a-sable-r105 $(BAC_R105_REPO)

bac-a-sable-r206: ## Génère le bac à sable R2.06 (output/web/bac-a-sable-r206)
	$(PYTHON) scripts/generate-bac-a-sable.py --mode sql \
		--id r2.06-bac-a-sable --label "R2.06 - Bac à sable" --title "SQL" \
		--data docs/shared/data/cm5-conventions/oracle.sql --output $(OUTPUT_DIR)/web/bac-a-sable-r206

verify-bac-a-sable-r206: bac-a-sable-r206 ## Teste le bac à sable R2.06
	$(NODE) scripts/test-bac-a-sable.mjs $(OUTPUT_DIR)/web/bac-a-sable-r206

serve-bac-a-sable-r206: bac-a-sable-r206 ## Sert le bac à sable R2.06 en local (http://localhost:8000)
	@cd $(OUTPUT_DIR)/web/bac-a-sable-r206 && $(PYTHON) -m http.server 8000

publish-bac-a-sable-r206: verify-bac-a-sable-r206 ## Publie le bac à sable R2.06 (BAC_R206_REPO=chemin)
	@if [ -z "$(BAC_R206_REPO)" ]; then echo "Erreur : définissez BAC_R206_REPO=chemin"; exit 1; fi
	scripts/publish-web-td.sh $(OUTPUT_DIR)/web/bac-a-sable-r206 $(BAC_R206_REPO)

# ==============================================================================
# Versionnage
# ==============================================================================

# Usage :
#   make bump           → incrémente le patch   (v1.0.0 → v1.0.1)
#   make bump PART=minor → incrémente le minor  (v1.0.1 → v1.1.0)
#   make bump PART=major → incrémente le major  (v1.1.0 → v2.0.0)
PART ?= patch

bump: ## Crée un tag de version (PART=patch|minor|major, défaut: patch)
	@LAST=$$(git tag --sort=-v:refname | head -1); \
	if [ -z "$$LAST" ]; then \
		NEXT="v1.0.0"; \
	else \
		MAJOR=$$(echo "$$LAST" | sed 's/^v//' | cut -d. -f1); \
		MINOR=$$(echo "$$LAST" | sed 's/^v//' | cut -d. -f2); \
		PATCH=$$(echo "$$LAST" | sed 's/^v//' | cut -d. -f3); \
		case "$(PART)" in \
			major) MAJOR=$$((MAJOR + 1)); MINOR=0; PATCH=0 ;; \
			minor) MINOR=$$((MINOR + 1)); PATCH=0 ;; \
			patch) PATCH=$$((PATCH + 1)) ;; \
			*) echo "Erreur : PART doit être patch, minor ou major"; exit 1 ;; \
		esac; \
		NEXT="v$$MAJOR.$$MINOR.$$PATCH"; \
	fi; \
	echo "$$LAST → $$NEXT"; \
	git commit --allow-empty -m "$$NEXT" && \
	git tag "$$NEXT" && \
	git push origin main "$$NEXT" && \
	echo "Tag $$NEXT poussé sur origin."

# ==============================================================================
# Nettoyage
# ==============================================================================

clean: ## Supprime les fichiers générés
	rm -rf $(OUTPUT_DIR)
	find docs -name "*.gen.md" | xargs rm -f
	find docs -name "*.aux" -o -name "*.log" -o -name "*.synctex*" | xargs rm -f
	find docs -path "*/figures/*.aux" -o -path "*/figures/*.log" -o -path "*/figures/*.pdf" | xargs rm -f
	find docs -path "*/figures/*.svg" | xargs rm -f
	find docs -type d -name "svg-inkscape" | xargs rm -rf
