# Requalification complète — 17 novembre 2026

Phases D/E : terminées dans le périmètre Windows vérifié. Branche `test/full-requalification`, base `46db092b8a08a498c008f98f69404bb97c9985c2`, worktree non commité. Aucun package publié.

## Résultats vérifiés

| Commande / distribution | Résultat final |
| --- | --- |
| `npm run test:all` — natif | 899 unitaires, 266 intégration, 1 e2e, 3 TypeScript, 6 contrôles dist ; 0 échec |
| Même commande — ES5 | 899 unitaires, 266 intégration, 1 e2e ; 0 échec |
| Jasmine navigateur | 3/3 ; Chrome 112 |
| Build intégré aux suites | TypeScript ES2015/CommonJS, 6 compilations Webpack, sortie `dist` |
| `npm run check:generated` après suites | 1 946 artefacts et empreintes vérifiés ; 0 JS/map parasite |
| Pack dry-run puis installation isolée | 1 159 fichiers identiques au staging, JS/TS strict ES2015 verts |
| Fichiers installés | 6 XLSX natifs/ES5, CSV, erreurs/abort et rollback historique verts |
| Bundles du paquet installé | full-min et bare : 2/2 verts |

Les suites finales ont duré 82,29 secondes sur Windows x64, Node 24.21.0/npm 11.19.0,
CPU Intel(R) Core(TM) Ultra 7 155H. Cette durée unique est un temps de validation ;
elle ne constitue pas un benchmark ni une mesure de gain. Un seul test historique
(`serialises to model`, Workbook) reste désactivé dans chacun des deux passages.

## Correctif du harnais ES5

La première passe était verte, mais deux fichiers partagés importaient directement
le runtime natif. Le diagnostic rouge a enregistré 10 cas et 170 modules natifs
malgré `EXCEL_BUILD=es5`. Les imports des tests de transport et de cycle de vie
passent maintenant par `verquire`. Le test de cycle de vie conserve son typage via
`index.d`. Le diagnostic final charge les modules ES5 attendus et aucun module
natif. La totalité des suites a ensuite été relancée (r2).

La vérification reproductible conservée est :

```sh
node -r ts-node/register/files docs/reports/full-requalification-es5-selection.ts
```

Ce diagnostic enregistre les 10 tests et inspecte le graphe réel de modules ;
`npm run test:all` exécute ensuite leurs assertions avec le reste des suites.
Les preuves rouges/vertes et les deux campagnes restent conservées.

## Packaging et compatibilité

Le qualificateur a exécuté `npm pack --dry-run`, créé la tarball locale, puis
installé celle-ci hors du dépôt avec dépendances de production seules et scripts
désactivés. `NODE_OPTIONS`/`NODE_PATH` sont retirés à l’invocation et la résolution
globale est désactivée pour les consommateurs. TypeScript est installé séparément
après la vérification runtime. Les imports CommonJS, façades historiques, types
stricts ES2015 et rollback sont vérifiés. Les archives upstream restent exclues
du paquet.

Archive finale : `.baseline/webpack-packaging/webpack-full-requalification-r2/protobi-exceljs-4.4.0-protobi.10.tgz`
(6 015 607 octets, 1 159 fichiers). SHA256 :
`aaddbde66c1845363f6d87cbbf484514a2d157442fbf047b7c9c2c691df176ec`.
Elle est identique octet par octet à la tarball qualifiée après le nettoyage précédent.

Les 1 092 fichiers préexistants ont été comparés : 1 090 sont inchangés ; seuls
les deux fichiers de tests ont reçu le correctif de sélection. Les sources sous
`src`, le contrat public, le manifest, le lockfile et les rapports antérieurs
restent inchangés.

## Preuves et limites

- Rapport final (`docs/reports/full-requalification-final.json`), journal complet r2 (`docs/reports/full-requalification-r2-suites.log`), installation isolée finale (`docs/reports/webpack-full-requalification-r2.json`).
- Inventaire exhaustif de cette campagne (`docs/requalification-files.txt`).
- ES5 qualifié ici sous Node 24 ; aucune nouvelle promesse de support des anciens Node. Node 20/22, Excel/lecteur indépendant et benchmarks de volume gardent les résultats datés des campagnes précédentes ; ils ne sont pas annoncés rejoués.

Prochaine action : revue des résultats et de la tarball locale. Aucune publication,
modification de registre ou de production.
