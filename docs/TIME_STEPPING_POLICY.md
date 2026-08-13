# Politique de pas de temps

## État v0.3

```text
pas demandé       = 1/60 s
maximum sous-pas  = 3 par frame
realDelta maximal = 50 ms
CFL                = réduit sur GPU et appliqué dans les kernels
```

Cette politique protège l’interactivité mais mélange actuellement trois notions de temps.

## Horloges à distinguer

| Horloge | Définition |
|---|---|
| `wallTime` | temps réel écoulé côté animation |
| `requestedSimulationTime` | somme des pas demandés par le scheduler CPU |
| `effectiveSimulationTime` | somme des pas réellement utilisés après limitation CFL |
| `renderTime` | temps utilisé pour animation purement visuelle, éventuellement indépendant |

Aucune UI scientifique ne doit afficher simplement « simulation time » sans préciser laquelle.

## Mode interactif

- pas fixe demandé ;
- maximum de sous-pas ;
- abandon contrôlé du retard ;
- zéro readback par image ;
- priorité à la latence et à la stabilité visuelle ;
- métriques `overloadFrames` et `droppedRequestedTime`.

Le temps effectif peut rester entièrement sur GPU. Un petit buffer de temps est mis à jour par un kernel et lu uniquement sur demande ou à basse fréquence en mode diagnostic.

## Mode validation

- aucun abandon silencieux de temps ;
- pas effectif enregistré ;
- seed fixe ;
- profil qualité fixe ;
- adaptive quality désactivée ;
- readback diagnostique autorisé hors boucle critique ;
- snapshots à intervalles définis ;
- wall time sans effet sur le résultat.

## Onglet caché

Sur `document.visibilityState === 'hidden'` :

- suspendre la simulation et le rendu coûteux ;
- remettre l’accumulateur à zéro ;
- conserver l’état ;
- consigner l’événement.

À la reprise :

- ne jamais rattraper la durée passée en arrière-plan ;
- reprendre depuis un nouveau timestamp de référence ;
- composer une frame avant de reprendre les pas.

## Surcharge

Quand le nombre maximal de sous-pas est atteint :

1. calculer le retard restant ;
2. limiter l’accumulateur selon la politique du profil ;
3. incrémenter `overloadFrames` ;
4. ajouter le temps supprimé à `droppedRequestedTime` ;
5. afficher un avertissement après un seuil glissant.

## Volume3D

La parité upstream conserve d’abord son pas fixe `1/120 s`. Toute unification avec le scheduler 2D doit être une PR séparée après capture de référence.

## Conditions d’acceptation

- résultat déterministe à seed et profil constants dans une tolérance documentée ;
- pause/reprise sans bond ;
- aucune spirale de rattrapage ;
- temps abandonné observable ;
- mode validation sans temps abandonné ;
- sémantique de toutes les métriques documentée.
