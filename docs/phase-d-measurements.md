# Phase D — Mesures après compilation TypeScript

Les commandes ci-dessous conservent les chemins de leur exécution du
17 novembre 2026. Les sources des runners restent sous `benchmarks/` et leurs
exécutables courants sous `build/benchmarks/` après `npm run build`.

## Statut et commandes

Lot de mesures terminé le 17 novembre 2026 : **15 cas réussis, aucun échec**.
Les commandes ci-dessous ont été exécutées dans cet ordre, sans chevauchement,
sur les sorties JavaScript du build TypeScript final. Aucun runtime, seuil,
timeout ou paramètre du harnais n'a été modifié pendant ces mesures.

```powershell
node benchmarks/run-phase-d-qualification.js --mode both --smoke --repeats 1 --prefix phase-d-ts-volume-smoke
node benchmarks/run-phase-d-qualification.js --mode both --profiles 10k --repeats 3 --prefix phase-d-ts-volume-10k
node benchmarks/run-phase-d-qualification.js --mode async --profiles 80k-deflate,80k-store,120k-store --repeats 1 --prefix phase-d-ts-volume-large
```

Les trois commandes ont retourné le code 0. Les logs et synthèses sont conservés
sous de nouveaux noms ; les rapports des phases précédentes restent présents :

| Lot | Log | Synthèse et liens vers chaque rapport brut |
| --- | --- | --- |
| 0, 1 et 10 lignes, deux modes | smoke (`docs/reports/phase-d-ts-volume-smoke.log`) | 6 cas (`docs/reports/phase-d-ts-volume-smoke-summary.json`) |
| 10 000 lignes, deux modes, trois répétitions | 10k (`docs/reports/phase-d-ts-volume-10k.log`) | 6 cas et statistiques (`docs/reports/phase-d-ts-volume-10k-summary.json`) |
| Grands profils async | large (`docs/reports/phase-d-ts-volume-large.log`) | 3 cas (`docs/reports/phase-d-ts-volume-large-summary.json`) |

## Environnement et comparabilité

- Windows `10.0.26200`, architecture x64 ; CPU Intel Core Ultra 7 155H,
  22 processeurs logiques ; mémoire physique `33 799 254 016` octets.
- Node.js `24.21.0`, V8 `13.6.233.17-node.53`, TypeScript `3.9.10` pour le build.
- Chaque processus enfant utilise `--max-old-space-size=96` et
  `--max-semi-space-size=8` ; limite V8 constatée : `125 829 120` octets.
- Timeout interne `180 000` ms, timeout parent `200 000` ms ; garde-fou RSS
  `512` Mio. Ces valeurs n'ont pas été abaissées ni relevées.
- Dépendances résolues identiques dans les deux modes : archiver `7.0.1`,
  readable-stream `3.6.2`, jszip `3.10.1`, unzipper `0.10.14`, saxes `5.0.1`.
- Référence Git `46db092b8a08a498c008f98f69404bb97c9985c2`. Le travail est
  non commité : ce SHA identifie la base ; les SHA-256 du runtime et des harnais
  dans chaque JSON identifient les fichiers réellement mesurés.

Le mode historique charge le paquet npm de référence dans
`.baseline/npm/package`. Le mode async charge le runtime local compilé et son
API `AsyncWorkbookWriter`. Les deux modes utilisent la même machine, le même
exécutable Node, la même installation de dépendances et le même dataset :
générateur xorshift32 `13/17/5`, seed `0x12345678`, 12 colonnes, chaînes de
80 caractères par cellule, trois styles au total, `useSharedStrings: false`,
`useStyles: true`. Les valeurs sont générées séquentiellement.

La destination est un vrai fichier, derrière un `Writable` retardant chaque
écriture de `1` ms, avec HWM de `65 536` octets. La compression est au niveau 6
pour smoke/10k/80k-deflate et au niveau 0 pour les profils store. Le mode async
attend les commits réels ; le mode historique conserve ses commits synchrones.
Un yield toutes les 128 lignes permet l'observation. L'ordre apparié à 10k est
historique/async, puis async/historique, puis historique/async. Les suites et
Excel avaient terminé avant le lancement de ce lot.

## Smoke

Toutes les tailles et durées ci-dessous sont les valeurs entières brutes des
rapports ; les durées couvrent l'écriture et la finalisation, hors validation.

| Lignes | Mode | Durée ms | XLSX octets |
| ---: | --- | ---: | ---: |
| 0 | historique | 3086 | 5549 |
| 0 | async | 2941 | 5599 |
| 1 | historique | 2965 | 6627 |
| 1 | async | 3003 | 6650 |
| 10 | historique | 3076 | 14829 |
| 10 | async | 3064 | 14854 |

## 10 000 lignes : trois répétitions

Les pics mémoire et compteurs sont en **octets**, échantillonnés pendant le
writer. `AB` désigne `arrayBuffers`. Le compteur de queues historique est
`zipQueues` (pont logique lecture/écriture uniquement) ; celui du mode async est
`logicalTotal` (toutes les queues instrumentées et le batch). Leurs définitions
diffèrent : aucune comparaison directe de pourcentage entre ces deux compteurs.

