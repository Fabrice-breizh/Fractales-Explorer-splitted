---
name: tester
description: Vérifie le fichier assemblé fractal-explorer.html — assemblage à jour, syntaxe, traductions, test de logique Playwright en mode test (?test=1). À utiliser après toute modification de src/ et avant de livrer.
argument-hint: "[ce qu'il faut vérifier en plus, ex. « zoom profond », « téléphone »]"
---

# Tester l'explorateur de fractales

Ce serveur n'a pas de carte graphique et seulement 2 cœurs : on teste la **logique** (état, erreurs, traductions),
pas l'image ni la fluidité. Réutilise les scripts de la boîte à outils (`tools/`, `tests/`) avant d'écrire du code jetable.

## 1. Contrôles de base (toujours, dans cet ordre)
```bash
node build.js                    # réassemble src/ → fractal-explorer.html
node tools/lint.js               # syntaxe + identifiants non déclarés (« Event » : faux positif connu)
node tests/i18n-check.js         # clés de traduction dans les 6 langues (Node seul, instantané)
node tests/smoke.js              # logique : erreurs, fractale, zoom, galerie, 3D (~1 min, 640×400, ?test=1)
```
- Code de sortie ≠ 0 = échec : lis la liste d'erreurs.
- `i18n-check` : les manques déjà présents avant ta modification ne sont pas de ton fait ; vérifie surtout
  que tu n'en ajoutes pas (compare le total par langue avec `git stash` si besoin). Tout nouveau texte : 6 langues.
- Une requête réseau externe est une faute : le fichier doit marcher hors ligne.
- `--shots` sur `smoke.js` seulement si une capture apporte quelque chose (mise en page) ; elle ne juge pas le rendu.

## 2. Vérification ciblée ($ARGUMENTS)
Si la modification touche autre chose que le parcours de `smoke.js`, écris un script Playwright **dans le scratchpad**
en partant de `tests/smoke.js` (lancement, `?test=1`, `addInitScript`, collecte d'erreurs, `step`/`expect`).
Vérifie l'état (`state`, `currentZoom()`, `historyStack`, DOM…) plutôt que des pixels, et n'attends pas d'image finie.
S'il resservira, range-le dans `tests/` et ajoute-le à la boîte à outils de CLAUDE.md.

Recettes :
- Toujours charger `fractal-explorer.html?test=1` (pas d'animation d'accueil, d'anticrénelage, de raffinement ni de benchmark).
- Lancement de Chrome : `--no-sandbox --use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`.
- Avant chargement : `hardwareConcurrency` et `deviceMemory` = 8 (sinon profil « safe » sans perturbation),
  `localStorage['fractal-interface-tour-seen-v3']='1'` (saute le guide de l'interface).
- Entrer dans l'explorateur : clic sur `#homeStrip [data-launch="0"]` (Mandelbrot).
- Fenêtre petite par défaut (640×400). Mise en page seulement si elle est concernée : 1400×850, 1280 et 1001
  (rien ne doit chevaucher le titre), téléphone 390×800 avec `hasTouch:true, isMobile:true`.
- Zoom profond / perturbation : vérifier par le calcul (dérive du centre, `perturb.canRender()`, `currentIter`).
- Nouveau texte : `setLocale('fr')`, `setLocale('ar')` (RTL) puis lire le DOM.

## 3. Ce qui ne se vérifie pas ici
Rendu visuel, fluidité, performances, qualité de la 3D, anticrénelage, vrai GPU, Safari/iPhone.
Prépare la liste de vérifications pour l'utilisateur (voir `/livrer`).

## Compte rendu
En français, court : ce qui a été lancé, résultat (OK / erreurs exactes), ce qui reste à vérifier par l'utilisateur.
