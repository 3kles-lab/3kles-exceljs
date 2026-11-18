# Baseline — phase A, 17 novembre 2026

Ce rapport conserve les commandes et résultats de la phase A. Depuis le
18 novembre 2026, les tests sont sous `test/` et les diagnostics ponctuels sous
`tools/qualification/`. Les commandes courantes sont dans
[development.md](development.md) ; les anciens chemins ci-dessous ne sont pas
des commandes de validation de la nouvelle organisation.

## Statut et périmètre

**Phase A terminée pour l'audit et les reproductions. Gate A franchie.**
Les deux défauts ont des reproductions automatiques indépendantes et des tests
rouges conservés. Aucune correction fonctionnelle n'a commencé. La phase B
dispose d'une proposition dans `adr/0001-streaming-backpressure.md`, dont les
budgets et le contrat doivent être confirmés avant la phase C. Ceci ne vaut
pas qualification de publication (Gate D non franchie).

À l'ouverture, ce dossier ne contenait pas encore de dépôt Git :
`git status`, branche et SHA étaient indisponibles (« not a git repository »).
L'historique public complet a été récupéré, puis le commit exact npm a été
checkouté. Branche locale : `audit/protobi-streaming-baseline`.
Les deux documents historiques déjà suivis par Git dans `docs/` sont conservés.
Aucun commit local n'a été créé.

## Référence qualifiée et provenance

- Paquet : `@protobi/exceljs@4.4.0-protobi.10`, nom historique conservé.
- `npm view ... gitHead` et HEAD local :
  `46db092b8a08a498c008f98f69404bb97c9985c2`.
- Source : <https://github.com/protobi/exceljs/tree/46db092b8a08a498c008f98f69404bb97c9985c2>.
- SHA1 tarball : `b50697f26d7830ebf7f0631ec3ca711474990740`.
- Intégrité : `sha512-HqDMG0gUmmHqxnGo8djHZSNYg53Y+OR/vrU9sBJQTzop2yN0SZRxxU4eme6j+7kUo5ywMl6Z+oPjTV40G0cOZA==`.
- 543 fichiers publiés ; 187 communs à Git/npm, **187 identiques octet par
  octet**, aucun différent. Les 356 fichiers npm supplémentaires sont sous
  `dist/`. Les 409 fichiers Git supplémentaires concernent notamment tests,
  documentation et outillage. Aucun `lib/` publié ne diffère du commit.
- Comparaison avec les blobs Git via `git cat-file`, pour éviter de confondre
  conversions CRLF Windows et écarts du paquet. Détail exhaustif :
  `reports/package-provenance.json`.
- Licence MIT, copyright Guyon Roche 2014–2019 et notices conservés.
  Aucune dépendance ajoutée, aucun changement de registre/version/licence.
  Le registre effectif lu par `npm config get registry` est
  `https://registry.npmjs.org/` ; ce n'est pas une décision de publication interne.

Le minimum déclaré `engines.node >=8.3.0` ne correspond pas aux dépendances
installées : archiver 7.0.1 exige >=14, tmp >=14.14, readable-stream 4.7.0
imbriqué accepte `^12.22 || ^14.17 || >=16`. Cela ne prouve pas un support
runtime sur chacun de ces Node. La suite Mocha 11 exige des versions plus
récentes. La CI upstream annonce Node 10–20 et Windows/macOS/Linux ; cette
matrice n'a pas été reproduite. Le build navigateur appartient au package
hérité ; le contrat de support du fork interne reste à décider.

## Environnement et installation

Windows 11 Professionnel 10.0.26200 x64 ; Intel Core Ultra 7 155H,
16 cœurs / 22 processeurs logiques ; environ 31,48 Gio RAM visible.
Node **24.21.0**, npm **11.19.0**, Git **2.56.0.windows.1**.
`process.versions`, OS, CPU et options sont enregistrés dans chaque mesure.

`npm ci --ignore-scripts --no-audit --no-fund` échoue `ERESOLVE` :
eslint-config-airbnb-base 14.2.1 réclame ESLint 5/6/7, le lock contient
ESLint 8.57.1. La commande suivante réussit, 1 417 packages :

```powershell
npm ci --legacy-peer-deps --ignore-scripts --no-audit --no-fund
```

Les scripts d'installation tiers n'ont pas été exécutés. Aucun manifest ni
lockfile modifié. SHA256 du lockfile :
`c7ace91d0cc1d1415f190d54c3123315c063a49941ec613a6462e02486bb332a`.
Versions installées et licences des dépendances directes et composants ZIP
importants : `reports/package-provenance.json`. Les avertissements de
dépréciation/outillage ne constituent pas un audit de sécurité ; aucun bump
opportuniste n'a été effectué.

