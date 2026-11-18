# Contrat normatif — AsyncWorkbookWriter

Ce contrat décrit l’API Node.js du writer asynchrone. Les termes « doit »
décrivent les obligations testées.
Décision : [ADR 0001](../adr/0001-streaming-backpressure.md).
Les exemples `../contracts/streaming-api.examples.ts` compilent avec la
déclaration publique `index.d.ts`.

Le paquet local `@3kles/3kles-exceljs` expose le writer async en complément des
surfaces existantes.
Les exemples d'import et la transition de dépendance sont dans le
[guide de migration](../migration/package-rollout.md).

## Activation et compatibilité

```ts
// Async writer API available in the 3KLES package.
new ExcelJS.stream.xlsx.AsyncWorkbookWriter(options);
row.commitAsync(): Promise<void>;
worksheet.commitAsync(): Promise<void>;
workbook.commit(): Promise<void>;
workbook.abort(reason?: unknown): Promise<void>;
```

`WorkbookWriter` actuel reste distinct. Aucune auto-détection, aucun changement
de son constructeur, aucun plafond ou refus nouveau, aucune modification de
`Row.commit():void`/`Worksheet.commit():void`. Les lignes document n'acquièrent
pas de `commitAsync()`. Les valeurs runtime historiques ne sont pas corrigées
au passage : le commit legacy du classeur retourne son writer, malgré le type
`Promise<void>` existant. La nouvelle API résout ses commits avec `undefined`.

Les types async ne prétendent pas hériter du `Workbook` document. Ils exposent
les accès streaming réels : lignes, cellules/styles, colonnes, options de feuille,
merges, vues, métadonnées et méthodes effectivement prises en charge par le
writer, telles que décrites dans les déclarations publiques. Une capacité existante
doit garder son OOXML ; aucune extension document fictive (`xlsx.writeBuffer`,
`addRows`, `insertRow`, etc.) n'est promise sur ces objets.

## Construction et destination

Exactement une destination explicite est obligatoire :

- `stream` : `Writable` natif Node (ou sous-classe conforme à ses contrats
  write/callback/drain/destroy). Un Readable seul ou le StreamBuf custom legacy
  ne constitue pas une destination conforme. Les chunks restent des octets
  XLSX, jamais des lignes/modèles, même si le sink accepte le mode objet.
- `filename` : ouverture exclusive `wx`. Un fichier existant donne `EEXIST` ;
  aucune troncature, suppression ni écriture sur ce fichier existant. Le legacy
  conserve sa politique `w`. Le writer n'est pas un remplacement atomique de
  fichier existant et ne crée pas automatiquement les répertoires parents.

Pas de sortie mémoire implicite. Un Writable qui conserve lui-même tout le
fichier peut être utilisé, mais sa mémoire proportionnelle à la sortie est
hors garantie. Les options `useStyles` (défaut false), `useSharedStrings`
(défaut false) et `zip` gardent leur sens existant ; mode/niveau de compression,
encodage et IDs sont conservés. Les blocs de sortie zlib utilisent désormais
64 Kio par défaut pour réduire les appels au sink ; un `zip.zlib.chunkSize`
explicite est respecté. Cette allocation constante ne modifie pas les limites
des queues et fragments du transport. Aucun bouton public de réglage
des queues ou de limite de taille de ligne n'est ajouté dans cette version.

`signal?:AbortSignalLike` est facultatif ; interface structurelle sans dépendre
du DOM : `aborted`, `reason?`, add/removeEventListener('abort',...). Un signal
déjà abandonné provoque une exception `AbortError` à la construction, avant de
créer/détruire une sortie. Les options invalides provoquent un `TypeError`
synchrone sans effet sur la destination fournie. Un sink déjà destroyed,
writableEnded ou writableFinished est refusé avant la première écriture.
L'ouverture de fichier et ses erreurs restent asynchrones : la première erreur
est mémorisée même si aucun commit n'a encore été appelé.

