# Identité du package 3KLES — 18 novembre 2026

## Packaging courant

Depuis [ADR0005](adr/0005-root-package-publication.md), le build et la publication
suivent le modèle de `3kles-corebe` : `dist/` contient le runtime, et
`build:compatibility` génère `lib/**` et `excel.js` à la racine. Les sorties
sont ignorées par Git. `npm pack` et `npm publish` utilisent cette racine et
le manifest du dépôt, sans garde `prepack` ni compilation pendant la publication.
La CI transmet les distributions et adaptateurs depuis le job de build.
Le nom et la version courants sont ceux du `package.json` racine.

Les sections suivantes sont le compte rendu de la campagne précédente, avec
ses métadonnées, scripts et résultats d'alors. Elles ne constituent pas une
qualification du nouveau packaging depuis la racine.

## Campagne d'identité précédente

Alignement terminé dans le périmètre Windows vérifié. Branche `chore/3kles-package-identity`, base `46db092b8a08a498c008f98f69404bb97c9985c2`, worktree non commité. Aucun package publié.

## Métadonnées et choix de la campagne

| Champ | Valeur qualifiée lors de la campagne |
| --- | --- |
| Nom | `@3kles/3kles-exceljs` |
| Version | `4.4.0-3kles.0` — préversion locale non publiée |
| Auteur / mainteneur | `3Kles Lab` |
| Licence | MIT, notice Guyon Roche et origine ExcelJS/Protobi conservées |
| Format | CommonJS, sources TypeScript ES2015 (ES6) |
| Entrées | `dist/index.js`, `dist/index.d.ts`, `dist/exceljs.min.js` |
| Homepage | organisation `3kles-lab` |

Le scope et l’auteur reprennent les conventions observées dans `3kles-corebe`. Sa licence ISC et ses dépendances applicatives ne sont pas copiées : cette bibliothèque conserve MIT et ses dépendances existantes. La référence historique reste `@protobi/exceljs@4.4.0-protobi.10`. Le remote local est encore celui de cette origine ; aucun lien de dépôt/bugs 3KLES spécifique n’est annoncé sans configuration confirmée. Les liens de provenance restent dans NOTICE.

Les métadonnées de financement et l’ancienne annonce `engines >=8.3.0` sont retirées. Cela ne constitue pas une nouvelle qualification des anciens Node. Le registre et les remotes n’ont pas été modifiés. Le lockfile est synchronisé pour le nouveau nom/version ; ses 577 entrées de dépendances restent strictement identiques.

## Scripts de la campagne

`build` organise nettoyage, contrôle TypeScript, compilation runtime Webpack, workers puis staging. `npm test` exécute désormais natif et ES5 ; `test:native` couvre aussi TypeScript, navigateur et distribution. `test:all` reste un alias compatible. Les synonymes `build:typescript`, `clean-build`, `test:full`, `test:jasmine` et `install-build` sont retirés.

Le garde `prepack` est exécuté en TypeScript et refuse le packaging direct de la racine avant toute opération. Les helpers pack/dry-run créent chacun un répertoire neuf ; la qualification sans `--prefix` génère un préfixe unique. Les préfixes explicites refusent toujours l’écrasement de preuves.

## Validation réelle

| Vérification | Résultat |
| --- | --- |
| `npm ci --dry-run --ignore-scripts` | réussi, aucune nouvelle résolution racine |
| `npm test` — natif | 901 unitaires, 266 intégration, 1 e2e, 3 TypeScript, 3 Jasmine, 6 contrôles dist |
| `npm test` — ES5 | 901 unitaires, 266 intégration, 1 e2e |
| Échecs / tests désactivés | 0 / 0 |
| Build et fraîcheur | TypeScript ES2015/CommonJS, `dist` par défaut, 1 947 artefacts vérifiés |
| `npm run test:package -- --browser` | préfixe automatique neuf, pack dry-run, archive réelle et installation de 1 160 fichiers conformes |
| Helper pack/dry-run | destinations distinctes ; archive réelle identique à la tarball qualifiée |
| Documentation livrée | 41 liens locaux valides |

Les trois consommateurs isolés ont des rôles explicitement vérifiés :

| Dépendance importée | Métadonnées installées | API async | JS / TS strict ES2015 |
| --- | --- | --- | --- |
| `@3kles/3kles-exceljs` | `@3kles/3kles-exceljs@4.4.0-3kles.0` | présente | verts |
| `@protobi/exceljs` (référence) | `@protobi/exceljs@4.4.0-protobi.10` | absente | verts |
| `@protobi/exceljs` (clé locale `file:`) | nouvelle tarball 3KLES | présente | verts |

Le dernier cas valide la transition décrite dans le [guide d’installation](migration/package-rollout.md) : les anciens imports peuvent être conservés en faisant pointer leur clé de dépendance sur la tarball 3KLES. L’import canonique reste le nouveau nom. Le rollback réel conserve l’identité historique et ses limites ; il n’est pas confondu avec cet alias. Les déclarations compilées sont vérifiées sous `dist/index.d.ts` pour le candidat et l’alias.

Les 191 fichiers de `src`, le contrat public et le code JavaScript émis sont inchangés. Les 363 sourcemaps modifiées changent seulement leur namespace Webpack pour le nouveau nom ; mappings, noms et sources embarquées restent identiques. Les trois installations vérifient ZIP/valeurs/styles, CSV et signatures ; deux bundles navigateur sont également validés.

Archive finale : `.baseline/webpack-packaging/webpack-packaging-20261118093515471-7c11e80a882e/3kles-3kles-exceljs-4.4.0-3kles.0.tgz` (6 021 362 octets). SHA256 : `a1b88036425a93b021b05f057e0494799d7bdd6f924eb1645c656968dc7acfc2`.

## Traçabilité et limites

Le premier essai du nouveau garde a utilisé l’ancien helper, qui ignorait ce paramètre et a écrit dans son cache local mutable. L’archive obtenue est identique à la référence canonique précédente. L’ancien contenu de ce cache n’avait pas été capturé ; aucune restauration non vérifiée n’est annoncée. Les neuf archives de qualification contrôlées sont intactes. Le test de régression utilise maintenant une copie temporaire, sans possibilité de pack réel.

Exécution : Windows x64, Node 24.21.0, npm 11.19.0, TypeScript 3.9.10, Chrome 112. Aucune nouvelle promesse Linux, ancien Node ou performance n’est déduite de ces résultats.

- Rapport final (`docs/reports/package-identity-final.json`).
- Qualification et artefact (`docs/reports/package-identity-artifact.json`), journal complet (`docs/reports/package-identity-full-tests.log`).
- Comparaison du paquet (`docs/reports/package-identity-installed-comparison.json`), audit des archives (`docs/reports/package-identity-archive-audit.json`).
- Inventaire exhaustif (`docs/package-identity-files.txt`).

Prochaine action : revue locale du manifest, des guides et de la tarball. Aucune publication, modification de registre ou de production.
