# Phase D — Sources TypeScript ES2015 et réparation des tests

Ce bilan conserve les réparations et résultats du 17 novembre 2026. Le build
Webpack courant et le regroupement des tests sous `test/` sont décrits dans
[development.md](development.md) ; Grunt n'est plus utilisé.

## Statut et périmètre

Migration du runtime hors `lib/xlsx/` terminée : 55 fichiers sources TypeScript,
sans publication. Le périmètre comprend `lib/csv/`, `lib/doc/`,
`lib/stream/xlsx/`, `lib/utils/`, les trois entrées `lib/exceljs.*.ts` et
`excel.ts`. L'inventaire exhaustif est conservé dans
`docs/reports/typescript-runtime-migration-lib.json`.
La migration de `lib/xlsx/`, des tests et de l'outillage est qualifiée par les
autres rapports de la phase D.

La référence reste `46db092b8a08a498c008f98f69404bb97c9985c2`, base
`@protobi/exceljs@4.4.0-protobi.10`. Les contrôles locaux décrits ici ont été
effectués sous Windows, Node.js `24.21.0`, TypeScript `3.9.10`.

## Décision de compatibilité

Les `.ts` constituent les sources ; le build produit les `.js` aux mêmes chemins
pour préserver `require()`, les points d'entrée et les imports historiques. La
cible est `ES2015`, avec modules `CommonJS`, `downlevelIteration`, source maps et
`noEmitOnError`. Les imports `import = require(...)` et les exports `export =`
préservent cette convention. Les types publics de `index.d.ts` restent distincts
des modèles internes progressivement typés.

Les adaptations de signatures conservent les appels effectivement présents :

- `Range` déclare une surcharge variadique ; son implémentation
  `constructor() { this.decode(arguments); }` reste identique.
- `Worksheet.spliceColumns()` conserve ses arguments supplémentaires et
  `Workbook.addWorksheet()` conserve le nom optionnel.
- `StreamBuf` conserve son constructeur fonction et son héritage historiques.
- Le modèle des images, les événements du lecteur et les propriétés de feuille
  disposent d'annotations compatibles avec leurs formes dynamiques existantes.
- Le constructeur navigateur `TextEncoder('utf-8')` conserve son appel historique
  au moyen d'une annotation de type ; les octets produits ne sont pas modifiés.

## Types du streaming asynchrone

Un second incrément, limité aux types, précise les quatre modules ajoutés en
phase C :

| Source | Vérifications statiques ajoutées |
| --- | --- |
| `lib/stream/xlsx/async-zip-transport.ts` | Champs explicites de `ByteBatch` et `ZipPart`, fragments `Buffer`, contrat `XmlValue`, archive, superviseur, streams suivis, callbacks et `Promise<void>`. |
| `lib/stream/xlsx/async-workbook-writer.ts` | Implémentation du contrat `Supervisor`, états du writer, abonnements d'échec, suivi des fermetures, opérations en vol, `wait<T>()`, promesses de commit, annulation et nettoyage. |
| `lib/stream/xlsx/async-worksheet-writer.ts` | Transport et workbook associés, fragment capturé, lignes avec `commitAsync(): Promise<void>`, sérialisation et fermeture attendables. |
| `lib/stream/xlsx/async-sheet-parts.ts` | Modèles des relations, distinction des en-têtes commentaires/VML, écriture attendable des parties. |

Après cet incrément, la transpilation `ES2015`/`CommonJS` de chacun de ces quatre
fichiers a été comparée au JavaScript déjà émis. La comparaison utilise le parseur
et le printer TypeScript, sans commentaires : **les quatre arbres JavaScript
normalisés sont identiques**. Cette preuve concerne l'absence de changement
runtime dans l'affinage des types ; elle ne remplace pas les tests de flux.

Commande de contrôle statique exécutée :

```powershell
npx tsc --noEmit --pretty false
```

