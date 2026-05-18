function charClass(position, changes) {
  return changes.has(position) ? 'diff-char changed' : 'diff-char';
}

export default function ComparisonView({ record, records, selectedIndex, onSelectIndex }) {
  if (!record) {
    return null;
  }

  const changeSet = new Set((record.changes || []).map((change) => change.position));
  const original = record.original || '';
  const corrected = record.corrected || '';
  const modelPrediction = record.modelPrediction || null;
  const modelLabel = modelPrediction ? (modelPrediction.label === 1 ? 'error' : 'clean') : 'n/a';
  const modelProbability = modelPrediction?.probability;

  return (
    <section className="panel comparison-panel">
      <div className="panel-header compact">
        <div>
          <p className="eyebrow">Correction Comparison</p>
          <h2>Before and after correction</h2>
        </div>
        <div className="comparison-select">
          <span>Sequence</span>
          <select value={selectedIndex} onChange={(event) => onSelectIndex(Number(event.target.value))}>
            {records.map((item, index) => (
              <option value={index} key={item.id || index}>{item.id || `record-${index + 1}`}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="comparison-metrics">
        <div>
          <span>Length</span>
          <strong>{record.length}</strong>
        </div>
        <div>
          <span>Corrections</span>
          <strong>{record.correctionCount}</strong>
        </div>
        <div>
          <span>Low-support windows</span>
          <strong>{record.profileSummary?.lowSupportWindows ?? 0}</strong>
        </div>
        <div>
          <span>Threshold</span>
          <strong>{record.profileSummary?.threshold ?? '-'}</strong>
        </div>
        <div>
          <span>Model prediction</span>
          <strong>{modelLabel}</strong>
        </div>
        <div>
          <span>Model probability</span>
          <strong>{modelProbability != null ? modelProbability.toFixed(3) : '-'}</strong>
        </div>
      </div>

      <div className="sequence-stack">
        {record.diffSpans?.slice(0, 16).map((row) => (
          <div className="sequence-row" key={row.start}>
            <div className="sequence-label">{row.start.toString().padStart(4, '0')}</div>
            <div className="sequence-lines">
              <div className="sequence-line original">
                {Array.from(row.original || '').map((char, index) => (
                  <span className={charClass(row.start + index, changeSet)} key={`${row.start}-o-${index}`}>{char}</span>
                ))}
              </div>
              <div className="sequence-line corrected">
                {Array.from(row.corrected || '').map((char, index) => (
                  <span className={charClass(row.start + index, changeSet)} key={`${row.start}-c-${index}`}>{char}</span>
                ))}
              </div>
              <div className="sequence-line markers">{row.markers}</div>
            </div>
          </div>
        ))}
      </div>

      {record.changes?.length > 0 && (
        <div className="change-summary">
          <p>Changed bases</p>
          <div className="change-chips">
            {record.changes.slice(0, 10).map((change) => (
              <span className="pill" key={change.position}>
                {change.position}: {change.from || '-'} → {change.to || '-'}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
