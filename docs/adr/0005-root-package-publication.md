# ADR0005 — Publication npm depuis la racine

18 novembre 2026. Demande explicite : publier depuis la racine comme
`3kles-corebe`. Cette décision remplace le staging et la règle de propreté
associée d'[ADR0004](0004-webpack-clean-workspace.md).

## Décision

La racine du dépôt est aussi la racine du paquet npm. Webpack conserve les
sorties natives, ES5 et navigateur sous `dist/`, et les workers compilés restent
sous `build/`. Après compilation, `build:compatibility` génère `excel.js` et
les façades historiques `lib/**` à la racine. Ces sorties sont ignorées par Git
et nettoyées avant le build ; les sources de référence restent en TypeScript.

Le build ne crée plus de répertoire `dist/package`. Il ne recopie plus le
manifest, la documentation et les sources dans un second arbre de distribution.
Les façades renvoient aux modules canoniques sous `dist` pour conserver
l'identité des constructeurs et les chemins d'import existants.

Le manifest racine et sa liste `files` définissent le paquet publié. Ses scripts
et `devDependencies` sont conservés comme dans `3kles-corebe`. Aucun hook
`prepack`, `prepare` ou d'installation ne compile la bibliothèque. Les jobs de
publication n'ont donc pas besoin de `ts-node` ni des autres outils du build.

`npm pack` et `npm publish` s'exécutent à la racine après le build. Les helpers
`package:pack` et `package:dry-run` conservent la reconstruction, la vérification
des empreintes et des destinations de preuves distinctes. La qualification
crée une archive depuis la racine puis la teste dans des consommateurs isolés.

La CI exporte `dist/`, `lib/` et `excel.js` avec le manifest racine. Les jobs
interne et public utilisent le répertoire de travail par défaut du composant
de publication et conservent le contrôle de correspondance version/tag Git.

## Vérification attendue

Construire, contrôler les empreintes et les imports racine/lib/dist, comparer
l'inventaire de `npm pack --dry-run` à l'archive réelle et vérifier l'exclusion
des outils, tests, workers et rapports. Vérifier une publication simulée sans
dépendances de développement, puis installer l'archive dans les consommateurs
JavaScript, TypeScript et navigateur existants. Les rapports historiques
restent des observations des dispositions précédentes.
