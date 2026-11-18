# Phase B — contrat async finalisé

Les commandes et résultats ci-dessous sont ceux du 17 novembre 2026. Les sondes
sont maintenant sous `tools/qualification/`, compilées sous
`build/tools/qualification/` ; voir [development.md](development.md).

17 novembre 2026. Branche : `design/async-writer-contract` ; HEAD de référence
`46db092b8a08a498c008f98f69404bb97c9985c2`. Aucun commit local créé.

## 1. Phase et statut

**Terminée pour la conception ; Gate B franchie.** La décision est arrêtée,
sans modification fonctionnelle ni publication. Les critères seront exercés
sur le vrai writer en C/D ; leur formalisation ne constitue pas leur réussite.

## 2. Constats vérifiés

Les résultats de phase A sont conservés. Les signatures
historiques sont bien synchrones pour les lignes/feuilles. Trois vrais fichiers
XLSX supplémentaires confirment des comportements à préserver :

- recommiter une vieille ligne peut aussi commiter les nouvelles lignes en
  attente ; l'opération legacy n'est donc pas à qualifier d'idempotente ;
- plusieurs feuilles peuvent être précréées, commitées en ordre inverse et
  relues dans leur ordre de création ; le classeur peut aussi fermer seul des
  feuilles encore ouvertes et remplies de manière entrelacée ;
- `await legacyWorkbook.commit()` résout en runtime vers le writer, alors que
  son type existant reste `Promise<void>`. Ce décalage n'est pas modifié ici.

La sonde native démontre la faisabilité d'une pression propagée : à HWM 256 Kio,
le producteur s'arrête à 3452/8192 lignes, ne progresse pas pendant plus de 500 ms,
n'écrit aucun octet disque avant libération, puis termine un XLSX relu et CRC
valide. Le maximum des compteurs logiques de toutes les couches est 4 823 691
octets (~4,60 Mio). Un essai de feuille suivante avant fermeture de la précédente
bloque, ce qui justifie l'ordre séquentiel de la nouvelle API.

La sonde remplace le transport **sur une instance de diagnostic seulement** et
ajoute son propre superviseur d'erreurs. Elle ne fournit aucune nouvelle API
au package. Les fichiers de production et déclarations publiques sont intacts.

## 3. Décision technique

Constructeur additif **`ExcelJS.stream.xlsx.AsyncWorkbookWriter`**, distinct du
legacy et sans activation implicite. Surface finale :

```ts
await row.commitAsync();
await worksheet.commitAsync();
await workbook.commit();
await workbook.abort(reason); // annulation/nettoyage, autorisé pendant une attente
```

Une seule feuille active et une opération publique de commit à la fois ; rejet
immédiat d'une opération concurrente différente, sans queue ; doublon en cours
partageant sa promesse. Première cause fatale conservée, annulation globale,
attente de la vraie fin ZIP/sink. Destinations exclusives : Writable Node dédié
ou filename en création exclusive `wx`. Legacy sans nouvelles restrictions.

Transport dédié HWM 256 Kio avec fragments copiés <=64 Kio, sans vues retenant
un grand backing store. La borne totale inclut explicitement la plus grande
ligne/partie sérialisée et exclut le modèle de l'appelant, tables/métadonnées et
sortie mémoire. Les parties de relations/commentaires doivent être produites
après l'entrée XML de feuille, une par une, avec identifiants stables.

Les alternatives (saturation legacy, option de mode sur le même constructeur,
spool disque) et les critères B01–B11 sont consignés dans l'
[ADR 0001](adr/0001-streaming-backpressure.md). Le contrat détaillé est dans
[API](api/async-workbook-writer.md), le [plan de migration](migration/async-writer.md)
précise JS/TS, compatibilité et rollback.

## 4. Changements

ADR de phase A remplacé par la décision finale. Ajout des documents de contrat,
migration et types/exemples isolés, de deux sondes Node et de leurs résultats.
Liste exhaustive des fichiers de cette phase : `docs/phase-b-files.txt`.
Les anciennes mesures et documents de baseline restent des instantanés de A.
Les 56 fichiers préexistants surveillés (hors ADR volontairement remplacé)
sont contrôlés par SHA256 dans `reports/phase-b-final-checks.json`.

## 5. Tests et mesures

Windows 11 x64, Node 24.21.0 ; même installation et lock que la phase A.

| Commande | Résultat et portée | Preuve |
| --- | --- | --- |
| `node benchmarks/probe-legacy-commit-contract.js` | code0, trois XLSX réels CRC32 + relecture ExcelJS | `reports/phase-b-legacy-compatibility.json` |
| `node benchmarks/probe-streaming-contract.js` | code0, six scénarios : HWM64/256 Kio, ordre de feuilles, ENOSPC, close prématuré, annulation ; enfants timeout15 s | `reports/phase-b-transport-probe.json` |
| `node node_modules/typescript/bin/tsc --noEmit --strict --target ES2018 --module commonjs --lib ES2018 --types node docs/contracts/streaming-api.examples.ts` | code0, TS3.9.10/Node types14.18.45, 23 assertions négatives, sans DOM | `reports/phase-b-types.json` et `.log` |
| syntaxe Node et ESLint ciblé des deux sondes | réussis | résultats de construction des sondes, aucun lint global |
| intégrité fichiers existants, diff du cœur, exports et liens des documents | contrôles finaux | `reports/phase-b-final-checks.json` |

Les suites complètes, build et grands volumes de A ne sont pas réexécutés pour
des fichiers runtime inchangés. Les résultats historiques restent dans
`baseline.md`, y compris cinq nouvelles assertions rouges, l'échec TypeScript
préexistant et Jasmine non terminé. Aucun ancien résultat n'est présenté comme
une exécution nouvelle. Les exemples futurs ne sont pas exécutables avec le
package actuel : aucune augmentation de module ne les rend artificiellement
disponibles dans `index.d.ts`.

## 6. Risques et limites

La nouvelle API n'existe pas encore. La sonde n'exerce pas le découpage 64 Kio,
les grandes lignes, les annexes liens/commentaires, tous les ZIP, shared strings
ou les volumes 80k/120k. Les compteurs peuvent référencer des buffers partagés ;
ils ne mesurent pas les allocations exactes et ne donnent pas un plafond RSS.
Le backing store réel des futurs fragments devra être vérifié explicitement.

Les types Node14 installés décrivent AbortSignal de façon incomplète pour les
écouteurs ; l'interface structurelle sans DOM et les exemples distinguent cette
limite d'une incompatibilité runtime. Les types cellulaires/colonnes spécialisés
évitent de réexposer par un alias un faux Workbook document ou un commit sync.

Aucune ouverture Excel/LibreOffice ni lecteur XLSX indépendant n'est effectuée
dans cette phase. Validation multiruntime/OS et support Node restent à qualifier.
Le nouveau filename `wx`, l'ordre de feuilles et la propriété du stream doivent
être pris en compte lors de la migration explicite ; aucune de ces règles ne
s'applique au constructeur legacy.

## 7. Prochaine action

Phase C : écrire les tests rouges correspondant au contrat (d'abord
initialisation, débit réel, ordre, promesses et erreurs), puis implémenter le
transport dédié et le nouveau constructeur par incréments. Étendre ensuite
aux annexes, grandes lignes et qualification de volume ; traiter les styles
vides dans un incrément distinct. Les exports/types publics ne seront ajoutés
qu'avec leur runtime réel. Pas de production, registre ou consommateur modifié,
pas de publication automatique.
