# Plan de rollback de la bibliothèque et du producteur

18 novembre 2026. Procédure de retour à un artefact conservé, à répéter dans
un projet isolé avant toute adoption. Aucun rollback de production ni publication
n'est exécuté par ce document. Ne pas supprimer de modifications humaines ou
utiliser `git reset --hard` pour réaliser ce plan.

Les sources restent en TypeScript ES2015 (ES6). Le build Webpack utilise `dist/`
par défaut et génère `lib/**` et `excel.js` à la racine pour la compatibilité. Un
rollback de consommateur installe l'artefact précédent déjà construit : il ne
recompile pas les sources actuelles pour tenter de reconstituer cet artefact.

Le candidat local est `@3kles/3kles-exceljs@1.0.0`. Le retour à la
référence `@protobi/exceljs@4.4.0-protobi.10` change aussi le nom de dépendance
et les imports, sauf si un mapping `file:` sous l'ancien nom avait été conservé.
Restaurer les clés du manifest et le code qui correspondent réellement à
l'artefact précédent, plutôt que de remplacer uniquement un numéro de version.

## Unité de retour arrière

Le rollback restaure un ensemble cohérent :

| Élément | À conserver avant adoption | À restaurer ensemble |
| --- | --- | --- |
| Bibliothèque | artefact précédent exact, version/identité, SHA256 et intégrité npm | la dépendance installée depuis cet artefact approuvé |
| Résolution npm | manifest et lockfile du consommateur approuvés | les deux fichiers de la même release |
| Code producteur | constructeur, boucles et commits de la release précédente | les appels compatibles avec l'API de l'artefact restauré |
| Runtime/configuration | Node, options ZIP/styles/shared strings, politique de fichiers et budget mémoire | la configuration validée pour ce producteur |
| Preuves | fixtures, valeurs/styles attendus, métriques, tests d'erreur et procédure d'installation | les mêmes contrôles sur la release restaurée |

Le paquet npm historique ne contient pas `AsyncWorkbookWriter`. Restaurer
seulement la dépendance rend donc ces appels indisponibles. Enlever seulement
`await` tout en gardant ce constructeur ne rétablit pas l'ancien contrat.
Les anciens `row.commit()` et `worksheet.commit()` retournent `void` ; les
rétablir ne fournit aucune attente de pression aval ni les bornes mémoire de
l'API async. `await row.commit()` ne ralentit donc pas le producteur. L'ancien
writer n'expose pas non plus le protocole d'abandon du nouveau constructeur.

## Préparation sans toucher à la production

Avant migration, archiver la release approuvée et rendre son installation
reproductible dans un dossier neuf. Une tarball locale doit être conservée avec
son empreinte. Plusieurs builds peuvent partager le même numéro de version.
Ne pas remplacer un fichier `.tgz` déjà référencé par un
lockfile sous le même chemin.

Créer un dossier de release neuf hors du dépôt de la bibliothèque, sans lien
symbolique vers ses sources ou son `node_modules`. Conserver le chemin de la
tarball attendu par le lockfile, ou restaurer l'arborescence d'artefacts qui rend
ce chemin valide. Vérifier son SHA256 avant installation. Une installation avec
`npm install` qui recalcule librement la résolution ne remplace pas la
restauration du couple manifest/lockfile approuvé.

Si une ancienne release n'a pas de lockfile reproductible, consigner cette
limite avant adoption. Le test de rollback doit inclure les fonctionnalités
réellement utilisées et les ressources que l'ancien writer peut consommer sous
sink lent. Préserver séparément les preuves du candidat et de l'artefact restauré.

## Déclencheurs de décision

Une perte de valeurs/styles, un ZIP invalide, une ouverture nécessitant réparation,
une attente qui ne se termine pas après erreur/abandon, une hausse mémoire hors
budget ou une incompatibilité d'import/types justifie l'arrêt de l'adoption.
Les seuils et délais sont ceux du consommateur qualifié ; les chiffres des
benchmarks de la bibliothèque ne sont pas des seuils universels.

La release précédente doit encore satisfaire les critères de validité et de
ressources. Revenir au npm historique réintroduit les défauts
répertoriés en A ; s'il ne respecte pas le budget d'un export, ne pas promettre
qu'un simple downgrade permet sa reprise. Conserver l'export désactivé ou
limité selon la décision opérationnelle, sans contourner la bibliothèque dans
un worker de production non qualifié.

## Procédure sur une release isolée

