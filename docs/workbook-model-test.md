# Réactivation du test Workbook « serialises to model »

17 novembre 2026 — phase D terminée dans le périmètre Windows vérifié. Branche `test/reactivate-workbook-model`, base `46db092b8a08a498c008f98f69404bb97c9985c2`, worktree non commité. Aucune publication.

## Cause vérifiée

La fixture JSON date du 20 février 2016 (`c0d6682`) et le test était déjà désactivé dans le commit `b4fad06` du 12 mars 2016. Sa réactivation seule échoue en natif et en ES5. Elle attend des dates en chaînes, une feuille précédée de `null`, des noms `blort!undefined` et seulement deux lignes, alors que le helper crée aussi `C3`. Les champs et defaults du modèle ont également évolué. Les dates courantes du helper rendent la comparaison non déterministe.

Le modèle courant construit avec des dates fixes a été comparé directement à celui du paquet historique qualifié : égalité complète. Aucun changement de la bibliothèque n’est justifié par cet échec.

## Correction et contrat vérifié

- Test réactivé ; cinq dates UTC fixes et distinctes pour création, modification, cellule, résultat de formule et validation.
- Attendu TypeScript manuel et indépendant : neuf cellules, trois lignes, dimensions `A1:E3`, formules avec/sans résultat, noms absolus, validation D1, metadata et defaults complets.
- Ancien JSON archivé sans changement de contenu dans `docs/reference/legacy-protobi/testing/simpleWorkbook.json`.
- Comparaison profonde de tout l’état du modèle, sans conversion JSON. Les dates restent des objets `Date` et les propriétés `undefined`/`null` sont conservées.

Un second échec spécifique ES5 venait de `Range` : les méthodes de prototype émises par TypeScript sont énumérables et Chai les inclut dans sa comparaison à un objet simple. Le test vérifie donc le constructeur du bon mode et la plage `A1:E3`, puis compare tous les champs propres de chaque `Range`. Cette projection est limitée à `Range` ; aucun autre champ n’est retiré ou normalisé. Le comportement et les sorties de la bibliothèque restent inchangés.

## Résultats finaux

| Vérification | Résultat |
| --- | --- |
| Natif | 900 unitaires, 266 intégration, 1 e2e |
| ES5 | 900 unitaires, 266 intégration, 1 e2e |
| TypeScript | 3/3 |
| Jasmine navigateur | 3/3, Chrome 112 |
| Distribution | 6/6 |
| Tests désactivés ou échecs | 0 |
| Cas ciblé : natif/ES5 × UTC/Los Angeles | 4/4 |
| Build et propreté après suites | 6 compilations Webpack ; 1 946 artefacts vérifiés ; aucun JS/map parasite |
| Préservation du paquet | 1 159 fichiers identiques à l’installation isolée précédemment qualifiée |

Commande complète exécutée : `npm run test:all`, suivie de `npm run check:generated`. Le build intégré contrôle TypeScript ES2015/CommonJS et produit `dist` par défaut. Durée de la suite : 85,30 secondes, sur Intel(R) Core(TM) Ultra 7 155H, Windows x64 et Node 24.21.0. Cette exécution unique ne constitue pas un benchmark.

Les sources de la bibliothèque, types publics, dépendances, lockfile et rapports antérieurs sont inchangés. La tarball existante garde son empreinte ; aucune nouvelle installation ni publication n’a été réalisée.

## Preuves et reprise

- Rapport final (`docs/reports/workbook-model-final.json`).
- Journal complet (`docs/reports/workbook-model-full-suites-r1.log`) et comparaison au modèle historique (`docs/reports/workbook-model-baseline-comparison.json`).
- Inventaire exhaustif des fichiers touchés (`docs/workbook-model-files.txt`).

Les preuves rouges initiales, l’échec intermédiaire ES5 et les quatre validations de fuseau sont conservés dans les rapports. La qualification reste limitée aux environnements effectivement exécutés ; benchmarks de volume et ouverture Excel ne sont pas annoncés rejoués.

Prochaine action : revue locale du correctif de test et des résultats. Aucun changement de production, de registre ou de version.
