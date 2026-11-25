---
name: livrer
description: Livre une modification de l'explorateur — date de version, assemblage, tests, résumé pour l'utilisateur, puis commit git après son accord.
disable-model-invocation: true
argument-hint: "[message de commit facultatif]"
---

# Livrer une modification

1. **Version** : mets `APP_VERSION='AAAA.MM.JJ'` à la date du jour dans `src/js/01-render-2d.js`
   (`grep -n "APP_VERSION=" src/js/01-render-2d.js`).
2. **Assemblage** : `node build.js`, puis `node build.js --check` doit répondre « up to date ».
   Ne jamais retoucher `fractal-explorer.html` à la main.
3. **Tests** : applique le skill `/tester` (contrôles de base + vérification ciblée de ce qui a changé).
   Ne livre pas avec une erreur non expliquée.
4. **Résumé pour l'utilisateur** (français, tutoiement, concis) :
   - ce qui change pour lui ;
   - ce qui a été testé (et comment) ;
   - **« À vérifier de ton côté »** : 3 à 6 points concrets, propres à cette modification, que seul un vrai navigateur
     avec carte graphique permet de juger (rendu, fluidité, 3D, téléphone…). Chaque point dit où aller et quoi
     regarder, ex. « Mandelbrot, zoome jusqu'à 10¹⁵ sur la vallée des hippocampes : l'image ne doit pas sauter ».
     Pas de liste générique recopiée d'une livraison à l'autre.
5. **Commit** : seulement **après validation explicite** de l'utilisateur.
   - `git status` : vérifie que `src/` **et** `fractal-explorer.html` sont commités ensemble, et rien d'autre
     d'inattendu (pas de `tests/shots/`, pas de `node_modules/`).
   - Message court en français ($ARGUMENTS s'il est fourni), terminé par la ligne d'attribution habituelle.
   - Une tâche par commit.
