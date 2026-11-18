# Phase E — Organisation, packaging et migration

Le résultat ci-dessous conserve la qualification du build de cette phase.
L'outillage courant est maintenant [Webpack sans sorties parasites](webpack-build.md),
suivant ADR0004 ; ses nouveaux artefacts sont qualifiés séparément.

17 novembre2026. Branche `refactor/source-layout-packaging`, référence
`46db092b8a08a498c008f98f69404bb97c9985c2`. Worktree non commité ; les phases
A–D et les modifications présentes à l'entrée de cette phase sont conservées.

## 1. Phase et statut

**Terminée sur le périmètre Windows qualifié.** Organisation, build, suites et
installation isolée de la tarball finale sont verts. Ses1159 fichiers concordent
avec le worktree ; le seul changement depuis r2 est le changelog final.
Aucune publication, modification de registre ou d'application.

## 2. Constats vérifiés

La référence locale `3kles-corebe` organise les sources sous src, agrège les
exports par domaine et garde les interfaces près des classes concernées.
Ces notions sont reprises, en conservant les domaines ExcelJS doc/csv/stream/
xlsx/utils et les entrées platform. Le dossier de build par défaut est **dist**.

177 sources ont été déplacées, dont173 identiques octet pour octet. Les autres
différences portent sur les imports des entrées, les barrels et l'extraction
de contrats de transport ; son JavaScript reste identique hors commentaires.
Les7 assets JSON/XML/.rels sont copiés sans altération.
Mapping et empreintes (`docs/reports/phase-e-source-layout.json`).

Les tests écrits avant correction ont révélé quatre problèmes de distribution :

- l'ancien répertoire ES5 contenait encore des const/classes ; sa cible Babel est maintenant explicite ;
- des assets, dont le thème JSON, manquaient à cette sortie ; leur copie est explicite ;
- l'ancien nom d'entrée native bare entrait en collision avec le bundle UMD public ; les adaptateurs sont regroupés sous src/entries, hors noms réservés des bundles.
- la consommation production de l'entrée CommonJS browser échouait faute de core-js ; les deux polyfills existants sont maintenant des dependencies runtime, avec mêmes plages et versions verrouillées.

Les preuves rouges sont conservées dans `reports/phase-e-layout-red.log`,
`phase-e-dist-es5-layout-red.log`, `phase-e-es5-assets-red.log` et
`phase-e-bare-bundle-red.log`.
L'échec réel de consommation est conservé dans `phase-e-packaging-r1.json` et
`phase-e-packaging-r1-candidate-commonjs-runtime.log` ; il n'est pas renommé en
succès après correction.

## 3. Décision technique

