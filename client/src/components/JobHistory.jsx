export default function JobHistory({ jobs = [], onLoadJob }) {
  return (
    <section className="panel history-panel">
      <div className="panel-header compact">
        <div>
          <p className="eyebrow">Recent Analyses</p>
          <h2>Previous runs</h2>
        </div>
      </div>

      <div className="history-list">
        {jobs.length > 0 ? jobs.map((job) => (
          <button className="history-item" key={job.id} type="button" onClick={() => onLoadJob(job)}>
            <div>
              <strong>{job.input_name || job.inputName}</strong>
              <p>{job.correction_algo || job.correctionAlgo} · k={job.k}</p>
            </div>
            <span>{job.summary?.sequenceCount || job.max_records || 0} reads</span>
          </button>
        )) : (
          <div className="history-empty">
            <strong>No analyses yet</strong>
            <span>Run an analysis to populate the history panel.</span>
          </div>
        )}
      </div>
    </section>
  );
}
