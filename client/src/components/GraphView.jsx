import { useEffect, useMemo, useRef, useState } from 'react';
import cytoscape from 'cytoscape';

/* ── colour palette ────────────────────────────── */
const PALETTE = {
  normal:  { node: '#60a5fa', edge: 'rgba(148,163,184,0.55)', arrow: 'rgba(148,163,184,0.55)' },
  error:   { node: '#ef4444', edge: '#ef4444',                arrow: '#ef4444'                },
  tip:     { node: '#f59e0b', edge: 'rgba(245,158,11,0.7)',    arrow: 'rgba(245,158,11,0.7)'  },
  bubble:  { node: '#a78bfa', edge: 'rgba(167,139,250,0.7)',   arrow: 'rgba(167,139,250,0.7)' },
};

const ERROR_META = {
  error:  { label: 'Isolated / Low-Support',  icon: '●', desc: 'Node or edge with a k-mer frequency below the adaptive threshold. Almost certainly a substitution sequencing error.' },
  tip:    { label: 'Tip (Dead-End Branch)',    icon: '▶', desc: 'Dead-end node with only one connection. A hallmark of read-end sequencing errors — the erroneous k-mer cannot extend into any trusted path.' },
  bubble: { label: 'Bubble / Branch Point',   icon: '◆', desc: 'Node where multiple alternative paths diverge or converge. This can indicate either a true genomic SNP (if both branches are high-weight) or a mid-read substitution error (if one branch has very low weight).' },
  normal: { label: 'Normal (Trusted Path)',   icon: '○', desc: 'Well-supported k-mer that appears above the adaptive threshold. Part of the confident genomic backbone.' },
};

