# Corrections et optimisation — 18 novembre 2026

Les défauts TABLE-READ-01 et RD-01 sont corrigés. Les mesures appariées montrent
une baisse des durées des deux writers sur les profils de 10 000 lignes.
Le writer async conserve le gain RSS d'environ 44 % sur 80 000 lignes.
Sur ce dernier profil, il reste 1,6 % plus lent que Protobi dans les médianes
observées, avec une durée inférieure de 3,8 % à sa version avant correction.

Les [résultats structurés](comparison-protobi-fixes-2026-11-18.results.json)
conservent les empreintes, les assertions des deux lecteurs, les mesures brutes,
les plages min/max et les références aux journaux. Le [rapport initial](comparison-protobi-2026-11-18.md)
reste conservé comme état antérieur.

## Corrections

- **TABLE-READ-01** : l'import d'un tableau reconstruit ses lignes depuis les cellules déjà chargées, sans réécrire leurs valeurs ou styles. Les en-têtes désactivés, les totaux et leurs formules/résultats restent préservés. Les modifications ultérieures, déplacements et commits successifs gardent une plage correcte. Les caches de formules `0`, `false` et `''` sont conservés dans le modèle éditable du tableau.
- **RD-01** : les lecteurs document et streaming distinguent les chaînes vides explicites des cellules sans contenu. Les chaînes inline et partagées, les runs riches vides et les espaces significatifs sont couverts. Les cellules sans élément de valeur restent `null`.

Les tests existants de fidélité vérifient maintenant la relecture de `''`.
L'ancienne assertion qui attendait le défaut `'' → null` a été corrigée.
Les nouvelles régressions vérifient aussi les valeurs absentes, afin de
conserver cette distinction.

## Optimisations

Le chemin legacy conserve son contrat `Promise<boolean>` pour StreamBuf, avec
moins d'enveloppes async/générateurs sur les écritures qui remplissent simplement
un batch. Le chemin async évite les attentes déjà satisfaites après ouverture
de la feuille et réduit les promesses intermédiaires des opérations de commit.
Le verrou, la déduplication des commits et la propagation de la première erreur
restent vérifiés.

Les deux writers utilisent des blocs de sortie zlib de **64 Kio par défaut**.
Les options explicites du consommateur, notamment `zip.zlib.chunkSize`, et le
niveau de compression sont respectés. Les options fournies sont copiées avant
la normalisation d'Archiver. Sur le profil compressé de 10 000 lignes, les appels
au sink passent de **1 104 à 690**, soit **37,5 % de moins**. Le test dédié
vérifie CRC, XML identique, relecture et maintien de DEFLATE.

La cible **ES2015 est conservée**. Les fragments de transport restent limités à
64 Kio et ses high-water marks à 256 Kio. Le batching, l'attente de callback et
de drain, les annulations et les bornes de queues sont conservés. Le changement
de bloc zlib représente une allocation constante supplémentaire d'environ
48 Kio par compresseur actif ; il ne retient pas les lignes du classeur.

## Validation finale

**2 402 tests réussis, aucun échec ni test suspendu**, sur la distribution finale :

| Suite | Natif | ES5 |
| --- | ---: | ---: |
| Unitaires | 908 | 908 |
| Intégration | 286 | 286 |
| End-to-end | 1 | 1 |
| TypeScript | 3 | — |
| Navigateur | 3 | — |
| Distribution | 6 | — |

Navigateur : HeadlessChrome `112.0.5614.0`, Jasmine `3.8.0`. Après correction de
l'ancienne assertion, les intégrations natives et la suite ES5 ont été
relancées. Les autres étapes natives vertes utilisent le même runtime ; son
manifeste SHA-256 est identique entre les campagnes et les mesures finales.
Les journaux des deux campagnes sont référencés par la synthèse structurée.

La comparaison comporte **20 scénarios de fichiers** : 12 parités et
8 améliorations, dont les deux défauts corrigés, sans différence inattendue ni
défaut courant partagé. Les **8 scénarios de cycle de vie** passent également :
7 réussites et 1 amélioration de l'API async.

Le harnais enregistre séparément les assertions du producteur et celles de
chaque lecteur. Le lecteur actuel doit réussir sur tous les fichiers valides,
y compris ceux produits par Protobi. Les erreurs du lecteur Protobi restent
visibles dans les résultats. Elles ne peuvent plus masquer un échec actuel.
Le contrôle rouge avec la distribution figée avant correction retrouve les
deux défauts ; la distribution corrigée les classe comme améliorations.

Le défaut de fermeture silencieuse reste hérité par les writers legacy :
commit encore pendant à 1 500 ms. Le writer async rejette correctement avec
`ERR_STREAM_PREMATURE_CLOSE`. Cette distinction, déjà documentée, est conservée.

## Comparaisons appariées

