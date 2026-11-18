# Phase D et migration TypeScript ES2015

17 novembre 2026. Branche `refactor/typescript-es2015`, base Git/npm
`46db092b8a08a498c008f98f69404bb97c9985c2`, modifications non commitées.
La migration couvre les sources, tests et outils du dépôt.
Aucune publication, modification de version, de registre ou de consommateur.

## Statut

**Migration et qualification D locale terminées.** Sources, tests et outils
migrés ; compilation, suites fonctionnelles et15 cas de volume verts. La Gate D
est vérifiée pour le périmètre Windows exercé, sans qualification universelle
des OS/anciens Node. Les mesures et limites
ci-dessous définissent précisément la portée de ce résultat.

## Constats et décisions vérifiés

La hauteur Excel24→16 est provoquée, dans l'environnement reproduit, par
l'absence de vue de feuille. Les ablations indépendantes et le contrôle d'un
fichier natif Excel l'isolent. Une vue normale minimale corrige le problème
sans conversion de hauteur, mutation du modèle ou changement des vues fournies.
Voir [diagnostic et preuves](phase-d-row-height.md).

Le harnais Jasmine4 attendait des boot0/boot1 absents de Jasmine3.8 verrouillé.
Il charge maintenant son véritable boot.js ; un test de génération HTML couvre
le défaut. Le test TypeScript historique appelait une API runtime supprimée :
il emploie désormais `xlsx.read()` et `xlsx.write()` simultanément sur un vrai
PassThrough, puis vérifie les données. Aucun ancien point d'entrée supprimé
n'est réintroduit. [Preuves rouges/vertes](phase-d-typescript-runtime.md).

La cible des sources est ES2015 ; les modules émis sont CommonJS pour conserver
les chemins et exports existants. Les `.ts` sont la source de vérité et les
`.js` des sorties vérifiées. Le compilateur existant3.9.10 refuse les erreurs ;
aucun `@ts-ignore`/`@ts-nocheck` n'est utilisé. Le typage historique reste
progressif, avec modèles dynamiques explicites, sans mode strict global.
Les types du transport, du superviseur et des promesses async sont précisés.
[ADR0002](adr/0002-typescript-es2015.md), [guide](typescript-migration.md).

## Changements et inventaire

La compilation couvre449 entrées :177 `lib`,180 `spec`,71 `test`,14 benchmarks,
2 outils,1 déclaration globale et4 fichiers racine. Elle émet448 JavaScript et
448 sourcemaps. `index.d.ts` est conservé intégralement depuis l'entrée en D.

Portée des modifications :

- Source TypeScript pour tous les modules, tests, fixtures exécutables et outils ; JavaScript correspondant régénéré.
- Correction de hauteur dans `worksheet-xform.ts` et `worksheet-writer.ts` ; trois fixtures XML et deux JSON de parse adaptés ;15 tests d'intégration ajoutés.
- Boot Jasmine dans `gruntfile.ts`, test de harnais et réparation du test TypeScript de flux ;8 tests additionnels de qualification async.
- Build TypeScript, contrôle de couverture et de dérive des sorties dans `tools/build.ts`, scripts npm, tsconfig, attributs Git et exclusions des sourcemaps.
- Outils Node de diagnostic Excel, qualification de hauteur, répétitions appariées et rapports isolés ; décisions, rapports et documentation.

L'inventaire exhaustif est conservé dans `phase-d-files.txt` et le rapport final
`reports/phase-d-final-checks.json`. Les sources de chaque lot sont aussi listées
dans les rapports de migration spécialisés. Les107 rapports A–C présents à
l'entrée en D, licence, lockfile, registre et déclarations publiques
sont inchangés : empreintes (`docs/reports/phase-d-ts-preservation.json`).

## Tests exécutés

Windows11 x64, Intel Core Ultra7 155H,16 cœurs/22 threads logiques. Compilateur
TypeScript3.9.10, Jasmine3.8.0, Chromium112.0.5614.0 verrouillés ; Excel16.0
build19725. Dépendances runtime et lockfile inchangés.

