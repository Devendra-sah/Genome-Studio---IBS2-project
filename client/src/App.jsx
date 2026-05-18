import { useEffect, useMemo, useState } from 'react';
import InputPanel from './components/InputPanel';
import GraphView from './components/GraphView';
import IssueList from './components/IssueList';
import ComparisonView from './components/ComparisonView';
import JobHistory from './components/JobHistory';
import { analyzeGenome, fetchJobs } from './lib/api';

const SAMPLE_SEQUENCE = 'GACNGCTTAATTTTAAGGAAACTTAATTAATTAAATGCAAAATGGCTGG';

function MetricCard({ label, value, note }) {
  return (
    <article className="metric-card">
      <span>{label}</span>
      <strong>{value}</strong>
      <p>{note}</p>
    </article>
  );
}

function App() {
  const [mode, setMode] = useState('paste');
  const [sequence, setSequence] = useState('');
  const [file, setFile] = useState(null);
  const [k, setK] = useState(3);

  const [maxRecords, setMaxRecords] = useState(100);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [activeTab, setActiveTab] = useState('home');
  const [theme, setTheme] = useState('light');
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const primaryRecord = analysis?.result?.records?.[selectedIndex] || analysis?.result?.primaryRecord || null;

  useEffect(() => {
    document.documentElement.className = theme;
  }, [theme]);

  const toggleTheme = () => {
    setTheme(prev => prev === 'light' ? 'dark' : 'light');
  };

  const summaryCards = useMemo(() => {
    const summary = analysis?.result?.summary;
    if (!summary) return [];
    const modelRate = summary.modelUsed ? `${summary.modelPredictedErrorRate ?? 0}%` : 'not loaded';
    return [
      { label: 'Records analyzed', value: summary.sequenceCount, note: 'Input size after upload normalization' },
      { label: 'Reads corrected', value: summary.readsCorrected, note: 'Reads improved by the correction pass' },
      { label: 'Graph nodes', value: summary.graphNodes, note: 'Distinct (k-1)-mer nodes in the graph' },
      { label: 'Error threshold', value: summary.errorThreshold, note: 'Adaptive support cutoff used for diagnosis' },
      { label: 'Model predicted errors', value: summary.modelPredictedErrors ?? 0, note: 'Predicted by the trained classifier' },
      { label: 'Predicted error rate', value: modelRate, note: 'Percent of reads flagged by the model' },
    ];
  }, [analysis]);

  async function refreshJobs() {
    try {
      const items = await fetchJobs(8);
      setJobs(items);
    } catch (refreshError) {
      console.error(refreshError);
    }
  }

  useEffect(() => {
    refreshJobs();
  }, []);

  async function handleAnalyze() {
    setLoading(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('sequenceName', file?.name || 'typed_sequence');
      formData.append('sequence', sequence);
      formData.append('correctionAlgo', 'kmer'); // always use k-mer correction
      formData.append('k', String(k));
      formData.append('maxRecords', String(maxRecords));
      if (file) {
        formData.append('sequenceFile', file);
      }

      const result = await analyzeGenome(formData);
      setAnalysis(result);
      setSelectedIndex(0);
      setActiveTab('diagnostics'); // Switch to diagnostics tab after analysis
      await refreshJobs();
    } catch (analyzeError) {
      setError(analyzeError.message);
    } finally {
      setLoading(false);
    }
  }

  function loadSample() {
    setMode('paste');
    setSequence(SAMPLE_SEQUENCE);
    setFile(null);
  }

  function loadJob(job) {
    const previewRecord = job.record_preview?.[0] || null;
    if (!previewRecord && !job.summary) return;
    setAnalysis({
      job,
      result: {
        summary: job.summary || {},
        graph: job.graph || { nodes: [], edges: [] },
        records: job.record_preview || [],
        primaryRecord: previewRecord,
      },
    });
    setSelectedIndex(0);
  }

  return (
    <div className="shell">
      <aside className={`sidebar ${!sidebarOpen ? 'collapsed' : ''}`}>
        <div className="logo">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
          </svg>
          <span>Genome Studio</span>
        </div>
        <nav className="tabs">
          <button className={activeTab === 'home' ? 'active' : ''} onClick={() => setActiveTab('home')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{width: '18px', height: '18px', flexShrink: 0}}>
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
              <polyline points="9 22 9 12 15 12 15 22"></polyline>
            </svg>
            <span>Home</span>
          </button>
          <button className={activeTab === 'analyzer' ? 'active' : ''} onClick={() => setActiveTab('analyzer')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{width: '18px', height: '18px', flexShrink: 0}}>
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
            </svg>
            <span>Analyzer</span>
          </button>
          <button className={activeTab === 'diagnostics' ? 'active' : ''} onClick={() => setActiveTab('diagnostics')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{width: '18px', height: '18px', flexShrink: 0}}>
              <circle cx="18" cy="5" r="3"></circle>
              <circle cx="6" cy="12" r="3"></circle>
              <circle cx="18" cy="19" r="3"></circle>
              <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
              <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
            </svg>
            <span>Graph & Diagnostics</span>
          </button>
          <button className={activeTab === 'comparison' ? 'active' : ''} onClick={() => setActiveTab('comparison')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{width: '18px', height: '18px', flexShrink: 0}}>
              <path d="M16 3h5v5"></path>
              <path d="M8 3H3v5"></path>
              <path d="M12 22v-8.3a4 4 0 0 0-1.172-2.828l-5.656-5.656A4 4 0 0 1 4 2.343"></path>
              <path d="M12 22v-8.3a4 4 0 0 1 1.172-2.828l5.656-5.656A4 4 0 0 0 20 2.343"></path>
            </svg>
            <span>Comparison</span>
          </button>
        </nav>
        <button className="sidebar-toggle" onClick={() => setSidebarOpen(!sidebarOpen)}>
          {sidebarOpen ? (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{width: '18px', height: '18px', flexShrink: 0}}>
              <polyline points="15 18 9 12 15 6"></polyline>
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{width: '18px', height: '18px', flexShrink: 0}}>
              <polyline points="9 18 15 12 9 6"></polyline>
            </svg>
          )}
          <span>Collapse</span>
        </button>
      </aside>

      <div className={`main-content ${!sidebarOpen ? 'expanded' : ''}`}>
        <header className="navbar">
          <div className="nav-left"></div>
          <div className="nav-right">
            <button className="theme-toggle" onClick={toggleTheme} aria-label="Toggle theme">
              {theme === 'light' ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>
              )}
            </button>
            <button className="connect-btn" onClick={() => setActiveTab('analyzer')}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="5 3 19 12 5 21 5 3"></polygon>
              </svg>
              Start Analysis
            </button>
          </div>
        </header>

        {activeTab === 'home' && (
          <div className="tab-content fade-in">
            <main className="layout-grid">
              <header className="hero">
                <div className="hero-copy">
                  <span className="hero-pill">AI-Powered Platform</span>
                  <h1>Automatic Error Correction Pipeline</h1>
                  <p className="hero-text">
                    Analyze your FASTA/FASTQ reads, identify errors, visualize with de Bruijn graphs, and correct them — all in one place.
                  </p>
                </div>
              </header>

              <div className="landing-section">
                <h2>A Complete Genome Intelligence Suite</h2>
                <p className="subtitle">Four powerful tools working together to accelerate your genome analysis workflow.</p>
                
                <div className="features-grid">
                  <div className="feature-card" style={{borderTopColor: '#ce6b50', borderTopWidth: '4px'}}>
                    <div className="icon" style={{color: '#ce6b50', backgroundColor: 'rgba(206, 107, 80, 0.1)'}}>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{width:'24px', height:'24px'}}><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                    </div>
                    <h3>Sequence Analyzer</h3>
                    <p>Analyze your reads to calculate a credibility score based on k-mer distribution and anomaly metrics.</p>
                    <span className="explore" onClick={() => setActiveTab('analyzer')}>Explore &rarr;</span>
                  </div>

                  <div className="feature-card" style={{borderTopColor: '#a87ffb', borderTopWidth: '4px'}}>
                    <div className="icon" style={{color: '#a87ffb', backgroundColor: 'rgba(168, 127, 251, 0.1)'}}>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{width:'24px', height:'24px'}}><rect x="2" y="7" width="20" height="14" rx="2" ry="2"></rect><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"></path></svg>
                    </div>
                    <h3>De Bruijn Graphs</h3>
                    <p>Visualize the hidden graph structures of your DNA sequences with an interactive network UI.</p>
                    <span className="explore" onClick={() => setActiveTab('diagnostics')}>Explore &rarr;</span>
                  </div>

                  <div className="feature-card" style={{borderTopColor: '#5fbe82', borderTopWidth: '4px'}}>
                    <div className="icon" style={{color: '#5fbe82', backgroundColor: 'rgba(95, 190, 130, 0.1)'}}>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{width:'24px', height:'24px'}}><path d="M3 3v18h18"></path><path d="M18 17V9"></path><path d="M13 17V5"></path><path d="M8 17v-3"></path></svg>
                    </div>
                    <h3>Error Diagnostics</h3>
                    <p>Compare the current anomalies against normal reads and receive a curated issue log of sequencing errors.</p>
                    <span className="explore" onClick={() => setActiveTab('diagnostics')}>Explore &rarr;</span>
                  </div>

                  <div className="feature-card" style={{borderTopColor: '#eeb056', borderTopWidth: '4px'}}>
                    <div className="icon" style={{color: '#eeb056', backgroundColor: 'rgba(238, 176, 86, 0.1)'}}>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{width:'24px', height:'24px'}}><path d="M16 3h5v5"></path><path d="M8 3H3v5"></path><path d="M12 22v-8.3a4 4 0 0 0-1.172-2.828l-5.656-5.656A4 4 0 0 1 4 2.343"></path><path d="M12 22v-8.3a4 4 0 0 1 1.172-2.828l5.656-5.656A4 4 0 0 0 20 2.343"></path></svg>
                    </div>
                    <h3>Sequence Comparison</h3>
                    <p>Submit your corrupted genome reads and compare the beautifully corrected outputs in a side-by-side diff viewer.</p>
                    <span className="explore" onClick={() => setActiveTab('comparison')}>Explore &rarr;</span>
                  </div>
                </div>
              </div>

              <div className="landing-section">
                <h4 style={{textTransform:'uppercase', color:'#ce6b50', fontSize:'0.85rem', letterSpacing:'0.1em', marginBottom:'16px'}}>How It Works</h4>
                <h2>Three Simple Steps</h2>
                
                <div className="steps-grid" style={{marginTop: '48px'}}>
                  <div className="step-card">
                    <div className="icon">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>
                    </div>
                    <span className="step-number">Step 01</span>
                    <h3>Upload Data</h3>
                    <p>Provide your raw FASTA/FASTQ reads to let us construct the k-mer frequency distributions.</p>
                  </div>

                  <div className="step-card">
                    <div className="icon">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
                    </div>
                    <span className="step-number">Step 02</span>
                    <h3>Run Diagnostics</h3>
                    <p>Receive a sequence credibility score and a breakdown of likely sequencing errors using AI models.</p>
                  </div>

                  <div className="step-card">
                    <div className="icon">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>
                    </div>
                    <span className="step-number">Step 03</span>
                    <h3>View Correction</h3>
                    <p>Match against graph-based paths to see exactly what nucleotides were corrected to fix the read.</p>
                  </div>
                </div>
              </div>
            </main>

            <footer className="site-footer">
              <div className="status-banner">
                <p>
                  <svg viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{width:'20px', height:'20px'}}><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path><polyline points="22,6 12,13 2,6"></polyline></svg>
                  Have questions or feedback? <a href="#">contact@genomestudio.dev</a>
                </p>
                <div className="status-dot">
                  <span></span> All systems operational
                </div>
              </div>

              <div className="footer-grid">
                <div className="footer-brand">
                  <div className="logo" style={{justifyContent: 'flex-start', color: 'var(--text-primary)'}}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
                    </svg>
                    <span>Genome Studio</span>
                  </div>
                  <p>AI-powered genome intelligence platform that bridges the gap between raw sequenced reads and perfectly mapped genomes.</p>
                  <div className="footer-socials">
                    <a href="#"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22"></path></svg></a>
                    <a href="#"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z"></path><rect x="2" y="9" width="4" height="12"></rect><circle cx="4" cy="4" r="2"></circle></svg></a>
                    <a href="#"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line></svg></a>
                  </div>
                </div>

                <div className="footer-column">
                  <h4>Platform</h4>
                  <ul>
                    <li><a href="#" onClick={(e) => {e.preventDefault(); setActiveTab('analyzer')}}>Sequence Analyzer</a></li>
                    <li><a href="#" onClick={(e) => {e.preventDefault(); setActiveTab('diagnostics')}}>De Bruijn Graphs</a></li>
                    <li><a href="#" onClick={(e) => {e.preventDefault(); setActiveTab('diagnostics')}}>Error Diagnostics</a></li>
                    <li><a href="#" onClick={(e) => {e.preventDefault(); setActiveTab('comparison')}}>Sequence Comparison</a></li>
                  </ul>
                </div>

                <div className="footer-column">
                  <h4>Company</h4>
                  <ul>
                    <li><a href="#">About Us</a></li>
                    <li><a href="#">How It Works</a></li>
                    <li><a href="#">Privacy Policy</a></li>
                    <li><a href="#">Terms of Service</a></li>
                  </ul>
                </div>

                <div className="footer-column">
                  <h4>Resources</h4>
                  <ul>
                    <li><a href="#">Documentation</a></li>
                    <li><a href="#">API Reference</a></li>
                    <li><a href="#">GitHub</a></li>
                    <li><a href="#">Changelog</a></li>
                  </ul>
                </div>
              </div>

              <div className="footer-bottom">
                <p>&copy; 2026 Genome Studio. Built for the AMD Hackathon.</p>
                <div className="footer-legal">
                  <a href="#">Privacy Policy</a>
                  <a href="#">Terms of Service</a>
                  <a href="#">Cookie Policy</a>
                </div>
              </div>
            </footer>
          </div>
        )}

        {activeTab === 'analyzer' && (
          <div className="tab-content fade-in">
            <main className="layout-grid">
              <header className="hero" style={{paddingBottom: 0, marginBottom: 0}}>
                <div className="hero-copy">
                  <h1 style={{fontSize: '2.5rem'}}>Sequence Analyzer</h1>
                  <p className="hero-text">Upload your reads and initiate the error correction pipeline.</p>
                </div>
              </header>
              
              <div className="input-section">
              <InputPanel
                mode={mode}
                onModeChange={setMode}
                sequence={sequence}
                onSequenceChange={setSequence}
                file={file}
                onFileChange={setFile}
                k={k}
                onKChange={setK}
                maxRecords={maxRecords}
                onMaxRecordsChange={setMaxRecords}
                onSubmit={handleAnalyze}
                loading={loading}
                onLoadSample={loadSample}
              />
            </div>
            
            <section className="metrics-grid">
              {summaryCards.length > 0 ? summaryCards.map((card) => (
                <MetricCard key={card.label} {...card} />
              )) : (
                <>
                  <MetricCard label="Records analyzed" value="-" note="Run an analysis to populate metrics" />
                  <MetricCard label="Reads corrected" value="-" note="Correction results will appear here" />
                  <MetricCard label="Graph nodes" value="-" note="De Bruijn graph summary" />
                  <MetricCard label="Error threshold" value="-" note="Adaptive support cutoff" />
                </>
              )}
            </section>
            
            <div className="history-section mt-8">
              <h3 className="section-title">Recent Jobs</h3>
              <JobHistory jobs={jobs} onLoadJob={loadJob} />
            </div>
            </main>
          </div>
        )}

        {activeTab === 'diagnostics' && (
          <div className="tab-content fade-in">
            <main className="layout-grid">
              {analysis?.result ? (
                <>
                  <GraphView graph={analysis.result.graph} summary={analysis.result.summary} />
                  <div style={{ marginTop: '24px' }}>
                    <IssueList issues={primaryRecord?.issues || []} summary={analysis.result.summary} />
                  </div>
                </>
              ) : (
                <div className="empty-state">
                  <p>Run an analysis in the Analyzer tab to see the Graph & Diagnostics.</p>
                </div>
              )}
            </main>
          </div>
        )}

        {activeTab === 'comparison' && (
          <div className="tab-content fade-in">
            <main className="layout-grid">
              {analysis?.result ? (
                <ComparisonView
                  record={primaryRecord}
                  records={analysis.result.records || []}
                  selectedIndex={selectedIndex}
                  onSelectIndex={setSelectedIndex}
                />
              ) : (
                <div className="empty-state">
                  <p>Run an analysis in the Analyzer tab to compare original and corrected sequences.</p>
                </div>
              )}
            </main>
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
