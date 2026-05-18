"""
graph_engine.py
Lightweight de Bruijn graph builder and anomaly summary utilities.
"""

from __future__ import annotations

from collections import Counter, defaultdict


class DeBruijnGraph:
    """Compact in-memory representation of a de Bruijn graph."""

    def __init__(self) -> None:
        self.edge_weights: Counter[tuple[str, str]] = Counter()
        self.out_neighbors: dict[str, set[str]] = defaultdict(set)
        self.in_neighbors: dict[str, set[str]] = defaultdict(set)

    @property
    def node_count(self) -> int:
        return len(set(self.out_neighbors.keys()) | set(self.in_neighbors.keys()))

    @property
    def edge_count(self) -> int:
        return len(self.edge_weights)


def build_debruijn_graph(sequences: list[str], k: int) -> DeBruijnGraph:
    """Build a (k-1)-mer de Bruijn graph from read sequences."""
    graph = DeBruijnGraph()
    for seq in sequences:
        seq = seq.upper()
        if len(seq) < k:
            continue
        for i in range(len(seq) - k + 1):
            kmer = seq[i : i + k]
            if "N" in kmer:
                continue
            left = kmer[:-1]
            right = kmer[1:]
            graph.edge_weights[(left, right)] += 1
            graph.out_neighbors[left].add(right)
            graph.in_neighbors[right].add(left)

            # Ensure all nodes are materialized in both maps.
            _ = graph.in_neighbors[left]
            _ = graph.out_neighbors[right]
    return graph


def summarize_graph_anomalies(graph: DeBruijnGraph, tip_max_coverage: int = 2) -> dict:
    """
    Summarize graph anomalies useful for downstream feature generation.

    tip node: dead-end node with low total incident coverage.
    bubble candidate: node with branching in or out degree.
    isolated node: no in and no out neighbors.
    """
    nodes = set(graph.out_neighbors.keys()) | set(graph.in_neighbors.keys())

    tips = 0
    isolated = 0
    bubble_candidates = 0

    for node in nodes:
        out_deg = len(graph.out_neighbors.get(node, ()))
        in_deg = len(graph.in_neighbors.get(node, ()))

        if in_deg == 0 and out_deg == 0:
            isolated += 1
            continue

        if in_deg > 1 or out_deg > 1:
            bubble_candidates += 1

        if in_deg == 0 or out_deg == 0:
            cov = 0
            for pred in graph.in_neighbors.get(node, ()):  # incoming coverage
                cov += graph.edge_weights.get((pred, node), 0)
            for succ in graph.out_neighbors.get(node, ()):  # outgoing coverage
                cov += graph.edge_weights.get((node, succ), 0)
            if cov <= tip_max_coverage:
                tips += 1

    return {
        "graph_nodes": len(nodes),
        "graph_edges": graph.edge_count,
        "graph_tips": tips,
        "graph_isolated_nodes": isolated,
        "graph_bubble_candidates": bubble_candidates,
    }