La construction valide transfère au writer la durée de vie de sortie : fin par
`end()` après réussite, destruction en cas d'erreur ou abandon. Le propriétaire
d'un stream externe ne doit pas écrire, fermer, détruire ou réutiliser ce stream
pendant l'export, sauf pour demander une interruption dont il accepte l'échec.
Le writer ne supprime aucun fichier représenté seulement par un stream externe.
Pour `filename`, l'appelant réserve aussi le chemin jusqu'à la fin du commit
ou du nettoyage : il ne renomme/remplace pas ce fichier en cours d'export.
La construction et `addWorksheet()` ne peuvent produire synchroniquement un
en-tête/configuration XML de taille arbitraire. Cette production est différée
au premier `row.commitAsync()` ou commit de feuille/classeur concerné, avec la
même pression que les lignes. La configuration de feuille est consommée à ce
premier commit ; elle ne doit plus être modifiée ensuite. Une feuille sans
ligne doit aussi écrire ses en-têtes/footers via ce chemin attendu.

## Ordre, opérations et états

États du classeur : OPEN -> FINALIZING -> COMMITTED, ou FAILED/ABORTED dès une
cause fatale. État de feuille : ACTIVE -> CLOSING -> COMMITTED.

| Opération | Précondition | Fin promise |
| --- | --- | --- |
| `addWorksheet()` synchrone | classeur OPEN, aucun commit en cours, aucune feuille ACTIVE/CLOSING | crée l'unique feuille active, dans l'ordre des IDs |
| `row.commitAsync()` | ligne appartenant à la feuille active, classeur OPEN | prédécesseurs puis ligne traités en ordre, fragments acceptés et aucune attente de capacité restante au transport source |
| `worksheet.commitAsync()` | cette feuille ACTIVE, classeur OPEN | toutes ses lignes restantes, footer, EOF et consommation de son entrée ZIP, puis ses parties annexes séquentielles |
| `workbook.commit()` | classeur OPEN, aucune autre opération en cours | ferme la feuille active via une opération interne, écrit les parties globales séquentiellement, finalise le ZIP et termine le sink |
| `abort(reason?)` | tout état, y compris pendant un commit | nettoyage de l'export entier, ou no-op après réussite complète |

Une seconde feuille ne peut pas être précréée puis remplie en parallèle. Le
refus est immédiat, avant création de la feuille/partie ZIP. Il évite une attente
de drain sur une entrée que l'archive ne peut pas encore consommer. Après
résolution du commit de feuille, la suivante peut être créée. Les feuilles
terminées restent accessibles pour leurs métadonnées ; leurs lignes ne sont
pas rematérialisées. Un classeur vide peut être finalisé.

`row.commitAsync()` traite aussi les lignes précédentes, comme le chemin
historique. Un appelant peut donc garder quelques lignes ouvertes pour un merge.
Appeler un commit trop tôt ne permet pas de modifier ensuite une ligne libérée.
Le writer retire ses références aux modèles committés en ordre. Il ne garde
pas une promesse par ligne historique : watermark numérique et au plus une
opération courante. `getRow`/`addRow` peuvent construire un modèle arbitrairement
grand si l'appelant ne commite pas ; ce modèle ne fait pas partie de la borne.

La résolution de ligne signifie capacité de transport, **pas disque vidé**.
La résolution de feuille se fonde sur la consommation de l'entrée par archiver
(événement `entry` corrélé au nom/ID) et les EOF de sources, pas sur le `zipped`
historique. Elle n'attend pas le commit final du classeur. Celui-ci attend la
promesse de finalisation, la fin du flux d'archive et `finish` du sink ; pour
un fichier possédé, il attend aussi la fermeture effective de son descripteur.
Pour un flux externe, la fermeture est attendue si sa destruction a déjà
commencé. Le commit n'attend pas que le côté lisible d'un `Duplex` soit vidé.
Pas de promesse de persistance physique `fsync` ou de livraison réseau.

## Concurrence, répétitions et mutation

Une opération publique de commit au plus est en cours par classeur. Clés :
identité de ligne, identité de feuille, ou commit final du classeur.

1. Une erreur fatale déjà mémorisée prime : tout nouvel appel de commit rejette
   cette erreur. Une promesse déjà résolue avant l'échec ne peut pas être annulée
   rétroactivement ; elle ne prouvait pas la réussite du classeur.
2. Un doublon de la même opération en cours retourne **la même promesse**.
   L'implémentation ne doit pas envelopper inutilement la promesse mémorisée dans
   une fonction `async` qui en changerait l'identité.
3. Toute autre opération de commit pendant celle-ci rejette immédiatement
   `ERR_XLSX_WRITE_IN_PROGRESS`, sans mise en queue ni mutation.
4. Quand le writer est disponible, recommiter une ligne dont le numéro a déjà
   été traité résout sans écrire d'autres lignes. Les commits de feuille et de
   classeur terminés réussis sont mémorisés. Une mutation nouvelle après commit
   final est refusée ; répéter son commit retourne sa promesse de succès.

