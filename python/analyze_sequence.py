from __future__ import annotations

import argparse
import json
import math
import pickle
from collections import Counter
from itertools import zip_longest
from pathlib import Path

from graph_engine import build_debruijn_graph, summarize_graph_anomalies
from kmer_engine import (
    build_correction_map,
    correct_read_fast,
    correct_read_majority,
    count_kmers,
    estimate_error_threshold,
    find_error_positions,
    get_kmer_profile,
)


def parse_fastq(filepath: str):
    with open(filepath, "r", encoding="utf-8") as fh:
        while True:
            header = fh.readline().strip()
            if not header:
                break
            seq = fh.readline().strip()
            _ = fh.readline().strip()
            qual = fh.readline().strip()
            yield header[1:], seq, qual


def parse_fasta(filepath: str):
    with open(filepath, "r", encoding="utf-8") as fh:
        header, seq_parts = None, []
        for line in fh:
            line = line.strip()
            if line.startswith(">"):
                if header is not None:
                    yield header, "".join(seq_parts)
                header, seq_parts = line[1:], []
            else:
                seq_parts.append(line)
        if header is not None:
            yield header, "".join(seq_parts)


def load_reads(input_path: str, min_len: int = 1) -> list:
    ext = Path(input_path).suffix.lower()
    reads = []
    if ext in (".fastq", ".fq"):
        for header, seq, qual in parse_fastq(input_path):
            if len(seq) >= min_len:
                reads.append((header, seq, qual))
    elif ext in (".fasta", ".fa", ".fna"):
        for header, seq in parse_fasta(input_path):
            if len(seq) >= min_len:
                reads.append((header, seq, None))
    else:
        raise ValueError(f"Unsupported file extension: {ext}")
    return reads


def shannon_entropy(seq: str) -> float:
    if not seq:
        return 0.0
    counts = Counter(seq)
    total = len(seq)
    entropy = 0.0
    for value in counts.values():
        p = value / total
        entropy -= p * math.log2(p)
    return entropy


def split_sequence(seq: str, width: int = 60) -> list[str]:
    return [seq[i:i + width] for i in range(0, len(seq), width)]


def build_diff_spans(original: str, corrected: str, width: int = 60) -> list[dict]:
    rows = []
    for start in range(0, max(len(original), len(corrected)), width):
        o = original[start:start + width]
        c = corrected[start:start + width]
        markers = []
        for idx, (a, b) in enumerate(zip_longest(o, c, fillvalue='')):
            markers.append('^' if a != b else '|')
        rows.append({
            'start': start + 1,
            'original': o,
            'corrected': c,
            'markers': ''.join(markers)
        })
    return rows


def issue_payload(issue_type: str, title: str, reason: str, positions: list[int], evidence: str, severity: str = 'medium') -> dict:
    return {
        'type': issue_type,
        'title': title,
        'reason': reason,
        'positions': positions,
        'evidence': evidence,
        'severity': severity,
    }


def mean_phred(qual: str | None) -> float:
    if not qual:
        return 0.0
    return sum(ord(c) - 33 for c in qual) / len(qual)


def gc_content(seq: str) -> float:
    if not seq:
        return 0.0
    gc = sum(1 for b in seq if b in ("G", "C"))
    return gc / len(seq)


def build_feature_row(seq: str, qual: str | None, profile: list[int], threshold: int) -> dict:
    win = len(profile)
    low = sum(1 for c in profile if c < threshold)
    mean_kmer = (sum(profile) / win) if win else 0.0
    return {
        "read_length": len(seq),
        "gc_content": gc_content(seq),
        "n_count": seq.count("N"),
        "n_fraction": (seq.count("N") / len(seq)) if seq else 0.0,
        "mean_phred": mean_phred(qual),
        "kmer_windows": win,
        "low_kmer_windows": low,
        "low_kmer_fraction": (low / win) if win else 0.0,
        "mean_kmer_count": mean_kmer,
        "min_kmer_count": min(profile) if profile else 0,
        "max_kmer_count": max(profile) if profile else 0,
    }


def load_model(model_path: Path) -> dict | None:
    if not model_path.exists():
        return None
    with open(model_path, "rb") as fh:
        payload = pickle.load(fh)
    if not isinstance(payload, dict) or payload.get("skipped"):
        return None
    if "model" not in payload or "feature_columns" not in payload:
        return None
    return payload


