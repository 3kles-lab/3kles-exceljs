# Compatibilité vérifiée — phases C, D et E

## Outillage courant — Webpack

Le [nettoyage/build Webpack](webpack-build.md) remplace l'ancien build de phaseE.
Aucun JS/map n'est produit à côté des sources TypeScript. Depuis
[ADR0005](adr/0005-root-package-publication.md), le build génère les chemins
`lib/**` et `excel.js` à la racine pour publier directement depuis celle-ci.
Ces sorties ignorées par Git sont présentes dans le paquet installé.
Les352 chemins JavaScript historiques et l'identité des constructeurs dans le
paquet sont vérifiés. Le contrat public index.d.ts est inchangé.
Les accesseurs columns du writer async utilisent un dispatch explicite du
receiver pour préserver leur fonctionnement après transpilation ES5.
Les résultats CommonJS, TypeScript strict ES2015, natif/ES5,
styles/hauteur/CSV, erreurs, rollback et navigateur ci-dessous décrivent les
campagnes historiques ; la nouvelle disposition doit être qualifiée séparément.

## Complément E — src et build dist par défaut

Les sources de bibliothèque sont sous src, avec exports par domaine et contrats
proches des implémentations. Le build natif émet dist en ES2015/CommonJS.
L'entrée principale est dist/index.js ; excel.js et lib/** restent des adaptateurs
vers la même implémentation. Les352 chemins JavaScript historiques contrôlés sont
conservés et l'identité des constructeurs root/lib/dist est vérifiée.

Le graphe ES5 est distinct du natif et ses modules sont parsés en ecmaVersion5.
Les7 assets ont28 copies byte-identiques dans src/lib/dist/dist/es5. Les deux
bundles full-min et bare du paquet installé sont qualifiés séparément. Les371
sourcemaps embarquées résolvent leurs sources ; les deux anciennes maps d'alias
ES5 browser/bare ne sont plus distribuées, sans référence cassée dans les JS.
Le contrat index.d.ts est inchangé ; sa copie sous dist est identique.

L'installation production isolée a reproduit des polyfills runtime absents.
core-js/regenerator-runtime passent de dev à runtime, avec les mêmes plages et
versions verrouillées. Les1423 versions/résolutions/intégrités du lock sont
inchangées. Le consommateur de qualification résout les plages npm dans son
propre lockfile (notamment core-js3.51.0), et ses versions réelles sont conservées.

CommonJS, TypeScript strict ES2015, fichiers XLSX/CSV, erreurs/abort et rollback
historique passent en consommateurs isolés ; Node20.20.2/22.23.5/24.21.0 sont
exercés. Voir [phaseE](phase-e.md) et les [guides](migration/package-rollout.md).
Linux et les anciennes versions Node du champ engines historique ne sont pas
qualifiés. Aucune publication ni modification de production.

## Complément D — sources TypeScript ES2015

Tout le JavaScript possédé par le dépôt a une source TypeScript : bibliothèque,
tests, fixtures exécutables et outils. Le build émet ES2015/CommonJS aux mêmes
chemins ; `index.d.ts`, les exports et les signatures synchrones historiques
sont conservés. Les types internes historiques restent progressifs, sans mode
strict global. Voir [migration TypeScript](typescript-migration.md) et
[ADR0002](adr/0002-typescript-es2015.md).

Les tests compilés et Jasmine passent. Les tests TypeScript utilisent l'API
`xlsx.read()` actuelle et un vrai flux, sans restaurer `createInputStream()`.
Le harnais Jasmine charge explicitement le boot de sa version verrouillée.

Excel16 build19725 conserve désormais les hauteurs dans les trois writers :
une vue normale minimale est sérialisée lorsque la liste des vues est absente
ou vide. Les modèles d'entrée restent inchangés et les vues explicites sont
conservées. La relecture d'un nouveau fichier sans vue explicite peut ainsi
retourner une vue normale, présente dans le XML. Le correctif ne convertit
pas les unités ni les valeurs de hauteur. Les détails et preuves indépendantes
sont dans [phase-d-row-height.md](phase-d-row-height.md).

