# Baseline navigateur automatisable

**Version active :** `0.6.6-alpha.3`  
**Statut :** implémentée statiquement ; exécution WebGPU réelle encore requise.

## Objectif

Le harness transforme la gate manuelle `0.6.6-browser-scripted-rigid-motion-campaign-validation` en campagne reproductible depuis l’interface ou depuis un pilote de navigateur. Il ne remplace pas les tests unitaires : il orchestre le moteur Volume3D compilé, la voxelisation, le cache, les readbacks ponctuels et le rendu.

Une campagne suit ce protocole :

```text
snapshot scène + champs optionnels
→ fixture collision temporaire
→ rebuild collision forcé
→ warmup en temps simulé
→ validation collision 1 / 10 / 50 rebuilds
→ fenêtre de stabilité runtime
→ capture PNG + SHA-256
→ restauration scène utilisateur
→ classification GO / GO conditionnel / NO-GO
```

Aucune lecture volumique n’est exécutée dans la boucle par frame. Les readbacks restent déclenchés par la campagne.

## Fixtures intégrées

| Fixture | Usage principal |
|---|---|
| `teapot` | régression visuelle du modèle historique Three.js |
| `closed-cube` | remplissage intérieur, frontière fermée et non-pénétration |
| `open-plane` | surface ouverte, absence d’intérieur fiable |
| `cracked-box` | détection de fuite ou sous-résolution d’une fissure |
| `fragmented-solids` | composantes déconnectées et déterminisme géométrique |

Les fixtures utilisent le même pipeline d’inspection, d’échantillonnage surfacique et de voxelisation que les émetteurs ordinaires. Elles ne sont pas persistées : la scène précédente est restaurée après la campagne.

## Préréglages

| Préréglage | Rebuilds | Warmup | Stabilité |
|---|---:|---:|---:|
| `quick` | 1 | 2 s simulées | 5 s murales |
| `standard` | 10 | 3 s simulées | 20 s murales |
| `stress` | 50 | 3 s simulées | 60 s murales |
| `soak` | 10 | 3 s simulées | 600 s murales |

Les durées sont bornées par sanitization. L’onglet doit rester visible, faute de quoi la campagne est interrompue afin de ne pas confondre throttling navigateur et performance du moteur.

## Automatisation par URL

Depuis C8, les paramètres legacy (`autorun`, `quality`, `flameBaseline`…)
s’utilisent sur `/legacy.html?…`. `/` ouvre le studio Flame Core v2.

Exemple minimal :

```text
?flameBaseline=quick
```

Exemple explicite :

```text
?flameBaseline=stress&quality=reference&fixture=closed-cube&iterations=50&warmup=3&soak=60&autoDownload=1
```

Paramètres supportés :

```text
flameBaseline   quick | standard | stress | soak
quality         low | safe | balanced | reference | high
fixture         teapot | closed-cube | open-plane | cracked-box | fragmented-solids
iterations      1 → 50
warmup          0.5 → 30 secondes simulées
soak            1 → 600 secondes murales
coldCache       0 pour conserver le cache, sinon cache froid
preserveFields  0 pour ne pas sauvegarder les champs RGBA16F
                  sinon tentative de restauration des champs
autoDownload    1 pour télécharger automatiquement JSON + PNG
```

Les paramètres absents conservent les valeurs du préréglage. Une valeur invalide est corrigée ou remplacée par une valeur sûre.

## API de test navigateur

Lorsque l’application est montée :

```ts
window.__FLAME_LAB_TEST_API__
```

Expose :

```ts
await window.__FLAME_LAB_TEST_API__.waitUntilReady();

const artifact = await window.__FLAME_LAB_TEST_API__.runBaseline({
  fixture: 'closed-cube',
  rebuildIterations: 10,
  warmupSeconds: 3,
  soakSeconds: 20,
  coldCache: true,
  preserveSceneFields: true,
});

console.log(artifact.report.outcome);
```

Événements et valeurs globales :

```text
window.__FLAME_LAB_BASELINE_RESULT__
window.__FLAME_LAB_BASELINE_ERROR__
flame-lab:baseline-complete
```

L’API courante utilise `apiVersion: 10` et inclut aussi la calibration, la référence géométrique, l’étude conservative des petites cellules et `runSmallCellGpuRhsDiagnostic()`. Ce dernier effectue cinq readbacks ponctuels pour comparer clamp et redistribution sur le même champ pré-projection.

Cette API est volontairement étroite : elle ne donne pas un accès arbitraire aux textures ou au `GPUDevice`.

## Classification

### Bloquants — `NO-GO`

- device loss ou erreur WebGPU non capturée ;
- reconstruction incomplète ;
- `NaN` ou `Infinity` dans les champs lus ;
- géométrie non déterministe entre rebuilds ;
- motif de cache incohérent ;
- fenêtre de stabilité interrompue ;
- champ collision non `ready` pendant la majorité du soak ;
- capture PNG absente ;
- échec de restauration de la scène.

### Avertissements — `GO conditionnel`

- timestamp queries indisponibles ;
- framerate médian inférieur au seuil exploratoire ;
- ratio de pénétration supérieur à 5 % ;
- fumée dans la fraction solide supérieure à 1 % ;
- fixture ouverte ou fissurée rebouchée par la résolution discrète.

Les seuils de performance et de frontière sont **non calibrés** avant la première campagne Windows 11 / Chrome ou Edge / NVIDIA. Ils servent à repérer les régressions, pas à certifier une précision CFD.

### `GO`

Tous les contrôles structurels passent et aucun avertissement n’est produit.

## Rapport

Le rapport de campagne utilise :

```text
schemaVersion: 1
```

Il contient :

- environnement navigateur et capacités WebGPU ;
- profil et fixture ;
- rapport collision complet ;
- FPS et timings CPU/GPU disponibles ;
- temps de simulation abandonné et frames en surcharge ;
- stabilité de la révision collision et du nombre de voxels solides ;
- capture PNG, taille et SHA-256 ;
- résultat de restauration ;
- liste détaillée des checks ;
- classification finale.

Le rapport runtime général utilise `schemaVersion: 25` et peut incorporer la dernière baseline avec un marqueur d’obsolescence par profil et révision collision.

## Limites

- Le harness n’installe pas les dépendances et ne construit pas Vite lui-même.
- Il ne pilote pas encore Chrome via Playwright ou WebDriver dans ce dépôt.
- Les flux restent des estimations échantillonnées avec les normales SDF, même lorsque le champ d’apertures actif est géométrique ; ce ne sont pas des intégrales cut-cell.
- Une capture identique n’est pas exigée pixel par pixel : le bruit temporel, le pilote et le GPU peuvent modifier l’image.
- La restauration des champs nécessite un readback ponctuel potentiellement coûteux ; elle peut retomber sur une restauration logique sans champs.
- La combustion reste visuelle : il n’existe pas encore de fuel/O₂, pyrolyse ou eau.
