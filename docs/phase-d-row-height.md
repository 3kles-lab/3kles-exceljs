# Phase D — Hauteur des lignes dans Excel

Le défaut 24 → 16 est corrigé dans les sorties document, streaming historique et streaming asynchrone. La cause déclenchante démontrée est l'absence de `sheetView` dans la feuille. La correction sérialise une vue minimale quand aucune vue n'a été fournie ; elle conserve `ht="24"` et ne modifie pas les hauteurs du modèle.

## Environnement et portée

Mesures du 17 novembre 2026, Windows x64 `10.0.26200`, Node `v24.21.0`, TypeScript `3.9.10`, cible ES2015/CommonJS. Microsoft Excel `16.0`, build `19725`, séparateur décimal français. HEAD de référence : `46db092b8a08a498c008f98f69404bb97c9985c2` ; corrections et migration présentes dans le worktree de la branche `qualify/xlsx-phase-d`.

Les contrôles finaux ci-dessous exécutent le JavaScript généré depuis les sources TypeScript. Aucun paquet n'a été publié. Cette vérification porte sur les fixtures décrites ; elle n'établit pas une qualification Excel universelle de toutes les fonctionnalités.

## Preuve avant correction

La fixture historique réelle `.baseline/phase-c-style-fixtures/historical-height.xlsx` contient les hauteurs OOXML `[24, 30, 18, 36, 42]`. Excel les charge comme `[16, 20, 12, 24, 28]`. Un `SaveCopyAs` produit les mêmes hauteurs réduites dans le XML : il ne s'agit donc pas seulement d'un affichage dans l'interface.

Le test de régression a été exécuté avant la correction : **9 succès, 6 échecs**, précisément pour les vues absentes ou vides dans les trois modes. Les cas avec vue explicite passent déjà. Voir `docs/reports/phase-d-height-xml-red.log`.

La qualification Excel avant correction échoue dans les trois cas sans vue et passe dans les neuf cas avec vue normale, figée ou fractionnée. Le rapport conserve hauteurs d'entrée, hauteurs lues par Excel, hauteurs après copie et contrôle CRC : `docs/reports/phase-d-height-excel-red.json`.

## Ablations et contrôle du protocole

`docs/reports/phase-d-height-ablation.json` conserve 26 variantes de véritables archives XLSX. Les parties XML sont modifiées individuellement et chaque archive est contrôlée par JSZip avec `checkCRC32: true` avant ouverture Excel.

| Modification de la fixture historique | Hauteurs lues par Excel |
| --- | --- |
| Aucune | 16, 20, 12, 24, 28 |
| Retrait/modification des descentes de ligne ou de feuille ; retrait de `sheetFormatPr` | 16, 20, 12, 24, 28 |
| Polices complétées par Calibri 11 ; retrait de `knownFonts` ; retrait des styles de ligne/cellule | 16, 20, 12, 24, 28 |
| Retrait des paramètres de page ou DPI ; DPI 96 ou 144 | 16, 20, 12, 24, 28 |
| Variations `fileVersion`, `workbookPr`, version de thème ou ajout d'une vue de classeur | 16, 20, 12, 24, 28 |
| Ajout de `<sheetViews><sheetView workbookViewId="0"/></sheetViews>` uniquement | **24, 30, 18, 36, 42** |
| Ajout d'une vue avec `tabSelected` ou `view="normal"` | 24, 30, 18, 36, 42 |

Le contrôle croisé utilise aussi un fichier créé par Excel : avec sa vue native, la ligne 4 reste à 24 ; retirer seulement `sheetViews` la fait charger à 16. Ce contrôle montre que le déclencheur ne dépend pas du générateur de styles de la bibliothèque.

Le fichier natif a également été fermé puis rouvert avec les appels `Workbooks.Open` à 15 et à 3 arguments, sur la même instance Excel puis une instance neuve : les quatre contrôles restent à 24. Voir `docs/reports/phase-d-height-native-control.json`. Cela écarte le protocole de réouverture comme explication du défaut observé. Le mécanisme interne précis par lequel cette version d'Excel redimensionne une feuille sans vue n'a pas été établi.

Les variantes de diagnostic utilisent une nouvelle archive ZIP en mode STORE pour isoler les parties XML ; ce choix ne modifie pas les options de compression des writers.

## Correction et compatibilité

