# Reprise Grok — Flame Lab

## Relais produit et stabilisation du 8 septembre 2026

La mission produit courante est décrite dans
[le plan détaillé du 8 septembre](HANDOFF_GROK_2026_09_08.md) : état des corrections
UI/CI, vérification de reprise, Présentation V1 puis protocole A/B. Lire ce plan
avant de choisir la prochaine tranche. La gate Windows/NVIDIA et les seuils
historiques restent inchangés. Le worktree contient de nouveaux changements
non committés ; les préserver.

## Historique : recertification V3 Safe du 5 septembre

Date : 2026-09-05. Workspace : `/Volumes/Dev/Code/ChatGPT-Flame-lab`.
RV1–RV7, diagnostic idle-after et cap de rattrapage sont livrés.
V3 Safe 5× exact-raf **passe** sur le build de recampagne.
**Ne pas relâcher les seuils.** Ne pas lancer la matrice 8×2 en parallèle.
Ne pas démarrer N0/M0+ sans décision normative explicite. Ne pas recopier
ces hashes après un nouveau rebuild.

## Point de reprise

- Version : `0.6.6-alpha.3`, produit macOS Apple Silicon / Electron.
- Build V3 recampagne : `a98b50ef46c4e184526c7a57c1f4aa99b0894742711cf841cabfaf9fe7261bf0`
  sorties `3968906e69566df01c5460ad512f8f873f9f7a60be0ff13cbb3ed4596f5bc17d`
  runtime `fa86f79973d36ac29ef0ebb244f8fb90c02786c832bf61b3f93b478f1d59d1e2`.
- Stationnaire Safe recertifié plus tôt sur `05c194bfb7737eca…` ; non rejoué
  après le cap.
- Un rebuild produit une nouvelle identité.
- La gate Windows/NVIDIA est inchangée.
- Le worktree est sale et non committé. Ne pas reset/clean/commit global.

## V3 Safe 5× — mesuré (après cap de rattrapage)

Artefacts :

```text
validation-artifacts/interaction-vfx-campaign/v3/a98b50ef46c4e184-3968906e69566df0/safe/summary.json
validation-artifacts/v3-recampaign-hitch-cap.log
```

Cinq répétitions séquentielles, `exact-raf-intervals-v1` : **pass**.
217/217 gestes, premier geste p50 68 ms (48–167), activation p50 136 ms,
burst n=1533 p95 17,5 ms, idle-after n=1523 p95 17,5 ms, FPS p50 59,95,
overhead 0 %, pic 78/512, device lost 0, renderer errors 0. Diagnostic
idle-after : causes vides sur les cinq runs. Run 4 idle-after p95 17,5 ms,
sous-pas max 3. La répétition 3 n’a appliqué que 29 gestes (cadence) ; tous
les gestes tentés ont été appliqués.

Seuils Safe 55 FPS p50 / 20 ms p95 inchangés. Ce n’est pas un A/B contrôlé
contre le NO-GO RV6 (build `05c194bfb7737eca…` différent). Ce n’est pas une
matrice huit scénarios. Ce n’est pas Windows/NVIDIA.

## RV6 stationnaire (inchangé)

Safe stationnaire 5×20 s sur `05c194bfb7737eca…` : pass, p95 17,60 ms.

## Prochaine campagne GPU dans le contexte du 5 septembre

Matrice 8×2 toujours absente. N0/M0+ exige une décision normative. La
prochaine gate normative reste
`0.6.6-browser-scripted-rigid-motion-campaign-validation`.

## Commandes

```bash
git status --short
npm run validate:project
```
