# Installation, migration du package et adoption progressive

Ce guide décrit l’installation et l’adoption de la tarball locale dans
un projet de test isolé.

## Build et archive courants

Depuis [ADR0004](../adr/0004-webpack-clean-workspace.md), Webpack/ts-loader
compile les sources TypeScript de `src` en ES2015 (ES6)/CommonJS dans `dist`.
Babel/Grunt et les sorties à côté des sources sont retirés.
[ADR0005](../adr/0005-root-package-publication.md) aligne le packaging sur
`3kles-corebe` : le build génère les anciens chemins `lib/**` et `excel.js`
à la racine du dépôt, puis npm publie depuis cette racine. Ces fichiers de
compatibilité sont ignorés par Git.

```sh
npm ci
npm test
npm run test:package -- --browser
```

`npm test` exécute la suite native et la suite ES5 ; `test:all` en reste un alias.
`test:native` reconstruit puis exécute les suites unitaires, intégration, e2e,
TypeScript, navigateur et distribution. `test:package` reconstruit
les distributions et les adaptateurs, contrôle `npm pack --dry-run`, produit une tarball,
puis qualifie son installation isolée en JavaScript, TypeScript et, avec
`--browser`, les deux bundles navigateur. La qualification installe également
la référence historique du rollback. Si son archive est absente du cache local,
elle récupère la version exacte via npm et vérifie son SHA256 avant installation.

Le préfixe de rapport est unique par défaut. Pour le nommer avec `--prefix`,
choisir un nouveau préfixe commençant par `webpack-` ou `phase-e-`.
L'outil refuse de remplacer un rapport
ou un répertoire d'artefacts préexistant, y compris après un échec.
Les commandes séparées `npm run package:dry-run` et `npm run package:pack`
restent disponibles pour contrôler ou créer une archive sans ce protocole
complet. Elles reconstruisent également la bibliothèque.

Toutes ces archives sont créées avec la racine du dépôt comme répertoire
courant de `npm pack`. Après `npm run build`, `npm pack` et `npm publish`
s'utilisent directement à cette racine. Le manifest embarqué est celui du dépôt,
avec ses scripts et `devDependencies`, comme dans `3kles-corebe`. La liste
`files` sélectionne les fichiers livrés. Aucun hook `prepack` ou d'installation
ne lance de compilateur ; les consommateurs reçoivent le runtime déjà compilé.
Les jobs CI de publication utilisent les sorties `dist/`, `lib/` et `excel.js`
du build, sans installer les dépendances de développement de la bibliothèque.
Les anciens documents de contribution/suivi upstream et le dossier .github
sont archivés dans le dépôt et exclus de la tarball. Celle-ci conserve LICENSE,
NOTICE.md, le README actuel et les guides de consommation/build.
Le contrôle de fraîcheur vérifie les empreintes des sources, de Webpack et de
ses sorties avant toute qualification ou archive.
Pour un lien de développement avec imports privés historiques, construire
la bibliothèque puis pointer la racine du dépôt.

## Identité des artefacts

Le manifest identifie le paquet local
`@3kles/3kles-exceljs@1.0.0`, auteur `3Kles Lab`, sous licence MIT.
La référence `@protobi/exceljs@4.4.0-protobi.10`, commit
`46db092b8a08a498c008f98f69404bb97c9985c2`, reste la base historique de
comparaison. Les origines ExcelJS/Protobi et le copyright Guyon Roche restent
dans LICENSE et NOTICE ; la licence n'est pas remplacée par celle d'une autre lib.

Le registre et le remote Git ne sont pas modifiés. Les liens upstream documentent
la provenance ; aucun dépôt ou suivi de bugs 3KLES spécifique à cette bibliothèque
n'est inventé. Aucun paquet n'est publié. Même avec cette nouvelle identité,
chaque reconstruction se distingue par son chemin immuable, son intégrité npm
et son SHA256, en complément du numéro de version.

Conserver pour chaque candidat :

- la tarball réellement installée et son SHA256/intégrité npm ;
- le rapport `npm pack --dry-run`, la liste des fichiers et les résultats d'installation ;
- le SHA Git de référence, la branche et les empreintes des sources réellement construites lorsque le worktree n'est pas commité ;
- les versions Node/npm, les options de compilation et le lockfile du consommateur isolé ;
- les résultats CommonJS/TypeScript, XLSX/OOXML, navigateur et mémoire effectivement exécutés.

