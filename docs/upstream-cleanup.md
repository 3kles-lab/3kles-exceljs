# Nettoyage du squelette upstream — complément de phase E

17 novembre 2026. Branche `chore/prune-upstream-scaffolding`, base
`46db092b8a08a498c008f98f69404bb97c9985c2`. Tout reste local, sans publication.

## Périmètre et décision

Le dépôt hérite de documents, templates et automatisations de gouvernance
ExcelJS/Protobi qui ne participent ni aux imports ni au build npm. Ils sont
archivés plutôt que détruits pour conserver la provenance et les modifications
locales antérieures. Les huit fichiers GitHub incluent deux workflows adaptés
localement lors du précédent incrément : leur contenu actuel est préservé.
Il ne reste aucune configuration CI active ; aucun autre fournisseur n'est ajouté.

| Ancienne surface | Destination ou action |
| --- | --- |
| `.github/` : financement, bots, templates, workflows | `docs/reference/legacy-protobi/github/` (8 fichiers) |
| `README.md`, `README_zh.md` | `docs/reference/upstream-docs/` ; nouveau README français à la racine |
| `CONTRIBUTING.md`, `FORK.md`, `MODEL.md`, `TODO.txt`, `UPGRADE-4.0.md` | `docs/reference/upstream-docs/` (5 fichiers) |
| Attributions | `LICENSE` inchangée, ajout de `NOTICE.md` |
| `.gitignore`, `.gitattributes` | suppression de commentaires/règles d'anciens outils et correction du commentaire sur les sources |
| Packaging | retrait de l'ancien README chinois, inclusion de NOTICE et des guides actuels, exclusion explicite des archives dans la qualification |
| Reliquats de harnais | titres des deux pages manuelles passés à Webpack, suppression de deux globals inutilisés et de l'entrée inexistante excel.js.map dans la liste npm |

Restent actifs : `src`, tests/fixtures, benchmarks, outils TypeScript,
configurations Webpack/TypeScript/npm/Git, types publics,
licence et changelog. `dist` et `build` sont les répertoires de sorties ;
`.baseline` conserve les preuves locales. Les façades historiques lib/excel.js
existent uniquement dans le staging du paquet.

Le nom/version, le registre, le lockfile, les dépendances runtime, les sources
et le contrat public ne changent pas. Les archives ne sont pas distribuées dans
la tarball. Le README actuel renvoie à la référence API upstream figée.

## Vérification et preuves

La capture avant nettoyage est `.baseline/docs-cleanup-before.json` ; elle
contient les empreintes des 15 fichiers déplacés et des fichiers protégés.
Les journaux et le résultat de qualification de ce complément sont nommés
`upstream-cleanup-*` et `webpack-upstream-cleanup-*` dans les rapports.
Les rapports précédents sont conservés sans réécriture.

Les suites runtime complètes du précédent incrément ne sont pas rejouées pour
ce changement de documentation/packaging. Une comparaison des sources,
déclarations et sorties runtime vérifie leur identité ; le build, les contrôles
de propreté, les liens du README livré et l'installation isolée JS/TS valident
la nouvelle archive. L'inventaire exhaustif et les résultats finaux sont dans
`docs/reports/upstream-cleanup-final.json` et `docs/upstream-cleanup-files.txt`.

## Reprise et rollback

Pour rétablir un document ou une configuration archivée, déplacer le fichier
conservé vers son chemin d'origine indiqué par l'inventaire. La capture contient
son SHA256. Rejouer le build si les listes de fichiers distribués changent.
Le rollback d'une adoption de la bibliothèque reste décrit dans
[le guide de rollback](migration/rollback.md).

Prochaine étape : revue du dépôt nettoyé et de la tarball locale. Aucune
publication, modification de production ou création de CI implicite.

## Résultat final

Build TypeScript/Webpack réussi ;1946 sorties et empreintes vérifiées.
Deux tests ciblés de propreté/colonnes ES5 passent. Les577 fichiers protégés,
les15 archives et les756 sorties runtime sont identiques à la capture.

La qualification finale est `docs/reports/webpack-upstream-cleanup-r2.json` :
pack dry-run, tarball réelle et installation isolée JS/TS,6 XLSX natifs/ES5,
CSV, erreurs/abort, rollback historique et2 bundles navigateur sont verts
sous Node24.21.0 Windows/Chrome112. Les1159 fichiers installés sont identiques
au staging. Le rapport r1 est une étape intermédiaire conservée.

Archive finale : `.baseline/webpack-packaging/webpack-upstream-cleanup-r2/protobi-exceljs-4.4.0-protobi.10.tgz`
(6015607 octets), SHA256 `aaddbde66c1845363f6d87cbbf484514a2d157442fbf047b7c9c2c691df176ec`.
Les sources et API n’ont pas changé ; la suite complète antérieure n’est pas
rejouée. Aucune publication ni modification de production.
