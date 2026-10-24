# Effect : persistance des scènes, autosauvegarde et partage — 24 octobre 2026

## Portée

Le studio **Flame Core v2** utilise désormais `scenePersistence` pour valider
ses éditions/reconstructions, sauvegarder, supprimer et lire les scènes, puis
suivre le partage. Le stockage et le bundle du legacy gelé ne sont pas modifiés.
Le document logique reste v1, la clé reste `flame-core:scene:v1`, et les liens
restent `#flame-core-v1=…`, HTTP ou `flame-lab://`. Aucun schema, champ sérialisé,
asset, checksum ou migration ne change.

`sceneEffects.ts` contient les programmes Effect 4.0.6 de validation,
lecture/sérialisation, stockage et partage. `SceneStorageAccess` injecte un
résolveur de stockage ; le getter `localStorage` n’est exécuté qu’au moment
de l’opération. Une écriture valide et sérialise complètement le document
avant de résoudre ce getter ou de toucher le stockage. `ScenePersistenceError`
distingue validation, parsing, sérialisation, lecture, écriture, suppression,
lien et presse-papiers, avec cause originale et messages français.

Le validateur strict existant reste la seule autorité du format. Les fonctions
pures publiques conservent leurs contrats ; le nouveau client fournit une
frontière synchrone sur `Effect.runSyncExit`, sans enveloppe FiberFailure.
Les résultats de stockage restent `{ ok, value }` ou `{ ok: false, message }`.
Une entrée corrompue est signalée et conservée ; une suppression ne retire
que la clé du cœur. Les documents et le stockage ne sont jamais mis en cache.

## Démarrage, écriture et fermeture

Le runtime Effect reste **hors du graphe statique initial**, y compris celui
du bootstrap illustré, du banc et du legacy. Le studio le prépare lorsque
`ready` devient vrai. Le client léger utilise immédiatement les fonctions
existantes tant que le chunk n’est pas disponible, y compris si son chargement
échoue. L’admission initiale reste synchrone, CPU, et précède la construction GPU :
lien valide, sinon autosauvegarde, sinon défaut ; une corruption suit les notices
et refus existants. Après préparation, ces mêmes appels passent par Effect.

Les écritures et suppressions restent synchrones. Il n’y a aucune file de
sauvegardes, attente d’import avant écriture ou reprise d’une ancienne opération.
Le chargement tardif ne peut donc pas ressusciter une sauvegarde supprimée.
Le flush de caméra existant termine son écriture à `pagehide` avant la
libération du cœur. Le debounce caméra de 500 ms est conservé.

Aucun renderer, device, kernel, texture, dispatch, abonnement à la frame ou
readback GPU n’est ajouté. React conserve seulement le document logique et
les contrôleurs transitoires. Les sauvegardes restent liées aux éditions,
jamais aux métriques ou au gouverneur adaptatif. La cible JavaScript ES2023,
les codecs Base64 avec détection/fallback et les règles d’admission restent
inchangés.

## Presse-papiers

Le lien est créé depuis l’instantané logique. `writeText` est appelé dans la
pile du clic, **avant tout await ou import**, même quand Effect est déjà chargé.
Sa promesse reçoit aussitôt des handlers : un refus pendant le chargement du
chunk ne produit pas de rejet non observé. Aucun retry de copie n’est ajouté.

Effect observe le résultat lorsqu’il est disponible. Une copie déjà terminée
ne doit pas attendre un chunk lent/absent : le chemin compatible donne aussitôt
le même retour. En cas de refus du getter/API ou de permission, le lien reste
sélectionnable, avec focus et message existants. Une erreur de document/lien
est aussi capturée par l’action du studio.

La barre n’émet qu’une copie native à la fois. Son contrôleur annule
l’observation au démontage et empêche une réponse tardive de modifier l’UI.
L’opération native déjà envoyée au presse-papiers ne peut pas être annulée ni
son contenu restauré par Effect. Avant disponibilité du runtime, les gardes
restent coopératives autour de l’import/résultat natif ; elles ne bloquent pas
le nettoyage GPU.

## Vérifications exécutées

- `npm run validate:project` avant modification : **PASS**, code 0.
- Après migration : validation complète **PASS**, code 0. Un premier contrôle
  ciblé a identifié une doublure VM utilisant encore les anciens noms d’import ;
  elle a été raccordée au client, puis les tests app et la suite ont été rejoués.
- `effect:check` inclut dix nouveaux cas : matrice recettes/tiers et octets v1,
  copies de vecteurs, refus/corruptions/getter, absence d’écriture tardive,
  clipboard dans la pile originale, chunks refusés/bloqués, annulation,
  handlers réels d’ActionBar, concurrence et récupération après refus.
  Ces dix cas passent aussi sur **Node 22.16.0**.
- TypeScript strict, build Vite multipage et `effect:bundle:check` : **PASS**.
  La barrière de bundle inclut maintenant le chunk `ScenePersistenceError`.
- React Doctor `--scope changed` : **79/100 avant et après**, mêmes cinq
  diagnostics préexistants (trois erreurs, deux avertissements), sans nouvelle
  suppression.

Essais natifs séquentiels, build compilé, Mac Apple M4 partagé :

| Navigateur | Résultat du parcours | Pic de devices actifs | `GPUBuffer.mapAsync` JS |
| --- | --- | ---: | ---: |
| Chrome 155.0.8059.86 | PASS | 1 | 0 |
| Edge 153.0.4234.32 | PASS | 1 | 0 |
| WebKit Playwright 27.2 | PASS | 1 | 0 |

Pour chaque moteur : lien Bougie/S prioritaire sur une autosauvegarde corrompue,
surcharges retrouvées au statut prêt, aucun autosave au repos, chunk Effect
retenu pendant édition/copie/suppression, stockage immédiat, copie native avec
activation utilisateur active, suppression préservée après libération du chunk,
éditions et partage avec Effect chargé, refus contrôlé de copie avec lien
sélectionné, et flush de la caméra à `pagehide` suivi de la libération du device.
Les autres clés de stockage sont conservées. Les compteurs observent les appels
JavaScript sans lire de champ GPU.

Preuves locales : `output/effect-persistence-2026-10-24/browser.mjs`, `report.json`
et les captures `*-share-fallback.png` ; journaux CPU/build/React et validation
conservés dans ce même répertoire. Le manifeste source est régénéré et vérifié.

Firefox, Safari réel, Electron natif, autres matériels/mobile et les matrices
complètes de performance ne sont pas rejoués ici. Ces essais ciblés ne sont
ni une qualification physique, ni une nouvelle baseline de performances.
Les limites des qualifications précédentes restent applicables.

Référence : [Context, Effect 4.0.6](https://effect.website/docs/v4/api/effect/Context).
