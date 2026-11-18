# Écarts connus — audit du 17 novembre 2026

Base : `46db092b8a08a498c008f98f69404bb97c9985c2`.
Aucun des défauts ci-dessous n'est corrigé pendant la phase A.

| Référence | Écart | Preuve / statut |
| --- | --- | --- |
| BP-01 | le producteur de lignes n'attend pas la pression aval ; rétention dans le pont archiver-utils | repro automatique sink bloqué + mesures 10k/80k/120k ; voir `baseline.md` |
| ST-01 | styles explicites de cellules Null/undefined perdus sur ligne sans valeur ni hauteur | trois cas rouges liés à la garde `_writeRow()` ; `empty-styles-baseline.json` |
| ST-02 | style de ligne seul, sans aucune cellule, perdu aussi en mode document | `Row.model===null` ; repro séparé de ST-01 dans le même fichier XLSX minimal |
| RB-01 | fermeture silencieuse du sink : commit encore pendant après 500 ms, sans erreur | `premature-close-baseline.json`, enfant timeout 5 s ; pas une preuve d'attente infinie |
| RD-01 | `''` écrit dans le XML avec son style mais relu `null` par ExcelJS | contrôle styles + rapport historique ; défaut de relecture, hors correction du streaming |
| API-01 | `await row.commit()` et `await worksheet.commit()` n'attendent pas le flux | méthodes retournant `void` ; toutes les valeurs de retour des lignes du benchmark vérifiées |
| ENV-01 | minimum Node déclaré `>=8.3.0` incompatible avec les dépendances installées | archiver 7 nécessite >=14, readable-stream 4.7 imbriqué exclut Node 14 <14.17 ; aucune promesse de support sur ces anciens Node |
| ENV-02 | `npm ci` standard échoue sur les peer dependencies ESLint/Airbnb | relance `--legacy-peer-deps --ignore-scripts` réussie ; manifest et lock inchangés |
| TS-01 | test TypeScript existant utilise une API runtime déjà supprimée | `XLSX#createInputStream` lève ; journal `upstream-typescript-tests.log` |
| QA-01 | lecteur XLSX indépendant et ouverture Excel/LibreOffice non encore validés | contrôles ZIP/CRC et SAX indépendants du lecteur ExcelJS ; ils ne prouvent pas l'absence de réparation Excel |

Les scripts de qualification nécessitent Node >=18.18 (outillage seulement),
et ont été exécutés sur Node 24.21.0. Le contrat Node de la future bibliothèque
interne, son nom npm et son registre restent à décider avant packaging.

## Conservation des références

Les changements sont ciblés et vérifiés sur de vrais fichiers XLSX. La licence,
les attributions, les fixtures et les rapports datés sont conservés. Les
conventions de développement courantes sont dans [development.md](development.md).

Le dépôt upstream ignore tout `docs/`. Les documents et résultats de cette
phase sont rendus visibles à Git par ajout forcé ciblé en intention d'ajout ;
la configuration `.gitignore` n'est pas réécrite. Les sources upstream,
manifest, lockfile, licence et déclarations TypeScript restent inchangés.
