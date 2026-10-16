"""Plot received diagnostic/cost reports; this does not execute the simulator."""
import json
from pathlib import Path
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import numpy as np

root = Path(__file__).resolve().parent.parent
received = root / 'output/playwright/flame-motion/roadmap-2026-10-10-r4'
cost_path = root / 'output/playwright/flame-motion-cost/roadmap-2026-10-10-r2'
diag = json.loads((received / 'report.json').read_text())
cost = json.loads((cost_path / 'report.json').read_text())
assert diag['status'] == cost['status'] == 'pass'
labels = ['Torche Safe', 'Jet Safe', 'Torche Équilibré', 'Jet Équilibré']
colors = ['#277b83', '#be7044', '#435d97', '#91749d']
x = np.arange(4)
fig, axes = plt.subplots(2, 2, figsize=(12, 8), layout='constrained')
fig.suptitle('Flame Lab — expérience R3a, 10 octobre 2026', fontsize=17)
rows = []
for d, c in zip(diag['cases'], cost['cases']):
 assert (d['quality'], d['kind']) == (c['quality'], c['kind'])
 before, advected = [v['metrics'] for v in d['diagnosis']['records'][:2]]
 rows.append(dict(label=labels[len(rows)],
  roiTransportRetention=advected['roi']['enstrophyProxy']/before['roi']['enstrophyProxy'],
  confinementRatioAt3s=d['fieldOutcome']['enstrophyRatioAt3s'],
  medianCostRatio=c['outcome']['medianRatio'], worstPairRatio=max(c['outcome']['pairRatios'])))
ax = axes[0, 0]
ax.bar(x, [r['roiTransportRetention'] * 100 for r in rows], color=colors)
ax.axhline(100, color='#555', lw=1)
ax.set_ylim(80, 104); ax.set_ylabel('Enstrophie intérieure conservée (%)')
ax.set_title('Transport + bord, à 1 s (un sous-pas)')
ax = axes[0, 1]
ax.bar(x, [(r['confinementRatioAt3s'] - 1) * 100 for r in rows], color=colors)
ax.axhline(0, color='#555', lw=1); ax.axhline(5, color='#a33', ls='--', label='Gain minimum préfixé : +5 %')
ax.set_ylim(-8, 7); ax.set_ylabel('Écart d’enstrophie au témoin (%)')
ax.set_title('Confinement 0,25 contre 0, à 3 s'); ax.legend(fontsize=8)
ax = axes[1, 0]
for d, label, color in zip(diag['cases'], labels, colors):
 p = d['diagnosis']['pressure']
 ax.plot([r['budget'] for r in p], [r['residual']['rms'] for r in p], 'o-', color=color, label=label)
ax.set_xscale('log', base=2); ax.set_xticks([2, 4, 8, 16, 32], ['2', '4', '8', '16', '32'])
ax.set_xlabel('Itérations Jacobi'); ax.set_ylabel('Résidu dense RMS (proxy)')
ax.set_title('Même RHS et même pression initiale'); ax.legend(fontsize=8)
ax = axes[1, 1]
ax.bar(x - .17, [r['medianCostRatio'] for r in rows], .34, label='Ratio médian', color='#536d7b')
ax.bar(x + .17, [r['worstPairRatio'] for r in rows], .34, label='Pire des cinq paires', color='#b88264')
ax.axhline(1.1, color='#a33', ls='--', label='Plafond 1,10×')
ax.set_ylim(.8, 1.5); ax.set_ylabel('Durée de queue on / off')
ax.set_title('Simulation et rendu inclus'); ax.legend(fontsize=8)
for ax in [axes[0, 0], axes[0, 1], axes[1, 1]]:
 ax.set_xticks(x, labels, rotation=12, ha='right', fontsize=8)
for ax in axes.flat:
 ax.spines[['top', 'right']].set_visible(False); ax.grid(axis='y', alpha=.15); ax.set_axisbelow(True)
fig.supxlabel('Chrome / Apple Metal 3 · proxies de champs · aucune qualification physique ou FPS native', fontsize=9)
out = root / 'artifacts/flame-motion-study-2026-10-10'
out.mkdir(exist_ok=True)
fig.savefig(out / 'results.png', dpi=160)
fig.savefig(out / 'results.svg')
(out / 'plot-data.json').write_text(json.dumps(rows, indent=2, ensure_ascii=False) + '\n')
print('[flame-motion-plot] Written received-data plot and numeric inputs.')
