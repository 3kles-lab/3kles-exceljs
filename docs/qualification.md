# Qualification

## Final 1.0.0 review — 18 November 2026

The native and ES5 runs each passed 901 unit tests, 268 integration tests and
one end-to-end test. The native run also passed the three TypeScript tests,
three Jasmine browser tests and six distribution checks. The integration
suite covers committing before reading a buffered `Duplex` and reporting a
destroy error when a stream has already started closing.

A clean checkout passed `npm ci --ignore-scripts`, `npm run lint` and package
qualification on Windows with Node 24 and Chrome 112. The rollback probe
downloaded the pinned historical tarball in that checkout and verified its
SHA-256. The installed candidate, historical package and local alias passed
CommonJS and strict TypeScript ES2015 checks. Both installed browser bundles
passed their smoke tests.

See the [development guide](development.md) for reproduction commands. Test
logs, package inventories and archives are local outputs under `docs/reports/`
and `.baseline/`. The reports below record the earlier phases.

## Qualification observée — phases C, D et E, 17 novembre 2026

La qualification de l'outillage courant est dans [webpack-build.md](webpack-build.md),
avec artefact installé, sources propres et tests natifs/ES5. Les bilans ci-dessous
restent l'historique des versions précédentes.

Les commandes et chemins des bilans historiques gardent leur date d'exécution.
L'organisation et les commandes du 18 novembre 2026 sont dans
[development.md](development.md), sans nouvelle mesure de volume implicite.

La **suite courante est décrite dans [phase-e.md](phase-e.md)** après organisation
src/dist et installation de tarball isolée. Les mesures mémoire et contrôles Excel
indépendants restent dans [phase-d.md](phase-d.md). Les sections ci-dessous conservent le bilan C
et ses échecs initiaux : les constats de hauteur, Jasmine et TypeScript y sont
historiques. Les nouveaux résultats compilés figurent dans les rapports D.

## Bilan historique de phase C

**Implémentation et Gate C ciblée terminées ; Gate D de publication non franchie.**
Aucune publication, version, dépendance, registre ou application consommatrice
n'a été modifié. Référence Git/npm : `46db092b8a08a498c008f98f69404bb97c9985c2` /
`@protobi/exceljs@4.4.0-protobi.10`. Les modifications C sont dans le worktree,
sur `feat/async-workbook-writer`, pas dans ce SHA de référence. Leur inventaire
et leurs empreintes sont conservés dans `phase-c-files.txt` et
`reports/phase-c-final-checks.json`.

## Méthode et environnement

Windows 11 x64, Intel Core Ultra 7 155H, Node 24.21.0, npm 11.19.0, mêmes
dépendances verrouillées qu'en A. Les scripts enregistrent `process.versions`,
CPU/OS, HWM, options et versions des dépendances. Aucun worker Milo utilisé.

`benchmarks/async-streaming-qualification.js` utilise la vraie API publique :
chaque ligne est attendue via `commitAsync()`, puis le commit du classeur.
Données historiques : xorshift32 seed `0x12345678`, shifts 13/17/5, 12 colonnes
de 80 caractères, police A alternant bold true/false, trois styles avec défaut,
largeur20, shared strings false et styles true sauf smokes explicitement séparés.
Sink fichier HWM64 Kio et callback retardé1 ms pour les profils lents.

Chaque profil démarre dans un enfant neuf : `--max-old-space-size=96
--max-semi-space-size=8`, limite V8 mesurée125 829 120 octets (120 Mio), garde
RSS512 Mio, timeout interne180 s et parent200 s. Les fichiers temporaires sont
supprimés après validation ou échec. Timeout1 ms : sortie code1 en369 ms, sans
hard kill ni dossier restant (`phase-c-benchmark-timeout-cleanup.json`).

