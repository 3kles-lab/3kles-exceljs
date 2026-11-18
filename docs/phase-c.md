# Phase C — AsyncWorkbookWriter et transport borné

## 1. Phase et statut

**Implémentation terminée ; Gate C ciblée franchie.** Branche
`feat/async-workbook-writer`, base `46db092b8a08a498c008f98f69404bb97c9985c2`.
Changements non commités, sans publication. Gate D non franchie : les limites
de qualification restent visibles, notamment la hauteur Excel préexistante.

## 2. Constats vérifiés

Le nouveau constructeur CommonJS est réellement exporté, ses types sont dans
`index.d.ts`, ses exemples compilent contre la surface publique. Le contrat a
été testé rouge avant implémentation :22 échecs sur API absente, transport et
types absents. Les régressions lifecycle et batching ont aussi leur preuve
rouge avant correction.

La matrice finale de douze profils valide0/1/10/10k/80k/120k et les smokes de
shared strings/styles false. À120k : fichier196 037 562 octets (186,96 Mio),
heap limite120 Mio, RSS échantillonné115,46 Mio, files logiques4,43 Mio maximum
(toutes couches et batch inclus), aucune perte de lignes ou de dernière valeur,
CRC de tous les membres ZIP valides. Ces compteurs ne sont pas des allocations
physiques indépendantes.

## 3. Décision et implémentation

Quatre nouveaux modules isolent le nouveau writer : orchestration/supervision,
feuille async, annexes de relations/commentaires et transport ZIP. Les serializers
OOXML legacy sont réutilisés, un fragment/partie à la fois. Le nouveau chemin
diffère les en-têtes, écrit les annexes après l'entrée de feuille, puis les
parties globales séquentiellement. Il attend callbacks/drain, consommation de
l'entrée, finalisation ZIP, finish et fermeture appropriée du sink.

Le Transform natif a des HWM256 Kio et un seul batch incomplet de64 Kio. Les
fragments sont copiés à taille exacte, sans sous-vue retenant un grand Buffer.
Ce regroupement corrige le timeout du premier profil ZIP store sans augmenter
la heap, changer la compression ni introduire de file non bornée. Les waiters
d'erreur sont retirables ; aucune réaction par ligne à une promesse globale
pending. Première cause fatale préservée, abort global, cleanup possédé en wx,
EEXIST et remplacement de chemin protégés dans les cas testés.

Les commits legacy restent void, sans nouvelle garantie mémoire ni restriction
de feuilles. Leur code de writer et StreamBuf ne sont pas remplacés. Le correctif
distinct de styles ne touche que les gardes de Row.model et _writeRow ; il ne
matérialise pas de cellules vides ni ne change hasValues.

## 4. Changements

Inventaire exhaustif : `docs/phase-c-files.txt`, hors artefacts
ignorés de build/cache et fixtures de diagnostic `.baseline`. Les fichiers
préexistants non concernés sont conservés ; manifest, lock, licence, registre
et version ne changent pas.

Les documents normatifs ADR/API/migration reflètent C ; les preuves A/B restent
historiques. `docs/compatibility.md` et `CHANGELOG.md` (Unreleased) décrivent
uniquement ce qui est implémenté et testé. Les empreintes du code courant et
les contrôles de préservation sont dans `reports/phase-c-final-checks.json`.

## 5. Tests et mesures

Build réussi, **891 tests unitaires**, **243 intégrations**, **1 end-to-end**
verts ;1 pending unitaire historique. Six tests dist, round-trip CommonJS ES5,
deux tests TypeScript (dont le nouveau), exemples TS avec22 assertions négatives,
et trois tests navigateur avec bootstrap explicite réussissent.

La suite globale n'est pas annoncée verte : Grunt/Jasmine ne démarre pas son
environnement, malgré Chromium verrouillé installé ; le vieux test TypeScript
createInputStream reste en échec. Les nouvelles suites ciblées et la matrice
complète passent. Excel ouvre les trois fixtures en chargement normal et
confirme les styles/valeurs ciblés, mais échoue sur la hauteur.

Commandes, métriques, comparaisons A/C, journaux et limites détaillés :
[qualification.md](qualification.md). Les durées observées des grands profils
sont plus longues qu'en A ; pas de promesse de gain CPU/débit ou de pourcentage
non qualifié. Les neuf payloads OOXML d'une fixture fixe et leurs neuf charges
compressées sont identiques au npm historique : +128 octets en ZIP0 viennent
de huit descripteurs de données supplémentaires liés aux parties streamées.

## 6. Risques et régressions restantes

La hauteur Excel24→16 est reproduite avec le paquet historique et persiste dans
sa copie resauvegardée par Excel ; cause non établie. Ce n'est pas couvert par
un faux résultat vert. Restent aussi les limites préexistantes de relecture
de chaîne vide et de notes sur cellule absente, la matrice Node/OS étendue,
les séries de performance contrôlées et les fonctions non exercées.
Les modèles non committés de l'appelant, cardinalités de tables/métadonnées,
grands fragments matérialisés et sinks qui conservent tout ne sont pas O(1).

## 7. Prochaine action concrète

Phase D : diagnostiquer séparément la hauteur Excel et le bootstrap Jasmine,
traiter le test TypeScript historique, puis compléter la qualification croisée
et les performances répétées. Aucun package, application de production, worker
ou registre n'a été publié/modifié ; aucune publication automatique à venir.