## Reproductions et causes prouvées

**Pression aval.** Avec sink dont le premier callback est retenu, 8 192 lignes
sont produites et commitées, `row.commit()` retourne toujours `undefined`.
Le sink a écrit **0 octet** avant libération. À 4 096 lignes : 2 490 368 octets
dans les queues du pont ; à 8 192 : 9 109 504 octets, plus 17 330 dans StreamBuf.
Le pont a un highWaterMark de 16 Kio et sa writableLength atteint 9 043 968.
Les buffers d'archiver affichent aussi 1 Mio en lecture et 1 Mio en écriture.
Ces sommes sont logiques, pas des allocations indépendantes à additionner
sans réserve. Le modèle contient **0 ligne non commitée**.
Après libération : 8 192 lignes, dernière cellule `L8192`, valeur attendue,
CRC32 de chaque membre ZIP et relecture ExcelJS validés.

Cause : `StreamBuf.write()` async n'est pas attendu ; en batch et flush,
`_pipe()` est lancé sans attente et ignore `write()===false`. Les ponts
archiver-utils accumulent les octets malgré la pression native en aval.
Voir la cartographie et les événements dans `architecture.md`.

**Styles vides.** Le diagnostic génère un XLSX streaming et un XLSX document.
Le streaming perd quatre cas : style de ligne sans cellule, Null stylé,
undefined stylé, style de ligne avec cellule Null. Le document conserve ces
styles de cellules mais perd aussi le style de ligne sans cellule.
Causes : garde `row.hasValues || row.height` dans `_writeRow()`, puis
`Row.model` null sans hauteur ni cellule. `CellXform` sait sérialiser Null stylé
quand la ligne lui parvient. Contrôles hauteur, Null près d'une valeur,
`0`, `false`, style de `''` et ligne sparse conservés. XML de `''` présent,
mais sa valeur se relit `null` : écart de lecteur identifié séparément.
Les deux ZIP ont des CRC valides ; dernière cellule `A20="last-row"`.

**Fermeture prématurée.** Un troisième diagnostic isolé détruit le sink sans
erreur au premier chunk : `close` reçu, `finish` absent, commit toujours pendant
après 511 ms. L'enfant est borné à 5 s et détruit l'archive après observation.
Pas de correction ni de qualification revendiquée pour ce cas.

## Protocole de volume

`benchmarks/streaming-baseline.js` utilise directement WorkbookWriter : seed
xorshift32 `0x12345678`, shifts 13/17/5 ; 12 cellules ASCII de 80 caractères par
ligne ; font A alternant `bold:true/false`, trois styles avec le défaut ;
colonnes largeur 20 ; `useStyles:true`, `useSharedStrings:false` ; chaque ligne
commitée. `setImmediate` toutes les 128 lignes sert à observer, sans contrôle
de débit. Destination Writable HWM 64 Kio vers fichier HWM 64 Kio, délai de
1 ms par chunk pour le profil lent. Aucun worker de l'application.

Chaque profil tourne dans un enfant neuf avec
`--max-old-space-size=96 --max-semi-space-size=8` : limite V8 mesurée
**125 829 120 octets (120 Mio)**. RSS de sécurité 512 Mio, timeout interne
180 s, timeout parent 200 s. Nettoyage des fichiers temporaires en sortie
normale ou échec. Le timeout du harnais a aussi été déclenché volontairement
à 1 ms : sortie code 1 « Baseline timed out », sans succès factice.

Échantillons toutes les 250 ms et aux checkpoints de 128 lignes : heapUsed,
external, arrayBuffers, RSS, StreamBuf, ponts, archive, destination, disque,
lignes du modèle, styles et shared strings. Les pics sont **échantillonnés**,
pas des maxima absolus. Les pics et durées de génération/finalisation excluent
la validation. La validation relit tous les membres ZIP en flux, vérifie
CRC32/taille, parse les lignes et la dernière valeur via SAX indépendamment
d'ExcelJS, puis relit toutes les lignes avec WorkbookReader. Aucun XLSX
volumineux n'est chargé intégralement en mémoire par le harnais.

## Résultats locaux

Valeurs brutes dans `reports/volume-summary.json` et `reports/volume-*.json`.
Mio = 1 048 576 octets ; durée du writer uniquement.

