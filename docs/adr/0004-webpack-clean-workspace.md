# ADR0004 — Webpack et espace de travail sans sorties parasites

La préparation du paquet et la règle excluant les façades de la racine sont
remplacées par [ADR0005](0005-root-package-publication.md). Les choix Webpack,
TypeScript et d'identité des modules décrits ici restent applicables.

17 novembre2026. Demande explicite : nettoyer les JS/maps visibles, remplacer
Babel/Grunt et prendre réellement exemple sur 3kles-corebe. Complète ADR0003.

## Décision

Webpack et ts-loader construisent TypeScriptES2015 sous dist par défaut,
avec des entrées CommonJS natives par module et des imports externalisés pour
conserver une seule identité de constructeur. Les sorties navigateur full/bare
sont des bundles UMD ; les modules ES5 sont compilés par TypeScript vers ES5,
sans Babel. Les dépendances runtime Node restent externes, comme dans corebe.

Les tests Mocha hérités s'exécutent directement en TypeScript ; il n'est pas
nécessaire de réécrire900 tests pour copier son harnais Jest. Jasmine navigateur
est initialisé explicitement par un outil TypeScript, sans Grunt. Le worker des
mesures sous heap120 Mio est compilé seulement dans build, sans charger ts-node
dans l'enfant mesuré. Tous les JS/maps de développement sortent dans dist/build.

La qualification ES5 a reproduit la mauvaise réception des accesseurs
super.columns avec TypeScript3.9. Leur dispatch explicite vers le descripteur du
parent avec .call(this) conserve le comportement public et passe un test rouge/
vert de colonnes à clés, prototype isolé et vrai fichier XLSX. Aucun Babel
supplémentaire n'est nécessaire.

Pour conserver les vrais chemins historiques excel.js/lib/** à l'installation
sans les recréer à la racine de travail, la tarball est préparée dans
dist/package. Son manifest et ses adaptateurs sont générés pour la distribution.
`npm run package:pack` et la qualification appellent npm pack depuis ce staging ; les
répertoires node_modules, sources de tests, rapports et staging récursif sont exclus.

Les anciennes configurations de build sont archivées avec leur provenance.
La licence MIT, les attributions, l'historique Git et les rapports de
qualification restent conservés.

## Alternatives

Conserver Babel/Grunt n'atteint pas la simplification demandée. Un bundle Node
unique accompagné de modules privés compilés séparément peut dupliquer les
classes ; le multi-entry à imports externes préserve le cache CommonJS de Node.
Un exports restrictif sans vrais fichiers lib pourrait casser les accès physiques
historiques ; le staging conserve donc ces fichiers dans le paquet installé.

Les versions des nouveaux outils et les licences sont relevées ; aucun changement
de bibliothèque XLSX, API publique, version de production ou registre n'est inclus.
Tests rouges de propreté/configuration avant mutation, puis compilation, suites,
vrais XLSX, graphe ES5, navigateur et tarball isolée. Aucune publication.

Références techniques : [TypeScript avec Webpack](https://webpack.js.org/guides/typescript/),
[externals CommonJS](https://webpack.js.org/configuration/externals/),
[cible du runtime Webpack](https://webpack.js.org/configuration/target/).
