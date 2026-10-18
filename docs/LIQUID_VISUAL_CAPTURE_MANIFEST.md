# Manifeste de captures visuelles liquides v1

Le générateur hors ligne `scripts/liquids/create-liquid-visual-sheet.mjs` accepte
`--captures <manifest.json>` pour associer explicitement des PNG existants aux
deux rapports thermiques passés par `--water` et `--control`. Cette option ne
réalise aucune capture et ne modifie aucun rapport. Sans elle, la galerie conserve
son comportement historique.

## Format

```json
{
  "schema": "flame-lab-liquid-visual-captures-v1",
  "captures": [
    {
      "role": "water",
      "phase": "heated",
      "mode": "visual",
      "checkpointLabel": "display-visual",
      "image": "water-fixed/display-visual.png",
      "time": 1.6388670206069946,
      "steps": 240,
      "fieldSha256": "c9de745c4fefb1d2a32c1f9a60c5562674563c5e510edc784a18f4a632ed27c1"
    }
  ]
}
```

Dans cet exemple, le manifeste se trouve à côté des répertoires `water-fixed`
et `control-fixed` de la campagne du 26 septembre 2026. `image` est toujours un
chemin local relatif au **répertoire du manifeste**. Les rapports peuvent avoir
leurs propres chemins `screenshots[]` absolus ou relatifs ; ceux-ci restent
résolus depuis chaque rapport. La galerie lie les PNG originaux et affiche le
rapport et le manifeste comme provenance.

Chaque entrée exige exactement `role`, `phase`, `mode`, `checkpointLabel`,
`image`, `time`, `steps` et `fieldSha256`. Les valeurs autorisées sont :

| Champ | Valeurs |
| --- | --- |
| `role` | `water`, `control` |
| `phase` | `initial`, `heated`, `igniter-off`, `intervention`, `after-water`, `pause-stable` |
| `mode` | `visual`, `diagnostic` |
| `checkpointLabel` | Label existant dans le rapport du même rôle, selon la table ci-dessous |

| Phase | Eau | Témoin |
| --- | --- | --- |
| `initial` | `initial` | `initial` |
| `heated` | `heated`, `display-visual`, `display-diagnostic` | Idem |
| `igniter-off` | `igniter-off` | `igniter-off` |
| `intervention` | `water-added` | `water-free-control` |
| `after-water` | `after-water` | `after-water` |
| `pause-stable` | `pause-stable` | `pause-stable` |

`display-visual` exige `mode: "visual"` et `display-diagnostic` exige
`mode: "diagnostic"`. Le checkpoint `heated` peut servir aux deux modes si les
captures ont été explicitement enregistrées. Les autres checkpoints peuvent
également porter une capture par mode, à condition de conserver les métadonnées
du même état dans le rapport. Une seule entrée par triplet rôle, phase et mode
est autorisée.

Le générateur rejette une entrée si son PNG n'est pas un fichier présent avec
extension `.png`, si son chemin résolu ne figure pas dans `screenshots[]` du
rapport du même rôle, ou si `time`, `steps` ou `fieldSha256` diffèrent exactement
du checkpoint désigné. Il ne cherche jamais une image dans l'autre rapport.
Cette association vérifie les métadonnées déclarées ; elle ne vérifie ni les
pixels, ni la stabilité du rendu, ni la physique. Les cases sans entrée sont
marquées « Non capturé ». Pour une nouvelle série, produire un nouveau rapport
qui liste ses PNG ; ne pas attribuer de prises ultérieures aux rapports
historiques en les modifiant.

## Utilisation

```sh
node scripts/liquids/create-liquid-visual-sheet.mjs \
  --water artifacts/liquids/visual-2026-09-26/water-fixed/report.json \
  --control artifacts/liquids/visual-2026-09-26/control-fixed/report.json \
  --captures artifacts/liquids/capture-manifest-2026-09-27/captures.json \
  --out artifacts/liquids/capture-manifest-2026-09-27/visual-sheet.html
```

La sortie doit être un `.html`. `--force` ne remplace qu'une planche déjà
produite par ce générateur. Le manifeste, ses PNG, les deux rapports et leurs
autres entrées protégées ne peuvent jamais devenir la sortie.
