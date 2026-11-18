# Migration vers AsyncWorkbookWriter

18 novembre 2026. L'extension est implémentée dans cette copie de la bibliothèque,
selon le [contrat async](../api/async-workbook-writer.md). Les résultats de
qualification sont conservés dans les rapports du dépôt, exclus du paquet.
Elle n'est pas contenue dans le paquet npm historique et aucun paquet de ce
travail n'est publié. Installer la tarball locale qualifiée selon le
[plan de consommation](package-rollout.md) avant d'exécuter ces exemples.

Les exemples utilisent `@3kles/3kles-exceljs@1.0.0`.
Installer sa tarball exacte avant de changer les imports.
`@protobi/exceljs@4.4.0-protobi.10` reste la base historique et ne fournit pas
le nouveau constructeur. Le [guide de package](package-rollout.md) distingue
le renommage de la dépendance, un alias temporaire et l’adoption de l’API async.
Conserver l’archive immuable, son SHA256, son intégrité npm et le lockfile du
consommateur. Plusieurs builds peuvent partager le même numéro de version.

Les sources et outils sont en TypeScript ES2015 (ES6)/CommonJS. Webpack compile
`src` vers `dist`, puis le staging `dist/package` prépare l'installation.
Le point d'entrée public reste le package ; les adaptateurs historiques
`excel.js` et `lib/**` sont générés dans le staging et livrés dans l'archive,
sans sorties JavaScript à la racine des sources. Cette organisation ne change
pas le contrat des appels existants.

## Contrat conservé et adoption explicite

La réorganisation des sources ne change pas les appels existants. Le writer
historique reste disponible avec ses commits synchrones et son propre contrat.
Le constructeur async est une extension séparée : aucune option ou détection
automatique ne convertit un writer existant.

| Usage | API historique | API async additive |
| --- | --- | --- |
| Construction | `new ExcelJS.stream.xlsx.WorkbookWriter(options)` | `new ExcelJS.stream.xlsx.AsyncWorkbookWriter(options)` |
| Ligne | `row.commit(): void` | `await row.commitAsync(): Promise<void>` |
| Feuille | `sheet.commit(): void` | `await sheet.commitAsync(): Promise<void>` |
| Classeur | `await workbook.commit()` ; retour runtime historique conservé | `await workbook.commit(): Promise<void>` |
| Sortie | fichier, stream ou buffer implicite selon l'usage historique | exactement un `filename` ou un `Writable` natif explicite |
| Fichier existant | politique historique `w` | ouverture exclusive `wx`, échec `EEXIST` sans modifier l'existant |
| Plusieurs feuilles | usages historiques de précréation/entrelacement conservés | une seule feuille active, terminer la précédente avant de créer la suivante |
| Concurrence | sémantique historique | un commit public en cours ; une opération différente est refusée immédiatement |
| Abandon | mécanismes historiques | `await workbook.abort(reason?)` annule tout le classeur et attend le nettoyage |
| Mémoire sous aval lent | aucune nouvelle garantie | transport avec pression aval, selon les limites ci-dessous |

`await row.commit()` sur un objet historique n'attend pas la capacité aval :
la méthode retourne `void`. Sur un objet du nouveau writer, l'alias synchrone
`commit()` de ligne/feuille est absent des types et refusé au runtime avant
mutation. Les objets document `Workbook`/`Worksheet`/`Row` ne reçoivent pas de
méthode `commitAsync()`.

Une ligne résolue n'est pas une preuve de persistance au disque ; une feuille
résolue n'est pas un ZIP final. Le succès de `await workbook.commit()` attend
la fin de l'archive et du sink. Il ne promet ni `fsync`, ni livraison réseau.

## Exemple JavaScript CommonJS

Le projet consommateur exécute une fonction async ; aucun top-level await ni
changement ESM du package n'est nécessaire. `filename` doit désigner un chemin
neuf dont le répertoire parent existe.

```js
const ExcelJS = require('@3kles/3kles-exceljs');

async function exportRecords(filename, records) {
  const workbook = new ExcelJS.stream.xlsx.AsyncWorkbookWriter({
    filename,
    useStyles: true,
    useSharedStrings: false,
    zip: {zlib: {level: 6}},
  });

  try {
    const sheet = workbook.addWorksheet('Data');
    sheet.columns = [{key: 'label', width: 30}, {key: 'quantity', width: 12}];
    for (const record of records) {
      const row = sheet.addRow(record);
      row.getCell('quantity').numFmt = '0';
      await row.commitAsync();
    }
    await sheet.commitAsync();

    const summary = workbook.addWorksheet('Summary');
    await summary.addRow(['Count', records.length]).commitAsync();
    await summary.commitAsync();
    await workbook.commit();
  } catch (error) {
    try {
      await workbook.abort(error);
    } catch (cleanupError) {
      console.error('Export cleanup failed', cleanupError);
    }
    throw error;
  }
}

module.exports = {exportRecords};
```

Les feuilles sont écrites en séquence. Garder le writer historique si l'export
doit réellement entrelacer plusieurs feuilles : la migration exige alors une
réorganisation explicite de son producteur. Le commit final peut fermer la
dernière feuille automatiquement lorsqu'aucun autre commit n'est en cours.