Résultat : aucun diagnostic. Le rapport persistant ci-dessus conserve
le résultat et les modules comparés. L'émission globale et la
qualification runtime sont coordonnées séparément afin d'éviter des builds ou
mesures concurrents.

## Harnais Jasmine

Cause reproduite : `grunt-contrib-jasmine@4` cherche par défaut `boot0.js` et
`boot1.js`, alors que `jasmine-core@3.8.0` verrouillé fournit `boot.js`. La
configuration `jasmine.options.customBootFile` sélectionne explicitement
`.grunt/grunt-contrib-jasmine/boot.js`, dans `gruntfile.ts` et sa sortie générée.
Aucune dépendance n'a été mise à jour pour cette réparation.

Le test de régression, maintenant sous `test/unit/config/jasmine-runner.spec.ts`, générait le vrai
runner HTML par le plugin Grunt, puis vérifie la présence et l'ordre du boot
avant les specs, ainsi que l'initialisation et l'exécution Jasmine. Le vrai
`npm run test:jasmine` est ensuite exécuté séparément avec le navigateur du
plugin ; aucun succès artificiel ni bootstrap Puppeteer de substitution.

| Preuve conservée | Résultat |
| --- | --- |
| Test avant correction (`docs/reports/phase-d-harness-red.log`) | Échec de la régression du boot. |
| Test unitaire après correction (`docs/reports/phase-d-harness-unit-green.log`) | 1 test réussi. |
| Vraie tâche Jasmine (`docs/reports/phase-d-harness-jasmine-green.log`) | 3 specs, 0 échec, code de sortie 0. |
| ESLint du correctif (`docs/reports/phase-d-harness-eslint.log`) | Contrôle réussi avant migration des sources. |

## Test du consommateur TypeScript

L'ancien test appelait `Workbook.xlsx.createInputStream()`, méthode déjà absente
du runtime. Le test emploie désormais l'API publique existante
`Workbook.xlsx.read(stream)` et démarre lecture et écriture ensemble sur un vrai
`PassThrough` avec `highWaterMark: 64`. Il attend les deux opérations et vérifie
la valeur relue et la fin d'écriture. Ce parallélisme porte sur le couple
lecteur/writer ; il n'introduit aucune liste de promesses par ligne.

`test/typescript/exceljs.spec.ts` charge le module CommonJS public et le contraint
avec les déclarations publiques de `index.d.ts`. Le test vérifie ainsi le vrai
constructeur plutôt qu'un import inféré `any` via le pont `index.ts`.

| Preuve conservée | Résultat |
| --- | --- |
| Test avant remplacement (`docs/reports/phase-d-typescript-red.log`) | Échec sur `createInputStream`. |
| Test après remplacement (`docs/reports/phase-d-typescript-green.log`) | `npm run test:typescript` : 3 tests réussis, code de sortie 0. |
| Rapport initial du harnais et du test (`docs/reports/phase-d-harness-typescript.json`) | Causes, commandes, versions et conservation de l'API. |

Ces logs initiaux de phase D sont conservés. Les résultats des suites après
migration globale figurent dans les rapports de qualification correspondants.

## Limites et suite

Le typage est progressif : les modèles OOXML legacy conservent des `any`
explicites et des signatures d'index ; la compilation n'active pas le mode
strict. `skipLibCheck` évite de revalider les déclarations des dépendances. Aucun
`@ts-ignore`, `@ts-nocheck` ou désactivation globale des diagnostics n'a été
ajouté pour migrer ce périmètre. Un build vert prouve les contraintes déclarées,
pas un typage strict complet ni une garantie mémoire.

La compatibilité avec toutes les versions historiques de Node, tous les
navigateurs et Linux ne se déduit pas de ces vérifications Windows. Les mesures
de volume, la fidélité OOXML et la lecture indépendante restent les critères
de qualification de la phase D. Aucun package, registre ni application
consommatrice n'a été publié ou modifié par ce travail.
