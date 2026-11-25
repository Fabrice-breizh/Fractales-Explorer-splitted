# tools/ — boîte à outils du projet

Scripts Node à lancer depuis la racine du dépôt. Ils lisent le fichier **assemblé** :
lancer `node build.js` avant. Dépendances : `npm i -D playwright acorn acorn-walk`.

| Script | Rôle | Modifie des fichiers ? |
|---|---|---|
| `node tools/check-syntax.js` | Syntaxe de chaque `<script>` inline (acorn seul) | Non |
| `node tools/lint.js` | Erreur de syntaxe du script principal, identifiants utilisés mais jamais déclarés (`Event` : faux positif connu) | Non |
| `node tools/deadcode.js` | Fonctions et variables déclarées mais jamais utilisées | Non (rapport) |
| `node tools/css-unused.js` | Règles CSS visant une classe ou un id absent de la page | Non (rapport) |
| `node tools/thumbs.js [--ids=63,64] [--quality=50]` | Recalcule les vignettes WebP embarquées (accueil, galerie) | Oui : le fichier de `src/` qui contient `EMBEDDED_THUMBS`, puis `node build.js` |

Les rapports de `deadcode.js` et `css-unused.js` sont des pistes : vérifier chaque élément avant de le supprimer
(classes construites en JS, noms appelés par des attributs HTML…).
