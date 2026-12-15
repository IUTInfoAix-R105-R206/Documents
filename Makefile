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

# Lister tous les TD (sources Markdown) dans docs/r*/td*/
TD_SOURCES = $(shell find docs/r*/td* -name 'td*.md' ! -name '*.gen.md' 2>/dev/null)
TD_PDFS = $(patsubst docs/%,$(OUTPUT_DIR)/%,$(TD_SOURCES:.md=.pdf))

# ==============================================================================
# Catalogue des TD : toutes les pages publiées dans les dépôts étudiants
# ==============================================================================
# Une entrée par page, champs séparés par « : » :
#   page      nom des cibles : web-<page>, verify-web-<page>, publish-web-<page>…
#   sujet     dossier du TD sous docs/ (<ressource>/tdN)
#   dépôt     <organisation>/<dépôt> GitHub où la page est publiée
#   variable  variable qui reçoit le chemin du clone : make publish-web-<page> <variable>=…
#   nature    SQL (appli SQL), algèbre (appli algèbre), accueil (TD2), PDF (page « PDF seul »)
#   base      base de docs/shared/data/ (pages SQL seulement, « - » sinon)
# L'ordre est celui de la publication. Les workflows lisent ce catalogue :
# matrice de web-td.yml (make -s list-web-tds), boucle de publish-web-td.yml
# (make -s list-publish). Les TD de nature SQL ont toutes leurs cibles (PDF et web)
# produites par le modèle td-sql ; les autres ont leurs cibles écrites plus bas.
CATALOGUE = \
	td6:r1.05/td6:IUTInfoAix-R105/TD6:WEB_TD6_REPO:SQL:airbase \
	td7:r1.05/td7:IUTInfoAix-R105/TD7:WEB_TD7_REPO:SQL:voyages \
	td1-algebre:r1.05/td1:IUTInfoAix-R105/TD1:WEB_TD1_ALGEBRE_REPO:algèbre:- \
	td2-airbase:r1.05/td2:IUTInfoAix-R105/TD2:WEB_TD2_REPO:algèbre:- \
	td2-immobilier:r1.05/td2:IUTInfoAix-R105/TD2:WEB_TD2_REPO:algèbre:- \
	td2-accueil:r1.05/td2:IUTInfoAix-R105/TD2:WEB_TD2_REPO:accueil:- \
	td3:r1.05/td3:IUTInfoAix-R105/TD3:WEB_TD3_REPO:PDF:- \
	td4:r1.05/td4:IUTInfoAix-R105/TD4:WEB_TD4_REPO:PDF:- \
	td5:r1.05/td5:IUTInfoAix-R105/TD5:WEB_TD5_REPO:PDF:- \
	r206-td1:r2.06/td1:IUTInfoAix-R206/TD1:WEB_R206_TD1_REPO:SQL:voyages \
	r206-td2:r2.06/td2:IUTInfoAix-R206/TD2:WEB_R206_TD2_REPO:SQL:voyages \
	r206-td3:r2.06/td3:IUTInfoAix-R206/TD3:WEB_R206_TD3_REPO:SQL:gestion-pedagogique \
	r206-td4:r2.06/td4:IUTInfoAix-R206/TD4:WEB_R206_TD4_REPO:SQL:questionnaire \
	r206-td5:r2.06/td5:IUTInfoAix-R206/TD5:WEB_R206_TD5_REPO:SQL:gestion-pedagogique \
	r206-td6:r2.06/td6:IUTInfoAix-R206/TD6:WEB_R206_TD6_REPO:SQL:gestion-pedagogique

# Lecture du catalogue : $(call cat-field,<entrée>,<n° du champ>)
cat-field = $(word $(2),$(subst :, ,$(1)))
cat-entries = $(foreach e,$(CATALOGUE),$(if $(filter $(1),$(call cat-field,$(e),5)),$(e)))
# Pages vérifiées par la CI (applis SQL et algèbre) ; dossiers des TD à appli SQL
WEB_PAGES = $(foreach e,$(call cat-entries,SQL algèbre),$(call cat-field,$(e),1))
SQL_TDS = $(foreach e,$(call cat-entries,SQL),$(call cat-field,$(e),2))
# Tous les TD du catalogue (r1.05/td1 … r2.06/td6), chacun une fois
CATALOGUE_TDS = $(sort $(foreach e,$(CATALOGUE),$(call cat-field,$(e),2)))

empty :=
space := $(empty) $(empty)
comma := ,