`tsconfig.build.json` compile src vers dist en **ES2015/CommonJS** avec
noEmitOnError et sources embarquées dans les sourcemaps. L'entrée principale
est dist/index.js ; excel.js et lib/** restent des adaptateurs. Ils renvoient
la même implémentation native et préservent l'identité des constructeurs.
Le contrat manuel index.d.ts est conservé ; sa copie sous dist est identique.

Le graphe ES5 est transpilé directement depuis les implémentations dist,
indépendamment des adaptateurs lib. Ses modules sont parsés en ecmaVersion5
et le chargement est contrôlé pour exclure toute fuite vers le natif. La garde
Node<10 est conservée pour l'entrée native ; l'ancien bootstrap ES5 reste
distinct. Cela ne qualifie pas les dépendances actuelles sur anciens Node.

`prepack` reconstruit depuis des sorties nettoyées et contrôle la cohérence des
artefacts. Il ne publie rien. Le nettoyage est limité aux chemins absolus
build/dist et refuse les liens. [ADR0003](adr/0003-source-layout-packaging.md).

## 4. Changements

Sources regroupées dans src avec barrels document/streaming, interfaces locales,
plateformes et adaptateurs d'entrée. Build et nettoyage TypeScript ; configuration
de compilation native, Babel ES5 et Browserify ; facades lib générées ; manifest
et documentation de consommation inclus dans le package. L'outil
`tools/qualify-package.ts` et ses trois consommateurs TypeScript fournissent
un protocole reproductible hors dépôt.

Le lockfile a6 lignes de différence : déplacement des déclarations directes et
suppression des deux flags dev. Une comparaison exhaustive des1423 entrées ne
trouve aucun changement de version, URL résolue ou intégrité. Les licences MIT
de core-js/regenerator-runtime sont vérifiées sur les versions du dépôt et
sur les versions réellement installées dans le consommateur. Le nouvel arbre
consommateur résout les plages déclarées (core-js3.51.0, JSZip3.10.2, etc.) et
est capturé séparément ; il n'est pas présenté comme identique au lock du dépôt.

L'inventaire exhaustif et les empreintes finales sont conservés dans
`phase-e-files.txt` et `reports/phase-e-final-checks.json` après qualification.

## 5. Tests et mesures

Windows11 x64, Intel Core Ultra7 155H ; Node24.21.0/npm11.19.0,
TypeScript3.9.10, Jasmine3.8/Chromium112. Les journaux distinguent les rouges,
les verts intermédiaires et les résultats de l'état final.

| Vérification finale | Résultat |
| --- | --- |
| npm test complet |897 unitaires +1 pending historique,266 intégration,1 e2e,3 Jasmine ;0 échec |
| TypeScript / inventaire dist |3 /6 passants |
| EXCEL_BUILD=es5, Node24 |897 unitaires +1 pending,266 intégration,1 e2e ; tous verts |
| Recompilation native puis contrôle de dérive |1122 sorties générées et vérifiées |
| Structure après recompilation |5/5 : sources, identités, interfaces/entrées, graphe ES5/syntaxe/bootstrap, UMD bare utilisable sans CommonJS |
| Consommateur candidat isolé |6 XLSX (document/legacy/async × natif/ES5), CSV, erreurs ENOSPC/abort ; tous verts |
| Contrat TypeScript du candidat |strict ES2015, sans DOM, skipLibCheckfalse,4 assertions négatives ; compilation et exécution vertes |
| Rollback historique isolé |2 XLSX +CSV et ancien producteur TypeScript strict ES2015 ; verts |
| Navigateurs depuis paquet installé |full-min et bare en deux pages distinctes, hauteur24 et styles vides conservés |
| Compatibilité de fichiers |352 chemins JS historiques conservés ;7 assets ×4 layouts =28 copies identiques |
| Sourcemaps |371 maps ;2444 sources intégrées et1 résolue ;0 source/map manquante |
| Node20.20.2 /22.23.5 |8 replays JS/TS candidat+historique ; tous verts |

Les deux anciens fichiers de maps d'alias ES5 browser/bare sont absents ; leurs
JavaScript et fonctionnalités restent disponibles et ne référencent aucune map
manquante. Ce changement non API est distingué dans le rapport d'inventaire.

La qualification de tarball réalise npm pack --dry-run et npm pack, installation
production sous le répertoire temporaire système, sans symlink ni NODE_PATH ;
imports CommonJS et historiques ; XLSX réels native/ES5 ; CSV ; erreurs/abort ;
compilation et exécution TypeScript strict ES2015 ; navigateur depuis le paquet
installé ; installation séparée du paquet historique pour éprouver le rollback.
Les rapports `phase-e-packaging-r1/r2/final.json`, `phase-e-final-*`,
`phase-e-node20/22-installed-*.json` et
`phase-e-installed-layout-compatibility.json` conservent commandes, sorties,
empreintes, locks et dossiers isolés. L'archive finale et son intégrité sont
référencées dans `reports/phase-e-final-checks.json`.

Archive qualifiée :
`.baseline/phase-e-packaging/phase-e-packaging-final/protobi-exceljs-4.4.0-protobi.10.tgz`
(6085909 octets,1159 fichiers). SHA256 :
`a29d597a5a10d616622a959f3b2a8cc58a35a309d9aa6db21798bb732555c522`.
Les consommateurs finaux sont conservés sous le répertoire temporaire système,
avec leurs locks de production, exemples compilés et fichiers XLSX ; leurs chemins
exacts sont dans le rapport. La comparaison exhaustive final/r2 et final/worktree
est conservée dans `phase-e-final-artifact-equivalence.json`.

## 6. Risques et limites

Le typage interne demeure progressif, sans mode strict global. Linux et les
anciennes versions Node ne sont pas qualifiés par ces essais Windows. La borne
de mémoire garde les exclusions documentées (modèles appelant, tables uniques,
plus grande partie XML, médias et sortie Buffer). Les mesures D restent celles
de leurs sources ; elles ne sont pas renommées comme résultats E.

Le nom/version historiques restent l'identité de qualification locale. Des
tarballs différentes peuvent porter ce même nom/version ; les empreintes et
lockfiles identifient donc chaque artefact. Aucun usage de npm install @version
ne doit être présenté comme une sélection de ces changements locaux.

## 7. Migration, rollback et prochaine action

[Installation et adoption](migration/package-rollout.md),
[API async et comparaison JS/TS](migration/async-writer.md),
[rollback](migration/rollback.md). Le rollback associe artefact, lockfile et
producteur legacy ; il ne restitue pas les corrections de styles/hauteur du
nouveau writer et doit être éprouvé selon les exigences du consommateur.

Décider séparément de l'identité interne et du support Node/OS avant toute
distribution. Le champ engines historique >=8.3.0 est conservé mais ne vaut
pas qualification de ces anciens runtimes. Aucune
publication ou modification de production ne suit automatiquement cette phase.