export default function GraphView({ graph, summary }) {
  const containerRef = useRef(null);
  const [selected, setSelected] = useState(null); // { type, reason, label, kmer }

  const elements = useMemo(() => {
    if (!graph) return [];
    return [
      ...(graph.nodes || []).map((n) => ({
        data: { id: n.id, label: n.label, weight: n.weight || 1, errorType: n.errorType || 'normal', errorReason: n.errorReason },
      })),
      ...(graph.edges || []).map((e) => ({
        data: { id: e.id, source: e.source, target: e.target, weight: e.weight, label: e.label, errorType: e.errorType || 'normal', errorReason: e.errorReason },
      })),
    ];
  }, [graph]);

  useEffect(() => {
    if (!containerRef.current || !graph) return undefined;

    const buildStyle = (type) => PALETTE[type] || PALETTE.normal;

    const cy = cytoscape({
      container: containerRef.current,
      elements,
      style: [
        /* ── base node ── */
        {
          selector: 'node',
          style: {
            'background-color': (el) => buildStyle(el.data('errorType')).node,
            'background-opacity': 0.92,
            label: 'data(label)',
            color: '#fff',
            'font-size': 9,
            'font-weight': 600,
            'text-outline-width': 2,
            'text-outline-color': '#0b1020',
            width: 'mapData(weight, 1, 24, 22, 62)',
            height: 'mapData(weight, 1, 24, 22, 62)',
            'border-width': (el) => el.data('errorType') !== 'normal' ? 3 : 1,
            'border-color': (el) => buildStyle(el.data('errorType')).node,
            'border-opacity': 1,
            'shadow-blur': (el) => el.data('errorType') !== 'normal' ? 12 : 0,
            'shadow-color': (el) => buildStyle(el.data('errorType')).node,
            'shadow-opacity': 0.6,
            'shadow-offset-x': 0,
            'shadow-offset-y': 0,
            'transition-property': 'background-color, border-color, width, height',
            'transition-duration': '0.2s',
          },
        },
        /* ── selected node ── */
        {
          selector: 'node:selected',
          style: {
            'border-width': 4,
            'border-color': '#fff',
            'shadow-blur': 20,
            'shadow-color': '#ffffff',
            'shadow-opacity': 0.8,
          },
        },
        /* ── base edge ── */
        {
          selector: 'edge',
          style: {
            width: 'mapData(weight, 1, 24, 1.2, 6)',
            'line-color': (el) => buildStyle(el.data('errorType')).edge,
            'curve-style': 'bezier',
            'target-arrow-shape': 'triangle',
            'target-arrow-color': (el) => buildStyle(el.data('errorType')).arrow,
            'arrow-scale': 0.75,
            label: 'data(label)',
            'font-size': 7,
            color: '#94a3b8',
            'text-background-color': '#0f172a',
            'text-background-opacity': 0.9,
            'text-background-padding': 2,
            'line-style': (el) => el.data('errorType') === 'error' ? 'dashed' : 'solid',
          },
        },
        /* ── hovered edge ── */
        {
          selector: 'edge:selected',
          style: { width: 4, 'line-color': '#fff', 'target-arrow-color': '#fff' },
        },
      ],
      layout: { name: 'cose', animate: false, fit: true, padding: 28, nodeRepulsion: 4500 },
      minZoom: 0.2,
      maxZoom: 3,
      wheelSensitivity: 0.15,
      userZoomingEnabled: true,
      userPanningEnabled: true,
    });

    /* click handler — show explanation panel */
    cy.on('tap', 'node, edge', (evt) => {
      const d = evt.target.data();
      setSelected({
        type: d.errorType || 'normal',
        reason: d.errorReason,
        kmer: d.label || d.id,
        weight: d.weight,
      });
    });

    cy.on('tap', (evt) => {
      if (evt.target === cy) setSelected(null);
    });

    return () => cy.destroy();
  }, [elements, graph]);

  /* count anomalies for legend badges */
  const counts = useMemo(() => {
    const c = { error: 0, tip: 0, bubble: 0, normal: 0 };
    (graph?.nodes || []).forEach((n) => { c[n.errorType || 'normal'] = (c[n.errorType || 'normal'] || 0) + 1; });
    (graph?.edges || []).forEach((e) => { if (e.errorType === 'error') c.error += 1; });
    return c;
  }, [graph]);

  return (
    <section className="panel graph-panel">
      <div className="panel-header compact">
        <div>
          <p className="eyebrow">De Bruijn Graph</p>
          <h2>K-mer overlap structure &amp; error map</h2>
        </div>
        <div className="mini-stats">
          <span>{summary?.graphNodes ?? 0} nodes</span>
          <span>{summary?.graphEdges ?? 0} edges</span>
        </div>
      </div>

      {/* ── legend ── */}
      <div className="graph-legend">
        {Object.entries(ERROR_META).map(([type, meta]) => (
          <div key={type} className={`legend-item legend-${type}`}>
            <span className="legend-dot" style={{ background: PALETTE[type].node }} />
            <span className="legend-label">{meta.label}</span>
            {counts[type] > 0 && <span className="legend-badge">{counts[type]}</span>}
          </div>
        ))}
      </div>

      {/* ── cytoscape canvas ── */}
      <div className="graph-canvas" ref={containerRef} />

      <p className="panel-note">
        Click any <strong style={{color:'#ef4444'}}>red</strong> node or dashed edge to see why it was flagged as an error.&nbsp;
        <strong style={{color:'#f59e0b'}}>Amber</strong> = tip branch.&nbsp;
        <strong style={{color:'#a78bfa'}}>Purple</strong> = bubble/branch.
      </p>

      {/* ── selected element explanation panel ── */}
      {selected && (
        <div className={`error-explain error-explain--${selected.type}`}>
          <div className="error-explain-header">
            <span className="error-explain-icon">{ERROR_META[selected.type]?.icon}</span>
            <div>
              <p className="error-explain-type">{ERROR_META[selected.type]?.label}</p>
              <p className="error-explain-kmer">
                {selected.weight !== undefined
                  ? `k-mer: "${selected.kmer}"  ·  frequency: ${selected.weight}`
                  : `Node: "${selected.kmer}"`}
              </p>
            </div>
          </div>
          <p className="error-explain-body">
            {selected.reason || ERROR_META[selected.type]?.desc}
          </p>
        </div>
      )}
    </section>
  );
}