| Profil | Durée ms | XLSX octets | Pic RSS Mio | Pic heapUsed Mio | Pic pont ZIP Mio | Lignes relues |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 0, rapide, ZIP 6 | 40 | 5 549 | 76,89 | 20,19 | 0 | 0 |
| 1, rapide, ZIP 6 | 37 | 6 628 | 77,21 | 20,43 | 0 | 1 |
| 10, rapide, ZIP 6 | 39 | 14 830 | 77,92 | 21,20 | 0 | 10 |
| 10k, rapide, ZIP 6 | 1 160 | 9 062 762 | 116,99 | 30,41 | 14,00 | 10 000 |
| 10k, lent r1, ZIP 6 | 7 040 | 9 062 762 | 119,38 | 30,15 | 14,00 | 10 000 |
| 10k, lent r2, ZIP 6 | 10 354 | 9 062 762 | 121,79 | 31,83 | 14,00 | 10 000 |
| 10k, lent r3, ZIP 6 | 9 968 | 9 062 762 | 120,42 | 31,00 | 14,00 | 10 000 |
| 80k, lent, ZIP 6 | 41 800 | 72 558 605 | 229,50 | 38,31 | 112,48 | 80 000 |
| 80k, lent, ZIP 0 | 22 696 | 130 480 752 | 212,40 | 39,54 | 103,48 | 80 000 |
| 120k, lent, ZIP 0 | 33 400 | 196 037 434 | 267,83 | 38,97 | 156,06 | 120 000 |
| npm publié, 10k rapide, ZIP 6 | 938 | 9 062 761 | 118,91 | 31,93 | 14,00 | 10 000 |

Les profils locaux et npm utilisent les mêmes dépendances du lock local.
Le paquet npm est extrait sous `.baseline/npm/package`, sans changement des
applications. La taille compressée 10k diffère d'un octet entre deux runs ;
les métadonnées temporelles ne sont pas figées. L'équivalence de données est
validée, aucune égalité binaire des XLSX n'est revendiquée. Les sources npm/Git
sont, elles, identiques octet par octet.

À 120k, fichier de **186,96 Mio**, limite de heap **120 Mio**, pic heapUsed
**38,97 Mio**, external **163,69 Mio**, arrayBuffers **161,30 Mio**, RSS
**267,83 Mio**. Cela reproduit un fichier plus gros que la heap **sans OOM**,
mais n'établit aucune borne sur external/RSS. La rétention XML reste le défaut.

Les mesures historiques accessibles dans Milo rapportent 14 Mio à 10k,
112,5 Mio à 80k ZIP6 et 196 037 434 octets à 120k ZIP0, pic RSS
280 727 552 octets. Les observations locales retrouvent cet ordre et la taille
exacte du 120k. Les JSON historiques précèdent un passage des fixtures en
TypeScript ; le loader actuel ts-node augmente la mémoire de départ.
Ils ne doivent pas être comparés à une réexécution TS comme s'il s'agissait du
même protocole. Notre générateur est un script Node direct.

Les trois répétitions 10k montrent une variabilité réelle. Le premier profil
lent a chevauché le lancement d'un essai navigateur ; les grands profils n'ont
qu'une répétition, sur poste utilisateur Windows. **Aucun gain CPU/débit ni
pourcentage d'amélioration n'est annoncé**. Refaire des séries propres avant
une comparaison de performance après correction.

Les options shared strings et sans styles ont seulement un smoke de 10 lignes
(`streaming-shared-10.json`, `streaming-no-styles-10.json`), ZIP et dernières
valeurs validés. Elles ne sont pas qualifiées sur gros volume. Les scénarios
sparse/styles sont séparés du benchmark principal.

## Tests exécutés et limites

