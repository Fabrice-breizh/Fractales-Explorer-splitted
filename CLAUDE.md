# Explorateur de fractales — consignes pour Claude

## Communication
- Réponds en **français**, en **tutoyant**. Sois concis : résultat, ce qui a été testé, limites éventuelles.
- **Économise les tokens** : le code fait ~900 Ko / ~11 000 lignes. Ne lis jamais un fichier en entier
  (surtout `10-thumbs.js`, `13-i18n.js` et `vendor/decimal.js`, aux lignes énormes).
  Repère avec `grep -n` dans `src/` (noms ci-dessous), puis lis des plages courtes (`sed -n 'a,bp'`, tronqué avec `cut -c1-200`).
  Les numéros de ligne bougent à chaque modification : cherche par nom, pas par numéro.
- Petite demande claire → fais-la directement. Grosse fonctionnalité → analyse d'abord les risques et les
  décisions à prendre, et demande avant de coder (l'utilisateur préfère renoncer plutôt que multiplier les allers-retours).
- Dis honnêtement ce qui n'a pas pu être vérifié (rendu visuel, fluidité, vrai GPU, Safari/iPhone…).

## Le projet
- **Un seul fichier** : `fractal-explorer.html`. C'est une exigence forte : la page doit fonctionner **hors ligne**,
  téléchargée telle quelle (bouton « Télécharger »). Aucune dépendance externe, aucun CDN, aucune requête réseau.
- WebGL2, 2D + 3D, ~46 fractales, 6 langues (en, fr, es, zh, hi, ar — l'arabe est RTL).
- Ordre du fichier : `<style>` (CSS) → balisage → `<script>` decimal.js (inline, **ne pas modifier**) → grand `<script>` principal.
- Version affichée dans le pied de page : `APP_VERSION='AAAA.MM.JJ'` (`src/js/01-render-2d.js`), mise à jour par `/livrer`.
- Le code et ses commentaires sont en anglais ; garde-les (pas de minification du fichier de travail).

## Sources et assemblage (obligatoire)
- **On ne modifie que `src/`.** `fractal-explorer.html` est **généré** : ne jamais l'éditer à la main
  (toute retouche serait écrasée au prochain assemblage).
- **Après chaque modification de `src/`, lancer `node build.js`**, puis tester le fichier assemblé (`/tester`).
  Commiter `src/` **et** `fractal-explorer.html` ensemble.
- `src/index.html` : squelette (head, balisage) avec des marqueurs `<!-- @include chemin -->` remplacés par le
  contenu du fichier (moins un saut de ligne final). L'ordre des marqueurs = l'ordre dans le fichier assemblé.
- `src/css/main.css`, `src/css/overlay-panels.css` (2ᵉ `<style id="overlayPanelsCss">`), `src/vendor/decimal.js`.
- `src/js/NN-*.js` : le script principal découpé, **une seule portée globale** (simple concaténation, pas de modules).
  L'ordre compte (déclarations `const`/`let` utilisées par les fichiers suivants). Un nouveau fichier JS
  doit être ajouté comme marqueur dans `src/index.html`. Couper/déplacer du code uniquement entre déclarations de premier niveau.

## Repères dans le code (à chercher avec grep dans `src/`)
| Sujet | Noms | Fichier (`src/js/` sauf mention) |
|---|---|---|
| Catalogue | `const FRACTALS=`, `FRACTAL_DEFAULTS`, `TYPE_STYLE`, `fractMeta`, `isCpuFractal`, `isFractal3D` | `02-state-config.js` (`FRACTALS`, `FRACTAL_DEFAULTS`) ; `05-engine.js` (`TYPE_STYLE`, `fractMeta`, `isCpuFractal`, `isFractal3D`) |
| État, liens, favoris | `state`, `applyState`, `snapshot`, `resetView`, `URL_STATE_DEFAULTS`, `URL_ALIAS_TO_KEY`, `sanitizeStatePatch` | `02-state-config.js` (`state`, `Scheduler`, `Actions`, profils de perf) ; `06-url-state.js` (snapshot, URL, `applyState`) ; `07-render-cpu-workers.js` (`resetView`) ; `09-share-favorites-ui.js` (partage, favoris) |
| Rendu 2D GPU | `stdSource`, `STD_UNIFORMS`, `setEffU`, `ptSource` (perturbation), `const BLA`, `const AA` | `01-render-2d.js` (shaders, AA, BLA) ; `07-render-cpu-workers.js` (`setEffU`, `render`) |
| Zoom profond | `const perturb` (`requestBuild`, `maybeRebuild`, `ensureFresh`, `pin`), `usePerturb`, `getZoomCapForCurrentFractal`, `SAFE_MAX_ZOOM` | `01-render-2d.js` (`perturb`) ; `05-engine.js` (`usePerturb`, `getZoomCapForCurrentFractal`) ; `02-state-config.js` (`SAFE_MAX_ZOOM`) |
| Itérations | `currentIter`, `autoIter` | `05-engine.js` |
| Navigation | `Actions.zoomAt` / `zoomAt(world`, `HoldZoom` (clic maintenu), `zoomAnchor`, `positionZoomAnchorAtCenter`, `setupZoomBar`, `historyStack`, `redoStack` | `02-state-config.js` (`Actions`, `historyStack`) ; `12-zoom-hud.js` (`zoomAnchor`, `setupZoomBar`) ; `15-bindings.js` (`HoldZoom`) ; `07-render-cpu-workers.js` (`redoStack`) |
| CPU / workers | `buddhaWorkerMain`, `drawBuddhabrotBuffer`, `buddhaSampleCap`, `renderAttractorToCtx`, `createAttractorWorker`, `ATTR_DEFAULTS` | `07-render-cpu-workers.js` ; `02-state-config.js` (`ATTR_DEFAULTS`) |
| Export | `exportPNG`, `ExportProgress` | `08-export.js` |
| Accueil, galerie | `EMBEDDED_THUMBS` (WebP base64), `Thumbs`, `buildHomeStrip`, `buildGallery`, `MINI_DESTINATIONS` (animation), `openSplash` | `10-thumbs.js` (`EMBEDDED_THUMBS`) ; `11-gallery.js` ; `04-home.js` (mini-canvas d'accueil) ; `15-bindings.js` (`openSplash`) |
| Visites | `TOUR_STEPS` (visite guidée), `GUIDE_TOUR_STEPS` (guide de l'interface) | `16-tour.js` ; `14-interface-guide.js` |
| Interface | `MiniMap`, `Immersive` (plein écran), menu favoris `favPop` | `09-share-favorites-ui.js` ; `15-bindings.js` (`setupBindings`, modales) ; `03-dom-startup.js` (`$`, démarrage) ; `18-boot.js` (PWA, `bootApp()`, volets) |
| 3D | `FS3D`, `state3d`, `r3Uniforms`, `U3D_NAMES`, `enterMode3D` | `17-3d.js` ; `05-engine.js` (`enterMode3D`) |
| Traductions | `const I18N=`, `LOCALE_PATCHES`, `mergeLocale`, `applyTranslations`, `setLocale` | `13-i18n.js` ; `14-interface-guide.js` (`setLocale`) |
| Styles, balisage | CSS, HTML statique (`data-i18n`…) | `src/css/*.css`, `src/index.html` |

Pour retrouver un nom : `grep -n 'nom' src/js/*.js`.

## Traductions (obligatoire)
- Anglais dans `I18N.en`, les 5 autres langues dans `LOCALE_PATCHES` (fusionnées par `mergeLocale`).
  Sections : `ui`, `x` (`ux('clé')`), `d3`, `guide`, `fractals` (`id:['Nom','Description']`), `tour`, `palettes`…
- Textes statiques : attributs `data-i18n`, `data-i18n-title`, `data-i18n-aria-label`, gabarits `"{x.clé}"`.
- **Tout nouveau texte visible doit exister dans les 6 langues** (nouvelle fractale : voir `/ajouter-fractale`). Les ajouts récents sont regroupés dans de petits
  blocs juste après `mergeLocale` (ex. « Hold-to-zoom labels », « Attractor parameter controls ») : suis ce modèle.

## Pièges connus (leçons apprises, ne pas réintroduire)
- **Précision en zoom profond** : les centres sont des `Decimal` (64 chiffres). Nouveau centre d'un zoom :
  `w + g·(c − w)`, **jamais** `g·c + (1−g)·w` (les deux facteurs arrondis ne somment pas à 1 → secousses au-delà de 10¹⁴).
  Ne jamais faire transiter un centre par `Number` en zoom profond.
- **Orbite de référence** : pour un mouvement continu vers un point, l'ancrer sur ce point (`perturb.pin`),
  sinon elle sort de portée et l'image saute.
- **Itérations pendant une interaction** : en perturbation (et zoom maintenu), `currentIter` garde toutes les
  itérations ; c'est la résolution qui baisse. Les couper crée des zones fausses qui clignotent.
- Les couleurs ne dépendent pas de `maxIter` : garder cette propriété.
- **Ne jamais nommer une variable `D`** : c'est la classe Decimal.
- **Workers** construits avec `Function.toString()` : les fonctions qu'ils utilisent (`renderAttractorToCtx`,
  `drawBuddhabrotBuffer`, `builtinPalColor`, `viewBounds2D`…) doivent rester autonomes (pas de dépendance à des globales de la page).
- `historyStack.push` est surchargé pour vider `redoStack` ; pour un ajout interne qui ne doit pas le vider,
  utiliser `Array.prototype.push.call(historyStack, …)`.
- **Mise en page** : ≥ 1001 px, volet droit permanent et image à sa gauche ; la barre du haut est pleine,
  vérifier qu'aucun ajout ne chevauche le titre entre 1001 et 1280 px. Téléphone : 390 px de large.
- Buddhabrot : arrêt à ~200 trajectoires/pixel (`buddhaSampleCap`) et courbe de tons stabilisée — valeurs calibrées, ne pas changer sans mesure.

## Boîte à outils (à lister et à réutiliser)
Avant d'écrire un script jetable, regarde ce qui existe : `ls tools/ tests/` (détails des outils : `tools/README.md`). Chaque script décrit son usage en tête de fichier.
| Script | Rôle |
|---|---|
| `node build.js [--check]` | Assemble `src/` → `fractal-explorer.html` ; `--check` signale un fichier périmé |
| `node tools/check-syntax.js [fichier]` | Contrôle syntaxique (acorn) des `<script>` inline du fichier assemblé |
| `node tools/lint.js` | Syntaxe du script principal + identifiants utilisés mais jamais déclarés (`Event` : faux positif connu) |
| `node tools/deadcode.js` | Rapport : fonctions et variables jamais utilisées (pistes à vérifier avant suppression) |
| `node tools/css-unused.js` | Rapport : règles CSS visant une classe ou un id absent de la page (pistes) |
| `node tools/thumbs.js [--ids=63,64] [--quality=50]` | **Modifie `src/`** : recalcule les vignettes WebP de `EMBEDDED_THUMBS`, puis `node build.js` |
| `node tests/smoke.js [--shots]` | Test de logique (Playwright, 640×400, page en `?test=1`, ~1 min) : aucune erreur page/console/réseau, bonne fractale, bon zoom, galerie complète, 3D qui démarre — sans attendre d'image finie ; captures dans `tests/shots/` (ignoré par git) |
| `node tests/i18n-check.js [--verbose]` | Node seul : chaque clé de `I18N.en` existe dans les 5 autres langues (blocs après `mergeLocale` compris), chaque fractale a nom + description, chaque clé utilisée par la page existe |

**Mode test `?test=1`** (`TEST_MODE`, `01-render-2d.js`) : coupe l'animation d'accueil, l'anticrénelage (`AA`), le raffinement
progressif 3D (premier niveau seulement) et les mesures de performance (benchmarks 2D/3D, `GpuTimer`). Sans le paramètre,
aucun effet. Tout script de test charge la page avec `?test=1`. Tout nouveau mécanisme coûteux (animation, raffinement,
mesure) doit être neutralisé de la même façon.

**Ce serveur n'a pas de carte graphique et seulement 2 cœurs : le rendu visuel, la fluidité et les performances ne se jugent pas ici.**
Les tests vérifient la logique. À chaque livraison, donne à l'utilisateur une **courte liste de choses à vérifier
lui-même** dans son navigateur (voir `/livrer`).

- Scripts ponctuels : dans le scratchpad, pas dans le projet. Un script qui resservira va dans `tools/` (outil) ou
  `tests/` (test), avec un en-tête d'usage, **et une ligne dans ce tableau**.
- Dépendances de dev : `npm i -D playwright acorn acorn-walk` puis `npx playwright install chromium` si besoin.

## Skills du projet (`.claude/skills/`)
- `/tester` : assemblage, syntaxe, traductions, test de logique, vérification ciblée et ses recettes Playwright.
- `/livrer` : date de version, assemblage, tests, résumé avec la liste de vérifications pour l'utilisateur, commit après validation.
- `/ajouter-fractale` : procédure complète d'ajout d'une fractale 2D.

## Organisation
- Une tâche par session. Après chaque modification de `src/` : `node build.js` puis `/tester`.
- Commit uniquement après validation de l'utilisateur, via `/livrer` (message court en français).

## Idées déjà écartées par l'utilisateur (ne pas les reproposer)
Voyage 3D à la première personne, export vidéo de plongée, aperçu de Julia au survol, affichage de l'orbite,
« finition visuelle » / comparaison 50-50 (proposition de GPT), minification du fichier de travail.