def analyze_sequence_record(
    header: str,
    seq: str,
    qual: str | None,
    k: int,
    kmer_counts,
    threshold: int,
    correction_algo: str,
    correction_map,
    model_payload: dict | None,
) -> dict:
    seq = seq.upper()
    profile = get_kmer_profile(seq, k, kmer_counts)
    error_positions = find_error_positions(profile, threshold)
    n_positions = [idx + 1 for idx, base in enumerate(seq) if base == 'N']
    low_entropy = shannon_entropy(seq) < 1.7

    if correction_algo == 'majority':
        corrected, n_corrections = correct_read_majority(seq, k, kmer_counts, threshold)
    else:
        corrected, n_corrections = correct_read_fast(seq, k, kmer_counts, correction_map, threshold)

    changes = []
    for idx, (a, b) in enumerate(zip_longest(seq, corrected, fillvalue=''), start=1):
        if a != b:
            changes.append({'position': idx, 'from': a, 'to': b})

    issues = []
    if n_positions:
        issues.append(issue_payload(
            'ambiguous_base',
            'Ambiguous base calls',
            'The sequence contains unresolved bases represented by N, which are typically introduced by low confidence base calls.',
            n_positions,
            f'{len(n_positions)} ambiguous positions detected.',
            'high',
        ))

    if error_positions:
        start = error_positions[0] + 1
        end = error_positions[-1] + k
        issues.append(issue_payload(
            'low_support_kmer',
            'Low-support k-mer window',
            'Several overlapping k-mers fall below the adaptive support threshold, which is a common signature of sequencing error.',
            [start, end],
            f'{len(error_positions)} k-mer windows fell below threshold {threshold}.',
            'high',
        ))

    if low_entropy:
        issues.append(issue_payload(
            'low_complexity',
            'Low-complexity region',
            'The sequence has repetitive composition and low Shannon entropy, which can complicate de Bruijn graph traversal and make errors harder to resolve.',
            [1, len(seq)],
            'Entropy score below 1.7.',
            'medium',
        ))

    if not issues:
        issues.append(issue_payload(
            'clean_region',
            'No strong error signal',
            'The sequence keeps k-mer support above the adaptive threshold and does not contain obvious ambiguous base calls.',
            [1, len(seq)],
            f'{len(profile)} k-mer windows retained sufficient support.',
            'low',
        ))

    record = {
        'id': header,
        'length': len(seq),
        'original': seq,
        'corrected': corrected,
        'qualityTrimmed': bool(qual),
        'profileSummary': {
            'min': min(profile) if profile else 0,
            'max': max(profile) if profile else 0,
            'lowSupportWindows': len(error_positions),
            'threshold': threshold,
        },
        'issues': issues,
        'changes': changes,
        'errorPositions': [value + 1 for value in error_positions],
        'diffSpans': build_diff_spans(seq, corrected),
        'correctionCount': n_corrections,
    }

    if model_payload is not None:
        features = build_feature_row(seq, qual, profile, threshold)
        columns = model_payload["feature_columns"]
        vector = [[float(features.get(col, 0.0)) for col in columns]]
        model = model_payload["model"]
        prediction = int(model.predict(vector)[0])
        prob = None
        if hasattr(model, "predict_proba"):
            prob = float(model.predict_proba(vector)[0][1])
        record["modelPrediction"] = {
            "label": prediction,
            "probability": prob,
        }

    return record


def build_graph_payload(kmer_counts, limit: int = 140, threshold: int = 2) -> dict:
    """
    Build graph payload for Cytoscape, with error annotation on nodes and edges.

    Error classification per node/edge:
    - 'error'  : edge weight (kmer frequency) is below the adaptive threshold → low-support kmer
    - 'tip'    : node has only one connection total (dead-end branch) → likely error read end
    - 'bubble' : node has >2 in OR out connections → alternative path / SNP or error
    - 'normal' : well-supported, no anomaly
    """
    ordered_edges = kmer_counts.most_common(limit)
    nodes = {}
    edges = []

    # Track adjacency so we can classify tip/bubble nodes
    out_deg = {}
    in_deg = {}

    for kmer, weight in ordered_edges:
        source = kmer[:-1]
        target = kmer[1:]

        if source not in nodes:
            nodes[source] = {'id': source, 'label': source, 'weight': 0}
        if target not in nodes:
            nodes[target] = {'id': target, 'label': target, 'weight': 0}

        nodes[source]['weight'] += weight
        nodes[target]['weight'] += weight

        out_deg[source] = out_deg.get(source, 0) + 1
        in_deg[target] = in_deg.get(target, 0) + 1

        # Classify the edge itself
        if weight < threshold:
            edge_type = 'error'
            error_reason = f'Low-support k-mer (count={weight}, threshold={threshold}). This edge represents a rare k-mer that likely arose from a substitution sequencing error.'
        else:
            edge_type = 'normal'
            error_reason = None

        edges.append({
            'id': f'{source}->{target}',
            'source': source,
            'target': target,
            'weight': weight,
            'label': str(weight),
            'errorType': edge_type,
            'errorReason': error_reason,
        })

    # Classify nodes
    all_nodes = set(nodes.keys())
    for node_id in all_nodes:
        o = out_deg.get(node_id, 0)
        i = in_deg.get(node_id, 0)
        total = o + i

        if total == 0:
            ntype = 'error'
            reason = 'Isolated node: this (k-1)-mer has no connections to any other k-mer window. It likely came from a completely erroneous read that shares no overlap with the rest of the dataset.'
        elif total == 1:
            ntype = 'tip'
            reason = 'Tip node (dead-end branch): this node has only one connection. Dead-end branches in de Bruijn graphs are a strong signature of sequencing errors near the start or end of a read, where the error k-mer cannot extend into a trusted path.'
        elif o > 2 or i > 2:
            ntype = 'bubble'
            reason = f'Bubble/branch node (in-degree={i}, out-degree={o}): multiple alternative paths pass through this node. This branching pattern indicates either a true SNP (if both paths are well-supported) or a substitution sequencing error (if one path has very low weight).'
        else:
            ntype = 'normal'
            reason = None

        nodes[node_id]['errorType'] = ntype
        nodes[node_id]['errorReason'] = reason

    return {'nodes': list(nodes.values()), 'edges': edges}


