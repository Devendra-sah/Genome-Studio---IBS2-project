export default function InputPanel({
  mode,
  onModeChange,
  sequence,
  onSequenceChange,
  file,
  onFileChange,
  k,
  onKChange,
  maxRecords,
  onMaxRecordsChange,
  onSubmit,
  loading,
  onLoadSample,
}) {
  return (
    <section className="panel input-panel">
      <div className="panel-header">
        <div>
          <p className="eyebrow">Genome Input</p>
          <h2>Upload a FASTA/FASTQ file or paste a sequence</h2>
        </div>
        <div className="mode-switcher" role="tablist" aria-label="Input mode">
          <button className={mode === 'paste' ? 'active' : ''} onClick={() => onModeChange('paste')} type="button">
            Paste sequence
          </button>
          <button className={mode === 'upload' ? 'active' : ''} onClick={() => onModeChange('upload')} type="button">
            Upload file
          </button>
        </div>
      </div>

      {mode === 'paste' ? (
        <label className="input-block">
          <span>Genome sequence</span>
          <textarea
            value={sequence}
            onChange={(event) => onSequenceChange(event.target.value)}
            placeholder="Paste a DNA sequence here. The GUI will normalize spaces and line breaks automatically."
            rows={8}
          />
        </label>
      ) : (
        <label className="upload-dropzone">
          <input
            type="file"
            accept=".fa,.fasta,.fq,.fastq,.fna,.txt"
            onChange={(event) => onFileChange(event.target.files?.[0] || null)}
          />
          <div className="upload-copy">
            <div className="upload-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3v12" />
                <path d="M7 8l5-5 5 5" />
                <path d="M4 16.5v2A2.5 2.5 0 0 0 6.5 21h11A2.5 2.5 0 0 0 20 18.5v-2" />
              </svg>
            </div>
            <strong>{file ? file.name : 'Drop or browse a FASTA / FASTQ file'}</strong>
            <span>Uploaded files are analyzed directly in the backend bridge.</span>
          </div>
        </label>
      )}

      <div className="controls-grid">
        <label>
          <span>K-mer length</span>
          <input type="range" min="3" max="31" step="2" value={k} onChange={(event) => onKChange(Number(event.target.value))} />
          <strong>{k}</strong>
        </label>

        <label>
          <span>Correction algorithm</span>
          <div className="algo-badge">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width="14" height="14">
              <circle cx="8" cy="8" r="6.5"/>
              <path d="M5.5 8.5l2 2 3-3.5"/>
            </svg>
            K-mer Error Correction
          </div>
        </label>

        <label>
          <span>Records to analyze</span>
          <input type="range" min="25" max="1000" step="25" value={maxRecords} onChange={(event) => onMaxRecordsChange(Number(event.target.value))} />
          <strong>{maxRecords}</strong>
        </label>
      </div>

      <div className="input-actions">
        <button className="secondary-button" type="button" onClick={onLoadSample}>
          Load sample
        </button>
        <button className="primary-button" type="button" onClick={onSubmit} disabled={loading}>
          {loading ? 'Analyzing...' : 'Run analysis'}
        </button>
      </div>
    </section>
  );
}