Métriques : heapUsed, RSS, external, arrayBuffers ; queues source lecture et
écriture, batch incomplet, pont archiver-utils, archive, moteur ZIP, sink et
disque ; lignes non commitées, écouteurs d'échec et streams suivis. Échantillons
toutes les250 ms et aux checkpoints128 lignes. Les pics sont échantillonnés,
pas des maxima absolus ; les compteurs logiques peuvent partager des allocations.
La mémoire de validation est distincte de celle du writer.

Chaque succès vérifie taille et CRC32 de **tous** les membres ZIP, parcourt le
XML via SAX indépendant d'ExcelJS (nombre de lignes et dernière valeur), puis
relit toutes les lignes avec WorkbookReader et vérifie `L{nombre}`. Cette
validation de volume ne compare pas chaque valeur de chaque cellule ; les cas
mixtes sont vérifiés séparément par les tests de fidélité et Excel.

## Matrice finale, après regroupement borné

Mio =1 048 576 octets. Durée writer uniquement, hors relecture.
Rapports bruts : `reports/phase-c-volume-summary.json` et chaque profil associé.

| Profil | Durée ms | XLSX octets | Pic RSS Mio | Pic logique pipeline Mio | Lignes relues |
| --- | ---: | ---: | ---: | ---: | ---: |
| 0 rapide ZIP6 | 35 | 5 578 | 77,62 | 0 échantillonné | 0 |
| 1 rapide ZIP6 | 40 | 6 626 | 79,20 | 0,002 | 1 |
| 10 rapide ZIP6 | 37 | 14 828 | 80,15 | 0,016 | 10 |
| 10k rapide ZIP6 | 912 | 9 062 760 | 97,23 | 0,40 | 10 000 |
| 10k lent ZIP6 r1 | 10 562 | 9 062 761 | 102,89 | 3,79 | 10 000 |
| 10k lent ZIP6 r2 | 10 876 | 9 062 760 | 106,43 | 3,93 | 10 000 |
| 10k lent ZIP6 r3 | 10 780 | 9 062 761 | 105,28 | 3,88 | 10 000 |
| 80k lent ZIP6 | 54 303 | 72 558 605 | 107,82 | 3,93 | 80 000 |
| 80k lent ZIP0 | 32 654 | 130 480 880 | 115,13 | 4,43 | 80 000 |
| 120k lent ZIP0 | 46 825 | 196 037 562 | 115,46 | 4,43 | 120 000 |
| 10 shared strings | 36 | 15 226 | 80,64 | 0,004 | 10 |
| 10 sans styles | 42 | 14 778 | 79,52 | 0,016 | 10 |

Maximum logique de la matrice : **4 648 249 octets**, batch compris, sous le
critère8 Mio. Source lecture au plus262 144 octets dans ces profils, écriture
au plus1730 ; batch au plus65 487 (<65 536). Les grandes lignes/en-têtes testés
séparément vérifient la borne générale de fragments64 Kio et de queues
HWM256 Kio + fragment, avec stockage propre de taille exacte.
Au plus quatre abonnements d'échec et trois streams suivis ont été observés,
sans croissance avec le nombre de lignes ; le nettoyage est aussi testé.

À120k : fichier186,96 Mio, heapUsed pic39 449 560 octets (~37,62 Mio), external
16 407 285, arrayBuffers13 901 738, RSS121 065 472 (~115,46 Mio). Pas d'OOM
sous la heap limite120 Mio ; 120000 lignes et dernière cellule vérifiées.
Cela ne transforme pas la heap limite en plafond universel de RSS.

## Comparaison avec A et itération intermédiaire conservée

La baseline A avait un pic du **pont** de112,48 Mio à80k ZIP6 et un RSS de
267,83 Mio à120k ZIP0. C mesure toutes les queues, batch compris : les deux
définitions de compteurs ne sont pas identiques, aucune soustraction ou
proportion directe entre elles n'est annoncée. Le legacy reste sans garantie
mémoire nouvelle ; `benchmarks/streaming-baseline.js` demeure intact et permet
de reproduire son accumulation.

