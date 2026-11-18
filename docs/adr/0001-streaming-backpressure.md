# ADR 0001 — API asynchrone additive et pression aval

Date : 17 novembre 2026. **Statut : décision de conception adoptée en phase B.**
**Implémentation publique : ajoutée en phase C dans le code Node courant,
non publiée. Qualification complète de publication : non acquise.**
Référence : `46db092b8a08a498c008f98f69404bb97c9985c2`, paquet qualifié
`@protobi/exceljs@4.4.0-protobi.10`. Cette décision remplace la proposition de
phase A ; les mesures d'origine restent dans `../baseline.md`.

Le contrat normatif est [API AsyncWorkbookWriter](../api/async-workbook-writer.md).
Le dessin de types de B reste archivé dans `../contracts/streaming-api.d.ts`.
Les déclarations publiques sont maintenant dans `index.d.ts` ; les exemples
compilent contre cette API réelle. Les preuves de B restent des instantanés
antérieurs à l'implémentation, sans requalification rétroactive.

## Problème démontré

`row.commit():void` et `worksheet.commit():void` n'exposent aucune attente de
débit. `await row.commit()` ne peut pas attendre le disque. StreamBuf lance les
écritures batch/flush sans attendre leur consommation et ignore le booléen
aval ; les ponts d'archiver-utils retiennent alors le XML. La phase A retrouve
14 Mio à 10k lignes et environ 112,5 Mio à 80k ZIP6, avec zéro ligne non commitée
dans le modèle. Les styles vides ont des causes indépendantes.

Un producteur synchrone illimité ne peut garder une mémoire bornée face à un
sink plus lent sans ralentissement, erreur de saturation ou stockage secondaire
lui-même limité. Ajouter `async` à une signature historique ne résout pas cela
et change le contrat. Le choix doit être explicite pour le consommateur.

## Options et décision

| Option | Impact | Décision |
| --- | --- | --- |
| Queue plafonnée et erreur par défaut dans le writer legacy | nouveaux échecs sur usages synchrones existants ; reprise délicate | rejetée : rupture comportementale non autorisée |
| API async additive, transport natif et producteur qui attend | opt-in explicite ; migration localisée ; limite réelle au débit | retenue |
| Spool disque limité | quotas, nettoyage, I/O et saturation ; ne régule pas un producteur infini | écarté de la première implémentation |

L'option additive est portée par un **constructeur distinct** :
`ExcelJS.stream.xlsx.AsyncWorkbookWriter`. Le constructeur historique
`WorkbookWriter`, les writers document, lecteurs, signatures et sorties buffer
gardent leur surface existante. Aucun mode ne bascule au premier commit.

Une option de `WorkbookWriter` au constructeur serait aussi additive, mais
elle mêlerait deux contrats sur des types globaux `Row`/`Worksheet` partagés
avec les documents. La séparation choisie évite les surcharges conditionnelles,
l'ajout d'une méthode non implémentée à toutes les lignes et les plafonds/refus
nouveaux sur les appels legacy. Elle permet des types streaming exacts : le
type actuel `WorkbookWriter extends Workbook` expose déjà des membres qui
n'existent pas dans son runtime ; cette approximation n'est pas étendue.

## Surface arrêtée

| Objet nouveau | Opération | Résultat |
| --- | --- | --- |
| `AsyncWorkbookWriter` | constructeur avec exactement `stream` ou `filename`, `signal?`, options styles/ZIP existantes | activation explicite ; aucune sortie mémoire implicite |
| ligne async | `commitAsync()` | `Promise<void>` : lignes jusqu'à celle-ci acceptées en ordre et capacité transport disponible |
| feuille async | `commitAsync()` | `Promise<void>` : lignes restantes, footer, entrée XML puis parties annexes consommées par l'archive |
| classeur async | `commit()` | `Promise<void>` : archive finalisée et sink terminé ; ferme la feuille active si besoin |
| classeur async | `abort(reason?)` | `Promise<void>` : annulation globale et nettoyage des ressources possédées |

Le commit de ligne ne promet pas la persistance au disque. Le commit de feuille
ne promet pas un ZIP complet. Seul le commit du classeur réussissant valide la
fin logique de l'export, sans garantie `fsync` ni livraison d'un sink réseau.

Le nouveau writer n'a pas de commits synchrones utilisables sur ses lignes et
feuilles : types sans `commit()`, appel JavaScript/cast rejeté avant mutation
par `ERR_XLSX_ASYNC_COMMIT_REQUIRED`. Cela ne concerne jamais les objets legacy.

## Architecture retenue

