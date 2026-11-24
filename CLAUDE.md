# Explorateur de fractales — consignes pour Claude

## Communication
- Réponds en **français**, en **tutoyant**. Sois concis : résultat, ce qui a été testé, limites éventuelles.
- **Économise les tokens** : le fichier fait ~900 Ko / ~11 000 lignes. Ne le lis jamais en entier.
  Repère avec `grep -n` (noms ci-dessous), puis lis des plages courtes (`sed -n 'a,bp'`, tronqué avec `cut -c1-200`).
  Les numéros de ligne bougent à chaque modification : cherche par nom, pas par numéro.
- Petite demande claire → fais-la directement. Grosse fonctionnalité → analyse d'abord les risques et les
  décisions à prendre, et demande avant de coder (l'utilisateur préfère renoncer plutôt que multiplier les allers-retours).
- Dis honnêtement ce qui n'a pas pu être vérifié (fluidité, vrai GPU, Safari/iPhone…).

## Le projet
- **Un seul fichier** : `fractal-explorer.html`. C'est une exigence forte : la page doit fonctionner **hors ligne**,
  téléchargée telle quelle (bouton « Télécharger »). Aucune dépendance externe, aucun CDN, aucune requête réseau.
- WebGL2, 2D + 3D, ~46 fractales, 6 langues (en, fr, es, zh, hi, ar — l'arabe est RTL).
- Ordre du fichier : `<style>` (CSS) → balisage → `<script>` decimal.js (inline, **ne pas modifier**) → grand `<script>` principal.
- Version affichée dans le pied de page : `APP_VERSION='AAAA.MM.JJ'` — à mettre à jour à chaque livraison.
- Le code et ses commentaires sont en anglais ; garde-les (pas de minification du fichier de travail).

## Repères dans le code (à chercher avec grep)
| Sujet | Noms |
|---|---|
| Catalogue | `const FRACTALS=`, `FRACTAL_DEFAULTS`, `TYPE_STYLE`, `fractMeta`, `isCpuFractal`, `isFractal3D` |
| État, liens, favoris | `state`, `applyState`, `snapshot`, `resetView`, `URL_STATE_DEFAULTS`, `URL_ALIAS_TO_KEY`, `sanitizeStatePatch` |
| Rendu 2D GPU | `stdSource`, `STD_UNIFORMS`, `setEffU`, `ptSource` (perturbation), `const BLA`, `const AA` |
| Zoom profond | `const perturb` (`requestBuild`, `maybeRebuild`, `ensureFresh`, `pin`), `usePerturb`, `getZoomCapForCurrentFractal`, `SAFE_MAX_ZOOM` |
| Itérations | `currentIter`, `autoIter` |
| Navigation | `Actions.zoomAt` / `zoomAt(world`, `HoldZoom` (clic maintenu), `zoomAnchor`, `positionZoomAnchorAtCenter`, `setupZoomBar`, `historyStack`, `redoStack` |
| CPU / workers | `buddhaWorkerMain`, `drawBuddhabrotBuffer`, `buddhaSampleCap`, `renderAttractorToCtx`, `createAttractorWorker`, `ATTR_DEFAULTS` |
| Export | `exportPNG`, `ExportProgress` |
| Accueil, galerie | `EMBEDDED_THUMBS` (WebP base64), `Thumbs`, `buildHomeStrip`, `buildGallery`, `MINI_DESTINATIONS` (animation), `openSplash` |
| Visites | `TOUR_STEPS` (visite guidée), `GUIDE_TOUR_STEPS` (guide de l'interface) |
| Interface | `MiniMap`, `Immersive` (plein écran), menu favoris `favPop` |
| 3D | `FS3D`, `state3d`, `r3Uniforms`, `U3D_NAMES`, `enterMode3D` |
| Traductions | `const I18N=`, `LOCALE_PATCHES`, `mergeLocale`, `applyTranslations`, `setLocale` |

## Traductions (obligatoire)
- Anglais dans `I18N.en`, les 5 autres langues dans `LOCALE_PATCHES` (fusionnées par `mergeLocale`).
  Sections : `ui`, `x` (`ux('clé')`), `d3`, `guide`, `fractals` (`id:['Nom','Description']`), `tour`, `palettes`…
- Textes statiques : attributs `data-i18n`, `data-i18n-title`, `data-i18n-aria-label`, gabarits `"{x.clé}"`.
- **Tout nouveau texte visible doit exister dans les 6 langues.** Les ajouts récents sont regroupés dans de petits
  blocs juste après `mergeLocale` (ex. « Hold-to-zoom labels », « Attractor parameter controls ») : suis ce modèle.

## Ajouter une fractale 2D
1. Entrée dans `FRACTALS` (id, name, group, desc, renderer) et dans `FRACTAL_DEFAULTS`.
2. Formule dans le shader (`stdSource`) ou rendu CPU (+ `isCpuFractal`, export).
3. Nom et description dans les 5 `LOCALE_PATCHES`.
4. Vignette : ajouter une entrée à `EMBEDDED_THUMBS` (WebP ~200×125), sinon elle est calculée à la volée.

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

## Tests
Outils : Playwright + Chrome headless (rendu logiciel SwiftShader) ; `acorn` pour une vérification syntaxique.
Installation si besoin : `npm i -D playwright acorn` puis `npx playwright install chromium`.

Lancement de Chrome :
```js
chromium.launch({headless:true,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader',
  '--enable-unsafe-swiftshader','--ignore-gpu-blocklist']})
```
Avant chargement de la page (`addInitScript`) :
```js
Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>8});   // sinon profil « safe » sans perturbation
Object.defineProperty(navigator,'deviceMemory',{get:()=>8});
localStorage.setItem('fractal-interface-tour-seen-v3','1');            // saute le guide de l'interface
```
- Entrer dans l'explorateur : cliquer `#homeStrip [data-launch="0"]` (Mandelbrot). Images reproductibles : `AA.enabled=false`.
- Tailles : ordinateur 1400×850 (et 1280 / 1001 pour la barre du haut), téléphone 390×800 avec `hasTouch:true, isMobile:true`.
- Toujours vérifier : aucune `pageerror` ni erreur console, et une capture d'écran regardée.
- Après chaque modification : contrôle syntaxique du script principal (acorn). `Event` signalé comme non déclaré est un faux positif.
- Limites de SwiftShader : pas de jugement possible sur la fluidité, les performances ou le rendu 3D (très lent).
  La perturbation et le zoom profond, eux, se testent bien (mesurer dérive, `perturb.canRender()`, itérations).

## Organisation
- Une tâche par session ; commit git après validation par l'utilisateur, message court en français.
- Livrer en résumant : ce qui change pour l'utilisateur, ce qui a été testé, ce qui ne l'a pas été.

## Idées déjà écartées par l'utilisateur (ne pas les reproposer)
Voyage 3D à la première personne, export vidéo de plongée, aperçu de Julia au survol, affichage de l'orbite,
« finition visuelle » / comparaison 50-50 (proposition de GPT), minification du fichier de travail.
