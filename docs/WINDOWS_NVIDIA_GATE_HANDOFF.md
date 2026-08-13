# Handoff Windows 11 / NVIDIA — gate 0.6.6

Version active : **`0.6.6-alpha.3`**.  
Gate : `0.6.6-browser-scripted-rigid-motion-campaign-validation`.

Ce document dit **quoi exécuter sur le PC**, **quoi archiver**, et **comment le
remettre à l’agent** pour une lecture honnête (pas d’invention de résultats GPU).

## Electron : oui plus tard, **pas pour la gate**

| Surface | Rôle pour la gate |
|---|---|
| **Chrome / Edge + WebGPU** sur Windows | **Normatif** (roadmap / Agents.md) |
| **Electron** | Possible en produit (shell desktop), **hors gate** tant que non spécifié |

Raisons :

1. La gate cite explicitement **Windows 11, Chrome/Edge, NVIDIA**.
2. Electron apporte son propre Chromium, chemins GPU, et pièges secure-context /
   flags — un GO Electron ne prouve pas le navigateur cible.
3. On peut ajouter un packaging Electron **après** une baseline navigateur NVIDIA
   stable (même `dist/`, autre shell).

**Recommandation** : d’abord smoke/soak navigateur sur le PC ; Electron ensuite
si tu veux un `.exe` utilisateur.

## Prérequis PC

- Windows 11, GPU NVIDIA pilotes récents
- Chrome **ou** Edge stable
- `chrome://gpu` → **WebGPU : Hardware accelerated** (pas seulement Software)
- Node ≥ 22 si tu lances Playwright / preview local
- Repo Flame Lab (clone, sync, ou copie `dist/` + scripts)

## Chemins d’exécution (par fiabilité)

### 1. Preview **local** sur le PC (recommandé)

```bat
cd chemin\vers\ChatGPT-Flame-lab
npm ci
npm run build
npx vite preview --host 127.0.0.1 --port 4180
```

Dans un autre terminal :

```bat
npm run rigid-motion-campaign:soak -- --url http://127.0.0.1:4180 --quality balanced --profile lite --repeats 3 --headless --out validation-artifacts/win-nvidia-soak-safe-or-balanced-DATE
npm run rigid-motion-campaign:browser -- --url http://127.0.0.1:4180 --matrix smoke --quality balanced --profile lite --samples 5 --headless --out validation-artifacts/win-nvidia-smoke-balanced-DATE
```

### 2. Servir depuis le Mac via Tailscale

WebGPU = **client** Windows. Le Mac ne fait que servir les fichiers.

- Sur Mac : `npm run preview:lan` puis **`tailscale serve --bg 4180`** (HTTPS)
- Sur PC : ouvrir l’URL **`https://…`** Tailscale (**pas** `http://100.x.x.x`)
- Console : `getRuntimeHealth().page.secureContext === true` et `adapter` NVIDIA

Détail : [`RUNBOOK_MACOS_RIGID_MOTION_CAMPAIGN.md`](./RUNBOOK_MACOS_RIGID_MOTION_CAMPAIGN.md)
section *Tester WebGPU Windows / NVIDIA depuis le Mac*.

### 3. `dist/` statique HTTPS

`npm run build` → déployer `dist/` derrière HTTPS → même checks client.

## Checklist console (30 secondes)

Ouvrir l’app, F12 :

```js
const api = window.__FLAME_LAB_TEST_API__;
const h = api.getRuntimeHealth();
console.log(h.page);     // secureContext, webgpu, insecureRemoteHost
console.log(h.adapter);  // vendor / architecture / description
console.log(h.hints);
api.downloadEnvironmentSnapshot(); // ou copier getEnvironmentSnapshot()
```

**GO minimum pour « c’est bien NVIDIA »** :

- [ ] `h.page.secureContext === true`
- [ ] `h.page.webgpu === true`
- [ ] `h.page.insecureRemoteHost === false`
- [ ] `h.adapter.vendor` / `description` évoquent **NVIDIA** (pas fallback software)
- [ ] `h.adapter.isFallback !== true`
- [ ] Backend `volume3d`, phase `ready`

## Artefacts à me ramener (dossier zip)

Créer un dossier du type :

```text
validation-artifacts/win-nvidia-YYYYMMDD-HHMM/
  env.json                          # obligatoire
  runtime-health.json               # getRuntimeHealth() collé en JSON
  matrix-*.json                     # smoke ou soak
  SOAK_REPORT.json                  # si soak
  agent-debug.json
  campaign-*.json                   # au moins combined + 1 translation + 1 rotation
  summary-*.json
  console-*.json                    # si présent
  NOTES.md                          # libre : pilote NVIDIA, Chrome version, soucis
```

Puis :

```bash
# Sur le PC ou après copie sur le Mac
npm run windows-nvidia:pack -- validation-artifacts/win-nvidia-YYYYMMDD-HHMM
# → écrit MANIFEST.json + HAND OFF checklist ; vérifie adapter NVIDIA si possible
```

Tu peux ensuite :

- coller le chemin du dossier dans le chat agent, ou
- zipper le dossier et le déposer dans le repo / un partage.

## Ce que l’agent fera avec ça

1. Lire `env.json` + `runtime-health.json` (adapter, secure context)
2. Lire `matrix-*` / `SOAK_REPORT` (outcomes, deviceLost, perf)
3. Signaler GO / conditional-go / no-go **sans inventer** de résultats absents
4. Comparer aux seuils macOS Metal (déjà calibrés) et noter qu’une calibration
   NVIDIA peut différer

## Commandes minimales à coller dans NOTES.md

```text
Windows 11 build: …
Chrome/Edge version: …
GPU: nvidia-smi output (une ligne model + driver)
chrome://gpu : WebGPU = …
Commandes lancées: …
URL: http://127.0.0.1:4180 | https://tailscale…
```

## Non-objectifs

- Multi-solides mobiles, cut-cell mobile exacte
- Electron packaging comme preuve de gate
- Remplacer la matrice Windows par des smokes Metal seuls