```mermaid
flowchart TD
  P[Producteur : await row.commitAsync] --> R[Une ligne XML possédée à la fois]
  R --> T[Fragments UTF-8 au plus 64 Kio]
  T --> N[Transform natif : HWM 256 Kio et batch borné 64 Kio]
  N --> B[Pont natif archiver-utils]
  B --> Z[Entrée ZIP active, compression conservée]
  Z --> S[Writable ou fichier exclusif]
  S -. false / drain / callbacks .-> Z
  Z -. pression native .-> N
  N -. capacité ou erreur .-> P
  E[Superviseur erreur / close / abort] -. rejette toutes les attentes .-> P
```

- Transport dédié au nouveau writer ; pas de remplacement global de StreamBuf.
  Corriger le `pause()` prévu pour StreamBuf uniquement sur le nouveau chemin.
  En C, le transport natif regroupe les petites écritures dans un seul bloc de
  64 Kio, flushé à EOF. Sans cela, le sink lent pénalise une écriture par ligne
  en ZIP store : le premier profil 80k a atteint le timeout. Le test rouge et
  les mesures intermédiaires sont conservés. Le callback d'une petite écriture
  résout dès son acceptation dans ce stockage borné ; il n'attend pas son remplissage.
- Copier les `StringBuf` mutables avant toute attente ; ne jamais conserver
  une référence différée au `xmlBuffer` global réutilisé par le serializer.
  Les fragments doivent avoir un stockage propre proportionné à leur taille :
  une vue de quelques octets sur un grand Buffer retiendrait les anciennes
  lignes et invaliderait la borne, malgré de petits `writableLength`.
- Tous les producteurs de XML sont concernés : en-têtes, colonnes, lignes,
  footers, relations et parties globales. Envelopper le commit synchrone actuel
  dans une promesse puis attendre une fois à la fin est insuffisant.
  Les constructeurs synchrones et `addWorksheet()` doivent différer toute
  production XML potentiellement volumineuse au premier commit async concerné.
- Une seule opération publique de commit en cours par classeur ; appel
  différent rejeté immédiatement, sans queue de promesses. Doublon de la même
  opération en cours : même promesse. `abort()` reste possible à tout instant.
- Une seule feuille active ; créer la suivante exige d'avoir attendu la fin
  de `worksheet.commitAsync()`. Un writer ZIP séquentiel peut bloquer une
  seconde partie tant que la première reste ouverte.
- Les writers legacy de relations et commentaires ouvrent des parties annexes
  pendant les lignes (`sheet-rels-writer.js`, `sheet-comments-writer.js`). Le
  nouveau chemin doit différer leurs **modèles de métadonnées**, réserver les
  identifiants stables, puis ouvrir/écrire/attendre ces parties séquentiellement
  après l'entrée XML principale. Aucune attente sur une partie encore derrière
  une entrée ouverte ; aucune queue de XML préproduit. La mémoire de ces
  métadonnées est explicitement proportionnelle à leur cardinalité.
- L'ordre des lignes, des cellules, merges, styles et formules reste celui des
  serializers qualifiés. Les styles vides seront corrigés par un incrément
  dédié après la pression aval, pas en conservant toutes les lignes.
- Observer les erreurs/fermetures avant la première écriture ; conserver la
  première cause fatale, capturer la promesse de `zip.finalize()` et les
  callbacks. Ne jamais confondre le `zipped` historique avec fin effective ZIP.

## Bornes et critères d'acceptation arrêtés

**Borne de transport, pas O(1) de toute la mémoire.** Fragments <=64 Kio ; HWM
256 Kio en lecture et écriture du transport feuille ; pas de prochain fragment
après `write()===false` tant que capacité/drain n'est pas établi. Un HWM est un
seuil, pas une limite absolue : chaque queue peut dépasser de la taille de son
fragment en cours. Le batch natif incomplet ajoute au plus 64 Kio constants,
comptabilisés séparément. Au plus un fragment d'écriture et une ligne XML en cours
de sérialisation hors queues, pas de liste des lignes/promesses commitées.

Budget mémoire annoncé : constante du pipeline + plus grande ligne/partie
actuellement matérialisée + modèle non commité détenu par l'appelant + tables et
métadonnées. Les grandes lignes doivent être découpées pour le transport ; leur
serializer actuel matérialise encore une ligne entière, ce coût n'est pas
caché. Aucun plafond arbitraire nouveau sur la taille d'une cellule ou ligne
n'est introduit par ce contrat. Shared strings, styles uniques, commentaires,
liens, médias, nombre de feuilles/entrées et sortie mémoire restent hors O(1).

