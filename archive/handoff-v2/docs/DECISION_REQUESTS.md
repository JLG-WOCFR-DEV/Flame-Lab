# Décisions à demander au propriétaire produit

Copilot ne doit pas bloquer la baseline sur ces questions. Il doit les présenter au jalon indiqué avec une recommandation et les conséquences.

| ID | Décision | Jalon limite | Recommandation par défaut | Conséquence |
|---|---|---|---|---|
| Q-01 | Nom produit final | avant UI publique | conserver « Flame Lab » en interne | package, branding, URLs |
| Q-02 | Licence du produit | avant première copie tierce substantielle/publication | choisir explicitement propriétaire ou open source permissif | adoption AGPL/GPL, notices |
| Q-03 | Navigateurs de release | avant A1 terminé | Windows Chromium + macOS Safari en P0 | tests, APIs et profils |
| Q-04 | GPU minimum | après première baseline 3D | profil Safe par défaut, High opt-in | grille, mémoire, UX |
| Q-05 | R3F | après A2 seulement | ne pas introduire sans gain prouvé | lifecycle et architecture |
| Q-06 | Slang 3D | après gate A5 | accepter un résultat hybride ou TSL durable | maintenance shader |
| Q-07 | Premier modèle GLB | avant A3 | théière + objet simple peu tessellé + objet fortement tessellé | tests émetteur |
| Q-08 | Première « vraie extinction » | avant A6 | épuisement/refroidissement avant eau | portée physique |
| Q-09 | Eau et vapeur | après A6.1 | particules lagrangiennes simplifiées | coût et rendu |
| Q-10 | Export attendu | avant architecture timeline | presets JSON + captures, pas vidéo au MVP | stockage/encodage |
| Q-11 | UI Base UI/StyleX | après baseline | confirmer cette direction déjà préférée | dépendances UI |
| Q-12 | Télémétrie produit | avant release publique | off par défaut, diagnostics exportables localement | confidentialité et observabilité |
| Q-13 | Backends visibles à l’utilisateur | avant beta | `Planar 2D`, `Volume 3D`, futur `Procedural` | navigation et presets |
| Q-14 | Niveau de revendication scientifique | avant communication publique | VFX/research-grade, jamais sécurité incendie | documentation et validation |

## Format d’une demande

```text
Décision :
Pourquoi maintenant :
Options :
Recommandation :
Coût/risque de chaque option :
Décision par défaut si aucune réponse :
Date limite :
ADR à mettre à jour :
```

## Décisions interdites silencieusement

- copier du code sous une licence restrictive ;
- remplacer npm ;
- introduire R3F ou Dockview ;
- supprimer Planar2D ;
- appeler arrêt d’émission « extinction » ;
- augmenter le GPU minimum ;
- porter tout le volume vers Slang ;
- envoyer des métriques hors de la machine ;
- changer la version Three.js pinée pendant la parité.
