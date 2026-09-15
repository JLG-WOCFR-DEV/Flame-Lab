# ADR-001 — Niveaux de réalisme interactif indépendants de la qualité

- **Statut :** accepté ; F0/F3/F4/F5a/F5b/F6 et châssis UX Visuel/UX5 implémentés ; moteurs GPU Matériau/Réactif non implémentés
- **Date :** 2026-09-04
- **Décideurs :** produit Flame Lab
- **PR/commit :** travail local en cours
- **Remplace :** aucune décision ; précise `COMBUSTION_EXTINCTION_SPEC.md`

## Contexte

Flame Lab possède déjà quatre profils de qualité qui pilotent la grille, les
passes numériques et le rendu. Ces profils ne disent pas quels phénomènes sont
réellement modélisés. Les futurs outils Allumer, Eau et Combustible exigent une
seconde dimension explicite afin qu’un rendu coûteux ne soit jamais confondu
avec une physique plus complète.

Le produit cible macOS Apple Silicon dans Electron ARM64. Le backend Volume3D
reste contraint à un seul `GPUDevice`, sans ressource de simulation dans React,
avec aucun readback volumique par frame et sans revoxelisation de collision par
frame.

La gate normative
`0.6.6-browser-scripted-rigid-motion-campaign-validation` reste préalable à
l’implémentation thermochimique GPU. Un run macOS ne la clôt pas.

## Options examinées

### A — Confondre qualité et réalisme

- bénéfice : un seul menu ;
- coût : un profil Cinéma pourrait paraître plus physique qu’un profil Fluide ;
- risque : fallback sémantique silencieux ;
- rollback : revenir à deux axes.

### B — Deux axes indépendants

- bénéfice : coût graphique et phénomènes calculés restent compréhensibles ;
- coût : un dropdown compact supplémentaire ;
- risque : certaines combinaisons qualité/réalisme sont trop coûteuses ;
- rollback : conserver le réalisme demandé et activer explicitement un tier plus bas.

### C — Toujours simuler le modèle complet et masquer ses options

- bénéfice : pas de variation de modèle ;
- coût : mémoire et dispatches imposés à toutes les scènes ;
- risque : saccades et OOM sur les profils interactifs ;
- rollback : nécessite une reconstruction profonde du moteur.

## Décision

Retenir l’option B. Les deux axes sont :

```text
quality          low | safe | balanced | reference | high
requestedRealism visual-vfx-v1 | surface-causal-v1 | reactive-volume-v1
```

Le runtime publie séparément :

```text
requestedRealism
activeRealism
fallbackReason
```

`requestedRealism` appartient au document logique. `activeRealism` et
`fallbackReason` dépendent des capacités et ne sont jamais persistés comme le
choix de l’utilisateur.

### Modèles versionnés

| Modèle | Variables calculées | Promesse maximale | Coût |
|---|---|---|---|
| `visual-vfx-v1` | fumée, température réduite, âge, impacts VFX | interaction visuelle ; pas d’extinction physique | léger |
| `surface-causal-v1` | température solide, fuel surfacique, humidité, film liquide, pyrolyse réduite, char | pyrolyse et arrêt de l’injection issue du matériau | recommandé |
| `reactive-volume-v1` | fuel, O₂, produits, vapeur, réaction, chaleur, suie + état solide | réaction globale réduite sur les cas validés | Labo · GPU+ |

### Unités et domaines

Le premier modèle Matériau utilise des unités réduites et le dit dans l’UI :

```text
solidTemperature  [0, 1]   énergie thermique réduite
solidFuel         [0, 1]   charge combustible relative
moisture          [0, 1]   saturation relative
liquidFuel        [0, 1]   film surfacique relatif
pyrolysisRate     [0, 1/s] taux réduit borné
char              [0, 1]   fraction carbonisée monotone
```

Le mode Réactif n’utilise des unités physiques que si R0 fixe coefficients,
références et tolérances. Avant cela, ses champs restent des fractions réduites
non négatives et bornées par le réactif limitant.

### Matrice des passes

| Passe | Visuel | Matériau | Réactif |
|---|---:|---:|---:|
| simulation Volume3D historique | oui | oui | oui |
| resolve de capsules d’interaction | si commandes | si commandes | si commandes |
| update thermique surfacique | non | cadence bornée | cadence bornée |
| propagation surfacique | non | opt-in | opt-in |
| advection `species` | non | non | oui |
| réaction globale | non | non | oui |
| gouttelettes réactives | non | non | seulement si actives |
| readback runtime continu | non | non | non |