Les rapports des phases précédentes restent immuables. Leur succès ne remplace
pas les tests de la tarball issue de la nouvelle organisation.
Ne jamais remplacer une tarball déjà référencée par un lockfile sous le même
chemin. Chaque candidat conserve son archive immuable, son SHA256 et son
intégrité npm ; son consommateur conserve le manifest et le lockfile associés.
Les résultats et empreintes propres à chaque campagne sont écrits dans les
rapports du dépôt, exclus de la tarball, après création de l'archive. Ils ne
sont pas réinjectés dans les guides embarqués de cette même archive.

## Organisation des sources et compatibilité de distribution

L'[ADR0003](../adr/0003-source-layout-packaging.md) rapproche le dépôt des notions
observées dans `3kles-corebe` : sources regroupées sous `src`, point d'entrée
et exports par domaine, séparation des sources et artefacts. Les domaines Excel
restent `doc`, `csv`, `stream`, `xlsx`, `utils` et `platform` ; la bibliothèque
n'introduit pas de couche HTTP ou de services métier sans rapport avec XLSX.

La cible reste TypeScript ES2015/CommonJS. Le build natif émet par défaut dans
`dist`, avec `dist/index.js` comme entrée principale. Les distributions
navigateur et `dist/es5` historiques restent distinctes. L'ancien `excel.js`
reste un adaptateur dans le paquet installé, où `lib` contient aussi les
façades vers les sorties natives ; les imports historiques conservent leur objet
CommonJS. Ces fichiers sont générés à la racine par `build:compatibility` ;
les sources TypeScript restent sous `src`.

`require.resolve('@3kles/3kles-exceljs')` vise dist/index.js. Pour
localiser la racine du paquet, partir de
`require.resolve('@3kles/3kles-exceljs/package.json')` plutôt que de supposer que
l'entrée principale se trouve à la racine. Les anciens chemins explicites
excel.js/lib restent disponibles.

Les polyfills de l'entrée CommonJS browser sont désormais des dépendances
runtime déclarées (core-js et regenerator-runtime), avec les mêmes plages et
versions verrouillées qu'avant. Le consommateur ne dépend pas des devDependencies
de la bibliothèque pour charger cette entrée. Les bundles full et bare restent
deux sorties navigateur distinctes.
Les champs `main`, `types` et `browser` visent respectivement `dist/index.js`,
`dist/index.d.ts` et le bundle `dist/exceljs.min.js`. Les déclarations publiques
manuelles de `index.d.ts` restent le contrat de référence, copié sous `dist`.
Les sources `src` et leurs barrels structurent le développement ;
le consommateur continue d'importer l'API publique du package. Les noms des
domaines et les chemins réellement inclus sont vérifiés dans la tarball.

## Installation isolée

Le candidat et son alias sont installés avec les scripts npm autorisés, sans
compilateur présent dans le consommateur initial. Cela vérifie qu’une
installation standard de la bibliothèque n’a pas besoin de `ts-node`.
La référence historique du rollback conserve `--ignore-scripts`.

La commande de qualification construit la bibliothèque, vérifie le
contenu du paquet avec `npm pack --dry-run`, produit une tarball locale et
l'installe dans un répertoire consommateur neuf. Le rapport donne les chemins
exacts et les versions testées.

```sh
npm run test:package -- --browser
```

Cette commande choisit un nouveau préfixe à chaque campagne. Le préfixe retenu,
la synthèse sous `docs/reports/`, les journaux et le chemin d'archive sont
affichés et conservés dans le rapport. Les consommateurs sont créés sous le
répertoire temporaire système, leurs chemins absolus figurant dans la synthèse ;
ils sont conservés pour revue.

L'étape d'installation appelle une commande équivalente à :

```sh
npm init -y
npm install --omit=dev --save-exact --no-audit --no-fund /chemin/absolu/candidat.tgz
```

Exécuter ces commandes dans un nouveau dossier de test vide, hors du dépôt,
et remplacer le chemin par celui du rapport. Le projet consommateur ne doit pas avoir de symlink
vers le dépôt ni dépendre de `NODE_PATH` ou du `node_modules` du dépôt pour
résoudre les dépendances runtime. Son lockfile doit référencer la tarball et
son intégrité. Le protocole automatisé neutralise `NODE_PATH`, désactive les
chemins globaux de résolution et vérifie l'installation physique du paquet.
Il conserve le lockfile de production avant d'ajouter le compilateur et les
types Node nécessaires au contrôle TypeScript. Le projet est jetable, mais
les preuves sont conservées.

Le JavaScript utilise le point d'entrée public CommonJS :

```js
const ExcelJS = require('@3kles/3kles-exceljs');
const Document = ExcelJS.Workbook;
const LegacyWriter = ExcelJS.stream.xlsx.WorkbookWriter;
const AsyncWriter = ExcelJS.stream.xlsx.AsyncWorkbookWriter;
```

