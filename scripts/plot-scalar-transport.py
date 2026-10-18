from pathlib import Path
import json,hashlib
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
base=Path('artifacts/scalar-transport-diagnostic-2026-10-13');source=base/'review.json';r=json.loads(source.read_text())
fig,axes=plt.subplots(1,3,figsize=(12,3.8))
for scheme,style,color in [('semi-lagrangian','-','#da6c36'),('maccormack','--','#387db0')]:
 c=next(c for c in r['cases'] if c['quality']=='safe' and c['axis']==0 and c['courant']==.5 and c['scheme']==scheme)
 t=[v['step'] for v in c['comparisons']];initial=c['comparisons'][0]
 for field,label,mark in [('dye',scheme+' dye','o')]+([('life','semi-lagrangian life R32F','s')] if scheme=='semi-lagrangian' else []):
  col=color if field=='dye' else '#353535';m=[v[field] for v in c['comparisons']]
  axes[0].plot(t,[v['peak']/initial[field]['peak'] for v in m],style,marker=mark,color=col,label=label)
  axes[1].plot(t,[v['variance'] for v in m],style,marker=mark,color=col)
  axes[2].plot(t,[100*(v['sum']/initial[field]['sum']-1) for v in m],style,marker=mark,color=col)
for a,title in zip(axes,['Peak / initial peak','Variance (cells²)','Integrated scalar change (%)']):
 a.set_title(title);a.set_xlabel('Explicit advection steps');a.grid(alpha=.2);a.set_xticks([0,8,32])
axes[0].legend(fontsize=7);fig.suptitle('Observed operator probe — Safe, X, Courant 0.5 — no sources, cooling, pressure or life depletion',fontsize=9)
fig.tight_layout();out=base/'scalar-transport-observed.png';fig.savefig(out,dpi=160);plt.close(fig)
(base/'plot-index.json').write_text(json.dumps({'method':'received-scalar-operator-plot-v1','source':str(source),'sourceSha256':hashlib.sha256(source.read_bytes()).hexdigest(),'figure':str(out),'figureSha256':hashlib.sha256(out.read_bytes()).hexdigest(),'scope':'operator-only, not scene-look cause or physical simulation'},indent=2)+'\n')
print(str(out))