| ID | Critère vérifiable en C/D |
| --- | --- |
| B01 | 0/1/10/10k/80k/120k, profil historique 12×80, 3 styles, shared strings false : XML/CRC, relecture de toutes les lignes et dernière valeur corrects |
| B02 | Sink HWM64 Kio bloqué : producteur en attente avant la fin du jeu 8192, aucune nouvelle ligne traitée ni croissance des queues pendant 500 ms ; reprise complète après libération |
| B03 | Queue source lecture/écriture <=256 Kio +64 Kio chacune pour fragments <=64 Kio ; au plus une opération de commit et une entrée productrice en cours, sans file non bornée |
| B04 | Profil historique avec configuration ZIP/dépendances inchangées : pic de somme logique source R/W + pont R/W + archive R/W + moteur ZIP R/W + sink + disque <=8 Mio à 10k/80k/120k ; compteur par couche, sans assimilation aux allocations |
| B05 | 120k sans OOM avec `--max-old-space-size=96 --max-semi-space-size=8`, heap limite 120 Mio ; heap/external/arrayBuffers/RSS mesurés séparément, aucune perte de données admise |
| B06 | Erreur disque/EPIPE, close avant finish, sérialisation, signal et abort : attentes rejetées dans 1 s dans les doubles de test ; timeout essai 5 s, écouteurs nettoyés, pas de rejet interne non observé ; nettoyage confirmé ou erreur de nettoyage exposée |
| B07 | Double commit, concurrence, sync sur nouveau writer, feuille suivante prématurée : règles normatives vérifiées sans altérer le runtime legacy ; au moins deux feuilles séquentielles et deux classeurs indépendants |
| B08 | En-têtes/footers >256 Kio, grande ligne >256 Kio, Unicode aux frontières, liens/commentaires/relations : découpage <=64 Kio avec stockage propre (pas de backing store géant retenu par des vues), pas d'interblocage ni de fragments OOXML perdus ; mémoire transitoire explicitée |
| B09 | Legacy : signatures/types/valeurs de retour et scénarios de compatibilité conservés ; suite existante sans nouvelle régression, écarts initiaux distingués |
| B10 | Styles vides reproduits tous préservés avant Gate D ; lecteur XLSX indépendant et Excel/LibreOffice sans réparation, en plus des assertions XML/CRC |
| B11 | Trois répétitions par profil de performance comparé, mêmes données/Node/machine/dépendances/ZIP, tailles et débit bruts ; toute régression expliquée, aucun gain présumé |

Les délais B06 sont des critères de test sur cette machine, pas une garantie
temps réel de fermeture du système d'exploitation. B04 est une exigence sur
le profil annoncé et le sink qualifié ; un sink tiers qui retient tous les
octets n'entre pas dans une garantie de mémoire totale bornée.

## Preuves de faisabilité et limites

`../reports/phase-b-transport-probe.json` : substitution **sur une seule
instance de diagnostic** de StreamBuf par PassThrough, copie des StringBuf et
`resume()` explicite ; le driver attend le drain après les commits historiques.
Avec HWM256 Kio, producteur arrêté à 3452/8192 lignes pendant >500 ms, zéro
octet écrit avant libération, somme logique maximale 4 823 691 octets (~4,60 Mio),
puis ZIP/CRC/relecture complets. Une seconde feuille avant fermeture de la
première s'arrête à 95 lignes puis reprend quand la première ferme.

Cette sonde prouve le principe de régulation, **pas l'API publique**. Elle
n'exerce pas les fragments de 64 Kio (écritures mesurées <=1406 octets), les
liens/commentaires, toutes compressions, très grandes lignes ou 80k/120k.
Les trois scénarios d'erreur sont traités par le superviseur de diagnostic.
Le runtime legacy n'acquiert aucune de ces garanties grâce à la sonde.

`../reports/phase-b-legacy-compatibility.json` conserve trois vrais round-trips
XLSX : commits synchrones void, recommit d'une ancienne ligne non idempotent,
trois feuilles précréées commitées en ordre inverse et fermeture automatique
de deux feuilles ouvertes. Runtime legacy : commit du classeur résout vers
le writer ; le type historique `Promise<void>` reste inchangé.

Les déclarations isolées et 23 assertions négatives compilent sous TS 3.9.10,
types Node 14.18.45, ES2018 sans DOM (`../reports/phase-b-types.json`). Aucune
méthode future n'est annoncée dans `index.d.ts` avant son implémentation.

## Migration et décision de passage

Migration explicite : nouveau constructeur, boucle séquentielle avec
`await row.commitAsync()`, `await sheet.commitAsync()` avant la feuille
suivante, puis `await workbook.commit()`. Instructions JS/TS, destinations,
annulation et rollback : [plan de migration](../migration/async-writer.md).

**Gate B franchie pour la conception** : noms, signatures, ownership,
concurrence, ordre ZIP, erreurs, annulation et critères mesurables sont fixés.
Les signatures publiques actuelles, versions et dépendances ne changent pas
en B. Une rupture du legacy serait une autre évolution du contrat. Les tests
rouges puis l'implémentation de C sont consignés dans
`../phase-c.md` et `../qualification.md`, sans publication ni modification
d'application consommatrice.