Le bilan global courant, les runtimes réellement exercés et les limites de
qualification sont dans [phase-d.md](phase-d.md). Aucun élargissement implicite
du support Node, OS, navigateur ou fonctionnalités XLSX n'est annoncé.

## Bilan historique de phase C

État au 17 novembre 2026, à partir du commit qualifié
`46db092b8a08a498c008f98f69404bb97c9985c2` et du paquet
`@protobi/exceljs@4.4.0-protobi.10`. La version, le registre et les dépendances
du paquet ne sont pas modifiés. Aucune publication n'a été effectuée.

## API existante et extension explicite

| Surface | Comportement conservé ou ajouté |
| --- | --- |
| `WorkbookWriter` historique | constructeur, options et signatures conservés ; aucune nouvelle limite de queue ni restriction sur l'ordre des feuilles |
| `row.commit()` / `worksheet.commit()` historiques | restent synchrones et retournent `void` ; `await row.commit()` n'attend toujours pas la pression aval |
| `await legacyWorkbook.commit()` | le runtime continue à retourner le writer ; sa déclaration historique `Promise<void>` n'est pas réécrite au passage |
| feuilles legacy | précréation, remplissage entrelacé, commits en ordre différent et fermeture automatique par le classeur conservés dans les cas testés |
| sortie legacy sans destination | reste une sortie mémoire proportionnelle au fichier, sans nouvelle garantie de mémoire bornée |
| `AsyncWorkbookWriter` | nouveau constructeur CommonJS sous `ExcelJS.stream.xlsx`, sans bascule implicite du legacy |
| lignes/feuilles async | `commitAsync():Promise<void>` ; commits synchrones refusés avant mutation sur ces nouveaux objets uniquement |
| classeur async | `commit():Promise<void>` attend la fin du ZIP et du sink ; `abort(reason?)` annule l'export et permet d'attendre le nettoyage |

L'extension expose des types streaming dédiés. Les références obtenues depuis
une cellule ou une colonne gardent leur type async ; elles ne réintroduisent
pas un faux `Workbook` document ou un commit synchrone. Les types globaux
`Row`/`Worksheet` existants ne reçoivent pas de `commitAsync()`.

Le legacy garde également son comportement observé de recommit d'une ancienne
ligne : cela peut commiter des lignes suivantes encore en attente. Ce résultat
de compatibilité n'est pas une recommandation d'usage. Le nouveau chemin,
quand aucune autre opération n'est en cours, ne réécrit pas les lignes déjà
traitées. Le commit de feuille reste mémorisé après une fermeture explicite
ou implicite par le classeur.

## Règles propres au nouveau constructeur

Une seule destination explicite est admise : `Writable` natif Node dédié ou
`filename`. Le nouveau mode fichier utilise `wx` : un fichier préexistant
produit `EEXIST`, sans troncature ni suppression. La politique `w` du writer
legacy reste inchangée. La bibliothèque ne fournit pas de remplacement atomique
d'un fichier existant dans cette extension.

Le writer async termine son stream au succès et le détruit à l'échec ou lors
d'un abandon. L'appelant réserve le stream et, pour un fichier possédé, son
chemin jusqu'à la fin du commit/nettoyage. Un fichier préexistant refusé par
`EEXIST` n'est jamais la propriété du writer. Un remplacement de fichier
détecté pendant le nettoyage est signalé au lieu d'être supprimé.

Une seule feuille est active et un seul commit public peut être en cours par
classeur. Une autre opération concurrente est rejetée, sans file de promesses.
La feuille suivante doit être créée après `await sheet.commitAsync()`. Les
parties de commentaires et relations sont écrites après consommation de
l'entrée XML principale, pour éviter une attente circulaire dans l'archive ZIP.

Ces différences exigent une migration explicite. Les consommateurs qui ont
besoin de feuilles entrelacées restent sur le writer historique tant que leur
export n'a pas été adapté et qualifié. Le détail des erreurs, de l'annulation
et de la propriété des sorties est dans [le contrat](api/async-workbook-writer.md)
et [le plan de migration](migration/async-writer.md).