# Corrections PDF (générées depuis le SQL annoté) et corrigés enseignant (avec
# remarques @remark_teacher, TD à appli SQL seulement)
td-pdf = $(foreach t,$(2),$(OUTPUT_DIR)/$(t)/$(notdir $(t))$(1).pdf)
R105_CORRECTION_PDFS = $(call td-pdf,-correction,$(filter r1.05/%,$(CATALOGUE_TDS)))
R206_CORRECTION_PDFS = $(call td-pdf,-correction,$(filter r2.06/%,$(CATALOGUE_TDS)))
R105_TEACHER_PDFS = $(call td-pdf,-teacher,$(filter r1.05/%,$(SQL_TDS)))
R206_TEACHER_PDFS = $(call td-pdf,-teacher,$(filter r2.06/%,$(SQL_TDS)))

# Compilation Pandoc d'un document de docs/ en PDF, commune à tous les TD et au guide :
#   $(call pandoc-pdf,<dossier sous docs/>,<source Markdown>,<ressources en plus>,<options>)
# La commande est lancée depuis le dossier du document ; pandoc-up donne le chemin
# qui remonte à la racine (« ../../../ » pour r1.05/td1, « ../../ » pour shared).
pandoc-up = $(subst $(space),,$(foreach d,docs $(subst /, ,$(1)),../))
PDF_DEPS = $(TEMPLATE_DIR)/template.tex $(FILTER_DIR)/custom-styles.lua

define pandoc-pdf
@mkdir -p $(@D)
cd docs/$(1) && $(PANDOC) \
	--from markdown+footnotes+definition_lists+fenced_divs+bracketed_spans \
	--pdf-engine=pdflatex \
	--pdf-engine-opt=-shell-escape \
	--template=$(call pandoc-up,$(1))$(TEMPLATE_DIR)/template.tex \
	--lua-filter=$(call pandoc-up,$(1))$(FILTER_DIR)/custom-styles.lua \
	--resource-path=.:$(call pandoc-up,$(1))$(TEMPLATE_DIR)$(3) \
	--variable=license-badge:$(call pandoc-up,$(1))$(TEMPLATE_DIR)/cc-by-nc-sa \
	--variable=version:$(GIT_VERSION) \
	$(4) $(2) \
	-o $(call pandoc-up,$(1))$@
endef

# Aide des cibles produites par un modèle (make help les ajoute à celles écrites
# avec « ## ») : $(call help-entry,<cible>,<texte>)
HELP_GENERATED =
help-entry = $(eval HELP_GENERATED += $(1))$(eval HELP.$(1) = $(2))

.PHONY: all clean r105 r206 r105-corrections r206-corrections teacher guide \
	test-sql-postgresql-local test-sql-postgresql-docker \
	test-sql-sqlite-local    test-sql-sqlite-docker    \
	test-sql-oracle-local    test-sql-oracle-docker    \
	test-sql-local test-sql-docker \
	verify-oracle-parity-local verify-oracle-parity-docker \
	verify-oracle-scripts-local verify-oracle-scripts-docker \
	verify-oracle-session-local verify-oracle-session-docker \
	verify-oracle-students-local verify-oracle-students-docker \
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
	@$(foreach t,$(HELP_GENERATED),printf '\033[36m%-30s\033[0m %s\n' '$(t)' '$(HELP.$(t))';)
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
# Modèle td-sql : tout ce que produit un TD à appli SQL du catalogue
# ==============================================================================
# R1.05 TD6–TD7 et R2.06 TD1–TD6. Les questions sont les commentaires du corrigé
# SQL annoté (docs/<sujet>/tdN-correction.sql), injectés dans tdN.md.
#   - figures : chaque docs/<sujet>/figures/*.tex (TikZ) compilé en PDF ;
#   - sujet, corrigé et corrigé enseignant : tdN.gen.md, tdN-correction.gen.md,
#     tdN-teacher.gen.md puis les trois PDF ;
#   - pages web : web-, verify-web-, serve-web- et publish-web-<page>.
# R2.06 : le @title du corrigé est l'intitulé d'une partie (« Requêtes avec SQL »),
# le titre de la page vient donc du sujet ; --allow-multiple-hashes tolère l'ordre
# des colonnes entre variantes (corrigés ciblés Oracle) ; les questions LDD/LCT sont
# rendues « énoncé seul » ou en session simulée (TD1, TD6). Un docs/<sujet>/web-td.json
# présent est passé en --manifest (requêtes Oracle-only non évaluables, R2.06 TD5).
web-sql-opts = $(if $(filter r2.06/%,$(1)),--title "$(call subject-title,docs/$(1)/$(notdir $(1)).md)" --allow-multiple-hashes) \
	$(if $(wildcard docs/$(1)/web-td.json),--manifest docs/$(1)/web-td.json)