| Vérification | Résultat |
| --- | --- |
| `npm test` complet, Node24.21.0 | build +892 unitaires,266 intégration,1 e2e,3 Jasmine ;0 échec |
| `npm run test:typescript` |3 passants |
| `npm run test:dist` |6 contrôles d'inventaire, pas une preuve runtime à eux seuls |
| Node20.20.2 et22.23.5 | chacun892 unitaires,266 intégration,1 e2e,3 TypeScript ; tous verts |
| `EXCEL_BUILD=es5`, Node24 |892 unitaires,266 intégration,1 e2e verts ; les imports directs root/lib restent directs |
| Smoke async explicitement importé de `dist/es5` | fichier réel, valeurs0/false, ligne vide stylée, hauteur24, vue minimale et CRC vérifiés |
| Contrat public TS strict, sans DOM, cible ES2018 | compilation verte,22 assertions négatives vérifiées |
| Excel indépendant après compilation |12/12 hauteurs +3/3 styles/valeurs ; lecture normale, CRC et copies SaveCopyAs contrôlés |
| ZIP historique/async, vues explicitement identiques |9 parties OOXML et payloads compressés identiques ;128 octets supplémentaires =8 descripteurs ZIP de16 octets |
| Build/check TypeScript + sorties générées |449 entrées,896 sorties, sans erreur ni dérive |

Un test unitaire historique reste désactivé (`pending`) ; il n'est pas compté
comme passant. Les audits AST de migration couvrent les modules XLSX, les tests
et les quatre modules async ; les écarts syntaxiques expliqués sont documentés.
Journaux `reports/phase-d-ts-*`, dont `phase-d-ts-npm-test.log`, et inventaires
`phase-d-ts-spec-migration.json`, `phase-d-ts-xlsx-review.json`,
`typescript-runtime-migration-lib.json`.

## Mesures de volume

**15/15 cas verts après compilation**, avec sink lent, heap125829120 octets
(120 Mio), seed/options identiques au protocole historique :0/1/10 lignes dans
les deux modes ;10000 lignes dans les deux modes en trois répétitions appariées ;
80000 lignes en niveaux6/0 et120000 lignes en niveau0 pour l'async.

| Profil async | Durée writer | XLSX octets | Pic heap échantillonné | Pic RSS échantillonné | Queues logiques maximales |
| --- | --- | --- | --- | --- | --- |
| 80000, niveau6 |39656 ms |72558668 |31246696 |114642944 |4159563 |
| 80000, niveau0 |23471 ms |130480936 |48867336 |122966016 |4648305 |
| 120000, niveau0 |33941 ms |196037618 |48853344 |122548224 |4720764 |

Les120000 lignes et la dernière cellule sont relues ; chaque entrée ZIP est
contrôlée par CRC et la taille sur disque correspond au compteur de sortie.
Le XLSX dépasse la heap disponible sans OOM observé. Le maximum de queues
async4720764 octets (4,50 Mio arrondis) reste sous le budget de8 Mio et ne montre
pas d'accumulation XML proportionnelle au volume dans ces cas.

À10000 lignes, les médianes historique/async sont7361/7693 ms (trois répétitions).
Ce lot n'annonce aucun gain de débit : l'écart brut est+332 ms. Le compromis
du writer async est un point d'attente réel et un transport borné. Les grands
volumes ont une seule répétition ; les pics sont échantillonnés pendant le
writer et excluent la validation. Les compteurs de queues historique/async
diffèrent de définition et ne servent pas à calculer un pourcentage comparatif.
Le niveau0 reste la méthode ZIP DEFLATE sans compression utile.

[Mesures et protocole détaillés](phase-d-measurements.md), synthèses
`reports/phase-d-ts-volume-{smoke,10k,large}-summary.json`. Les chiffres C restent
historiques et ne sont pas présentés comme des mesures après migration.

## Limites et prochaine action

Linux et les anciens Node annoncés par le manifest historique ne sont pas
qualifiés par cette campagne Windows. La CI existante n'a pas été déclenchée.
LibreOffice et les autres versions d'Excel ne sont pas revendiqués.
L'installation historique nécessite toujours la gestion des peer dependencies
ESLint/Airbnb documentée en A ; aucune mise à jour de dépendance n'a été faite.
Les avertissements Browserslist/Puppeteer restent présents.

La borne du transport exclut modèle retenu par l'appelant, ligne/partie XML la
plus grande, médias, tables de styles/chaînes uniques et sortie conservée en
mémoire. Les shared strings à forte cardinalité et le mode Buffer ne sont pas
annoncés O(1). Les scripts manuels historiques sont compilés, mais pas tous
exécutés. Les limites de relecture `''`/commentaire Null décrites en C subsistent.

La prochaine étape est E : audit de packaging et test de
consommation isolé, choix explicite du support Node et du package interne,
migration/rollback. Aucune phase E ni publication n'est effectuée dans ce lot.
