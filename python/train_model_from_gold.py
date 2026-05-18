from __future__ import annotations

import csv
import json
import pickle
from collections import Counter
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score, precision_score, recall_score
from sklearn.model_selection import train_test_split

ROOT = Path(__file__).resolve().parents[2]
_COMP = str.maketrans("ACGTNacgtn", "TGCANtgcan")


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


def load_reads(input_path: str, min_len: int = 30) -> list:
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


def canonical_kmer(kmer: str) -> str:
    rc = kmer.translate(_COMP)[::-1]
    return kmer if kmer <= rc else rc


def count_kmers(sequences: list[str], k: int, canonical: bool = True) -> Counter:
    kc: Counter = Counter()
    trans = _COMP
    for seq in sequences:
        seq = seq.upper()
        L = len(seq)
        for i in range(L - k + 1):
            km = seq[i : i + k]
            if "N" in km:
                continue
            if canonical:
                rc = km.translate(trans)[::-1]
                km = km if km <= rc else rc
            kc[km] += 1
    return kc


def estimate_error_threshold(kmer_counts: Counter, method: str = "valley") -> int:
    if method == "fixed":
        return 2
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


def _gc_content(seq: str) -> float:
    if not seq:
        return 0.0
    gc = sum(1 for b in seq if b in ("G", "C"))
    return gc / len(seq)


def _mean_phred(qual: str | None) -> float:
    if not qual:
        return 0.0
    return sum(ord(c) - 33 for c in qual) / len(qual)


def _kmer_counts_for_read(seq: str, k: int, kmer_counts: dict) -> list[int]:
    out = []
    if len(seq) < k:
        return out
    for i in range(len(seq) - k + 1):
        km = seq[i : i + k]
        if "N" in km:
            out.append(0)
        else:
            out.append(kmer_counts.get(canonical_kmer(km), 0))
    return out