L'itération C initiale émettait un petit bloc par ligne. Son profil80k ZIP0 a
atteint le timeout180 s avec ce sink pénalisant chaque chunk. Les résultats et
l'échec sont conservés sous `phase-c-unbatched-volume-*`. Un test rouge a ensuite
prouvé l'absence de regroupement, puis le transport natif a reçu **un seul
batch incomplet de64 Kio**. Les petits commits n'attendent pas son remplissage,
EOF flushe une copie exacte de sa fin, et le mécanisme natif continue de
ralentir les écritures quand sa queue lisible est pleine. La matrice finale a
été intégralement rejouée après ce changement ; aucune hausse de heap, baisse
artificielle de HWM ou modification de compression n'a servi à masquer le défaut.

Les durées A/C de grands profils sont des observations uniques sur poste
utilisateur : 80k ZIP6 41,8/54,3 s, 80k ZIP0 22,7/32,7 s, 120k ZIP0 33,4/46,8 s.
La nouvelle API attend réellement le débit et fait les copies nécessaires à
la propriété des fragments ; cela constitue un compromis explicite. Une
attribution précise des écarts exige trois répétitions propres de chaque grand
profil et l'analyse CPU/I/O en D. Seul10k lent dispose de trois répétitions ici.
**Aucun gain de performance ni équivalence de débit n'est affirmé.**

Les128 octets supplémentaires observés en ZIP0 sont expliqués, pas ignorés :
sur une fixture à dates fixes, neuf contenus OOXML et leurs neuf charges
compressées sont identiques octet par octet au paquet historique ; huit parties
globales désormais streamées portent chacune un descripteur ZIP signé de16
octets. Ordre des entrées et flags sont enregistrés dans
`reports/phase-c-zip-equivalence.json`. Compression méthode8/niveau0 inchangée.

## Contrat, régressions et fidélité

- Tests écrits/exécutés rouges avant runtime : constructeur absent22 échecs,
  module transport absent, types absents ; journaux `phase-c-*-red.log` conservés.
- Transport : cinq tests dont stockage exact des fragments, UTF-8/CRC,
  pression aval, annulation et batching. Les tests de batching ont échoué avant
  son ajout. Pas de promesse globale pending avec une réaction conservée par ligne.
- Contrat public :26 tests, incluant modèle libéré, arrêt/reprise sur sink
  bloqué500 ms, doublons et concurrence, une feuille active, en-têtes de12000
  colonnes, grandes lignes Unicode,5000 validations,1000 commentaires, relations,
  ENOSPC/EPIPE/close/abort/signal, filename wx et remplacement détecté.
- Lifecycle : cinq régressions rouges puis vertes : attentes finish/end
  annulables, emitClose:false, erreur `_destroy` après finish et mémoïsation de
  feuille fermée implicitement. Les listeners de l'appelant restent présents.
- Styles : huit tests verts document/legacy/async, avec font, fill, border,
  alignment, numFmt, protection, styles hérités, hauteur XML, cellules Null et
  style de ligne sans aucune cellule créée. `hasValues` conserve son sens.
- Fidélité : trois comparaisons legacy/async, six vrais XLSX : scalaires, dates,
  rich text Unicode, erreurs, formules résultats0/false/2, merges, validations,
  vues, mise en page, noms définis et images de fond Buffer/fichier, CRC et
  octets médias préservés. Les limites de lecture `''` et notes seules sont
  explicitement séparées des serializers.

La régression de pression de A a été adaptée au contrat adopté en B : le test
de10k isolé vérifie la borne8 Mio sur **AsyncWorkbookWriter**, plus CRC/relecture.
Exiger ce plafond du commit legacy synchrone contredirait la décision de
compatibilité. Le script historique et sa preuve rouge ne sont pas effacés.

## Suites et imports exécutés