Les répétitions terminées sont des exceptions aux préconditions ACTIVE/OPEN du
tableau précédent, après le contrôle d'erreur et de concurrence. Elles ne
réouvrent jamais une feuille ni un classeur.

`workbook.commit()` peut composer la fermeture interne de la feuille sous sa
propre opération : il ne rappelle pas une méthode publique qui serait rejetée
comme concurrente. `abort()` est toujours autorisé et n'est jamais placé derrière
un commit bloqué. Plusieurs classeurs indépendants peuvent écrire en parallèle.

L'appelant ne doit plus modifier une ligne à partir de l'appel `commitAsync()`
(y compris ses prédécesseurs) ni les propriétés/métadonnées de la feuille pendant
son commit. Il ne doit pas créer/modifier des lignes pendant un commit en cours.
Les mutateurs structuraux contrôlés doivent refuser avant mutation quand ils
détectent ce cas ; la bibliothèque ne promet pas de détecter chaque mutation
de propriété JavaScript ou objet de style partagé. Une callback `eachRow` async
n'est pas attendue : utiliser une boucle séquentielle explicite.

`row.commit()`/`worksheet.commit()` ne sont pas dans les types async. Un appel
JavaScript via une référence ou un cast doit lever
`ERR_XLSX_ASYNC_COMMIT_REQUIRED` avant de sérialiser ou libérer des lignes.
Le garde s'applique aussi à un alias de ligne provenant d'une cellule.
Ce refus est non fatal ; l'appel correct `commitAsync()` reste possible.

## Erreurs et annulation

Observateurs installés avant tout `pipe/write/end/finalize`. La première cause
fatale est conservée par identité et propagée à toutes les attentes en cours
et aux futurs commits ; une erreur secondaire de `destroy()` ne la remplace pas.
Une erreur sink `ENOSPC`/`EPIPE` conserve son objet, son message et son code.
Une erreur de sérialisation est fatale : le préfixe d'une feuille a pu être
écrit, aucun retry de ligne ou rollback partiel n'est annoncé.

| Cause | Code / résultat | Fatal ? |
| --- | --- | --- |
| commit synchrone sur objet async | `ERR_XLSX_ASYNC_COMMIT_REQUIRED`, exception synchrone | non |
| commit distinct concurrent | `ERR_XLSX_WRITE_IN_PROGRESS`, promesse rejetée | non |
| création suivante prématurée | `ERR_XLSX_WORKSHEET_ORDER`, exception avant mutation | non |
| mutation détectée après fin de feuille/classeur | `ERR_XLSX_WORKSHEET_COMMITTED` / `ERR_XLSX_WRITER_FINALIZED` | non, rien n'est réouvert |
| options/destination invalides | `TypeError` synchrone avant transfert de propriété | construction refusée |
| sink `close` avant `finish`, sans autre erreur | `ERR_STREAM_PREMATURE_CLOSE` | oui |
| erreur source/sink/archive/sérialisation | cause d'origine inchangée | oui |
| `signal` ou `abort(reason)` | une `AbortError`, code `ABORT_ERR`, `cause` égale à reason si fournie | oui, sauf après COMMITTED |

Toutes les nouvelles opérations async retournent une promesse rejetée pour
leurs préconditions, sans lancer une exception synchrone ; les méthodes
synchrones gardent leurs exceptions. Les promesses internes/événements sont
toujours observés. L'appelant reste responsable d'attendre ou de gérer ses
propres promesses publiques rejetées.

`abort()` annule le classeur entier, pas une feuille individuelle. Il mémorise
une promesse de nettoyage, retire l'écouteur du signal, interrompt les attentes
de drain/entry/finish et détruit sources/ZIP/sink. Les commits rejettent vite ;
ils ne restent pas suspendus jusqu'à une erreur physique de nettoyage.
Répéter abort partage la promesse de nettoyage. Après une erreur initiale,
abort ne remplace pas sa cause par `ABORT_ERR`. Après COMMITTED, il résout sans
supprimer la sortie valide. Il n'existe pas de timeout implicite d'inactivité :
un sink durablement bloqué peut attendre jusqu'à signal/abort explicite.
Pour interrompre un sink externe qui n'émet ni `close` ni `error`, utiliser
le signal d'annulation ou appeler `abort()` sur le classeur.