## Correction intentionnelle de fidélité

Les lignes entièrement vides mais stylées ne sont plus supprimées avant la
sérialisation. Deux gardes ont été corrigées de façon ciblée : `Row.model`
conserve un style de ligne sans cellule instanciée ; `_writeRow()` accepte
un modèle portant un style de ligne ou de cellule vide.

`Row.hasValues` garde sa définition : un style ne devient pas une valeur.
Aucune cellule n'est créée pour matérialiser le style d'une ligne entière.
Une ligne vide sans style, hauteur ni cellule utile peut rester absente du XML.
Cette correction change volontairement les sorties qui perdaient des styles ;
elle ne change pas les signatures synchrones du legacy.

Les huit tests ciblés passent, dont trois round-trips séparés document, legacy
et async. Ils vérifient font, border, fill, alignment, numFmt, protection,
style de colonne hérité, `null`/`undefined` stylés, hauteur dans l'OOXML et la
relecture ExcelJS, lignes espacées, `0` et `false`, avec CRC32 ZIP et inspection
des parties XML. Les styles de ligne seuls restent sans cellules XML ajoutées.
Preuves : `reports/phase-c-empty-styles-red.log`,
`reports/phase-c-empty-styles-green.log` et `reports/phase-c-row-units.log`.

Le constructeur CommonJS est aussi exercé par un vrai round-trip TypeScript.
Les exemples publics compilent en TypeScript 3.9.10 strict, ES2018, types Node
14.18.45 sans DOM, avec **22 assertions négatives**. L'ancienne assertion
« constructeur async non exporté » de la conception B est devenue une assertion
positive en C. Les rapports B restent des instantanés historiques.
Les types Node 14 installés décrivent les écouteurs d'AbortSignal de façon
incomplète : l'exemple utilise une garde structurelle, sans élargir le contrat
public ni prétendre que cette affectation directe compile avec ces anciens types.

## Mémoire et qualification restante

Le nouveau transport emploie un HWM de 256 Kio et des fragments possédés d'au
plus 64 Kio. Il faut distinguer ces paramètres d'un plafond de mémoire total.
Les grandes lignes/parties restent un coût transitoire ; les modèles non
commités détenus par l'appelant, chaînes partagées, styles uniques, métadonnées,
médias et sortie mémoire peuvent croître avec les données.

Les budgets globaux et grands volumes doivent être évalués dans les rapports
de qualification ; aucun résultat chiffré de matrice en cours n'est annoncé
ici. Le support Node effectivement exercé dans cette phase est Node 24.21.0
sur Windows ; la déclaration historique `engines` n'est pas une preuve de
compatibilité avec tous les anciens runtimes ou tous les systèmes.

**Gate D non franchie.** Excel 16.0 ouvre les fixtures en lecture seule et
chargement normal, mais la hauteur n'est pas conservée dans ce protocole :
`ht="24"` dans les trois fichiers se lit comme 16 dans Excel. Le paquet npm
historique reproduit ce résultat ; une copie sauvegardée par Excel transforme
aussi 24/30/18/36/42 en 16/20/12/24/28. Ce n'est pas un simple mauvais accès
`Rows.Item` et aucune hypothèse DPI ne justifie d'atténuer l'assertion.
La cause reste à établir dans un incrément distinct. Rapport détaillé :
`reports/phase-c-row-height-diagnostic.json` ; résultats d'ouverture :
`reports/phase-c-excel-observed.json`.

Autres limites préexistantes conservées hors du correctif : dans le cas testé
d'une ligne ayant d'autres valeurs, les commentaires sur cellules Null non
stylées sont présents dans leur partie XML, mais ExcelJS
ne les rattache pas à une cellule absente à la relecture ; une chaîne vide
inline peut se relire `null`. La comparaison historique/legacy/async des
commentaires est dans `reports/phase-c-comments-compatibility.json`.
Aucune qualification générale Excel sans réparation, tous lecteurs, runtimes,
formats ou fonctionnalités n'est revendiquée. La publication reste exclue.