Avec `interactiveMaterialsEnabled = false`, aucune ressource optionnelle n’est
allouée et le chemin historique est conservé. Ce master flag est interne, pas
un quatrième niveau utilisateur.

### Fallback

Ordre déterministe :

```text
Réactif → Matériau → Visuel
Matériau → Visuel
```

Le moteur ne modifie pas `requestedRealism`. L’app bar conserve le choix et le
status strip affiche par exemple `Demandé Réactif · actif Visuel`. Une
allocation échouée n’est pas retentée en boucle dans la même session.

### Vocabulaire

- Visuel : `Démarrer la source`, `Arrêter la source`, `Refroidissement visuel` ;
- Matériau : `Objet chauffé`, `Pyrolyse`, `Pyrolyse arrêtée` ;
- Réactif : `Ignition`, `Extinction par refroidissement`, `Fuel`, `O₂`,
  uniquement lorsque les variables correspondantes existent ;
- arrêter un émetteur n’est jamais présenté comme une extinction physique.

### Persistance

Le réalisme demandé a été introduit dans le schéma logique v2. Le schéma v3
ajoute l’état auteur matière par émetteur : preset, overrides bornés, charge
combustible initiale et humidité initiale. Le lecteur conserve des migrations
v1/v2→v3 déterministes. Le réalisme est ajouté seulement au schéma 1 ; le
choix déjà présent dans le schéma 2 est conservé :

```text
realism.requested = visual-vfx-v1
realism.modelVersion = visual-vfx-v1
material.presetId = non-combustible-v1
material.initialFuelLoad = 0
material.initialMoisture = 0
```

Les buffers GPU, `activeRealism` et le fallback machine restent hors JSON. Le
bundle `.flame-scene` demeure en version 2. La signification des documents v1
et v2 est figée. Les données v3 restent une configuration sauvegardée : elles
n’allouent aucun buffer et n’activent aucun calcul Matériau par leur simple
présence.

## Preuves exigées

- test pur du catalogue, de la sanitization et des fallbacks ;
- une seule occurrence du dropdown Réalisme en Volume3D ;
- nom accessible natif, navigation clavier et focus visible ;
- statut visible lorsque demandé ≠ actif ;
- scénario historique sans allocation ou dispatch supplémentaire quand le
  master flag est off ;
- cinq mesures macOS Electron contextualisées avant toute promesse de coût.

## Conséquences

### Positives

- l’utilisateur peut choisir le degré de réalisme sans perdre les réglages de
  qualité ;
- les fonctions futures deviennent découvrables sans faux effet ;
- chaque tier possède un rollback clair ;
- les budgets peuvent recommander un couple qualité/réalisme.

### Négatives

- l’interface doit expliquer un choix demandé mais indisponible ;
- chaque évolution de schéma doit conserver la lecture des scènes historiques ;
- le mode Réactif requiert une allocation volumique importante.

### Dette acceptée

- `visual-vfx-v1` est le seul moteur actif au moment de cette décision ;
- les presets, l’oracle CPU et les matières par objet sérialisées existent,
  mais aucun état matière dynamique n’est encore calculé ;
- le snapshot dynamique reste hors MVP.

## Plan d’implémentation

1. catalogue pur et tests ;
2. baseline macOS Electron depuis un ref figé ;
3. scène logique v2 puis v3 et migrations v1/v2 ;
4. dropdown Réalisme et fallback runtime ;
5. outils VFX derrière master flag ;
6. modèle Matériau après N0 ;
7. Réactif/Labo après la gate Matériau.

## Plan de rollback

```text
interactiveMaterialsEnabled = false
requestedRealism conservé dans le document
activeRealism = visual-vfx-v1
ressources optionnelles détruites
```

## Critères de réévaluation

- F1 montre que le shell UI dépasse son budget ;
- le modèle Matériau ne tient pas la gate interactive Performance ;
- Three r185 ne permet pas le stockage surfacique sans handles privés ;
- les claims Réactif ne peuvent pas être reliés à des variables mesurées ;
- un vrai solveur de flaques/ruissellement devient nécessaire.
