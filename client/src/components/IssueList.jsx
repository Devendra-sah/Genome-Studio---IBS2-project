export default function IssueList({ issues = [], summary }) {
  const counts = issues.reduce((acc, issue) => {
    acc[issue.type] = (acc[issue.type] || 0) + 1;
    return acc;
  }, {});

  return (
    <section className="panel issue-panel">
      <div className="panel-header compact">
        <div>
          <p className="eyebrow">Error Diagnosis</p>
          <h2>Why the sequence is flagged</h2>
        </div>
        <div className="mini-stats">
          <span>{summary?.readsWithIssues ?? 0} flagged reads</span>
          <span>{summary?.totalCorrections ?? 0} corrections</span>
          {summary?.modelUsed && (
            <span>{summary?.modelPredictedErrors ?? 0} model flags</span>
          )}
        </div>
      </div>

      <div className="issue-summary-strip">
        {Object.entries(counts).map(([type, count]) => (
          <span key={type} className="pill">{type.replaceAll('_', ' ')} · {count}</span>
        ))}
      </div>

      <div className="issue-grid">
        {issues.length > 0 ? issues.map((issue) => (
          <article className={`issue-card severity-${issue.severity || 'medium'}`} key={`${issue.type}-${issue.title}`}>
            <div className="issue-topline">
              <strong>{issue.title}</strong>
              <span>{issue.type.replaceAll('_', ' ')}</span>
            </div>
            <p>{issue.reason}</p>
            <div className="issue-footnotes">
              <span>{issue.evidence}</span>
              <span>Positions: {Array.isArray(issue.positions) ? issue.positions.join(', ') : issue.positions}</span>
            </div>
          </article>
        )) : (
          <article className="issue-card severity-low">
            <div className="issue-topline">
              <strong>No strong error signal</strong>
              <span>clean region</span>
            </div>
            <p>The sequence stays above the support threshold and does not contain obvious ambiguous bases.</p>
          </article>
        )}
      </div>
    </section>
  );
}