1. Arrêter le lancement de nouveaux exports pour le candidat concerné selon le mécanisme du consommateur. Ne pas détruire des exports déjà réussis.
2. Pour chaque tentative async en cours dont on possède la référence, demander `abort(reason)` et attendre son nettoyage ; gérer aussi le rejet des commits déjà en cours. Ne pas fermer le chemin sous le writer ni supprimer son fichier avant la fin du nettoyage.
3. Conserver les erreurs primaires et de nettoyage avec les identifiants d'export. Une tentative incomplète ne doit pas être publiée, renommée ou envoyée comme un fichier valide.
4. Dans le dossier de release isolé, restaurer ensemble `package.json`, `package-lock.json`, le code producteur et sa configuration approuvés. Vérifier l'artefact immuable référencé, puis réinstaller cette résolution avec `npm ci --omit=dev --ignore-scripts --no-audit --no-fund` pour le contrôle runtime. Le paquet de bibliothèque préparé ne nécessite aucun compilateur ni script d'installation. Prévoir séparément l'outillage de compilation verrouillé du consommateur TypeScript.
5. Exécuter les tests d'import CommonJS/TypeScript et de fichiers réels, les contrôles OOXML/fidélité et le profil mémoire de l'ancien writer sur le runtime prévu. Vérifier le nombre de lignes et la dernière cellule.
6. Vérifier la release restaurée et ses preuves avant toute bascule. Aucun package n'a besoin d'être publié pour restaurer une release déjà disponible.
7. Reprendre les exports échoués en créant un nouveau classeur et une destination neuve. Ne pas continuer une archive partiellement écrite ni réutiliser un stream terminé/détruit. Annoncer la réussite uniquement après résolution du commit final, qui attend `finish` de la sortie. Un commit de ligne ou de feuille n'est pas un fichier ZIP terminé.

Une sortie valide déjà committée par l'API async reste un XLSX ; aucun protocole
de conversion inverse n'est requis par la bibliothèque. Ne pas réécrire en masse
les fichiers réussis dans le cadre du rollback. Le comportement des lecteurs
effectivement utilisés reste à vérifier sur les fixtures de la release.

## Exemple JavaScript du producteur historique

Ces exemples ciblent l'artefact historique installé explicitement depuis sa
tarball. Le nom `@protobi/exceljs` désigne son identité conservée ; une résolution
par ce nom ne sélectionne pas le candidat 3KLES. Restaurer aussi les imports
historiques si le code avait été migré vers `@3kles/3kles-exceljs`.
Il n'y a aucun basculement automatique entre les deux constructeurs.

```js
const ExcelJS = require('@protobi/exceljs');

async function exportLegacy(filename, records) {
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    filename,
    useStyles: true,
    useSharedStrings: false,
  });
  const sheet = workbook.addWorksheet('Data');
  for (const record of records) {
    sheet.addRow([record.label, record.quantity]).commit();
  }
  sheet.commit();
  await workbook.commit();
  return filename;
}

module.exports = {exportLegacy};
```

Choisir une destination de tentative neuve : le writer historique peut écraser
un fichier existant. Réinstaller l'ancienne bibliothèque ne change pas cette
politique. Le producteur ci-dessus doit retrouver son budget mémoire historique ;
aucune garantie de transport borné n'est déduite de ses commits synchrones.
La fonction rejette si le commit final échoue ; son appelant ne doit pas
intercepter ce rejet pour présenter malgré tout le fichier comme réussi.

## Exemple TypeScript ES2015

Le code doit être compilé contre les déclarations de l'artefact restauré, avec
`target: "es2015"`, `module: "commonjs"`, types Node et bibliothèque de types
ES2018 pour les lecteurs async historiques. Cette bibliothèque de types ne
change pas la cible syntaxique et n'installe aucun polyfill.

```ts
import * as ExcelJS from '@protobi/exceljs';

export interface ExportRecord {
  label: string;
  quantity: number;
}

export async function exportLegacy(
  filename: string,
  records: ReadonlyArray<ExportRecord>
): Promise<string> {
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    filename,
    useStyles: true,
    useSharedStrings: false,
  });
  const sheet = workbook.addWorksheet('Data');
  for (const record of records) {
    const committed: void = sheet.addRow([record.label, record.quantity]).commit();
    void committed;
  }
  sheet.commit();
  await workbook.commit();
  return filename;
}
```

Le retour de la fonction signifie que le commit final a réussi. Il ne promet
ni `fsync`, ni livraison réseau, ni validation Excel du contenu. Les valeurs,
styles et budgets doivent aussi satisfaire les contrôles de la release.

## Portée du test automatisé de rollback

Depuis le dépôt, la qualification utilise la racine pour vérifier le contenu,
produire l'archive et tester son installation.

```sh
npm run test:package -- --browser
```

Le préfixe de rapport est unique par défaut ; un `--prefix` explicite doit
rester neuf. Les journaux et artefacts existants ne sont pas écrasés.
Le rapport indiqué par la commande consigne les commandes exécutées et leur
résultat avec le statut final `passed` ou `failed`.

`tools/qualify-package.ts` utilise des consommateurs temporaires distincts pour
la tarball candidate et la tarball historique mise en cache sous
`.baseline/protobi-exceljs-4.4.0-protobi.10.tgz`. Si le cache est vide, le script
récupère depuis npm `@protobi/exceljs@4.4.0-protobi.10` et vérifie le SHA256
de l'archive avant de l'utiliser. Pour chaque consommateur, il effectue les
contrôles suivants.