Deux sérialiseurs ajoutent une vue minimale uniquement lorsque la liste des vues est absente ou vide :

- `lib/xlsx/xform/sheet/worksheet-xform.ts` pour le mode document ;
- `lib/stream/xlsx/worksheet-writer.ts` pour les deux writers streaming.

L'élément ajouté précède `sheetFormatPr` et ne contient ni sélection, ni onglet actif, ni réglage de zoom. Les vues explicites normales, figées et fractionnées conservent leurs paramètres. `worksheet.views` reste inchangé en mémoire, y compris lorsqu'il vaut `[]`. Les signatures synchrones historiques et les signatures asynchrones additives sont conservées.

Le XML de feuille change délibérément pour les vues absentes : une relecture d'un fichier nouvellement écrit expose désormais cette vue normale explicite. Aucune compensation 24 → 36, modification de police, transformation des unités ou modification d'IDs de style n'a été introduite.

Les trois fixtures XML de `WorksheetXform` sans vue ont été adaptées. Deux modèles JSON de résultat de parse reflètent cette vue explicite. Il ne s'agit pas d'une modification des modèles d'entrée.

## Qualification de la sortie compilée

Les chemins ci-dessous sont ceux de l'exécution historique. Depuis le
18 novembre 2026, les tests sont sous `test/`, et les deux diagnostics Excel sous
`tools/qualification/`, compilés sous `build/tools/qualification/`.

Commandes exécutées après compilation globale :

```text
npx mocha --require spec/config/setup --require spec/config/setup-unit spec/unit/xlsx/xform/sheet/worksheet-xform.spec.js spec/integration/worksheet-row-height.spec.js
node benchmarks/qualify-excel-row-height.js --report docs/reports/phase-d-ts-height-excel.json
node benchmarks/verify-excel-styles.js --report-prefix docs/reports/phase-d-ts-height-styles --phase D
```

Résultats conservés :

- **29/29 tests ciblés** : 14 tests de transformation XML et 15 tests de fichiers réels, trois writers, vues absentes/vides ou normales/figées/fractionnées. Ils vérifient la vue minimale, les hauteurs, les valeurs, les options explicites et l'absence de mutation du modèle. `docs/reports/phase-d-ts-height-compiled-tests.log`
- **12/12 fichiers ouverts par Excel** : trois writers × quatre vues. Les hauteurs 18, 24, 30, 36 et 42 sont conservées pour des lignes vides/non vides et avec/sans police de ligne partielle. Les ZIP d'entrée et de copie sont contrôlés par CRC, les hauteurs OOXML de la copie restent identiques et la dernière valeur est vérifiée. `docs/reports/phase-d-ts-height-excel.json`, journal (`docs/reports/phase-d-ts-height-excel.log`)
- **3/3 fixtures de styles et valeurs ouvertes par Excel** : gras de ligne vide, police de cellule nulle, remplissage, bordure, alignement, retour à la ligne, format numérique, protection, héritage de colonne, hauteur 24, dernière valeur, `false`, `0`, date, formule et résultat. `docs/reports/phase-d-ts-height-styles-verification.json`, observations (`docs/reports/phase-d-ts-height-styles-observed.json`), journal (`docs/reports/phase-d-ts-height-styles.log`)

Les ouvertures Excel sont faites en lecture seule avec `CorruptLoad=xlNormalLoad (0)`, sans demande de récupération. `DisplayAlerts=false` ; aucune propriété fictive `RepairMode` n'est supposée. Les copies sont réalisées avec `SaveCopyAs` et les fichiers d'entrée ne sont pas réenregistrés. Les instances Excel et fichiers temporaires de ces deux qualifications sont fermés/supprimés en `finally`.

Les rapports A–C et les rapports rouges/verts antérieurs à la migration sont conservés. `verify-excel-styles.ts` accepte désormais un préfixe de rapport et une phase ; ses chemins C par défaut restent disponibles. Le contrôle détaillé de la migration XLSX est consigné dans `docs/reports/phase-d-ts-xlsx-review.json`.

## Limites restantes

Ces résultats concernent une version et une configuration Excel sous Windows. LibreOffice et les autres versions d'Excel n'ont pas été rejoués dans ce sous-ensemble. La fidélité de fonctionnalités absentes de ces fixtures doit être appréciée à partir de la qualification générale, et les mesures mémoire ne sont pas couvertes par ce document.
