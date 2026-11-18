# ADR 0002 — Sources TypeScript, cible ES2015

Le choix de disposition initial est remplacé en phaseE par
[ADR0003](0003-source-layout-packaging.md) : sources sous src, build dist par défaut,
adaptateurs lib. ES2015/CommonJS et le typage progressif restent applicables.

17 novembre 2026. Décision :
**tout le dépôt, sources, tests et outils, passe progressivement en TypeScript ES6**.
La qualification D est suspendue pendant cette migration puis sera reprise.

## Options

| Option | Effet | Décision |
| --- | --- | --- |
| TypeScript aux emplacements actuels, JavaScript généré aux mêmes chemins | préserve les imports CommonJS, les fixtures, les exécutables et le packaging hérité | retenue |
| déplacer tout sous src et reconstruire les chemins de test/outils | possible, mais ajoute des changements de chemins et de distribution sans nécessité | non retenue pour ce premier passage |
| package ESM seulement | casserait les require existants et les deep imports | exclue de cette demande de compatibilité |

ES6 signifie ici **target ES2015**. Les sources emploient les imports/exports
TypeScript ; les adaptateurs `import = require` / `export =` conservent la forme
CommonJS réellement consommée. Les sorties JavaScript sont des artefacts générés,
pas les fichiers à éditer. Aucun basculement ESM du package n'est implicite.

Le compilateur existant TypeScript3.9 est utilisé avant de considérer toute
nouvelle dépendance. La compilation doit refuser ses erreurs et produire les
mêmes points d'entrée. Les contrats publics de `index.d.ts` sont conservés.
Ni `@ts-nocheck`, ni `@ts-ignore`, ni option de désactivation du contrôle ne
servent à faire passer les sources.

## Migration progressive des types

Le code historique manipule des modèles OOXML et des objets de plugins très
dynamiques. Son premier passage utilise des annotations `any` explicites et
des signatures de dictionnaire pour représenter cette réalité, sans prétendre
à une migration stricte terminée. Les nouveaux contrats publics restent typés
et leurs tests négatifs continuent de compiler. Les types internes seront
précisés par incréments ; aucun changement de logique opportuniste n'est inclus.

Les fonctions-constructeurs comme StreamBuf gardent leur architecture ; les
conversions de syntaxe ne justifient pas leur réécriture en classes. Les tests
et benchmarks sont exécutés depuis les JavaScript compilés afin que le
compilateur TypeScript ne consomme pas la heap de qualification de120 Mio.

## Validation requise

Compilation complète ES2015 avec noEmitOnError, contrôle des exports CommonJS,
tests unitaires/intégration/TypeScript/Jasmine, import ES5 hérité, validations
Excel et budgets mémoire. Les preuves rouges/vertes de A–D déjà obtenues sont
conservées comme historique ; elles ne prouvent pas à elles seules la version
compilée après migration. Aucun package ne sera publié.
