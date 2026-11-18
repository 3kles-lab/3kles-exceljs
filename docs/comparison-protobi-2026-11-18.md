# Comparaison avec Protobi — 18 novembre 2026

Aucune régression fonctionnelle détectée dans les cas exécutés. Les corrections
de styles et de vues sont confirmées, et le writer async gère correctement les
erreurs et annulations testées. Les mesures révèlent cependant un coût en durée
et deux défauts de relecture partagés avec Protobi. La campagne ne permet donc
pas de conclure à une amélioration sur tous les axes.

Les [résultats structurés](comparison-protobi-2026-11-18.results.json) conservent
les observations, assertions, écarts, empreintes et références aux journaux.

## Références et méthode

- Actuel : `@3kles/3kles-exceljs@1.0.0`, HEAD `b74e295`, avec empreintes du runtime réellement mesuré dans le JSON.
- Référence : `@protobi/exceljs@4.4.0-protobi.10`, [commit Protobi](https://github.com/protobi/exceljs/commit/46db092b8a08a498c008f98f69404bb97c9985c2).
- L'archive npm est extraite à neuf après contrôle SHA-256 : `5b45f5f9f5efd718b33e494ec05d197493dd065343bafa2f36f645ec235a533b`.
- Les deux bibliothèques utilisent exactement la même installation des dépendances verrouillées. Cette comparaison isole donc le runtime de la bibliothèque ; elle ne compare pas deux installations indépendantes avec des versions transitives différentes.
- Windows x64, Intel Core Ultra 7 155H, Node `24.21.0`. Aucun chevauchement entre suites et mesures.

Trois modes sont distingués : Protobi `WorkbookWriter`, actuel `WorkbookWriter`
et actuel `AsyncWorkbookWriter`. Chaque mesure utilise un nouveau processus
sans compilateur TypeScript, un heap ancien de 96 Mio, un semi-space de 8 Mio
et les mêmes données déterministes : 12 colonnes, chaînes de 80 caractères,
police A alternée, styles activés et shared strings désactivées. Les trois modes
tournent dans l'ordre de passage entre les répétitions.

## Vérification fonctionnelle

La suite existante a passé **2 352 tests**, sans échec ni test suspendu :
901 unitaires, 268 intégrations et 1 e2e dans chacun des modes natif et ES5,
puis 3 TypeScript, 3 navigateur et 6 distribution. Navigateur exécuté :
HeadlessChrome `112.0.5614.0`, Jasmine `3.8.0`.

Ces suites ont utilisé le runtime déjà construit. Après reconstruction intégrant
le nouvel outillage, ses **756 fichiers de distribution sont identiques par
empreinte** à ceux testés ; cette reconstruction ne modifie donc pas le runtime
qualifié par les suites.

| Comparaison ciblée | Parité / réussite | Amélioration | Défaut partagé | Régression / différence inattendue |
| --- | ---: | ---: | ---: | ---: |
| 20 scénarios de fichiers | 12 | 6 | 2 | 0 |
| 8 scénarios de flux / cycle de vie | 7 | 1 | 0 | 0 |

Les fichiers couvrent valeurs, formules et résultats en cache, erreurs, rich
text, Unicode, liens, dates et calendrier 1904, styles, cellules fusionnées,
volets figés, mise en page, noms définis, validations, formats conditionnels,
protection, commentaires, PNG, tableaux, pivots et CSV. Les quatre combinaisons
styles/shared strings du streaming sont exercées.

Chaque XLSX est contrôlé par CRC ZIP, analyse XML et relecture croisée avec les
deux bibliothèques. Les scénarios ordinaires exigent la parité des parties XML
canonicalisées et des ressources binaires. Seuls l'UUID volatile du pivot et les
transformations exactes attendues pour les corrections de styles/vues sont
normalisés. Les sorties legacy et async actuelles doivent correspondre aussi
dans les scénarios d'amélioration. Les tableaux croisés sont vérifiés par leurs
champs et caches XML ; leur recalcul dans Excel n'est pas exécuté.

Les six améliorations portent sur les lignes/cellules vides stylées, en document
et streaming, et l'ajout de la vue normale minimale lorsque les vues sont
absentes ou vides. Le modèle public des vues reste inchangé.

Les contrôles de flux couvrent les retours synchrones des commits historiques,
EPIPE/ENOSPC, la fermeture silencieuse prématurée, la lecture d'un Duplex après
commit, l'attente de finalisation et l'annulation avec nettoyage des ressources.
La fermeture silencieuse laisse le commit pendant à 1 500 ms dans les **deux
writers historiques** ; l'async rejette avec `ERR_STREAM_PREMATURE_CLOSE`.
Ce bénéfice nécessite donc l'adoption de l'API async.

Un contrôle supplémentaire a volontairement remplacé les sorties document du
runtime actuel par un XLSX corrompu : le harnais a bien détecté les régressions.

## Défauts hérités conservés dans les résultats

- **TABLE-READ-01** : à la relecture d'un tableau avec ligne de totaux, la première ligne de données est écrasée par les totaux. Le XML écrit contient les bonnes données. Les deux lecteurs reproduisent le défaut sur les fichiers des deux writers. Un tableau sans totaux passe séparément.
- **RD-01** : une chaîne vide explicite, écrite en streaming sans shared strings, est relue `null`. Le cas document utilisant les shared strings passe.

Ces deux cas gardent des assertions rouges et le statut `shared-failure`.
La campagne termine avec `passed-with-known-defects`, et non avec une prétention
d'absence de défaut. Toute défaillance partagée inconnue, différence de sortie
inattendue ou nouvelle signature d'échec fait échouer la commande. Aucun de ces
défauts de runtime n'est corrigé dans ce travail de comparaison.

## Durée et mémoire

Durée d'écriture et finalisation, **hors relecture/validation**. La destination
rapide n'ajoute aucun délai ; la destination lente retarde chaque écriture de
1 ms. Les pics RSS sont échantillonnés pendant l'écriture, pas des maxima
absolus. `Mio = 1 048 576 octets`.

| Profil | Mode | Durée min / médiane / max, s | Pic RSS médian, Mio |
| --- | --- | ---: | ---: |
| 10 000, rapide, compression 6 | Protobi | 1,248 / 1,318 / 1,354 | 120,8 |
| Même profil | Actuel legacy | 1,326 / 1,491 / 1,696 | 126,8 |
| Même profil | Actuel async | 1,405 / 1,560 / 1,831 | 103,8 |
| 10 000, lent, compression 6 | Protobi | 8,758 / 8,845 / 9,471 | 120,8 |
| Même profil | Actuel legacy | 9,205 / 9,317 / 9,349 | 125,8 |
| Même profil | Actuel async | 10,313 / 10,523 / 10,583 | 110,7 |
| 80 000, lent, sans compression | Protobi | 33,085 — une mesure | 215,3 |
| Même profil | Actuel legacy | 33,859 — une mesure | 222,2 |
| Même profil | Actuel async | 33,944 — une mesure | 120,5 |

Il y a trois répétitions par mode sur les deux profils de 10 000 lignes, et une
seule par mode sur 80 000 lignes : **21 mesures de volume**, toutes validées.

Par rapport à Protobi, l'async réduit le pic RSS médian de **14,0 %** sur le
profil rapide à 10 000 lignes et de **8,3 %** sur le profil lent. Les durées
médianes augmentent respectivement de **18,4 %** et **19,0 %**. Sur l'unique
mesure à 80 000 lignes, le pic RSS diminue de **44,0 %**, pour une durée
supérieure de **2,6 %**. Ce dernier résultat doit être confirmé par répétition
avant d'en tirer une conclusion statistique.

Le legacy actuel présente lui aussi un surcoût observé : médiane de durée
**+13,1 %** sur le profil rapide et **+5,3 %** sur le lent. Son pic RSS est
supérieur d'environ 5 à 6 Mio ; une différence d'environ 5 Mo existe déjà avant
la génération. Cela ne prouve pas davantage de rétention de lignes : les
compteurs de pont legacy sont identiques dans ces mesures. Le build ES2015
transforme notamment les `async` du chemin d'écriture en générateurs, ce qui
constitue une piste à profiler, sans attribution causale établie ici.

Le gain constaté concerne le RSS et les buffers de transport, pas une baisse
universelle de toutes les métriques mémoire : sur 80 000 lignes, le pic heap
async est supérieur au pic heap Protobi. Les valeurs brutes restent dans le JSON.

## Reproduction et limites

```sh
npm run test:comparison
npm run test:comparison -- --functional-only
node build/benchmarks/compare-protobi.js --profiles 80k-slow-store --repeats 1
```

Les commandes créent un nouveau répertoire `.baseline/comparison-*` contenant
les classeurs, JSON et journaux. Pour reproduire aussi la suite existante,
exécuter `npm test` séparément, avant les benchmarks. Le [guide de développement](development.md#comparison-with-protobi)
décrit les options et le contrôle de la référence.

Les validations de volume contrôlent tous les CRC et tailles ZIP, le nombre de
lignes XML, la dernière cellule et la lecture en streaming ; elles ne comparent
pas chaque cellule des gros classeurs. Les fixtures mixtes fournissent les
assertions détaillées. Les deux lecteurs partagent une origine commune ; les
contrôles ZIP/XML sont indépendants de ces lecteurs, mais aucune ouverture
Excel/LibreOffice, recalculation de formules ni validation OOXML exhaustive
n'a été rejouée. Aucune généralisation aux autres plateformes ou versions de
Node, aux très grandes tables de styles/shared strings, ou à toute charge de
travail n'est justifiée par ces résultats.

Les sources du runtime sont inchangées. Le travail ajoute le harnais, la
commande npm, son intégration aux empreintes du build et les résultats.