td-name = $(subst td,TD,$(notdir $(1)))
res-name = $(subst r,R,$(patsubst %/,%,$(dir $(1))))
r105 = $(filter r1.05/%,$(1))

# $(call td-sql,<page>,<sujet>,<tdN>,<variable du dépôt>,<base>)
define td-sql
FIGURES.$(2) := $$(patsubst %.tex,%.pdf,$$(wildcard docs/$(2)/figures/*.tex))
ifneq ($$(FIGURES.$(2)),)
$$(FIGURES.$(2)): docs/$(2)/figures/%.pdf: docs/$(2)/figures/%.tex
	cd docs/$(2)/figures && TEXINPUTS="$$(CURDIR)/$$(TEMPLATE_DIR):" $$(PDFLATEX) -interaction=nonstopmode $$*.tex
endif

docs/$(2)/$(3).gen.md docs/$(2)/$(3)-correction.gen.md docs/$(2)/$(3)-teacher.gen.md: docs/$(2)/%.gen.md: docs/$(2)/$(3).md docs/$(2)/$(3)-correction.sql scripts/generate-questions.py
	$$(PYTHON) scripts/generate-questions.py --mode $$(if $$(filter $(3),$$*),subject,$$(patsubst $(3)-%,%,$$*)) --template $$< --output $$@ $$(word 2,$$^)

$$(OUTPUT_DIR)/$(2)/$(3).pdf $$(OUTPUT_DIR)/$(2)/$(3)-correction.pdf $$(OUTPUT_DIR)/$(2)/$(3)-teacher.pdf: $$(OUTPUT_DIR)/$(2)/%.pdf: docs/$(2)/%.gen.md $$(PDF_DEPS) $$(FIGURES.$(2))
	$$(call pandoc-pdf,$(2),$$*.gen.md,:figures,--number-sections)

.PHONY: web-$(1) verify-web-$(1) serve-web-$(1) publish-web-$(1)

web-$(1):
	$$(PYTHON) scripts/generate-web-td.py docs/$(2)/$(3)-correction.sql \
		--data-dir docs/shared/data/$(5) \
		--output $$(OUTPUT_DIR)/web/$(1) --verify-out $$(OUTPUT_DIR)/web-verify/$(1) \
		--td-id $(subst /,-,$(2)) --td-label "$(call res-name,$(2)) - $(call td-name,$(2))" --template-dir $$(WEB_TD_TEMPLATE) \
		$$(call web-sql-opts,$(2)) $$(call pdf-arg,$$(OUTPUT_DIR)/$(2)/$(3).pdf)

verify-web-$(1): web-$(1)
	$$(NODE) scripts/verify-web-td.mjs $$(OUTPUT_DIR)/web/$(1) $$(OUTPUT_DIR)/web-verify/$(1)

serve-web-$(1): web-$(1)
$(if $(call r105,$(2)),	@echo "→ http://localhost:8000  (Ctrl-C pour arrêter)")
	@cd $$(OUTPUT_DIR)/web/$(1) && $$(PYTHON) -m http.server 8000

publish-web-$(1): verify-web-$(1)
	@if [ -z "$$($(4))" ]; then echo "Erreur : définissez $(4)=chemin$(if $(call r105,$(2)),/vers/depot)"; exit 1; fi
	scripts/publish-web-td.sh $$(OUTPUT_DIR)/web/$(1) $$($(4))
endef

# Aide des cibles de td-sql (libellés de R1.05 et de R2.06 repris tels quels)
define td-sql-help
$(call help-entry,web-$(1),Génère le site web du $(call td-name,$(2)) $(call res-name,$(2)) (output/web/$(1)))
$(call help-entry,verify-web-$(1),Rejoue les corrigés dans le site généré pour $(if $(call r105,$(2)),toutes les questions du $(call td-name,$(2)),le $(call td-name,$(2)) $(call res-name,$(2))))
$(call help-entry,serve-web-$(1),Sert $(if $(call r105,$(2)),le site du $(call td-name,$(2)),le $(call td-name,$(2)) $(call res-name,$(2))) en local (http://localhost:8000))
$(call help-entry,publish-web-$(1),Publie $(if $(call r105,$(2)),le site du $(call td-name,$(2)) dans le dépôt étudiant,le $(call td-name,$(2)) $(call res-name,$(2))) ($(4)=chemin))
endef

$(foreach e,$(call cat-entries,SQL),$(eval $(call td-sql,$(call cat-field,$(e),1),$(call cat-field,$(e),2),$(notdir $(call cat-field,$(e),2)),$(call cat-field,$(e),4),$(call cat-field,$(e),6))))
$(foreach e,$(call cat-entries,SQL),$(call td-sql-help,$(call cat-field,$(e),1),$(call cat-field,$(e),2),,$(call cat-field,$(e),4)))

# ==============================================================================
# R1.05 - TD1 à TD5 (sujets rédigés en Markdown, sans corrigé SQL annoté)
# ==============================================================================
# TD6 et TD7 sont produits par le modèle td-sql (catalogue en tête de fichier).

# --- TD1 : L'algèbre relationnelle ---

$(OUTPUT_DIR)/r1.05/td1/td1.pdf: docs/r1.05/td1/td1.md $(PDF_DEPS)
	$(call pandoc-pdf,r1.05/td1,td1.md,,--number-sections)

$(OUTPUT_DIR)/r1.05/td1/td1-correction.pdf: docs/r1.05/td1/td1-correction.md $(PDF_DEPS)
	$(call pandoc-pdf,r1.05/td1,td1-correction.md,,--number-sections)

# --- TD2 : Concepts relationnels et langage algébrique ---

$(OUTPUT_DIR)/r1.05/td2/td2.pdf: docs/r1.05/td2/td2.md $(PDF_DEPS)
	$(call pandoc-pdf,r1.05/td2,td2.md)

$(OUTPUT_DIR)/r1.05/td2/td2-correction.pdf: docs/r1.05/td2/td2-correction.md $(PDF_DEPS)
	$(call pandoc-pdf,r1.05/td2,td2-correction.md)

# --- TD3 : Dépendances fonctionnelles et normalisation ---

$(OUTPUT_DIR)/r1.05/td3/td3.pdf: docs/r1.05/td3/td3.md $(PDF_DEPS)
	$(call pandoc-pdf,r1.05/td3,td3.md)

$(OUTPUT_DIR)/r1.05/td3/td3-correction.pdf: docs/r1.05/td3/td3-correction.md $(PDF_DEPS)
	$(call pandoc-pdf,r1.05/td3,td3-correction.md)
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

$(OUTPUT_DIR)/r1.05/td4/td4.pdf: docs/r1.05/td4/td4.md $(PDF_DEPS) $(R105_TD4_FIGURES)
	$(call pandoc-pdf,r1.05/td4,td4.md,:figures)

$(OUTPUT_DIR)/r1.05/td4/td4-correction.pdf: docs/r1.05/td4/td4-correction.md $(PDF_DEPS) $(R105_TD4_FIGURES) $(R105_TD4_CORRECTION_FIGURES)
	$(call pandoc-pdf,r1.05/td4,td4-correction.md,:figures)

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

$(OUTPUT_DIR)/r1.05/td5/td5-correction.pdf: docs/r1.05/td5/td5-correction.md $(PDF_DEPS) $(R105_TD5_CORRECTION_FIGURES)
	$(call pandoc-pdf,r1.05/td5,td5-correction.md,:figures)

$(OUTPUT_DIR)/r1.05/td5/td5.pdf: docs/r1.05/td5/td5.md $(PDF_DEPS)
	$(call pandoc-pdf,r1.05/td5,td5.md)

# ==============================================================================
# Guide de bonnes pratiques SQL
# ==============================================================================

guide: $(OUTPUT_DIR)/guide-bonnes-pratiques-sql.pdf ## Compile le guide de bonnes pratiques SQL

$(OUTPUT_DIR)/guide-bonnes-pratiques-sql.pdf: docs/shared/guide-bonnes-pratiques-sql.md $(PDF_DEPS)
	$(call pandoc-pdf,shared,guide-bonnes-pratiques-sql.md,,--number-sections)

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

# Session simulée (LDD, LMD, transactions, dictionnaire) : templates/web-td/js/oracle-session.js.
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

verify-oracle-students-local: ## Joue les réponses d'étudiants (scripts/oracle-students) sous Oracle et dans la page
	@if [ -z "$$ORACLE_DOCKER_CONTAINER" ]; then \
		command -v sqlplus > /dev/null 2>&1 || { echo "Erreur : sqlplus n'est pas installé."; exit 1; }; \
	fi; \
	$(PYTHON) scripts/verify-oracle-students.py $(if $(TD),--td "$(TD)")

verify-oracle-students-docker: ## Joue les réponses d'étudiants sous Oracle (conteneur Oracle Free) et dans la page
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
	$(PYTHON) scripts/verify-oracle-students.py $(if $(TD),--td "$(TD)")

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

# Tests sans site généré ni SGBD : tous les scripts/test-*.mjs et test-*.py, sauf ceux qui
# prennent un site (matrice de web-td.yml, bacs à sable) ou un SGBD (test-sql.yml). Un
# nouveau test est lancé par la CI et en local sans rien ajouter ici.
TESTS_SITE = test-sheet.mjs test-evaluator.mjs test-session-grading.mjs test-bac-a-sable.mjs test-sql.py
TESTS_UNIT = $(filter-out $(addprefix scripts/,$(TESTS_SITE)),$(sort $(wildcard scripts/test-*.mjs scripts/test-*.py)))

.PHONY: test-unit
test-unit: ## Lance les tests sans site ni SGBD (ceux que la CI lance avant la matrice)
	@failed=""; for t in $(TESTS_UNIT); do \
		echo "── $$t"; \
		case $$t in *.mjs) $(NODE) $$t ;; *.py) $(PYTHON) $$t ;; esac || failed="$$failed $$t"; \
	done; \
	if [ -n "$$failed" ]; then echo "✗ en échec :$$failed"; exit 1; fi; \
	echo "✓ $(words $(TESTS_UNIT)) tests sans site : tous réussis"

# PDF sujets consommés par les pages web (copiés dans le site + lien « Ouvrir le sujet »).
# Absents en local (non compilés) → --pdf omis via $(wildcard), la page est générée sans
# lien (dégradation propre). En CI, l'artefact « td-pdfs » de build.yml les fournit.
WEB_TD1_ALGEBRE_PDF  = $(OUTPUT_DIR)/r1.05/td1/td1.pdf
WEB_TD2_PDF          = $(OUTPUT_DIR)/r1.05/td2/td2.pdf
pdf-arg = $(if $(wildcard $(1)),--pdf $(1),)
# Titre d'un sujet (« title: "TD6 : Vues, tables système et rappels SQL" » → texte après « : »),
# pour les pages dont le @title du corrigé est l'intitulé d'une partie (R2.06 : « Requêtes avec SQL »).
subject-title = $(shell sed -n 's/^title: "TD[0-9]* : \(.*\)"$$/\1/p' $(1))

web-td1-algebre: ## Génère le site web d'algèbre du TD1 R1.05 (output/web/td1-algebre)
	$(PYTHON) scripts/generate-web-td-algebra.py docs/r1.05/td1/td1-correction.md \
		--data-dir docs/shared/data/airbase \
		--output $(OUTPUT_DIR)/web/td1-algebre --verify-out $(OUTPUT_DIR)/web-verify/td1-algebre \
		--td-id r1.05-td1-algebre --td-label "R1.05 - TD1 (algèbre)" \
		--title "L'algèbre relationnelle" \
		--manifest docs/r1.05/td1/web-td.json --template-dir $(WEB_TD_TEMPLATE) \
		$(call pdf-arg,$(WEB_TD1_ALGEBRE_PDF))

verify-web-td1-algebre: web-td1-algebre ## Rejoue les corrigés dans le site généré pour le TD1 algèbre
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

verify-web-td2-immobilier: web-td2-immobilier ## Rejoue les corrigés dans le site généré pour le TD2 immobilier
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

verify-web-td2-airbase: web-td2-airbase ## Rejoue les corrigés dans le site généré pour le TD2 Airbase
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
# Pages web R2.06
# ==============================================================================
# Les six TD de R2.06 ont une appli SQL : leurs cibles web-r206-tdN, verify-, serve-
# et publish- viennent du modèle td-sql (catalogue en tête de fichier).

# ==============================================================================
# Bacs à sable (essais libres, sans question) : base du CM2 en algèbre, du CM5 en SQL
# ==============================================================================

# Catalogue des bacs à sable, une entrée par dépôt BacASable, champs séparés par « : » :
#   res       suffixe des cibles : bac-a-sable-<res>, verify-, serve-, publish-
#   module    libellé du module (R1.05) ; l'identifiant (stockage local) en est tiré : r1.05-bac-a-sable
#   mode      algebra ou sql (le titre de la page en découle)
#   base      base de docs/shared/data/ (oracle.sql)
#   dépôt     <organisation>/<dépôt> GitHub
#   variable  variable qui reçoit le chemin du clone : make publish-bac-a-sable-<res> <variable>=…
# Les workflows le lisent : matrice de web-td.yml (make -s list-bacs-json), publication
# (make -s list-bacs).
BACS = \
	r105:R1.05:algebra:cm2-etudiants:IUTInfoAix-R105/BacASable:BAC_R105_REPO \
	r206:R2.06:sql:cm5-conventions:IUTInfoAix-R206/BacASable:BAC_R206_REPO

bac-title = $(if $(filter algebra,$(1)),Algèbre relationnelle,SQL)

# $(call bac-a-sable,<res>,<module>,<mode>,<base>,<variable>)
define bac-a-sable
.PHONY: bac-a-sable-$(1) verify-bac-a-sable-$(1) serve-bac-a-sable-$(1) publish-bac-a-sable-$(1)

bac-a-sable-$(1):
	$$(PYTHON) scripts/generate-bac-a-sable.py --mode $(3) \
		--id $(subst R,r,$(2))-bac-a-sable --label "$(2) - Bac à sable" --title "$(call bac-title,$(3))" \
		--data docs/shared/data/$(4)/oracle.sql --output $$(OUTPUT_DIR)/web/bac-a-sable-$(1)

verify-bac-a-sable-$(1): bac-a-sable-$(1)
	$$(NODE) scripts/test-bac-a-sable.mjs $$(OUTPUT_DIR)/web/bac-a-sable-$(1)

serve-bac-a-sable-$(1): bac-a-sable-$(1)
	@cd $$(OUTPUT_DIR)/web/bac-a-sable-$(1) && $$(PYTHON) -m http.server 8000

publish-bac-a-sable-$(1): verify-bac-a-sable-$(1)
	@if [ -z "$$($(5))" ]; then echo "Erreur : définissez $(5)=chemin"; exit 1; fi
	scripts/publish-web-td.sh $$(OUTPUT_DIR)/web/bac-a-sable-$(1) $$($(5))
endef

define bac-a-sable-help
$(call help-entry,bac-a-sable-$(1),Génère le bac à sable $(2) (output/web/bac-a-sable-$(1)))
$(call help-entry,verify-bac-a-sable-$(1),Teste le bac à sable $(2))
$(call help-entry,serve-bac-a-sable-$(1),Sert le bac à sable $(2) en local (http://localhost:8000))
$(call help-entry,publish-bac-a-sable-$(1),Publie le bac à sable $(2) ($(3)=chemin))
endef

$(foreach e,$(BACS),$(eval $(call bac-a-sable,$(call cat-field,$(e),1),$(call cat-field,$(e),2),$(call cat-field,$(e),3),$(call cat-field,$(e),4),$(call cat-field,$(e),6))))
$(foreach e,$(BACS),$(call bac-a-sable-help,$(call cat-field,$(e),1),$(call cat-field,$(e),2),$(call cat-field,$(e),6)))

# ==============================================================================
# Catalogue pour les workflows
# ==============================================================================
# Sans « ## » : ces cibles servent à la CI, pas à la saisie.
.PHONY: list-web-tds list-publish list-bacs list-bacs-json

# Pages vérifiées par web-td.yml (matrice), en JSON : ["td6","td7",…]
list-web-tds:
	@echo '[$(subst $(space),$(comma),$(patsubst %,"%",$(WEB_PAGES)))]'

# Bacs à sable vérifiés par web-td.yml (matrice), en JSON : ["r105","r206"]
list-bacs-json:
	@echo '[$(subst $(space),$(comma),$(foreach e,$(BACS),"$(call cat-field,$(e),1)"))]'

# Une ligne par bac à sable : <organisation> <dépôt> <cible> <variable> <module>
list-bacs:
	@$(foreach e,$(BACS),echo '$(subst /, ,$(call cat-field,$(e),5)) publish-bac-a-sable-$(call cat-field,$(e),1) $(call cat-field,$(e),6) $(call cat-field,$(e),2)';)

# Une ligne par page, dans l'ordre de publication :
#   <organisation> <dépôt> <cible> <variable> <libellé>
list-publish:
	@$(foreach e,$(CATALOGUE),echo '$(subst /, ,$(call cat-field,$(e),3)) publish-web-$(call cat-field,$(e),1) $(call cat-field,$(e),4) $(call cat-field,$(e),1) ($(call cat-field,$(e),5))';)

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