## Exemple TypeScript ES2015

Les types publics s'importent depuis le package, sans chemin de source interne
ni cast vers le `Workbook` document. La compilation reste `target: "es2015"`,
`module: "commonjs"`. Les déclarations publiques historiques de lecteurs async
requièrent une bibliothèque de types ES2018 ; cela n'élève pas la cible
syntaxique et ne fournit aucun polyfill.

```ts
import * as ExcelJS from '@3kles/3kles-exceljs';
import {Writable} from 'stream';

export interface ExportRecord {
  label: string;
  quantity: number;
}

export async function writeRecords(
  destination: Writable,
  records: ReadonlyArray<ExportRecord>,
  signal?: ExcelJS.stream.xlsx.AbortSignalLike
): Promise<void> {
  const workbook = new ExcelJS.stream.xlsx.AsyncWorkbookWriter({
    stream: destination,
    useStyles: true,
    useSharedStrings: false,
    signal,
  });

  try {
    const sheet: ExcelJS.stream.xlsx.AsyncWorksheetWriter =
      workbook.addWorksheet('Data');
    sheet.columns = [{key: 'label', width: 30}, {key: 'quantity', width: 12}];
    for (const record of records) {
      const row: ExcelJS.stream.xlsx.AsyncRow =
        sheet.addRow({label: record.label, quantity: record.quantity});
      row.getCell('quantity').numFmt = '0';
      await row.commitAsync();
    }
    await sheet.commitAsync();
    await workbook.commit();
  } catch (error) {
    try {
      await workbook.abort(error);
    } catch (cleanupError) {
      console.error('Export cleanup failed', cleanupError);
    }
    throw error;
  }
}
```

Le `Writable` est réservé à cet export : le writer le termine au succès et le
détruit à l'échec ou à l'abandon. Il ne faut pas le partager, le réutiliser ou
écrire dedans pendant l'export. Un stream qui conserve toute la sortie en
mémoire conserve ce coût proportionnel à la taille du fichier.

## Ordre, erreurs et annulation

Attendre chaque ligne dans une boucle `for`/`for...of`. Ne pas produire une
liste de promesses avec `Promise.all()`, ni utiliser une callback async
`eachRow()`/`forEach()` en supposant qu'elle sera attendue. Après l'appel d'un
commit, ne plus modifier la ligne, ses prédécesseurs, ni les objets de style
qu'ils partagent. Les options de feuille sont consommées au premier commit.

Une erreur source/sink/ZIP/sérialisation est fatale et conserve la première
cause. Aucun retry d'une seule ligne n'est prévu après un fragment écrit.
Le `catch` attend `abort()` pour observer le nettoyage et préserve l'erreur
primaire si ce nettoyage échoue aussi. Une nouvelle tentative utilise un
nouveau classeur et une nouvelle destination réservée à cette tentative.

`signal` accepte l'interface structurelle `AbortSignalLike`, sans types DOM
obligatoires. Les anciens types Node peuvent déclarer un signal natif incomplet :
adapter ses types en vérifiant ses méthodes, comme dans les
[exemples compilés du contrat](../contracts/streaming-api.examples.ts).
Sans signal, l'appelant peut appeler et attendre `workbook.abort(reason)` même
pendant un commit bloqué ; il doit aussi gérer la promesse de commit rejetée.
Un signal déjà abandonné refuse la construction. Il n'existe pas de timeout
implicite : l'appelant décide du délai et déclenche l'annulation.

Pour un fichier, `abort()` ne supprime que la sortie créée par ce writer en
`wx`, après fermeture et contrôle d'identité. Il ne supprime pas un fichier
préexistant refusé avec `EEXIST`, ni un chemin représenté seulement par un
stream externe. Réserver le chemin jusqu'au terme du nettoyage ; un fichier
incomplet n'est jamais présenté comme un export réussi.

## Mémoire et fidélité à requalifier chez le consommateur

La borne concerne le transport, pas toute la mémoire du processus. Le modèle
non commité de l'appelant, la plus grande ligne/partie XML, les chaînes partagées,
styles uniques, métadonnées, médias et un sink mémoire restent proportionnels
à leurs données. Le profil principal utilise `useSharedStrings: false`, un
nombre limité de styles et des commits au fil de l'eau.

Rejouer les cas réels anonymisés : cellules vides stylées, hauteurs, dates,
`0`/`false`/`''`, formules, merges, vues, commentaires et validations utilisés.
Vérifier les valeurs et styles après relecture, les parties OOXML et, lorsque
disponible, l'ouverture normale Excel/LibreOffice. Mesurer le sink réel et les
queues sous pression ; une baisse de heap seule ne prouve pas l'absence de
perte de lignes. Les limites de relecture historiques `''`/commentaire Null
documentées en phase D ne sont pas supprimées par cette migration.

Le [contrat normatif](../api/async-workbook-writer.md) précise états, codes
d'erreur et ownership. Le [plan de rollback](rollback.md) restaure ensemble
la dépendance qualifiée et le code appelant ; enlever seulement les `await`
ne restaure pas le contrat historique.