- installe les dépendances de production avec `--omit=dev`, sans compilateur requis au runtime ; le candidat et son alias utilisent les scripts npm standard, tandis que la référence historique conserve `--ignore-scripts` ;
- exécute le consommateur CommonJS hors dépôt, avec `NODE_PATH` vide et `--no-global-search-paths` ;
- conserve le lockfile de production et l'arbre des dépendances ;
- installe ensuite localement les versions exactes de TypeScript et des types Node du harnais, compile en strict ES2015 et exécute le consommateur typé ;
- pour l'historique, vérifie l'absence de `AsyncWorkbookWriter` et les appels synchrones historiques, puis la création et relecture des XLSX/CSV.

Le candidat subit aussi les contrôles des chemins CommonJS, sources/maps/assets,
de fidélité native/ES5, d'erreur et d'abandon. L'option `--browser` contrôle deux
bundles navigateur du candidat ; elle ne qualifie pas le streaming Node dans le
navigateur. Les rapports indiquent le runtime, les chemins réellement installés,
les SHA256 et l'intégrité de chaque tarball. Une exécution Windows/Node 24 ne
vaut pas nouvelle qualification Linux ou d'autres versions Node.

Ces contrôles portent sur des installations indépendantes et le fonctionnement
d'un appelant historique. Ils ne réalisent pas un downgrade dans le même projet,
ne restaurent pas automatiquement une application et ne mesurent pas le budget
mémoire d'une charge réelle sous sink lent. Un vrai exercice de rollback du
consommateur doit encore restaurer l'ensemble code/manifest/lockfile/artefact,
relancer ses propres tests et vérifier l'arrêt/nettoyage des exports en cours.

## Exercice complémentaire dans un même projet isolé

Pour vérifier également le remplacement effectif de la dépendance, utiliser un
nouveau dossier temporaire et conserver les consommateurs de base
intacts. Préparer deux ensembles cohérents à partir des installations qualifiées :
manifest, lockfile, code producteur et JavaScript issu de la compilation TypeScript.
Leur dépendance doit viser chaque tarball par son chemin immuable.

1. Restaurer l'ensemble candidat dans ce dossier, puis exécuter
   `npm ci --omit=dev --ignore-scripts --no-audit --no-fund`.
2. Dans des processus Node neufs, contrôler les exports, les imports et les
   fichiers réels avec le producteur candidat. Vérifier l'intégrité du lockfile,
   le contenu installé et la résolution physique dans ce dossier.
3. Restaurer ensemble les fichiers de la référence historique et rejouer la
   même installation exacte. Exécuter son producteur historique, sans appeler
   `AsyncWorkbookWriter`, et constater explicitement l'absence de ce constructeur.
4. Restaurer l'ensemble candidat et rejouer installation et contrôles une dernière
   fois. Le constructeur async doit être de nouveau disponible.
5. Conserver les trois états, leurs empreintes et leurs sorties. Le lockfile ne
   doit pas changer pendant `npm ci`. Employer des processus neufs et des sorties
   de tentative distinctes pour éviter le cache CommonJS et les fichiers existants.

Le candidat 3KLES et la référence Protobi ont des identités distinctes ; les
contrôles portent aussi sur les noms résolus, le chemin, l'intégrité et les
fichiers installés. Si un mapping `file:` sous l'ancien nom est utilisé pour
le candidat, cette clé fait partie de l'état du manifest à restaurer.
L'exécution du JavaScript déjà compilé permet ce contrôle avec une installation
de production sans compilateur ; elle ne remplace pas la compilation TypeScript
réalisée dans les consommateurs de base. Le rapport de campagne précise si cet
exercice supplémentaire a effectivement été exécuté et avec quels résultats.
Il ne constitue pas un rollback de production ni une preuve de budget mémoire.

## Vérification et clôture

Enregistrer l'artefact restauré, son chemin immuable, SHA256 et intégrité npm,
les manifest/lockfiles avant et après, le code producteur restauré, le runtime,
les sorties XLSX et résultats des contrôles. Conserver le candidat rejeté et ses
logs pour diagnostic, sans données d'entreprise sensibles. Une correction
ultérieure sera un nouveau candidat soumis aux mêmes contrôles ; ne pas modifier
une tarball approuvée en place.

Les guides sont inclus dans le paquet : les modifier après qualification change
le candidat à installer. Conserver les résultats et empreintes finales dans les
rapports externes à la tarball, et reconstruire puis requalifier si un
guide distribué est modifié.

Le [plan d'installation](package-rollout.md) décrit l'identification des artefacts
et les étapes d'adoption ; le [guide async](async-writer.md) détaille les opérations
et le nettoyage. Ce document décrit les vérifications locales ; il n'exécute
aucune publication ni modification de production.