| Mode / répétition | Durée ms | XLSX | Pic RSS | Pic heapUsed | Pic external | Pic AB | Pic queues |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| historique 1 | 7653 | 9062762 | 120848384 | 31920920 | 23264035 | 20754104 | 14680064 |
| historique 2 | 7361 | 9062762 | 122462208 | 33164824 | 23198499 | 20688568 | 14680064 |
| historique 3 | 7211 | 9062761 | 122458112 | 33189912 | 23198499 | 20688568 | 14680064 |
| async 1 | 7550 | 9062795 | 112422912 | 32603648 | 15122070 | 12616523 | 3952137 |
| async 2 | 7977 | 9062795 | 110424064 | 30103216 | 14880913 | 12375366 | 4091387 |
| async 3 | 7693 | 9062796 | 111575040 | 30286224 | 15672325 | 13166778 | 3998898 |

| Statistique | Historique | Async |
| --- | ---: | ---: |
| Durée minimum / médiane / maximum, ms | 7211 / 7361 / 7653 | 7550 / 7693 / 7977 |
| Débit médian, lignes/s | 1358.5110718652356 | 1299.8830105290524 |
| Pic RSS médian, octets | 122458112 | 111575040 |
| Pic heapUsed médian, octets | 33164824 | 30286224 |

La médiane async observée est plus longue de `332` ms sur ce profil. Ces trois
répétitions ne permettent pas d'attribuer causalement cet écart ni de conclure à
un gain général. Les tailles légèrement différentes sont conservées dans les
rapports ; la qualification valide le contenu, sans exiger l'identité binaire
des ZIP.

## Grands profils async

Une répétition par profil ; toutes les valeurs de taille/mémoire sont en octets.

| Profil | Durée ms | Débit lignes/s | XLSX | Pic RSS | Pic heapUsed | Pic external | Pic AB | Pic logicalTotal |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 80k-deflate | 39656 | 2017.3492031470648 | 72558668 | 114642944 | 31246696 | 15747105 | 13241558 | 4159563 |
| 80k-store | 23471 | 3408.46150568787 | 130480936 | 122966016 | 48867336 | 10042805 | 7537258 | 4648305 |
| 120k-store | 33941 | 3535.5469785804776 | 196037618 | 122548224 | 48853344 | 10045040 | 7539493 | 4720764 |

Le profil 120k-store produit `196 037 618` octets avec une limite V8 de
`125 829 120` octets, sans OOM. Le pic de `heapUsed` échantillonné est
`48 853 344` octets ; le RSS est mesuré séparément. Il s'agit d'un fichier
produit au-delà de la taille de heap, avec validation des 120 000 lignes, et
non d'une sortie conservée intégralement en `Buffer`.

Pour les profils async 10k/80k/120k mesurés, le plus grand `logicalTotal` est
`4 720 764` octets, sous le critère B04 de `8 388 608` octets (8 Mio). Dans les
trois grands profils, les pics observés sont : source readable `262 144` octets,
batch incomplet `65 488` octets, une ligne non commitée, quatre abonnés d'échec
et trois streams suivis. À la fin de chacun, queues, abonnés d'échec et streams
suivis valent zéro.

Le temps cumulé dans les commits de lignes async est conservé exactement sous
`awaitingCommitMs` dans chaque JSON : il inclut sérialisation et attente, et ne
mesure donc pas exclusivement l'attente aval. Les trois grands profils donnent
respectivement `32762.26579999995`, `18852.98829999981` et
`28592.425299999326` ms. La preuve d'attente sur un aval bloqué appartient aux
tests de contrat ; ces mesures de débit ne s'y substituent pas.

## Intégrité, portée et limites

Pour chacun des 15 cas : état `completed`, code de sortie 0, CRC et taille de
chaque entrée ZIP vérifiés, compte des lignes OOXML exact, relecture ExcelJS
exacte et dernière valeur conforme. Pour les profils non vides, la dernière
adresse est `L<n>` ; les grands profils valident donc `L80000` ou `L120000`.
Les fichiers sur disque ont la même taille que les compteurs d'octets émis.
Le contrôle ZIP/SAX est indépendant du parseur ExcelJS. Aucun de ces grands
fichiers n'a été ouvert dans une application XLSX indépendante pendant ce lot ;
la validation Excel des cas de fidélité reste documentée séparément.

Les pics sont des maxima **échantillonnés**, avec intervalle nominal de 250 ms
et snapshots de début/génération/fin ; ce ne sont pas des pics absolus. Les
grands profils comportent respectivement 157, 92 et 133 échantillons périodiques.
Les mesures mémoire excluent la phase de validation. Les compteurs de queues
sont logiques et peuvent partager du stockage sous-jacent : leur somme n'est
pas une allocation physique, et les maxima par couche ne sont pas
nécessairement simultanés.

La mémoire reste bornée dans les profils observés à cardinalité de styles
constante et sans shared strings. Ce lot ne qualifie pas la mémoire totale avec
une table de shared strings croissante, des métadonnées de cardinalité
croissante, une ligne arbitrairement grande ou une sortie Buffer. Les grands
profils n'ont qu'une répétition, et leur compression diffère ; aucune conclusion
statistique de performance ni comparaison causale compression/store n'en est
déduite. Les grands profils historiques n'ont pas été rejoués dans ce lot.
Windows/Node 24 est l'environnement mesuré ; aucune qualification Linux ou
d'autres versions de Node n'est déduite de ces résultats.

Ces observations satisfont les critères de queues et de volume au-delà de la
heap pour les profils exécutés. Elles complètent les suites et les contrôles de
fidélité de la phase D ; elles n'autorisent aucune publication automatique.
