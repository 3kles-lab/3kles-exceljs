# ADR0003 — Organisation des sources et distribution compatible

Le build Babel/Grunt et les adaptateurs de travail lib décrits ci-dessous sont
remplacés par [ADR0004](0004-webpack-clean-workspace.md). Sources src et sortie
dist restent. [ADR0005](0005-root-package-publication.md) définit désormais
les façades historiques générées à la racine et la publication npm directe.

17 novembre2026. Demande : organiser la bibliothèque selon les notions des
autres libs3KLES, référence locale `3kles-corebe`, puis qualifier le packaging
sans publication. Cette décision complète ADR0002 et remplace son choix initial
de sources TypeScript à côté des JavaScript.

## Référence examinée

`3kles-corebe/src/index.ts` agrège des barrels par domaine (`index.api.ts`,
`index.generic.ts`, `index.utils.ts`). Ses interfaces sont proches des classes
de leur domaine (`*.interface.ts`, `I*.ts`). Sources et sorties sont séparées ;
CommonJS est son format Node. Sa cibleES2022, ses catégories backend et son
bundle Webpack unique ne définissent pas le contrat de cette bibliothèque XLSX.
Aucun fichier corebe ni application consommatrice n'est modifié.

## Options et choix

| Option | Effet | Décision |
| --- | --- | --- |
| Sources sous src, compilation native vers lib | faible changement, mais ne respecte pas le dossier de build dist demandé explicitement | écartée |
| Sources sous src, runtime sous dist et façades lib | respecte le dossier de build demandé ; nécessite Babel sur le graphe canonique dist, pas sur les façades | retenue |
| Bundle unique et suppression des anciens chemins | compromet deep imports, identité des classes et distribution existante | exclue |

Organisation : `src/{doc,csv,stream,xlsx,utils,platform,entries}`, point d'entrée
`src/index.ts`, barrels des domaines document/streaming et contrats locaux.
`doc` désigne le modèle document ExcelJS (Workbook, Worksheet, Row, Cell),
`xlsx/xform` la sérialisation OOXML. Les writers/readers restent des writers/readers ;
aucune notion de service HTTP n'est ajoutée artificiellement.

La compilation reste **TypeScript ES2015 / CommonJS**, sans mise à jour de
dépendance. `tsconfig.build.json` définit `rootDir:src` et `outDir:dist`.
`lib` contient uniquement les adaptateurs générés et assets nécessaires.
Les entrées historiques exceljs.nodejs/browser/bare restent des adaptateurs vers
les nouvelles entrées de domaine ; `package.main` vise `dist/index.js` et le root CommonJS conserve sa forme et
l'identité des constructeurs. Les points excel.js/index.d.ts et les chemins
lib/** et dist/es5/** restent compatibles ; aucun exports restrictif n'est ajouté.

Le contrat public manuel `index.d.ts` reste contrôlé : les types inférés des
modèles historiques dynamiques ne le remplacent pas ; sa copie sous dist est identique.
Les sources, les assets
JSON/XML/.rels et les sourcemaps nécessaires sont inclus explicitement dans
la distribution. Les rapports A–D sont conservés comme observations de leurs
versions, et la phaseE aura ses propres empreintes.

Le graphe ES5 est produit par Babel directement depuis les modules natifs dist,
avec cible syntaxique explicite IE11, puis copié sous dist/es5. Les adaptateurs
lib ne sont pas transpilés dans ce graphe, afin de ne jamais retomber sur le natif.
L'entrée native conserve la garde Node<10 ; l'entrée ES5 reste celle historique
sans cette garde. Cela ne qualifie pas les dépendances modernes sur anciens Node.
Les assets JSON/XML/.rels sont copiés dans les trois layouts, dont ES5.
Les adaptateurs navigateur/bare vivent dans entries, pour ne jamais émettre
une entrée native sous le nom réservé au bundle UMD dist/exceljs.bare.js.

La première installation production isolée a reproduit l'absence des polyfills
requis par l'entrée CJS browser. core-js et regenerator-runtime passent des
devDependencies aux dependencies avec les plages et versions verrouillées
inchangées. Les deux licences MIT sont vérifiées. Aucune version, URL résolue
ou intégrité des1423 entrées du lockfile n'a changé ; seuls les rôles dev/prod
et les déclarations directes sont ajustés. Les preuves restent en rapports E.

## Validation exigée

Test rouge de structure avant déplacement ; compilation et vérification des
sorties ; tests existants ; identité root/deep imports ; vraie sortie ES5 et
bundle navigateur ; npm pack dry-run et tarball réelle ; installation sans lien
au dépôt dans un consommateur temporaire ; exemples JS et TS strict ES2015 ;
réinstallation du paquet historique pour éprouver le rollback. Aucun publish,
changement de registre, nom/version de production ou déploiement.