Pour un `filename`, la propriété du fichier n'est acquise qu'après `open`
réussi en `wx`. Sur échec/abandon : attendre l'issue de l'ouverture et `close`,
puis supprimer seulement le fichier effectivement créé par ce writer. Sur
`EEXIST`, ne jamais supprimer la destination existante. Les erreurs de nettoyage
sont signalées par le rejet de `abort()` (cause initiale conservée en `cause` si
nécessaire) ; elles ne masquent pas l'erreur primaire des commits. Après échec,
`abort()` permet donc aussi d'attendre ou de vérifier ce nettoyage automatique.
Une sortie partielle n'est jamais considérée valide ni renommée comme réussie.
Le nettoyage doit vérifier l'identité du fichier lorsque disponible. Un
remplacement détecté produit `ERR_XLSX_OUTPUT_REPLACED` au lieu de supprimer
le remplacement. Cette vérification n'est pas une promesse d'atomicité contre
un processus externe qui modifie le chemin entre contrôle et suppression ;
l'exclusivité du chemin fait partie des obligations de l'appelant.

## Transport et limites mémoire

Chaque partie doit passer par un transport natif avec pression, sans liste
de promesses/rows en attente. Les fragments sont possédés et mesurent <=64 Kio
UTF-8. Ne pas couper une chaîne par unités UTF-16 puis réencoder séparément un
couple de surrogates ; un Buffer encodé peut être fragmenté sans changer ses
octets, y compris au milieu d'une séquence UTF-8 (réassemblée par le stream).
Chaque fragment mis en queue doit avoir un stockage propre proportionné à sa
taille, au plus 64 Kio. Une vue `subarray`/`slice` sur un grand Buffer ne suffit
pas : quelques octets en queue retiendraient tout son backing store, voire
plusieurs anciennes lignes. Utiliser des copies à allocation proportionnée
(par exemple un Buffer alloué à la taille exacte puis entièrement rempli),
et ne jamais compter seulement `chunk.length` pour valider la rétention réelle.
Les fragments vides ne sont pas mis en queue. Aucun Buffer de ligne antérieure
ne doit rester retenu par une queue après passage à la ligne suivante.

HWM source lecture/écriture fixé à 256 Kio ; borne par queue : HWM + fragment en
cours. Le booléen de `write()` et les callbacks/erreurs doivent être pris en
compte ; après false, aucune écriture suivante avant drain/capacité prouvée.
Les attentes sont enregistrées sans course qui manquerait un drain/close/entry.
Les queues natives intermédiaires gardent leurs HWM et doivent propager la
pression ; les seuils ne sont pas abaissés pour masquer une rétention ailleurs.
Le Transform natif possède aussi un batch incomplet de 64 Kio maximum. Il
regroupe les petites lignes avant le ZIP, sans conserver leurs modèles ni
leurs promesses. Son callback accepte une petite écriture avant remplissage
du batch, et EOF émet une copie exacte du dernier bloc partiel. Ce coût
constant est exposé par `bufferedBytes` dans l'instrumentation et inclus dans
les mesures ; il ne constitue pas une nouvelle queue sans plafond.

RowXform produit actuellement une ligne XML complète. Il reste donc un terme
transitoire O(plus grande ligne sérialisée), même avec un découpage transport.
Les grandes colonnes/footers/parties metadata peuvent avoir un coût analogue,
à mesurer séparément. Les modèles non committés de l'appelant, tables de chaînes,
styles uniques, métadonnées, nombre de feuilles/entrées, médias et rétention
interne d'une destination sont explicitement hors borne constante totale.
`useSharedStrings:false`, nombre fini de styles/métadonnées et source commitée
au fil de l'eau sont les conditions du profil mémoire principal.

Les relations/commentaires doivent réserver leurs IDs et conserver les modèles
nécessaires (coût cardinalité annoncé) puis être sérialisés après le XML de
feuille, une partie à la fois. Attendre leur drain pendant que l'entrée feuille
est encore ouverte est interdit : cela crée un cycle d'attente. Il ne suffit
pas de ne traiter que `_writeRow()` ; toutes les parties OOXML sont concernées.

Les bornes 8 Mio et délais 1 s/5 s sont les critères précis du profil de test
de l'ADR, pas des garanties temps réel/allocations universelles. Les résultats
de B restent une preuve de conception. Les tests et limites de l'implémentation
de C sont dans `../qualification.md`. Le support Node/CI et la publication
du futur package devront être qualifiés séparément.