def main() -> None:
    parser = argparse.ArgumentParser(description='GenomeEC analysis bridge')
    parser.add_argument('--input', required=True)
    parser.add_argument('--k', type=int, default=21)
    parser.add_argument('--correction-algo', default='kmer', choices=['kmer', 'majority'])
    parser.add_argument('--max-records', type=int, default=100)
    args = parser.parse_args()

    reads = load_reads(args.input, min_len=1)[: args.max_records]
    sequences = [seq for _, seq, _ in reads]
    if not sequences:
        raise SystemExit('No sequences were loaded from the provided input.')

    model_path = Path(__file__).resolve().parent / 'models' / 'filtered_reads_rf_model.pkl'
    model_payload = load_model(model_path)

    kmer_counts = count_kmers(sequences, args.k, canonical=True)
    threshold = estimate_error_threshold(kmer_counts, method='valley')
    graph = build_debruijn_graph(sequences, args.k)
    graph_summary = summarize_graph_anomalies(graph)
    correction_map = {} if args.correction_algo == 'majority' else build_correction_map(kmer_counts, threshold, args.k)

    records = []
    corrected_count = 0
    error_like_count = 0
    total_corrections = 0
    model_error_count = 0
    model_prob_total = 0.0
    model_prob_count = 0

    for header, seq, qual in reads:
        record = analyze_sequence_record(
            header,
            seq,
            qual,
            args.k,
            kmer_counts,
            threshold,
            args.correction_algo,
            correction_map,
            model_payload,
        )
        corrected_count += int(record['correctionCount'] > 0)
        error_like_count += int(record['profileSummary']['lowSupportWindows'] > 0 or any(issue['type'] != 'clean_region' for issue in record['issues']))
        total_corrections += record['correctionCount']
        model_prediction = record.get('modelPrediction')
        if model_prediction:
            model_error_count += int(model_prediction.get('label') == 1)
            if model_prediction.get('probability') is not None:
                model_prob_total += float(model_prediction['probability'])
                model_prob_count += 1
        records.append(record)

    primary = records[0]
    summary = {
        'inputFile': Path(args.input).name,
        'sequenceCount': len(reads),
        'k': args.k,
        'correctionAlgo': args.correction_algo,
        'errorThreshold': threshold,
        'distinctKmers': len(kmer_counts),
        'totalKmerInstances': sum(kmer_counts.values()),
        'readsWithIssues': error_like_count,
        'readsCorrected': corrected_count,
        'totalCorrections': total_corrections,
        'graphNodes': graph_summary['graph_nodes'],
        'graphEdges': graph_summary['graph_edges'],
        'graphTips': graph_summary['graph_tips'],
        'graphIsolatedNodes': graph_summary['graph_isolated_nodes'],
        'graphBubbleCandidates': graph_summary['graph_bubble_candidates'],
        'primaryRecordId': primary['id'],
        'primaryIssueTypes': [issue['type'] for issue in primary['issues']],
        'modelUsed': bool(model_payload),
        'modelPredictedErrors': model_error_count,
        'modelPredictedErrorRate': round((100 * model_error_count / max(len(reads), 1)), 2),
        'modelAvgErrorProbability': round((model_prob_total / max(model_prob_count, 1)), 4) if model_prob_count else None,
    }

    output = {
        'summary': summary,
        'graph': build_graph_payload(kmer_counts, threshold=threshold),
        'records': records,
        'primaryRecord': primary,
    }

    print(json.dumps(output))


if __name__ == '__main__':
    main()
