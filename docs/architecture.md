# Architecture auditée — phase A, 17 novembre 2026

L'audit ci-dessous conserve les chemins et lignes de la référence historique.
L'organisation courante est [src vers dist](adr/0003-source-layout-packaging.md),
avec adaptateurs lib et interfaces locales. Le streaming asynchrone additif est
décrit dans [ADR0001](adr/0001-streaming-backpressure.md). Les vérifications de
distribution sont consignées dans [phaseE](phase-e.md).

Organisation courante du 18 novembre 2026 : voir [development.md](development.md).
Les chemins JavaScript des diagnostics ci-dessous désignent leur version auditée ;
les diagnostics actuels sont sous `tools/qualification`, les mesures sous `benchmarks`.

Référence : `@protobi/exceljs@4.4.0-protobi.10`, commit
`46db092b8a08a498c008f98f69404bb97c9985c2`. Aucun fichier `lib/` modifié.
Les numéros de ligne ci-dessous désignent cette référence.

## Chemin des données

```mermaid
flowchart TD
  A[Row.commit : void] --> B[WorksheetWriter._commitRow : retire les lignes en ordre]
  B --> C[_writeRow : prépare RowXform et écrit le XML]
  C --> D[StreamBuf : buffers de 64 Kio, batch]
  D --> E[PassThrough créé par archiver-utils.normalizeInputSource]
  E --> F[archiver : file des parties ZIP, zip-stream, compression]
  F --> G[Writable externe ou fichier ou StreamBuf mémoire]
  G -. pression aval native .-> F
  E -. write false ignoré .-> D
  D -. aucune attente remontée .-> C
```

`_writeRow()` écrit directement dans le stream : toutes ses écritures ne passent
pas par la méthode auxiliaire `_write()`.

| Couche | Comportement vérifié | Attente / pression |
| --- | --- | --- |
| `lib/doc/row.js:29` | `commit()` appelle `_commitRow(this)` et ne retourne rien | `await row.commit()` attend `undefined`, sans synchronisation aval |
| `lib/stream/xlsx/worksheet-writer.js:365` | `_commitRow()` décale les lignes jusqu'à la ligne demandée ; ordre conservé | aucun retour du stream remonté |
| même fichier, `:524`, `:594` | `_write()` et `_writeRow()` ignorent le résultat de `stream.write()` | producteur synchrone sans signal de saturation |
| `lib/stream/xlsx/workbook-writer.js:70` | `_openStream()` crée `StreamBuf({bufSize:65536,batch:true})` puis l'ajoute au ZIP | un stream par partie ; pas de plafond total annoncé |
| `lib/utils/stream-buf.js:235` | `write()` est elle-même `async`, retourne `Promise<true>` et contourne le `write()` standard de Duplex | ni booléen `false` utilisable ni attente par le writer |
| même fichier, `:204`, `:259`, `:288` | `_pipe()` attend le callback aval dans une promesse, mais ses appelants batch/flush ne l'attendent pas ; `pipe.write()` n'est pas inspecté | promesses et écritures simultanées peuvent croître |
| `node_modules/archiver-utils/index.js:77` | `normalizeInputSource()` fait `source.pipe(new PassThrough())` | le `pipe()` custom de StreamBuf stocke le pont dans `pipes` |
| `node_modules/archiver/lib/core.js:36` | highWaterMark de l'archive : 1 Mio dans cette installation | les streams natifs ont une pression aval ; elle ne ralentit pas le producteur de lignes |
| destination | `zip.pipe(destination)` utilise le mécanisme natif | `Writable.write()===false` / `drain` ne traversent pas la chaîne jusqu'à `Row.commit()` |

`StreamBuf.buffers` peut rester petit alors que le XML est retenu dans le pont
`PassThrough`. Mesurer seulement les lignes du modèle ou le premier buffer
masquerait ce phénomène. Les compteurs historiques `zipQueues` additionnent
`writableLength + readableLength` de ces ponts ; ils ne couvrent pas tout
archiver et ne représentent pas une mesure exacte d'allocation : certains
buffers peuvent être partagés entre queues.

Le scénario bloqué de `benchmarks/streaming-baseline.js --gated` laisse le
premier callback du sink en attente pendant la génération, puis le libère.
Le producteur termine malgré cette pression et sans conserver de lignes dans
le modèle. Le ZIP final est ensuite intégralement validé et relu : la rétention
ne résulte pas d'un simple oubli de `row.commit()` ni d'un fichier tronqué.