Référence : `@protobi/exceljs@4.4.0-protobi.10`, archive SHA-256
`5b45f5f9f5efd718b33e494ec05d197493dd065343bafa2f36f645ec235a533b`.
La distribution 3KLES avant correction a été copiée à part avec son manifeste,
puis réexécutée dans la même session que la distribution optimisée. Les deux
portent la version `1.0.0` ; leurs empreintes identifient le code mesuré.

Windows x64, Intel Core Ultra 7 155H, Node `24.21.0`, mêmes dépendances résolues,
données déterministes et options de compression. Les niveaux restent 6 pour
10 000 lignes et 0 pour 80 000 lignes ; le nouveau défaut de taille de bloc
zlib est enregistré comme modification d'implémentation. Chaque mesure tourne
dans un nouveau processus sans compilateur TypeScript, heap ancien 96 Mio,
semi-space 8 Mio. Les modes tournent dans l'ordre de passage et aucune suite
de tests ne s'exécute pendant les mesures.

Toutes les durées ci-dessous couvrent l'écriture et la finalisation, **hors
validation**. Les mémoires sont des pics RSS échantillonnés pendant l'écriture,
avec `1 Mio = 1 048 576 octets`. Il y a trois répétitions par ligne du tableau.
Les pourcentages avant/après utilisent les relevés appariés de cette session.

| Mode, 10 000 lignes | Rapide, médiane s | Lent, médiane s | RSS rapide, Mio | RSS lent, Mio |
| --- | ---: | ---: | ---: | ---: |
| Protobi | 1,139 | 6,987 | 121,2 | 123,4 |
| Legacy avant | 1,213 | 7,129 | 127,0 | 127,5 |
| Legacy optimisé | 1,051 | 4,680 | 121,9 | 119,9 |
| Async avant | 1,263 | 7,397 | 103,3 | 109,8 |
| Async optimisé | 1,013 | 5,735 | 105,3 | 106,3 |

Le sink lent retarde chaque écriture de 1 ms. Les durées médianes du legacy
baissent de **13,4 %** sur le profil rapide et de **34,4 %** sur le lent.
Celles de l'async baissent de **19,8 %** et **22,5 %**. Les deux modes optimisés
sont plus rapides que Protobi sur ces deux profils dans cette campagne.

Le RSS async rapide augmente d'environ 2 Mio par rapport à la version figée,
tandis que son RSS lent diminue. Le gain mémoire n'est donc pas une baisse de
chaque mesure isolée ; la conservation du comportement en volume est vérifiée
séparément ci-dessous.

| 80 000 lignes, sink lent, niveau 0 | Durée min / médiane / max, s | RSS médian, Mio |
| --- | ---: | ---: |
| Protobi | 23,058 / 23,421 / 23,623 | 214,0 |
| Async avant | 24,338 / 24,741 / 24,921 | 119,1 |
| Async optimisé | 23,697 / 23,799 / 24,287 | 119,1 |

Le RSS async médian est conservé : **119,06 Mio après**, contre **119,09 Mio
avant**. Il reste **44,4 % inférieur à Protobi**. La durée médiane baisse de
**3,8 %** par rapport à la version figée, et reste **1,6 % supérieure à Protobi**.
Le niveau 0 n'apporte pas le même bénéfice de découpage que le profil compressé.

Les **39 mesures de volume** ont validé tous les CRC et tailles ZIP, les lignes
XML, la dernière valeur et le lecteur streaming. La somme maximale des queues
logiques instrumentées du writer async actuel est de **4 655 276 octets**,
sous le garde-fou existant de 8 Mio. Cette somme n'est pas le RSS et ne se
compare pas directement au compteur de pont du writer legacy.

Le heap async médian à 80 000 lignes reste supérieur à celui de Protobi
(46,1 contre 38,7 Mio). La réduction du RSS provient principalement du transport
borné et de ses buffers, sans promesse de baisse universelle des allocations.

## Reproduction et limites

```sh
npm test
npm run test:comparison -- --previous-module .baseline/comparison-before-fixes-20261118 --modes protobi,previous-legacy,current-legacy,previous-async,current-async
node build/benchmarks/compare-protobi.js --profiles 80k-slow-store --repeats 3 --previous-module .baseline/comparison-before-fixes-20261118 --modes protobi,previous-async,current-async
npm run lint
npm run check:generated
```

La distribution figée est un artefact local. Sur un autre checkout, la
comparaison standard `npm run test:comparison` reste disponible contre Protobi.
Les commandes conservent leurs preuves dans un nouveau répertoire `.baseline/`.

Ces résultats décrivent ces charges et cette machine ; trois répétitions ne
constituent pas une garantie de performance générale. Les contrôles en volume
ne comparent pas chaque cellule : les fixtures mixtes fournissent les assertions
détaillées. Les deux lecteurs partagent une origine commune ; ZIP/CRC et XML
sont vérifiés indépendamment, sans nouvelle ouverture Excel/LibreOffice,
recalcul de formules ou validation OOXML exhaustive. Les cardinalités non
bornées de styles/shared strings et les sinks conservant la sortie en mémoire
restent hors d'une garantie de mémoire constante.
