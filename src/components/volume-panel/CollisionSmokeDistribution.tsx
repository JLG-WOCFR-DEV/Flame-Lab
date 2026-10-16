import type { VolumeSmokeDistribution } from '../../types';

const percent = (fraction: number) => `${(fraction * 100).toFixed(1)} %`;

export function CollisionSmokeDistribution({ distribution, capturedAtSimulationTime }: {
  distribution?: VolumeSmokeDistribution;
  capturedAtSimulationTime: number;
}) {
  if (!distribution) return null;
  const total = distribution.integratedSmokeDensity;
  const part = (value: number) => percent(total > 0 ? value / total : 0);
  return (
    <details className="collision-smoke-distribution">
      <summary>Répartition de la fumée <span>{capturedAtSimulationTime.toFixed(2)} s</span></summary>
      <p className="collision-smoke-distribution__scope">Boîte : {distribution.region.label}</p>
      {total === 0 ? <p className="collision-smoke-distribution__scope">Pas de fumée à cet instant.</p> : (
        <>
          {!distribution.intersectsDomain && <p className="emitter-warning">Cette boîte est hors du domaine capturé.</p>}
          <dl className="collision-validation-grid">
            <div><dt>Dans la boîte</dt><dd>{part(distribution.integratedSmokeDensityInRegion)}</dd></div>
            <div><dt>Au-dessus</dt><dd>{part(distribution.integratedSmokeDensityAbove)}</dd></div>
            <div><dt>Sur les côtés</dt><dd>{part(distribution.integratedSmokeDensityBeside)}</dd></div>
            <div><dt>En dessous</dt><dd>{part(distribution.integratedSmokeDensityBelow)}</dd></div>
          </dl>
          <p className="collision-smoke-distribution__scope">Parts de la densité capturée dans le domaine.</p>
          {distribution.integratedSmokeDensityInRegion > 0 ? (
            <table className="collision-smoke-distribution__table">
              <caption>Répartition en hauteur dans la boîte</caption>
              <thead><tr><th scope="col">Hauteur</th><th scope="col" colSpan={2}>Part de la fumée interne</th></tr></thead>
              <tbody>{distribution.bands.map((band, index) => (
                <tr key={band.minimumY}>
                  <th scope="row" title={`Y monde : ${band.minimumY.toFixed(3)} à ${band.maximumY.toFixed(3)}`}>
                    {index * 25}–{(index + 1) * 25} %
                  </th>
                  <td><span className="collision-smoke-distribution__bar" aria-hidden="true">
                    <span style={{ width: `${band.fractionOfRegion * 100}%` }} />
                  </span></td>
                  <td>{percent(band.fractionOfRegion)}</td>
                </tr>
              )).reverse()}</tbody>
            </table>
          ) : <p className="collision-smoke-distribution__scope">Pas de fumée dans cette boîte.</p>}
          <p className="collision-smoke-distribution__scope">Boîte englobante : les portes et fenêtres ne sont pas isolées. Ce relevé ne mesure pas leur débit.</p>
        </>
      )}
    </details>
  );
}
