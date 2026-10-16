#!/usr/bin/env python3
"""Package existing render evidence offline; requires Pillow, never starts a GPU.

Run with the bundled Python, through Portly. Refuses to overwrite output.
Use --verify OUTPUT to check the manifest, ZIP and all labelled atlas crops.
"""
import argparse
import hashlib
import html
import json
import shutil
import tempfile
import zipfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
INDICES = (0, 12, 24, 36, 47)
CAPTURE_ID = 'fde34401968561ef84ca49618a927e5f399d515b4f87385928b09edae5d4c978'
EXPORT_ID = '32b7d14242ff4f0fe56dbcd5d05926e5e2833b855897320e2f5ef37c1d2b7af5'
FONT = ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf', 18)
TITLE_FONT = ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf', 25)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read_json(path):
    return json.loads(path.read_text())


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(value, encoding='utf-8')


def write_json(path, value):
    write(path, json.dumps(value, ensure_ascii=False, indent=2) + '\n')


def copy(source, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)


def label(draw, xy, text, title=False):
    draw.text(xy, text, font=TITLE_FONT if title else FONT, fill='#eeeeee')


def crop(atlas, index, tile=256, columns=8):
    x, y = index % columns * tile, index // columns * tile
    return atlas.crop((x, y, x + tile, y + tile))


def sheet(entry, atlas_path, target, delivered):
    atlas = Image.open(atlas_path).convert('RGB')
    canvas = Image.new('RGB', (1384, 436), '#14171c')
    draw = ImageDraw.Draw(canvas)
    label(draw, (20, 14), entry['label'] + (' — atlas livré' if delivered else ' — simulation brute sans fondu'), True)
    q = entry['quality']
    label(draw, (20, 50), f"Build {CAPTURE_ID[:16]} | grille {' × '.join(map(str, q['grid']))} | {q['profile']} fixe")
    label(draw, (20, 76), f"{q['raySteps']} pas de rayon | échelle {q['renderScale']} | 48 cases, 16 i/s | crop natif 256 × 256")
    label(draw, (20, 102), 'Temps effectifs avant montage ; case 47 livrée : fondu vers case 0, pas un état physique.' if delivered
          else 'Temps simulés effectifs ; les 48 états PNG sont antérieurs au fondu des aperçus WebP.')
    for slot, index in enumerate(INDICES):
        x = 20 + slot * 272
        canvas.paste(crop(atlas, index), (x, 138))
        frame = entry['frames'][index]
        label(draw, (x, 399), f"{index:02d} : {frame['simulationTime']:.6f} s" + (' *' if delivered and index == 47 else ''))
    canvas.save(target)


def html_page(title, body):
    return '<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>' + html.escape(title) + '</title><style>body{background:#14171c;color:#eee;font:16px/1.6 system-ui;margin:24px auto;padding:0 20px;max-width:1420px}a{color:#ffc36a}img{max-width:100%;height:auto}figure{margin:24px 0}figcaption{color:#ccd0d7}button{font:inherit;background:#272d36;color:white;padding:8px 16px;border:1px solid #78808c;border-radius:6px}canvas{max-width:100%;height:auto}h1,h2{line-height:1.2}</style><h1>' + html.escape(title) + '</h1>' + body + '</html>'


