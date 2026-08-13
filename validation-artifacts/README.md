# Artefacts de validation navigateur

Déposez ici les exports JSON/PNG produits par Chrome (Downloads) pendant les
campagnes rigid-motion et baselines.

## Layout recommandé

```text
validation-artifacts/
  macos-m4-YYYYMMDD/
    env.json
    NOTES.md
    campaign-matrix-balanced.json
    flame-lab-rigid-motion-campaign-balanced-translation-slow-….json
    flame-lab-rigid-motion-campaign-balanced-translation-slow-….png
    …
```

## Production rapide (Chrome + dev server)

1. `npm run dev`
2. Ouvrir `http://localhost:5173/?flameRigidCampaign=combined&quality=balanced&autoDownload=1`
   pour **une** campagne avec téléchargement auto.
3. Ou console une fois `ready` :

```js
const api = window.__FLAME_LAB_TEST_API__;
await api.waitUntilReady();
api.downloadEnvironmentSnapshot();
const matrix = await api.runRigidMotionCampaignSmokeMatrix({ autoDownload: true });
console.table(matrix.items.map((i) => ({
  preset: i.preset,
  outcome: i.outcome,
  penMax: i.report.summary.relativePenetrationRatio.maximum,
  smokeMax: i.report.summary.smokeInsideSolidRatio.maximum,
})));
```

4. Copier les fichiers du dossier Téléchargements vers `macos-m4-YYYYMMDD/`.
5. Optionnel : `node scripts/summarize-rigid-motion-artifacts.mjs validation-artifacts/macos-m4-YYYYMMDD`

## Règles

- ne pas committer de gros PNG sans besoin ;
- chaque dossier doit contenir `env.json` ;
- distinguer macOS Metal et Windows/NVIDIA dans le nom de dossier.