| Commande / étape | Résultat | Preuve |
| --- | --- | --- |
| `node benchmarks/audit-package.js` | réussite | package-provenance.json |
| `node benchmarks/reproduce-empty-styles.js --output docs/reports/empty-styles-baseline.json` | diagnostic réussi, quatre pertes streaming identifiées | empty-styles-baseline.json |
| `npm test` | build réussi ; 886 unitaires verts, 1 pending ; arrêt intégration sur les quatre repros styles alors présents | upstream-full-tests.log |
| Mocha intégration avec exclusion explicite des deux nouveaux fichiers | 200 verts | upstream-integration-tests.log |
| `npm run test:end-to-end` | 1 vert | upstream-end-to-end-tests.log |
| `npm run test:dist` | 6 verts | upstream-dist-tests.log |
| deux nouveaux fichiers Mocha | **1 vert, 5 rouges attendus**, après réglage du volume du repro pression | reproductions-tests.log |
| `npm run test:typescript` | 1 vert, 1 échec préexistant `createInputStream` | upstream-typescript-tests.log |
| `npm run test:jasmine` | Chromium 1108766 absent (scripts install non exécutés) | upstream-jasmine-tests.log |
| Jasmine avec Chrome local via `PUPPETEER_EXECUTABLE_PATH` | démarrage Chrome 157 ; aucune fin après 173 s, processus d'essai arrêté | upstream-jasmine-local-chrome-tests.log + timeout.txt |
| `node benchmarks/run-baseline.js` | 11 profils terminés, CRC et relectures validés | volume-summary.json |
| `node --check` des scripts, ESLint ciblé | réussite ; voir journaux | new-benchmark-eslint.log, audit-scripts-eslint.log |
| `git diff --exit-code -- lib package.json package-lock.json excel.js index.d.ts` | réussite | contrôle final, sources non modifiées |

L'échec TypeScript est antérieur aux changements fonctionnels (aucun réalisé).
La suite globale n'est **pas verte** et les tests rouges sont conservés
intentionnellement pour les corrections futures. Le seuil de 1 Mio de ce repro
est un détecteur diagnostique, pas une garantie d'API legacy ni le budget ADR.

Excel est installé sur ce poste, mais son ouverture/relecture n'a pas été
exécutée. LibreOffice n'a pas été trouvé aux emplacements inspectés. Les
contrôles XML/CRC indépendants ne remplacent pas un lecteur XLSX indépendant ni
une ouverture sans réparation : cela reste obligatoire pour la qualification
des futures corrections de sérialisation. Les modes erreur disque/EPIPE,
annulation API, multi-feuilles entrelacées, styles exhaustifs, données mixtes,
sortie buffer séparée et Windows/Linux restent dans la matrice de phase D.

## Reproduction depuis ce dépôt

```powershell
npm view @protobi/exceljs@4.4.0-protobi.10 --json > .baseline/npm-metadata.json
npm pack @protobi/exceljs@4.4.0-protobi.10 --pack-destination .baseline --json > .baseline/npm-pack.json
node benchmarks/audit-package.js
node benchmarks/reproduce-empty-styles.js --output docs/reports/empty-styles-baseline.json
node benchmarks/streaming-baseline.js --rows 8192 --delay-ms 0 --compression 0 --gated --report docs/reports/streaming-gated-8192.json
# Extraction npm requise pour le dernier profil du runner.
New-Item -ItemType Directory -Force .baseline/npm
tar -xzf .baseline/protobi-exceljs-4.4.0-protobi.10.tgz -C .baseline/npm
node benchmarks/run-baseline.js
node benchmarks/reproduce-premature-close.js
npx mocha --require spec/config/setup spec/integration/workbook-writer-backpressure.spec.js spec/integration/workbook-writer-empty-styles.spec.js
```

Pour les suites existantes hors nouvelles reproductions :

```powershell
npm run test:unit
npx mocha --require spec/config/setup spec/integration --recursive --ignore spec/integration/workbook-writer-backpressure.spec.js --ignore spec/integration/workbook-writer-empty-styles.spec.js
npm run test:end-to-end
npm run test:dist
npm run test:typescript
npm run test:jasmine
```

Créer `.baseline` avant les commandes de téléchargement si le dossier n'existe
pas. Les scripts acceptent le BOM des redirections PowerShell pour les
métadonnées npm. Les données générées sont synthétiques, sans données métier.

Rapports historiques consultés **en lecture seule** :

- `C:/GitRepository/3KLES/tools/milo2/bundles/excel-suite/docs/workbook-writer-qualification.md`
- Rapports externes Milo2 du 17 novembre 2026 : `writer-qualification.json`
  et `writer-larger-than-heap.json`, consultés sans modification.
- générateur/protocole : `bundles/excel-suite/test/fixtures/workbook-writer-volume-child.ts:90`,
  `test/workbook-writer-volume.test.ts:18`, fidélité `test/workbook-writer-fidelity.test.ts:188`.

## Suite concrète

Confirmer par un incrément de tests le contrat additif proposé et ses bornes,
puis implémenter le transport du writer sans altérer les signatures legacy.
Traiter ensuite les deux gardes de styles dans un incrément distinct. Le nom
interne, registre, support Node et choix navigateur seront explicites avant
packaging. Aucun worker, bundle de production, consommateur, registre ou
package publié n'a été modifié. Inventaire exhaustif des nouveaux fichiers :
`phase-a-files.txt`.
