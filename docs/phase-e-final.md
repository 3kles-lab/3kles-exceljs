# Phase E — finalisation du packaging et de la migration

17 novembre 2026. Phase E terminée dans le périmètre Windows vérifié. Branche `chore/finalize-phase-e`, base `46db092b8a08a498c008f98f69404bb97c9985c2`, worktree non commité. Aucune publication, aucun changement de registre ou de production.

## Guides livrés et décision

Les [instructions d’installation](migration/package-rollout.md), la [migration async](migration/async-writer.md) et le [rollback](migration/rollback.md) ont été actualisés puis figés avant la construction. Ils précisent TypeScript ES2015 (ES6)/CommonJS, Webpack, `dist` par défaut, le staging `dist/package`, la conservation des imports historiques et l’identification des tarballs par chemin immuable, SHA256 et intégrité npm.

Le rollback restaure ensemble code producteur, manifest, lockfile et artefact. Le constructeur async reste additif ; le paquet historique ne le fournit pas. Les commits synchrones ne deviennent pas attendables et le retour à l’historique ne garantit pas une mémoire bornée. Les guides incluent des exemples JS et TypeScript et distinguent les tests isolés d’une opération de production.

## Packaging effectivement vérifié

Commande exécutée depuis le dépôt :

```sh
npm run test:package -- --prefix phase-e-webpack-finalization-r1 --browser
npm run check:generated
```

Le préfixe est désormais utilisé ; une reprise doit en choisir un nouveau. Les rapports et artefacts existants ne sont pas écrasés.

| Vérification | Résultat |
| --- | --- |
| Build TypeScript/Webpack | ES2015/CommonJS ; 6 compilations ; sortie `dist` |
| Empreintes et propreté | 1 946 artefacts vérifiés ; aucun JS/map parasite |
| Pack dry-run et tarball réelle | 1 159 fichiers installés identiques au staging |
| Installation initiale | production sans compilateur, sans scripts, hors dépôt |
| Imports et types | CommonJS, façades historiques, TypeScript strict ES2015 et 4 assertions négatives |
| Fichiers | 6 XLSX natifs/ES5 relus, valeurs/styles/hauteurs/ZIP, CSV et erreurs/abandon |
| Navigateur installé | full-min et bare : 2/2 verts |
| Maps et assets | 367 maps, 5 106 sources embarquées, 28 copies d’assets identiques |
| Guides installés | 31 liens locaux valides ; 3 exemples TS compilés et 5 XLSX issus des exemples JS/TS relus |

Archive locale finale : `.baseline/webpack-packaging/phase-e-webpack-finalization-r1/protobi-exceljs-4.4.0-protobi.10.tgz` (6 018 515 octets). SHA256 : `72f2aeb126184d7d7afc7f3b855ad2cd7ad049ffb37835ce9686ceb4181a5c2e`. Le manifest conserve le nom/version historiques uniquement pour la qualification ; ils ne distinguent pas cette archive du paquet public.

## Rollback réellement exercé

Un troisième projet temporaire neuf a exécuté **candidat → historique → candidat restauré** dans une même racine d’installation. Chaque état restaure son manifest, lockfile et producteur puis exécute `npm ci --omit=dev --ignore-scripts --no-audit --no-fund`. Les processus Node sont neufs, les sorties sont distinctes et la résolution reste physique dans ce projet.

Les trois étapes passent : constructeur async présent, absent puis présent ; lockfiles inchangés pendant `npm ci` ; intégrités vérifiées ; 1 159 / 543 / 1 159 fichiers installés identiques à leurs références qualifiées. Aucun compilateur n’est installé pour ce cycle ; il exécute les appelants TypeScript déjà compilés et vérifiés dans les consommateurs de base. Les deux installations d’origine sont préservées.

Les trois exemples TypeScript des guides ont aussi été compilés directement depuis les blocs distribués, avec les types locaux de l’artefact correspondant. Les cinq XLSX produits par leurs exemples JS/TS ont été contrôlés par relecture et CRC ZIP.

## Compatibilité, preuves et limites

Seuls les trois guides diffèrent de l’archive précédemment qualifiée. Les sources, déclarations publiques, manifest, lockfile, noms/version et notices restent inchangés. Les dernières suites complètes restent celles de la [réactivation du test historique](workbook-model-test.md) : 900 unitaires, 266 intégrations et 1 e2e dans chaque mode natif/ES5, 3 TypeScript, 3 Jasmine et 6 contrôles dist, sans échec ni test désactivé. Elles ne sont pas annoncées rejouées pour ces seuls changements documentaires.

- Synthèse et empreintes (`docs/reports/phase-e-final-summary.json`).
- Qualification du paquet (`docs/reports/phase-e-webpack-finalization-r1.json`).
- Exemples des guides (`docs/reports/phase-e-final-guide-examples.json`).
- Cycle de rollback (`docs/reports/phase-e-final-rollback.json`).
- Préservation et liens (`docs/reports/phase-e-final-preservation.json`), inventaire exhaustif (`docs/phase-e-final-files.txt`).

Exécution : Windows x64, Node 24.21.0, npm 11.19.0, TypeScript 3.9.10 et Chrome 112. Aucune nouvelle qualification Linux, ancien Node, benchmark de volume ou ouverture Excel indépendante n’est déduite de cette campagne. L’exercice de rollback ne remplace pas les tests et budgets du consommateur de production.

Prochaine action : revue locale des guides et de la tarball. Aucune publication automatique.