## Événements et finalisation

- `WorksheetWriter.stream` met le StreamBuf en pause pour ses événements `data`
  (`worksheet-writer.js:198`), sans réguler les appels à `write()`.
- `StreamBuf.end()` lance `_flush()`, appelle `end()` des ponts et émet
  `finish` manuellement (`stream-buf.js:297`). Les promesses `_pipe()` ne sont
  pas attendues avant cet événement.
- `_openStream()` transforme ce `finish` en `zipped`. Ce nom ne prouve pas la
  fin de compression ni la fin de l'archive ZIP.
- `_commitWorksheets()` attend `zipped` pour les feuilles qu'il commite ; une
  feuille déjà commitée est considérée disponible immédiatement. La fin du ZIP
  reste donc indispensable.
- `WorkbookWriter.commit()` est asynchrone ; `worksheet.commit()` et
  `row.commit()` sont synchrones. Le commit du classeur écrit les parties
  supplémentaires puis appelle `_finalize()`.
  Les types exposés confirment ces signatures : `index.d.ts:598`, `:1349`
  déclarent `commit():void`, `:1981` déclare `WorkbookWriter.commit():Promise<void>`.
- `_finalize()` (`workbook-writer.js:337`) ajoute des écouteurs `error` sur le
  sink et l'archive et résout sur `finish` du sink. Il n'observe pas `close`
  prématuré et n'attend pas la promesse renvoyée par `zip.finalize()`.
- Les erreurs antérieures à `_finalize()`, l'annulation, le rejet des callbacks
  `_pipe()` et les fermetures prématurées nécessitent une politique commune.
  Le scénario isolé `benchmarks/reproduce-premature-close.js` démontre un
  commit encore pendant après 500 ms malgré `close`, sans `finish` ni erreur.
  Cela n'est pas une preuve d'attente infinie ; l'enfant est borné à 5 s.

Le writer ne dispose pas d'une API publique d'annulation générale.
`WorksheetWriter.destroy()` lève explicitement une erreur. Les manipulations
internes de l'archive dans les scripts servent au nettoyage des diagnostics,
pas de contrat d'API proposé aux consommateurs.

## Pourquoi les styles vides disparaissent

Trois conditions distinctes doivent être conservées dans les tests :

1. `Row.hasValues` (`row.js:212`) ignore les cellules de type Null ; une
   cellule instanciée et explicitement stylée n'est donc pas une valeur.
2. `_writeRow()` (`worksheet-writer.js:601`) ne prépare le modèle que si
   `row.hasValues || row.height`. Il écarte ainsi une cellule Null stylée ou
   un style de ligne sans valeur. Une hauteur ou une autre cellule porteuse
   d'une valeur fait passer cette garde et conserve les styles.
3. `Row.model` (`row.js:369`) retourne `null` sans hauteur ni cellule
   instanciée, même si `row.style` existe. Ce cas affecte aussi le writer
   document. Élargir uniquement la garde du streaming ne suffirait pas.

`RowXform.prepare/render` sait sérialiser `styleId`, `s` et `customFormat`
(`lib/xlsx/xform/sheet/row-xform.js:23`). `CellXform.render()` ignore une
cellule Null seulement en l'absence de `styleId`
(`lib/xlsx/xform/sheet/cell-xform.js:200`). Le défaut reproduit intervient
donc avant cette sérialisation, pas dans la table des styles.

Les tests réels distinguent cellule absente, `null`, `undefined`, `''`, `0`,
`false`, style de ligne seul, style explicite d'une cellule Null, hauteur et
ligne sparse. Ils génèrent des XLSX, inspectent XML/styles/CRC puis exécutent
`Workbook.xlsx.load()`. Ils n'appellent pas des xforms avec un faux modèle.

## Ce qui peut croître indépendamment de ces défauts

Même un flux XML corrigé ne rend pas toute utilisation O(1). La sortie en
`Buffer`/StreamBuf croît naturellement avec le fichier ; `useSharedStrings:true`
retient la table des chaînes uniques ; les styles uniques, merges, validations,
hyperliens, commentaires, médias et métadonnées peuvent aussi croître.
Les garanties futures doivent préciser les options et plafonds concernés.