| Commande / étape | Résultat réel | Preuve |
| --- | --- | --- |
| `npm test` final | build réussi ;891 unitaires verts +1 pending,243 intégrations vertes,1 end-to-end vert ; ne termine pas Jasmine | `phase-c-full-tests-final.log` |
| Jasmine verrouillé1108766 installé | Chrome112 démarre ; harnais Grunt arrêté après183 s sans fin | `phase-c-chromium-install.log`, `phase-c-jasmine-timeout.json` |
| `node benchmarks/verify-browser-build.js` | harnais original en échec de bootstrap (`describe`/`jasmine` absents), trois tests existants verts avec bootstrap explicite et zéro pageerror | `phase-c-browser-check.json` |
| `npm run test:typescript` | deux verts, un échec préexistant sur `XLSX#createInputStream` | `phase-c-typescript-full.log` |
| TypeScript3.9 strict ES2018 sans DOM | exemples publics compilés,22 assertions négatives vérifiées | `phase-c-types-examples-final.log` |
| CommonJS `dist/es5` sur Node24 | vrai XLSX, CRC et relecture passés | `phase-c-es5-smoke.json` |
| `npm run test:dist` | six verts | `phase-c-dist-tests.log` |
| ESLint ciblé / syntaxe / diff whitespace du code | réussis, aucun formatter global | journaux ciblés et `phase-c-final-checks.json` |

L'absence de boot du harnais généré explique son blocage et était observable
avant l'extension. Aucun fichier Grunt/template ou dépendance n'est modifié
pour le masquer. Le passage indépendant des trois specs ne signifie **pas**
que `npm test` est vert. Les rapports A/B restent intacts.

## Excel indépendant : succès ciblés et échec réel de hauteur

`node benchmarks/verify-excel-styles.js` génère trois fichiers, ouvre Excel16
en lecture seule avec `CorruptLoad=0` (`xlNormalLoad`), sans demande de réparation,
et contrôle les valeurs via COM. La documentation Microsoft précise que le
chargement normal par l'object model ne tente pas de récupération :
[Workbooks.Open](https://learn.microsoft.com/en-us/office/vba/api/excel.workbooks.open).
Ce protocole ne suppose pas une propriété `RepairMode` indisponible.

Les styles de lignes vides, Null italic/fill/border/alignment/numFmt/protection,
styles de colonne, date, formules et valeurs0/false sont bien retrouvés dans
les trois modes. Les formats sont comparés en tenant compte du séparateur
décimal COM français ; valeurs brutes conservées dans le rapport.

**La commande termine cependant code1** : hauteur XML24 lue16 dans Excel,
pour document/legacy/async. Le même résultat est reproduit avec le npm historique.
La copie Excel réécrit effectivement24/30/18/36/42 en16/20/12/24/28 : ce n'est
pas seulement un mauvais accessor COM. L'hypothèse DPI n'est pas prouvée et
aucune normalisation ad hoc ni assertion assouplie n'est utilisée.

Résultats : `reports/phase-c-excel-verification.json` (`passed:false`,
`styleAndValueChecksPassed:true`) et `phase-c-row-height-diagnostic.json`.
Les sources ne sont pas resauvegardées. La cause de l'écart de hauteur reste
à établir avant qualification D ; ce constat interdit toute publication.

## Limites restantes et suite

Gate D non franchie : hauteur Excel, harnais Jasmine, test TypeScript historique,
matrice Linux/autres Node, performance contrôlée et fonctionnalités non exercées
restent à traiter/qualifier. Shared strings true et styles false ont un smoke
de10 lignes, pas une qualification gros volume ; sortie buffer conserve son
coût proportionnel au fichier. Les tables/métadonnées, modèle appelant et plus
grande partie matérialisée restent hors borne constante totale.

Le correctif de C n'est pas un adaptateur d'application : aucune modification
Milo, worker, bundle ou consommateur. Prochaine action : diagnostic isolé de la
hauteur et correction du harnais de qualification dans leurs incréments propres,
puis qualification D complète et packaging E sans publication automatique.