def extract_read_features(
    reads: list[tuple[str, str, str | None]],
    k: int,
    kmer_counts: dict,
    threshold: int,
    output_csv: str,
) -> dict:
    """Write read-level features to CSV and return basic summary stats."""
    path = Path(output_csv)
    path.parent.mkdir(parents=True, exist_ok=True)

    columns = [
        "read_id",
        "read_length",
        "gc_content",
        "n_count",
        "n_fraction",
        "mean_phred",
        "kmer_windows",
        "low_kmer_windows",
        "low_kmer_fraction",
        "mean_kmer_count",
        "min_kmer_count",
        "max_kmer_count",
    ]

    low_window_total = 0
    window_total = 0

    with open(path, "w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=columns)
        writer.writeheader()

        for header, seq, qual in reads:
            seq = seq.upper()
            counts = _kmer_counts_for_read(seq, k, kmer_counts)
            win = len(counts)
            low = sum(1 for c in counts if c < threshold)

            low_window_total += low
            window_total += win

            writer.writerow(
                {
                    "read_id": header,
                    "read_length": len(seq),
                    "gc_content": round(_gc_content(seq), 6),
                    "n_count": seq.count("N"),
                    "n_fraction": round((seq.count("N") / len(seq)) if seq else 0.0, 6),
                    "mean_phred": round(_mean_phred(qual), 4),
                    "kmer_windows": win,
                    "low_kmer_windows": low,
                    "low_kmer_fraction": round((low / win) if win else 0.0, 6),
                    "mean_kmer_count": round((sum(counts) / win) if win else 0.0, 4),
                    "min_kmer_count": min(counts) if counts else 0,
                    "max_kmer_count": max(counts) if counts else 0,
                }
            )

    return {
        "features_rows": len(reads),
        "features_low_kmer_fraction_overall": round((low_window_total / window_total) if window_total else 0.0, 6),
    }


def train_and_evaluate_model(
    features_csv: str,
    labels_csv: str,
    output_dir: str,
    prefix: str,
    random_state: int = 42,
    test_size: float = 0.2,
) -> dict:
    """Train a RandomForest model and persist model + evaluation artifacts."""
    out_dir = Path(output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    features_df = pd.read_csv(features_csv)
    labels_df = pd.read_csv(labels_csv)

    if "read_id" not in features_df.columns or "read_id" not in labels_df.columns:
        raise ValueError("Both features and labels files must contain 'read_id' column")
    if "label" not in labels_df.columns:
        raise ValueError("Labels file must contain 'label' column")

    df = features_df.merge(labels_df[["read_id", "label"]], on="read_id", how="inner")
    if df.empty:
        raise ValueError("No overlapping read_id values between features and labels")

    feature_columns = [
        "read_length",
        "gc_content",
        "n_count",
        "n_fraction",
        "mean_phred",
        "kmer_windows",
        "low_kmer_windows",
        "low_kmer_fraction",
        "mean_kmer_count",
        "min_kmer_count",
        "max_kmer_count",
    ]

    missing = [c for c in feature_columns if c not in df.columns]
    if missing:
        raise ValueError(f"Missing expected feature columns: {missing}")

    X = df[feature_columns].astype(float)
    y = df["label"].astype(int)

    class_values = sorted(y.unique().tolist())
    if len(class_values) < 2:
        model_path = out_dir / f"{prefix}_rf_model.pkl"
        report_path = out_dir / f"{prefix}_model_report.json"
        payload = {
            "message": "Only one class present in labels; model training skipped.",
            "rows": int(len(df)),
            "classes": class_values,
            "feature_columns": feature_columns,
        }
        with open(report_path, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, indent=2)
        with open(model_path, "wb") as fh:
            pickle.dump({"skipped": True, **payload}, fh)
        return {
            "model_trained": False,
            "model_rows": int(len(df)),
            "model_classes": class_values,
            "model_file": str(model_path),
            "model_report_file": str(report_path),
        }

    X_train, X_test, y_train, y_test = train_test_split(
        X,
        y,
        test_size=test_size,
        random_state=random_state,
        stratify=y,
    )

    model = RandomForestClassifier(
        n_estimators=300,
        random_state=random_state,
        n_jobs=-1,
        class_weight="balanced_subsample",
    )
    model.fit(X_train, y_train)

    y_pred = model.predict(X_test)

    metrics = {
        "accuracy": float(accuracy_score(y_test, y_pred)),
        "precision": float(precision_score(y_test, y_pred, zero_division=0)),
        "recall": float(recall_score(y_test, y_pred, zero_division=0)),
        "f1": float(f1_score(y_test, y_pred, zero_division=0)),
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "total_rows": int(len(df)),
        "positive_rate": float(np.mean(y)),
        "feature_columns": feature_columns,
        "feature_importance": {
            col: float(imp) for col, imp in zip(feature_columns, model.feature_importances_)
        },
        "confusion_matrix": confusion_matrix(y_test, y_pred).tolist(),
        "classification_report": classification_report(y_test, y_pred, output_dict=True, zero_division=0),
    }

    model_path = out_dir / f"{prefix}_rf_model.pkl"
    report_path = out_dir / f"{prefix}_model_report.json"

    with open(model_path, "wb") as fh:
        pickle.dump(
            {
                "model": model,
                "feature_columns": feature_columns,
                "random_state": random_state,
            },
            fh,
        )

    with open(report_path, "w", encoding="utf-8") as fh:
        json.dump(metrics, fh, indent=2)

    return {
        "model_trained": True,
        "model_rows": int(len(df)),
        "model_train_rows": int(len(X_train)),
        "model_test_rows": int(len(X_test)),
        "model_accuracy": round(metrics["accuracy"], 6),
        "model_precision": round(metrics["precision"], 6),
        "model_recall": round(metrics["recall"], 6),
        "model_f1": round(metrics["f1"], 6),
        "model_file": str(model_path),
        "model_report_file": str(report_path),
    }


def main() -> None:
    input_path = ROOT / "Data" / "filtered_reads.fastq"
    labels_csv = ROOT / "output_gold_dm6_1k" / "filtered_reads_gold_labels.csv"
    output_dir = ROOT / "web" / "python" / "models"
    features_csv = output_dir / "filtered_reads_read_features.csv"

    reads = load_reads(str(input_path), min_len=30)
    sequences = [seq for _, seq, _ in reads]

    k = 21
    kmer_counts = count_kmers(sequences, k, canonical=True)
    threshold = estimate_error_threshold(kmer_counts, method="valley")

    extract_read_features(
        reads=reads,
        k=k,
        kmer_counts=kmer_counts,
        threshold=threshold,
        output_csv=str(features_csv),
    )

    stats = train_and_evaluate_model(
        features_csv=str(features_csv),
        labels_csv=str(labels_csv),
        output_dir=str(output_dir),
        prefix="filtered_reads",
    )

    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    main()