Les exemples complets qui créent puis finalisent les writers sont dans
[async-writer.md](async-writer.md).

Les sources TypeScript utilisent le même point d'entrée :

```ts
import * as ExcelJS from '@3kles/3kles-exceljs';

export function createWriter(filename: string): ExcelJS.stream.xlsx.AsyncWorkbookWriter {
  return new ExcelJS.stream.xlsx.AsyncWorkbookWriter({
    filename,
    useStyles: true,
    useSharedStrings: false,
  });
}
```

Compiler avec `target: "es2015"`, `module: "commonjs"`, types Node et les
bibliothèques nécessaires aux déclarations publiques (ES2018 pour les lecteurs
async historiques). Configuration consommateur vérifiée par le protocole :

```json
{
  "compilerOptions": {
    "target": "es2015",
    "module": "commonjs",
    "lib": ["es2018"],
    "types": ["node"],
    "strict": true,
    "skipLibCheck": false,
    "noEmitOnError": true
  }
}
```

La bibliothèque de types ES2018 n'élève pas la cible de syntaxe ES2015 et ne
fournit aucun polyfill. Ne pas substituer des imports vers `src` aux imports
publics. Le changement d'organisation est interne ; les chemins de compatibilité
effectivement présents dans la tarball sont vérifiés par la qualification.

## Migration du nom de package et des imports

Installer la tarball 3KLES dans une branche ou un projet de test, puis remplacer
la dépendance et les imports `@protobi/exceljs` par `@3kles/3kles-exceljs`.
Mettre à jour ensemble code, manifest et lockfile. Les chemins privés encore
utilisés gardent leur suffixe (`lib/**`, `excel.js`, `dist/es5/**`) sous le
nouveau nom. L'API `Workbook` et le writer historique peuvent être conservés
pendant cette migration ; choisir `AsyncWorkbookWriter` est une étape distincte.

Pour vérifier le code existant avant de renommer ses imports, un consommateur
de transition peut garder l'ancienne clé de dépendance avec la tarball locale :

```json
{
  "dependencies": {
    "@protobi/exceljs": "file:/chemin/absolu/candidat-3kles.tgz"
  }
}
```

Ce mapping `file:` installe le candidat 3KLES sous l'ancien chemin de résolution.
Ce n'est pas une installation du paquet Protobi depuis le registre et cela
n'ajoute aucun alias dans le runtime de la bibliothèque. La campagne de
qualification doit installer réellement ce mapping dans un autre projet isolé,
puis vérifier CommonJS, types et anciens chemins. Cette procédure décrit le
contrôle prévu ; seuls ses résultats enregistrés peuvent établir sa réussite.

## Adoption chez un consommateur

1. Capturer le code, manifest et lockfile de la release actuellement approuvée, ainsi que son artefact installable. Vérifier leur reproductibilité dans un dossier de test.
2. Installer uniquement le candidat exact dans une branche ou release isolée ; conserver les appels historiques pour commencer et vérifier la non-régression de ces exports.
3. Migrer un producteur identifié vers `AsyncWorkbookWriter` avec commits attendus, feuilles séquentielles et destination dédiée. Garder les autres exports sur leur contrat historique.
4. Comparer les vrais cas anonymisés et les profils de charge : valeurs, styles, ZIP, dernière ligne, erreurs, annulation, mémoire et sink lent. Le volume doit être identique avant/après.
5. Vérifier le [rollback](rollback.md) dans l'environnement de test et conserver le candidat avec ses preuves. Le passage en production et la publication sont des opérations distinctes.

Ne pas basculer silencieusement de constructeur en cas d'erreur. Une reprise
avec l'ancien writer est un nouvel export complet, sous son propre budget
mémoire, après nettoyage de la tentative échouée et avec une destination neuve.
Un éventuel sélecteur de mode appartient au consommateur ; aucun flag de
migration universel n'est ajouté par la bibliothèque.

## Points d'attention

La cible ES2015 définit la syntaxe émise. Le rapport indique les versions
Node.js et navigateur effectivement testées. `AsyncWorkbookWriter` est
disponible dans la distribution Node.js.

Le retour à la référence npm historique réintroduit les défauts reproduits en A,
notamment la rétention sous sink lent et les styles vides/hauteurs des cas
qualifiés. Préférer, lorsqu'elle existe, la dernière release approuvée qui
conserve les corrections nécessaires. Le choix doit être explicite et les
critères métier doivent accepter ses limites ; le rollback n'est pas présenté
comme une réparation universelle.
