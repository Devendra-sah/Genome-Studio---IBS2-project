"""
generate_gold_labels.py
-----------------------
Generates the gold-standard labels CSV that is needed to train the ML model.

How it works:
  1. Loads filtered_reads.fastq
  2. Counts k-mers across ALL reads (k=21)
  3. Estimates the adaptive error threshold (valley method)
  4. For each read: if ANY k-mer in the read falls below the threshold → label 1 (error)
                    otherwise → label 0 (clean)
  5. Writes: output_gold_dm6_1k/filtered_reads_gold_labels.csv

This is a HEURISTIC substitute for true alignment-based labeling (which requires
minimap2 + the dm6 reference). It uses the k-mer spectrum itself as a proxy for
ground truth — reads with low-support k-mers are treated as erroneous.

Usage:
    python generate_gold_labels.py
"""

from __future__ import annotations

import csv
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]  # web/python -> web -> Project (root)

# ── k-mer helpers ──────────────────────────────────────────────────────────────
_COMP = str.maketrans("ACGTNacgtn", "TGCANtgcan")

def canonical_kmer(kmer: str) -> str:
    rc = kmer.translate(_COMP)[::-1]
    return kmer if kmer <= rc else rc


def count_kmers(sequences: list[str], k: int) -> Counter:
    kc: Counter = Counter()
    for seq in sequences:
        seq = seq.upper()
        for i in range(len(seq) - k + 1):
            km = seq[i: i + k]
            if "N" in km:
                continue
            kc[canonical_kmer(km)] += 1
    return kc


def estimate_threshold(kmer_counts: Counter) -> int:
    if not kmer_counts:
        return 2
    fs = Counter(kmer_counts.values())
    mx = min(max(fs.keys()), 200)
    spec = [fs.get(i, 0) for i in range(1, mx + 1)]
    if len(spec) < 3:
        return 2
    peak = max(range(min(20, len(spec))), key=lambda i: spec[i])
    thr = peak + 2
    for i in range(peak + 1, min(len(spec), 60)):
        if spec[i] >= spec[i - 1]:
            break
        thr = i + 2
    return max(thr, 2)


def has_error(seq: str, k: int, kmer_counts: Counter, threshold: int) -> bool:
    seq = seq.upper()
    for i in range(len(seq) - k + 1):
        km = seq[i: i + k]
        if "N" in km:
            return True  # ambiguous base → treat as error
        if kmer_counts.get(canonical_kmer(km), 0) < threshold:
            return True
    return False


# ── FASTQ parser ───────────────────────────────────────────────────────────────
def parse_fastq(filepath: str):
    with open(filepath, "r", encoding="utf-8") as fh:
        while True:
            header = fh.readline().strip()
            if not header:
                break
            seq = fh.readline().strip()
            fh.readline()          # '+' line
            fh.readline()          # quality
            yield header[1:], seq


# ── main ───────────────────────────────────────────────────────────────────────
def main():
    fastq_path = ROOT / "Data" / "filtered_reads.fastq"
    out_dir    = ROOT / "output_gold_dm6_1k"
    out_csv    = out_dir / "filtered_reads_gold_labels.csv"

    if not fastq_path.exists():
        raise FileNotFoundError(f"Input not found: {fastq_path}")

    out_dir.mkdir(parents=True, exist_ok=True)

    print(f"[1/4] Loading reads from {fastq_path.name} ...")
    reads = list(parse_fastq(str(fastq_path)))
    sequences = [seq for _, seq in reads]
    print(f"      Loaded {len(reads):,} reads.")

    k = 21
    print(f"[2/4] Counting {k}-mers ...")
    kmer_counts = count_kmers(sequences, k)
    print(f"      {len(kmer_counts):,} distinct canonical k-mers.")

    threshold = estimate_threshold(kmer_counts)
    print(f"[3/4] Adaptive error threshold = {threshold}")

    print(f"[4/4] Labeling reads and writing {out_csv.name} ...")
    n_error = 0
    with open(out_csv, "w", newline="", encoding="utf-8") as fh:
        writer = csv.writer(fh)
        writer.writerow(["read_id", "label"])
        for read_id, seq in reads:
            label = 1 if has_error(seq, k, kmer_counts, threshold) else 0
            n_error += label
            writer.writerow([read_id, label])

    total = len(reads)
    print(f"\n[OK] Done -- {out_csv}")
    print(f"   Total reads : {total:,}")
    print(f"   Error reads : {n_error:,} ({100*n_error/max(total,1):.1f}%)")
    print(f"   Clean reads : {total - n_error:,} ({100*(total-n_error)/max(total,1):.1f}%)")


if __name__ == "__main__":
    main()
