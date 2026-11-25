---
name: ajouter-fractale
description: Ajoute une nouvelle fractale 2D au catalogue de l'explorateur (FRACTALS, formule shader ou CPU, traductions dans les 6 langues, vignette), puis la teste.
argument-hint: "<nom de la fractale et formule/idée>"
---

# Ajouter une fractale 2D : $ARGUMENTS

Ne lis jamais les fichiers en entier : `grep -n` puis plages courtes (`sed -n 'a,bp' | cut -c1-200`).
Prends comme modèle une fractale existante proche (même famille, même moteur) et suis ses traces avec grep.

## Avant de coder
Vérifie que la fractale n'existe pas déjà (`grep -n "name:'" src/js/02-state-config.js | cut -c1-160`).
Si la formule, le groupe ou le moteur (GPU ou CPU) sont ambigus, ou si la perturbation (zoom profond) devrait
la prendre en charge, pose la question avant de coder.

## Étapes
1. **Catalogue** (`src/js/02-state-config.js`) : entrée dans `const FRACTALS=` (id, name, group, desc, renderer)
   et dans `FRACTAL_DEFAULTS`. L'`id` (valeur de `state.ftype`) est explicite : prends un id **jamais utilisé**
   (`grep -o "{id:[0-9]*" src/js/02-state-config.js | sort -t: -k2 -n | tail -3`) et ne renumérote jamais
   l'existant (liens partagés et favoris en dépendent). La position dans le tableau fixe l'ordre d'affichage.
2. **Rendu** :
   - GPU : formule dans le shader `stdSource` (`src/js/01-render-2d.js`) ; vérifie `TYPE_STYLE`/`fractMeta`
     (`src/js/05-engine.js`) et `getZoomCapForCurrentFractal` (zoom maximal sans perturbation).
   - CPU : rendu dans `07-render-cpu-workers.js`, déclaration dans `isCpuFractal`, prise en charge par l'export
     (`08-export.js`). Les fonctions utilisées par les workers restent autonomes (`Function.toString()`).
   - Couleurs indépendantes de `maxIter`.
3. **Traductions** (`src/js/13-i18n.js`) : nom et description dans `I18N.en.fractals` et dans les 5 `LOCALE_PATCHES`
   (fr, es, zh, hi, ar), format `id:['Nom','Description']`.
4. **Vignette** : `node tools/thumbs.js --ids=<id>` calcule et insère l'entrée dans `EMBEDDED_THUMBS` (`10-thumbs.js`,
   lignes énormes : ne jamais l'afficher), puis `node build.js`. Sans vignette, elle est calculée à la volée.

## Vérifier
- `node build.js`, puis le skill `/tester` : `tests/i18n-check.js` doit trouver la nouvelle fractale traduite dans les
  5 langues, et `tests/smoke.js` vérifie que la galerie compte une carte par fractale.
- Script ciblé (scratchpad, page en `?test=1`) : ouvrir la galerie, cliquer la nouvelle carte, vérifier `state.ftype`,
  aucune erreur ; zoomer un peu ; passer en `fr` et en `ar`.
- L'aspect de la fractale ne se juge pas ici : mets-le en tête de la liste « À vérifier de ton côté ».
- Vérifie qu'un lien partagé (`snapshot`) rouvre bien la fractale.