def verify(folder):
    lines = (folder / 'MANIFEST.sha256').read_text().splitlines()
    records = dict(line.split('  ', 1)[::-1] for line in lines)
    files = {p.relative_to(folder).as_posix() for p in folder.rglob('*') if p.is_file() and p.name != 'MANIFEST.sha256'}
    require(len(records) == len(lines) and set(records) == files, 'Manifest coverage/duplicate mismatch')
    for name, digest in records.items():
        require(not Path(name).is_absolute() and '..' not in Path(name).parts, 'Unsafe manifest path')
        require(sha(folder / name) == digest, f'Checksum mismatch: {name}')
    sidecar = read_json(folder / '02-technique/sidecar.json')
    crops = 0
    for entry in sidecar['entries']:
        effect = entry['id']
        for variant, atlas_file in [('livre', f'{effect}-atlas.webp'), ('brut', f'{effect}-atlas-brut.png')]:
            atlas = Image.open(folder / '01-observation' / atlas_file).convert('RGB')
            panel = Image.open(folder / '01-observation' / f'{effect}-{variant}-5-cases.png').convert('RGB')
            for slot, index in enumerate(INDICES):
                x = 20 + slot * 272
                actual = panel.crop((x, 138, x + 256, 394))
                require(actual.tobytes() == crop(atlas, index).tobytes(), f'Crop mismatch: {effect}/{variant}/{index}')
                crops += 1
    archive = folder.with_suffix('.zip')
    expected = files | {'MANIFEST.sha256'}
    with zipfile.ZipFile(archive) as z:
        require(len(z.namelist()) == len(expected), 'ZIP duplicate/coverage mismatch')
        require(set(z.namelist()) == {folder.name + '/' + n for n in expected}, 'ZIP path mismatch')
        for name in expected:
            require(z.read(folder.name + '/' + name) == (folder / name).read_bytes(), f'ZIP differs: {name}')
    return {'result': 'PASS', 'manifestFiles': len(files), 'exactPixelCrops': crops, 'zipBytes': archive.stat().st_size,
            'zipSha256': sha(archive), 'newGpuCapture': False}


