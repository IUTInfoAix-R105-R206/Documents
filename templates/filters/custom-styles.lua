-- filters/custom-styles.lua
-- Filtre Pandoc pour les styles personnalisés du cours

-- Fonction pour échapper les caractères spéciaux LaTeX
local function escape_latex(text)
  -- Échapper les caractères spéciaux LaTeX
  text = text:gsub("\\", "\\textbackslash{}")
  text = text:gsub("([#$%%&_{}])", "\\%1")
  text = text:gsub("~", "\\textasciitilde{}")
  text = text:gsub("%^", "\\textasciicircum{}")
  return text
end

-- Fonction utilitaire pour convertir le contenu d'un span en texte
-- Compatible avec toutes les versions de Pandoc
local function inlines_to_text(inlines)
  local text = pandoc.utils.stringify(inlines)
  return escape_latex(text)
end

-- Clef primaire composée : les attributs consécutifs [a]{.pk}, [*b#*]{.pkfk}
-- (séparés par « , ») sont soulignés d'un seul trait continu, virgules comprises.
local function pk_kind(el)
  if el and el.t == "Span" then
    if el.classes:includes("pk") then return "pk" end
    if el.classes:includes("pkfk") then return "pkfk" end
  end
  return nil
end

local function pk_attr(el)
  local content = inlines_to_text(el.content)
  if pk_kind(el) == "pkfk" then
    return "\\textit{" .. content .. "}"
  end
  return content
end

local function merge_composite_keys(inlines)
  local out = pandoc.Inlines({})
  local i, n = 1, #inlines
  while i <= n do
    if pk_kind(inlines[i]) then
      local parts = { pk_attr(inlines[i]) }
      local j = i
      while j + 3 <= n and inlines[j + 1].t == "Str" and inlines[j + 1].text == ","
          and inlines[j + 2].t == "Space" and pk_kind(inlines[j + 3]) do
        table.insert(parts, pk_attr(inlines[j + 3]))
        j = j + 3
      end
      if j > i then
        out:insert(pandoc.RawInline("latex",
          "\\underline{" .. table.concat(parts, ", ") .. "}"))
        i = j + 1
      else
        out:insert(inlines[i])
        i = i + 1
      end
    else
      out:insert(inlines[i])
      i = i + 1
    end
  end
  return out
end

-- Traitement des spans personnalisés
local function Span(el)
  -- Texte attendu (résultats en bleu italique)
  if el.classes:includes("expected") then
    local content = inlines_to_text(el.content)
    return pandoc.RawInline("latex",
      "\\expected{" .. content .. "}")
  end

  -- Clef primaire (souligné)
  if el.classes:includes("pk") then
    local content = inlines_to_text(el.content)
    return pandoc.RawInline("latex",
      "\\underline{" .. content .. "}")
  end

  -- Clef étrangère (italique)
  if el.classes:includes("fk") then
    local content = inlines_to_text(el.content)
    return pandoc.RawInline("latex",
      "\\textit{" .. content .. "}")
  end

  -- Clef primaire + étrangère (souligné + italique)
  if el.classes:includes("pkfk") then
    local content = inlines_to_text(el.content)
    return pandoc.RawInline("latex",
      "\\underline{\\textit{" .. content .. "}}")
  end

  return el
end

-- Traitement des divs personnalisés
local function Div(el)
  -- Bloc remarques
  if el.classes:includes("remarques") then
    local result = {}
    table.insert(result, pandoc.RawBlock("latex", "\\begin{remarques}"))
    for _, block in ipairs(el.content) do
      table.insert(result, block)
    end
    table.insert(result, pandoc.RawBlock("latex", "\\end{remarques}"))
    return result
  end

  -- Bloc remarques enseignant
  if el.classes:includes("remarques-enseignant") then
    local result = {}
    table.insert(result, pandoc.RawBlock("latex", "\\begin{remarques-enseignant}"))
    for _, block in ipairs(el.content) do
      table.insert(result, block)
    end
    table.insert(result, pandoc.RawBlock("latex", "\\end{remarques-enseignant}"))
    return result
  end

  -- Bloc schéma relationnel
  if el.classes:includes("schema-relationnel") then
    local result = {}
    table.insert(result, pandoc.RawBlock("latex", "\\begin{schema-relationnel}"))
    for _, block in ipairs(el.content) do
      table.insert(result, block)
    end
    table.insert(result, pandoc.RawBlock("latex", "\\end{schema-relationnel}"))
    return result
  end

  return el
end

-- Deux passes : la fusion des clefs composées doit voir les spans avant leur
-- conversion en LaTeX brut par Span.
return {
  { Inlines = merge_composite_keys },
  { Span = Span, Div = Div },
}