def generate(output):
    require(not output.exists() and not output.with_suffix('.zip').exists(), 'Output already exists; use a new destination')
    sidecar = read_json(ROOT / 'public/effect-library/sidecar.json')
    require(sidecar['build']['identity']['buildId'] == CAPTURE_ID, 'Unexpected media capture build')
    require(len(sidecar['entries']) == 6, 'Six effects required')
    shoot = ROOT / 'artifacts/quality-2026-09-19/photoshoots' / CAPTURE_ID[:16]
    export = ROOT / 'artifacts/export-qualification-2026-10-01' / EXPORT_ID[:16]
    report = read_json(export / 'report.json')
    require(report['result'] == 'PASS' and report['buildId'] == EXPORT_ID, 'Export QA unavailable or wrong identity')
    inputs = []
    for entry in sidecar['entries']:
        effect = entry['id']
        require(entry['recipeVersion'] == 2 and len(entry['frames']) == 48, f'Incomplete recipe: {effect}')
        require([f['index'] for f in entry['frames']] == list(range(48)), f'Frame ordering: {effect}')
        require(entry['baseConfigSha256'] == sha(ROOT / 'src/components/volumeControlConfig.ts'), 'Preset base has changed; recapture required')
        for meta in [entry, entry['atlas']]:
            path = ROOT / 'public' / meta['src'].lstrip('/')
            require(sha(path) == meta['sha256'], f'Media hash mismatch: {path}')
            require(list(Image.open(path).size) == meta['dimensions'], f'Media dimensions: {path}')
        raw = shoot / f'{effect}-flame-lab-flipbook-48f-16fps-seed1179402573.png'
        raw_json = raw.with_suffix('.json')
        master = shoot / f'{effect}-effect-library-master.png'
        require(sha(master) == entry['master']['sha256'], f'Master mismatch: {effect}')
        metadata = read_json(raw_json)
        require(metadata['frames'] == entry['frames'] and metadata['effectiveQuality']['raySteps'] == entry['quality']['raySteps'], f'Raw recipe mismatch: {effect}')
        require(Image.open(raw).size == (2048, 1536), f'Raw atlas dimensions: {effect}')
        inputs.extend([raw, raw_json, master])
    for image in report['images']:
        path = export / image['fileName']
        require(sha(path) == image['sha256'], f'Export hash mismatch: {path}')
        require(Image.open(path).size == (image['width'], image['height']), f'Export size mismatch: {path}')
    require(read_json(export / 'blender/report.json')['sourceBuildId'] == EXPORT_ID, 'Blender identity mismatch')
    output.parent.mkdir(parents=True, exist_ok=True)
    # Assemble into staging; do not expose an incomplete handoff directory.
    with tempfile.TemporaryDirectory(prefix='grok-review-', dir=output.parent) as temporary:
        pack = Path(temporary)
        obs, tech = pack / '01-observation', pack / '02-technique'
        obs.mkdir(); tech.mkdir()
        evidence = []
        overview = Image.new('RGB', (960, 286), '#14171c')
        overview_draw = ImageDraw.Draw(overview)
        label(overview_draw, (20, 12), 'Six affiches à 120 px — build ' + CAPTURE_ID[:16], True)
        label(overview_draw, (20, 47), 'Safe 64 × 64 × 128, fixe, 128 pas, échelle 1 ; affiches réduites par Lanczos.')
        gallery = '<p>Écrire la première passe avant de lire les verdicts dans 02-technique. Images de captures existantes, sans amélioration des pixels.</p><figure><img src="six-effets-120.png"><figcaption>Affiches à 120 px, puis planches natives et séquences.</figcaption></figure>'
        for slot, entry in enumerate(sidecar['entries']):
            effect = entry['id']
            poster = ROOT / 'public/effect-library' / f'{effect}.webp'
            atlas = ROOT / 'public/effect-library' / f'{effect}-atlas.webp'
            copy(poster, obs / poster.name); copy(atlas, obs / atlas.name)
            raw, metadata, master = inputs[slot * 3:slot * 3 + 3]
            copy(raw, obs / f'{effect}-atlas-brut.png')
            copy(metadata, tech / 'recettes-brutes' / f'{effect}.json')
            copy(master, obs / f'{effect}-master-1024.png')
            sheet(entry, atlas, obs / f'{effect}-livre-5-cases.png', True)
            sheet(entry, raw, obs / f'{effect}-brut-5-cases.png', False)
            overview.paste(Image.open(poster).convert('RGB').resize((120, 120), Image.Resampling.LANCZOS), (20 + slot * 154, 90))
            label(overview_draw, (20 + slot * 154, 218), entry['label'])
            label(overview_draw, (20 + slot * 154, 244), f"t = {entry['frames'][0]['simulationTime']:.3f} s")
            selected = [entry['frames'][i] for i in INDICES]
            evidence.append({'effect': effect, 'label': entry['label'], 'buildId': CAPTURE_ID, 'quality': entry['quality'], 'seed': entry['seed'], 'selectedFrames': selected,
                             'deliveredLastFrame': 'Editorial dissolve, not raw simulation at listed time', 'rawAtlasSha256': sha(raw)})
            gallery += f'<h2>{html.escape(entry["label"])}</h2><figure><img src="{effect}.webp" width="640"><figcaption>Affiche livrée 640 × 640 ; build {CAPTURE_ID[:16]}, Safe fixe, grille 64 × 64 × 128, 128 pas, échelle 1, état initial t = {entry["frames"][0]["simulationTime"]:.6f} s.</figcaption></figure><figure><img src="{effect}-livre-5-cases.png"></figure><figure><img src="{effect}-brut-5-cases.png"></figure><p><a href="{effect}-atlas.webp">Atlas livré 48 cases avec fondu</a> · <a href="{effect}-atlas-brut.png">Atlas brut 48 cases sans fondu</a> · <a href="{effect}-sequence.html">Lecteur de la séquence</a></p>'
            player = f'<p>{html.escape(entry["label"])} | build {CAPTURE_ID[:16]} | Safe fixe, grille 64 × 64 × 128 | 128 pas, échelle 1. 48 cases à 16 i/s.</p><p>Atlas brut sans fondu. La répétition du lecteur n’implique pas une boucle physique. Temps simulé effectif ci-dessous.</p><button id="play">Lire</button> <output id="time"></output><p><canvas width="256" height="256" id="frame"></canvas></p><script>const times={json.dumps([f["simulationTime"] for f in entry["frames"]])};const im=new Image();im.src="{effect}-atlas-brut.png";let i=0,running=false,last=0;const c=document.getElementById("frame"),ctx=c.getContext("2d");function draw(){{ctx.drawImage(im,(i%8)*256,Math.floor(i/8)*256,256,256,0,0,256,256);document.getElementById("time").textContent=`Case ${{i}} — ${{times[i].toFixed(6)}} s`;}}im.onload=draw;document.getElementById("play").onclick=()=>{{running=!running;document.getElementById("play").textContent=running?"Pause":"Lire";}};function tick(t){{if(running&&t-last>=1000/16){{i=(i+1)%48;draw();last=t;}}requestAnimationFrame(tick);}}requestAnimationFrame(tick);</script>'
            write(obs / f'{effect}-sequence.html', html_page(entry['label'] + ' séquence brute', player))
        overview.save(obs / 'six-effets-120.png')
        copy(ROOT / 'artifacts/effect-refinement-2026-10-01/review-120px.png', obs / 'revue-native-120px.png')
        gallery += '<h2>Revue native du 1er octobre</h2><p>Capture historique de la revue IAB des mêmes médias, pas une nouvelle mesure runtime.</p><img src="revue-native-120px.png"><h2>Exports Torche</h2><p>Build final ' + EXPORT_ID[:16] + '. Alpha heuristique sur plaque noire ; PNG 1280 × 720 à 128 pas, atlas 2398 × 1764 à 96 pas. Les compositions Blender et les PNG reçus se trouvent dans exports/.</p><img src="exports/still-clair-sombre.png"><figure><img src="exports/still-light.png"><figcaption>Composition originale Blender sur fond clair. Torche t = 3 s, grille Safe 64 × 64 × 128, 128 pas, échelle 1, 1280 × 720 ; build ' + EXPORT_ID[:16] + '.</figcaption></figure><figure><img src="exports/still-dark.png"><figcaption>Même export composé dans Blender sur fond sombre ; mêmes dimensions, état et qualité.</figcaption></figure><img src="exports/atlas-clair-sombre.png">'
        write(obs / 'index.html', html_page('Première passe sur les images', gallery))
        ex = obs / 'exports'
        ex.mkdir()
        for item in report['downloads']:
            copy(export / item['fileName'], ex / item['fileName'])
        for name in ['still-light.png', 'still-dark.png']:
            copy(export / 'blender' / name, ex / name)
        still_panel = Image.new('RGB', (1320, 512), '#14171c')
        sd = ImageDraw.Draw(still_panel)
        label(sd, (20, 14), 'Torche — export transparent composé dans Blender', True)
        label(sd, (20, 50), f'Build {EXPORT_ID[:16]} | Safe 64 × 64 × 128 | 128 pas | échelle 1 | temps simulé 3 s')
        label(sd, (20, 76), 'Originaux 1280 × 720 ; présentation à 50 % par Pillow Lanczos ; composition CPU Blender 5.2.1 LTS.')
        label(sd, (20, 102), 'Alpha heuristique black-plate-max-channel-unpremultiply-v1 ; import STRAIGHT ; pas un rendu de scène Blender.')
        for j, name in enumerate(['light', 'dark']):
            still_panel.paste(Image.open(ex / f'still-{name}.png').convert('RGB').resize((640, 360), Image.Resampling.LANCZOS), (20 + j * 650, 138))
        still_panel.save(ex / 'still-clair-sombre.png')
        copy(export / 'blender/flame-export-import.blend', tech / 'exports/flame-export-import.blend')
        copy(export / 'blender/report.json', tech / 'exports/blender-report.json')
        copy(export / 'report.json', tech / 'exports/report.json')
        atlas_meta = report['sidecar']
        atlas_path = next(ex.glob('*4f*.png'))
        transparent = Image.open(atlas_path).convert('RGBA')
        panel = Image.new('RGB', (2440, 1080), '#14171c')
        d = ImageDraw.Draw(panel)
        label(d, (20, 14), 'Torche — flipbook reçu sur fonds clair et sombre', True)
        label(d, (20, 50), f'Build {EXPORT_ID[:16]} | grille 64 × 64 × 128 | 96 pas effectifs | échelle 1 | 4 cases à 24 i/s')
        label(d, (20, 76), 'Atlas 2398 × 1764 ; cases 1199 × 882 ; présentation à moitié taille, RGB encodé, Pillow Lanczos.')
        label(d, (20, 102), 'Alpha : black-plate-max-channel-unpremultiply-v1 ; compositions CPU de présentation, hors rendu Blender.')
        for j, color in enumerate(['#e8e6e1', '#151b23']):
            composited = Image.alpha_composite(Image.new('RGBA', transparent.size, color), transparent).convert('RGB')
            for i, frame in enumerate(atlas_meta['frames']):
                tile = composited.crop((i % 2 * 1199, i // 2 * 882, (i % 2 + 1) * 1199, (i // 2 + 1) * 882))
                panel.paste(tile.resize((599, 441), Image.Resampling.LANCZOS), (20 + i * 603, 140 + j * 468))
                label(d, (20 + i * 603, 584 + j * 468), f"Case {i} — {frame['simulationTime']:.6f} s — " + ('clair' if j == 0 else 'sombre'))
        panel.save(ex / 'atlas-clair-sombre.png')
        copy(ROOT / 'public/effect-library/sidecar.json', tech / 'sidecar.json')
        copy(ROOT / 'dist/flame-lab-build.json', tech / 'build-final.json')
        require(read_json(tech / 'build-final.json')['identity']['buildId'] == EXPORT_ID, 'Current desktop build identity changed')
        for name in ['PLAN_GROK_AMELIORATIONS_2026_09_29.md', 'BILAN_CONCURRENTIEL_2026_09_29.md', 'RELAIS_GROK_RENDU_2026_10_01.md']:
            copy(ROOT / 'docs' / name, tech / name)
        for name in ['AGENTS.md', 'project-status.json', 'THIRD_PARTY_NOTICES.md']:
            copy(ROOT / name, tech / name)
        sources = ['src/workbench/effectLibrary.ts', 'src/workbench/effectLibraryFrames.ts', 'src/components/volumeControlConfig.ts', 'src/types.ts',
                   'src/volume/quality.ts', 'src/volume/engine/volumeRenderOps.ts', 'src/volume/engine/volumeEngineHost.ts',
                   'src/volume/render/FlameVolumetricLightingModel.ts', 'src/volume/fireEmissionTransfer.ts', 'src/volume/blackbody.ts',
                   'src/volume/blueNoise.ts', 'src/volume/toneLut.ts', 'src/volume/volumeShadows.ts', 'src/volume/emptySpaceSkip.ts',
                   'src/volume/volumeEngineConstants.ts', 'src/volume/prefersReducedMotion.ts',
                   'src/volume/highQualityCapture.ts', 'src/volume/stillImageExport.ts', 'src/volume/deterministicBake.ts',
                   'scripts/capture-effect-library-previews.mjs', 'scripts/effect-library-recipes.mjs', 'scripts/run-export-qa-electron.mjs',
                   'scripts/qualify-exports-blender.py', 'scripts/prepare-grok-render-review.py']
        for name in sources:
            copy(ROOT / name, tech / 'code' / name)
        engine = ROOT / 'src/volume/VolumeFireEngine.ts'
        lines = engine.read_text().splitlines()
        start = next(i for i, l in enumerate(lines) if '  async captureHighQualityFrameBlob(' in l)
        end = next(i for i, l in enumerate(lines[start:], start) if '  async downloadDeterministicFlipbook(' in l)
        excerpt = f'# VolumeFireEngine capture et bake\n\nSource `src/volume/VolumeFireEngine.ts`, SHA-256 `{sha(engine)}`. Lignes {start + 1} à {end}, numérotation de l’arbre local au moment du dossier. Extrait de méthodes, pas un module compilable autonome.\n\n```ts\n' + '\n'.join(f'{i + 1:5d} | {lines[i]}' for i in range(start, end)) + '\n```\n'
        write(tech / 'code/VolumeFireEngine-capture-bake.md', excerpt)
        write_json(tech / 'code/source-hashes.json', {name: sha(ROOT / name) for name in sources} | {'src/volume/VolumeFireEngine.ts': sha(engine)})
        historical = tech / 'interface-historique-2026-09-30'
        for folder, names in [('ux-followthrough-2026-09-30', ['volume-1440.jpg', 'volume-768.jpg', 'volume-export-360.jpg', 'liquids-1280.jpg', 'verification.json']),
                              ('ux-workshop-help-2026-09-30', ['guide-1280.png', 'guide-360.png', 'palette-liquides.png', 'verification.json'])]:
            for name in names:
                copy(ROOT / 'artifacts' / folder / name, historical / folder / name)
        write(historical / 'README.md', '# Captures historiques d’interface\n\nCaptures de développement du 30 septembre, sans attestation du build final du 1er octobre. Les rapports adjacents précisent leurs contrôles et limites. Elles permettent une discussion du parcours et de la densité ; elles ne démontrent pas le rendu ou les performances actuels. Aucun test utilisateur représentatif n’est fourni.\n')
        technical_html = '<p>Lire après avoir écrit la première passe sur les images.</p><p><a href="PLAN_GROK_AMELIORATIONS_2026_09_29.md">Bilan actualisé</a> · <a href="INVARIANTS.md">Invariants pertinents</a> · <a href="sidecar.json">Sidecar des six effets</a> · <a href="evidence-index.json">Index des preuves</a> · <a href="REFERENCES.md">Références officielles</a></p><h2>Code fourni</h2><ul>'
        for name in sources:
            technical_html += f'<li><a href="code/{name}">{name}</a></li>'
        technical_html += '</ul><p><a href="code/VolumeFireEngine-capture-bake.md">Méthodes capture et bake avec lignes et SHA-256</a> · <a href="code/source-hashes.json">Empreintes des sources</a></p><h2>Interface historique</h2><p>Captures de développement du 30 septembre. Elles ne certifient pas le build final. Voir les rapports dans chaque sous-dossier.</p>'
        for path in sorted(historical.rglob('*')):
            if path.suffix in ['.png', '.jpg']:
                relative = path.relative_to(tech).as_posix()
                technical_html += f'<figure><img src="{relative}"><figcaption>{html.escape(relative)} — preuve historique UI.</figcaption></figure>'
        write(tech / 'index.html', html_page('Seconde passe sur le contexte et le code', technical_html))
        write(tech / 'INVARIANTS.md', '''# Invariants pertinents pour la contre revue

Résumé du contrat AGENTS.md inclus. L’atelier Volume3D alpha est celui des captures ; Planar2D et Liquides restent disponibles dans le même dépôt. Conserver identité sombre/ambre et les trois ateliers. La prochaine gate physique est la campagne réelle de mouvement rigide sur Windows/Chrome/Edge/NVIDIA ; aucune revue visuelle ne la ferme.

- npm, TypeScript strict, un seul GPUDevice par backend actif, aucune ressource de simulation dans React state, lifecycle explicite y compris après annulation asynchrone.
- Aucun readback par frame. Snapshots, exports, sweeps et validations sont des actions explicites ; la préparation de ce dossier travaille uniquement sur fichiers.
- TSL reste la référence Volume3D. Ne pas ajouter solveur, chimie liquide, collision mobile ou port Slang 3D au lot de rendu. Les presets de qualité ne sont pas qualifiés par une belle image.
- Le seed des captures concerne le jitter de rendu ; reset et calendrier de pas fixes sont documentés. Une image ne prouve ni déterminisme entre GPU ni conservation physique.
- Arrêt d’émission ne signifie pas extinction physique. Alpha d’export reconstruit sur plaque noire, distinct de la transmittance interne et d’un alpha volumétrique physique.
- Une intention technique par lot, validate:project avant/après, rollback incrémental conservant l’arbre préexistant. Toute modification sérialisée exige schema et migration ; aucun nouveau format n’est demandé ici.
- Preset, base, caméra, médias et sidecar doivent rester cohérents. Toute correction shader/compositing nécessite son diagnostic et des captures A/B équivalentes ; tout effet sur l’export rejoue les contrôles natifs et le destinataire.
- Tests réellement exécutés et tests manquants sont séparés. Ni campagne historique ni simple build ne certifient la performance du build final.
''')
        write_json(tech / 'evidence-index.json', {'mediaCaptureBuildId': CAPTURE_ID, 'exportsBuildId': EXPORT_ID, 'sheets': evidence,
                                                'alphaMethod': atlas_meta['alphaMethod'], 'exportQuality': atlas_meta['effectiveQuality'],
                                                'historicalInterface': '2026-09-30 development captures; no current build attestation'})
        write(tech / 'REFERENCES.md', '# Références officielles\n\nPages ouvertes et contrôlées par Codex le 1er octobre 2026. Grok doit consulter lui-même les visuels et citer précisément les références utilisées. Aucun média concurrent n’est recopié dans ce dossier.\n\n- [EmberGen, Free VDB Volumes](https://jangafx.com/software/embergen/download/free-vdb-animations) : pistes Simple Fire, Small Camp Fire et Fire Plume pour silhouettes et cadrage.\n- [Houdini Pyro, look development](https://www.sidefx.com/docs/houdini/pyro/lookdev.html) : référence de look development.\n\nComparer le but artistique et les possibilités de réglage, en précisant les différences de grille, contenu, source, caméra et rendu lorsqu’elles sont connues. Les démos et VDB ne sont pas un benchmark du runtime WebGPU de Flame Lab. Ne pas déduire FPS ou justesse physique des images.\n')
        prompt = '''# Mission de contre revue pour Grok

Tu réalises une contre-revue indépendante du rendu de Flame Lab 0.6.6-alpha.3. Priorité : Torche et Foyer, puis stries, douceur des fumées et lisibilité des exports. Le dossier contient des captures du moteur, pas des illustrations générées. Codex implémentera après ton retour les propositions retenues ; ne prétends pas avoir exécuté le code ou un benchmark.

## Première passe

Lis seulement 01-observation. Examine les six affiches 640 px, la planche 120 px, les planches 0/12/24/36/47 et les exports sur fonds clair/sombre. Les séquences PNG brutes sont disponibles ; si tu ne peux pas lire leur mouvement, marque ce point comme manquant. Les dernières cases WebP utilisent un fondu éditorial ; les planches brutes le distinguent de la simulation. Écris ta première passe AVANT de lire les anciennes décisions dans 02-technique.

Pour chaque effet, rends GO, GO avec réserve ou NO-GO pour silhouette/conformité au nom, lisibilité 120 px, détail 640 px, luminance du corps, saturation du pied, stries et, si observable, mouvement/raccord. Cite effet, fichier et case. Sépare observations, hypothèses et informations manquantes.

## Deuxième passe

Lis 02-technique, en priorité le bilan PLAN_GROK_AMELIORATIONS_2026_09_29.md actualisé au 1er octobre, sidecar, code et evidence-index. Compare avec des références officielles EmberGen pour silhouettes/cadrage et Houdini Pyro pour look development. REFERENCES.md donne les pages de départ. Cite les pages réellement consultées, leur date et les différences de contexte. Une image concurrente ne constitue pas un benchmark GPU.

Propose TROIS corrections maximum, classées par impact. Pour chacune : défaut observé et captures ; cause probable et test de confirmation ; paramètres et valeurs exactes ou changement de rendu précis dans le code fourni ; résultat attendu ; risques ; rollback ; acceptation mesurable. Preset/caméra d’abord. Shader/compositing seulement si diagnostic justifié, dans un lot distinct. Si un contexte de code manque, demande-le dans ta réponse plutôt que fabriquer un patch. Aucune recommandation n’est une preuve de correction avant A/B.

Termine par une décision motivée : interface conservée, ajustement ciblé, ou redesign plus large appuyé sur un problème démontré. Les captures UI du 30 septembre sont historiques ; exprime la limite de leur usage. Conserver les trois ateliers et l’identité sombre/ambre.

## Limites et reprise

Les aperçus viennent du build fde34401968561ef… ; les exports reçus et importés dans Blender du build final 32b7d14242ff4f0f…. Alpha heuristique sur noir, pas alpha volumétrique physique. Blender qualifie import/UV/composition CPU, pas rendu d’animation. Aucun résultat physique ou GPU ne se déduit des images. Safe 5×, matrice 8×2 et Windows/NVIDIA restent séparés.

Exclure solveurs, chimie liquide, collisions mobiles, port Slang 3D et nouveaux formats d’export. Aucun readback par frame. Codex fera validate:project avant/après, rollback incrémental, A/B au même état/temps/seed/caméra/qualité, staging puis installation groupée presets/recettes/médias/sidecar. Pour export/compositing : réception native, alpha, dimensions, ordre, restauration après erreur, import Blender, build desktop et provenance. Toute affirmation de performance exigera une nouvelle campagne sur la bonne identité.

Utilise 03-retour/REPONSE_ATTENDUE.md. Effort SOL prévu pour la reprise : élevé diagnostic/shaders, moyen presets/captures/tests, faible documentation. Retourne une revue exploitable, pas un plan générique.
'''
        write(pack / 'PROMPT_GROK.md', prompt)
        write(pack / '03-retour/REPONSE_ATTENDUE.md', '''# Réponse attendue de Grok

Statut : modèle vierge, aucune revue de Grok reçue.

## Première passe indépendante

Pour Torche, Foyer, Brasier, Braise, Fumée froide et Panache : verdict GO / GO avec réserve / NO-GO ; observations par critère ; fichiers et cases ; hypothèses ; informations manquantes. Déclarer si le mouvement a réellement été examiné.

## Références et seconde passe

Pages officielles réellement consultées, date, comparables artistiques et différences de contexte. Résultat de la confrontation aux anciens verdicts sans réécrire rétrospectivement la première passe.

## Corrections prioritaires

Trois maximum, une intention technique par correction. Pour chacune : impact, preuve exacte, cause probable, test discriminant, fichier/fonction et valeurs, résultat attendu, risques, rollback, critère d’acceptation et preuves à produire. Marquer les lots preset/caméra ou shader/compositing. Un test non exécuté reste proposé.

## Décision de redesign

Conserver / ajustement ciblé / modification large. Problème démontré, capture concernée, changement minimal utile, limites des preuves et test utilisateur nécessaire.
''')
        write(pack / 'README.md', '# Dossier de rendu à transmettre à Grok\n\nLire PROMPT_GROK.md et 01-observation avant 02-technique, puis répondre avec 03-retour. Ouvrir index.html hors ligne pour consulter les planches et les lecteurs. Les images et Markdown restent utilisables sans exécuter les lecteurs. Les fichiers MANIFEST.sha256 et evidence-index.json identifient la provenance. Aucun verdict de Grok n’est encore reçu.\n\nDossier composé à partir de preuves existantes ; aucune nouvelle capture GPU. Les sources sont des instantanés locaux dont les hashes sont fournis. Les fichiers historiques d’interface sont séparés.\n')
        write(pack / 'index.html', html_page('Dossier Flame Lab pour Grok', '<p>Commencer par les images, puis consulter les verdicts et le code.</p><ol><li><a href="PROMPT_GROK.md">Prompt à transmettre</a></li><li><a href="01-observation/index.html">Première passe sur les images</a></li><li><a href="02-technique/index.html">Seconde passe sur le contexte, le code et l’interface</a></li><li><a href="02-technique/RELAIS_GROK_RENDU_2026_10_01.md">Contexte, provenance et reprise</a></li><li><a href="03-retour/REPONSE_ATTENDUE.md">Réponse attendue</a></li></ol>'))
        files = sorted(p for p in pack.rglob('*') if p.is_file())
        write(pack / 'MANIFEST.sha256', ''.join(f'{sha(p)}  {p.relative_to(pack).as_posix()}\n' for p in files))
        shutil.move(str(pack), str(output))
    archive = output.with_suffix('.zip')
    with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED) as z:
        for path in sorted(output.rglob('*')):
            if path.is_file():
                z.write(path, output.name + '/' + path.relative_to(output).as_posix())
    return verify(output)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / 'artifacts/grok-render-review-2026-10-01')
    parser.add_argument('--verify', type=Path)
    args = parser.parse_args()
    print(json.dumps(verify(args.verify.resolve()) if args.verify else generate(args.output.resolve()), indent=2))
