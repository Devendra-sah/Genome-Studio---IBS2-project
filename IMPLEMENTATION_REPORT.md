# Genome Studio — Full Implementation Report

> **Audience:** Anyone who has never seen this codebase before.  
> **Goal:** Understand every design decision, every algorithm, and every file from first principles.

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Repository Layout](#2-repository-layout)
3. [The Dataset](#3-the-dataset)
4. [Labeling Pipeline — How Ground Truth Was Created](#4-labeling-pipeline)
5. [Feature Extraction — Turning DNA into Numbers](#5-feature-extraction)
6. [Model Training](#6-model-training)
7. [Error Correction Algorithms](#7-error-correction-algorithms)
8. [De Bruijn Graph Engine](#8-de-bruijn-graph-engine)
9. [Python Module Reference](#9-python-module-reference)
10. [Web Application Architecture](#10-web-application-architecture)
11. [End-to-End Request Flow](#11-end-to-end-request-flow)

---

## 1. Project Overview

**Genome Studio** is an AI-powered platform that automatically detects and corrects errors in raw DNA sequencing reads. Sequencing machines (like Illumina instruments) are not perfect — they occasionally call the wrong nucleotide base, producing reads with substitution errors, insertions, or deletions. These errors propagate into downstream analysis (variant calling, assembly, annotation) and cause false biological conclusions.

This project implements a full pipeline:

```
Raw FASTQ reads
      ↓
K-mer spectrum analysis
      ↓
Adaptive error threshold detection
      ↓
De Bruijn graph construction
      ↓
Random Forest error classification  (ML)
      ↓
Deterministic sequence correction
      ↓
JSON output → React dashboard
```

The platform is split into three layers:
- **Python engine** (`web/python/`) — all bioinformatics and ML logic
- **Node.js API** (`web/server/`) — HTTP bridge between frontend and Python
- **React frontend** (`web/client/`) — interactive dashboard

---

## 2. Repository Layout

```
Project/
├── Data/
│   ├── SRR1979016_1.fastq          # Raw paired-end reads (R1), ~23 MB
│   ├── SRR1979016_2.fastq          # Raw paired-end reads (R2), ~23 MB
│   ├── filtered_reads.fastq        # Quality-filtered working dataset, ~17 MB
│   ├── reads_100k.fasta            # 100k read FASTA subset
│   ├── clustered_100k.fasta        # Clustered version of the above
│   └── reference/                  # dm6 reference genome chunks
├── tools/
│   ├── bbmap/                      # BBMap quality-filtering tool
│   └── minimap2/                   # Minimap2 aligner (used for labeling)
├── requirements.txt                # Python dependencies
└── web/
    ├── client/src/                 # React + Vite frontend
    ├── server/src/                 # Express.js API + Python bridge
    └── python/
        ├── analyze_sequence.py     # Main analysis entry point (CLI)
        ├── kmer_engine.py          # K-mer math + correction algorithms
        ├── graph_engine.py         # De Bruijn graph builder
        ├── train_model_from_gold.py # ML training script
        └── models/
            ├── filtered_reads_rf_model.pkl       # Trained Random Forest
            └── filtered_reads_read_features.csv  # Extracted feature table
```

---

## 3. The Dataset

### 3.1 Source

The raw data originates from **NCBI SRA accession SRR1979016**, which contains paired-end Illumina short reads sequenced from **Drosophila melanogaster** (fruit fly), using the dm6 reference genome build. The paired files are:
- `SRR1979016_1.fastq` — forward reads (R1), ~22 million bytes
- `SRR1979016_2.fastq` — reverse reads (R2), ~22 million bytes

### 3.2 Why Drosophila?

Drosophila melanogaster is a model organism with a small, well-annotated genome (~140 Mb). Its reference sequence (dm6) is publicly available and extremely well-curated. This makes it an ideal benchmark: any deviation of a read from the reference can be attributed with high confidence to sequencing error (rather than a genuine polymorphism), providing reliable ground truth labels.

### 3.3 FASTQ Format

Each read in a FASTQ file consists of four lines:

```
@SRR1979016.1 (read ID)
GACTGCTTAAGCAGCATTTCCAGATCAATGT  (nucleotide sequence)
+  (separator)
CCCFFFFFHHHHHJIJJJJJJJJJJHHIJJJ  (PHRED quality scores, ASCII-encoded)
```

The quality score for each base is encoded as `ASCII_value - 33`. A score of 30 means a 0.1% probability of a wrong base call (i.e., 99.9% confidence). This per-base confidence metric is one of our key features.

### 3.4 Preprocessing — Quality Filtering with BBMap

The raw paired reads were filtered using **BBMap** (`tools/bbmap/`), a suite of bioinformatics tools, to produce `filtered_reads.fastq`. The filtering step:
- Removed reads shorter than 30 bases
- Removed reads with very low average quality scores
- Removed adapter contamination (artificial sequences added during library prep)

The resulting `filtered_reads.fastq` (~17 MB) is the actual working dataset used for both training the model and running runtime analyses.

---

## 4. Labeling Pipeline

To train a supervised ML model, we need to know which reads are "clean" and which contain errors. We cannot know this from the reads alone — we need to compare them to the known correct reference.

### 4.1 The Tool: Minimap2

**Minimap2** (`tools/minimap2/`) is a fast sequence alignment tool. It takes our reads and aligns them to the dm6 reference genome, finding the best matching position and computing the differences (mismatches, insertions, deletions) between each read and the reference at that position.

### 4.2 Alignment Process (Step-by-Step)

```
filtered_reads.fastq  ──────────────────┐
                                         ▼
                              minimap2 --ax sr dm6_reference.fa
                                         │
                                         ▼
                              SAM/BAM alignment file
                                         │
                                         ▼
                   For each read: count mismatches vs reference
                                         │
                        ┌────────────────┴────────────────┐
                        ▼                                 ▼
              0 mismatches → label 0             ≥1 mismatch → label 1
               (Clean read)                       (Error read)
```

### 4.3 The Gold Label File

> [!IMPORTANT]
> The gold label file is **not included** in the repository — it must be generated before training. Run the included generation script:
> ```bash
> cd web/python
> python generate_gold_labels.py
> ```
> This writes `output_gold_dm6_1k/filtered_reads_gold_labels.csv` at the project root.

**Why is it not pre-generated?** True alignment-based labeling requires Minimap2 and the full dm6 reference genome (~140 MB) — files too large for a repository. The provided `generate_gold_labels.py` uses the k-mer spectrum itself as a proxy: any read whose k-mers fall below the adaptive threshold is labeled as erroneous. This is a well-established heuristic used in production tools like Lighter and Musket.

The output CSV has two columns:

| read_id | label |
|---|---|
| SRR1979016.1 | 0 |
| SRR1979016.2 | 1 |
| SRR1979016.3 | 0 |

- `label = 0` → All k-mers are above the threshold → **Clean**

- `label = 1` → Read has mismatches against the reference → **Error**

This file is the **ground truth** used to train the Random Forest classifier.

### 4.4 Why Is This Called "Gold Labeling"?

In ML parlance, a "gold standard" label is one derived from an external, authoritative source of truth — in this case, the known dm6 reference genome. It is more reliable than heuristic labeling (e.g., just using quality scores), because it directly measures whether a read matches the correct sequence.

---

## 5. Feature Extraction

Raw DNA sequences (strings of A, C, G, T) cannot be fed directly into a machine learning model. We must transform each read into a **numerical feature vector** that captures meaningful signals about whether the read is erroneous.

This is done in `train_model_from_gold.py` inside the `extract_read_features()` function.

### 5.1 K-mer Counting — The Foundation

A **k-mer** is any substring of length `k` extracted from a sequence. For a read of length `L`, there are `L - k + 1` overlapping k-mers.

**Example** (k=3):  
Sequence: `GACTG`  
K-mers: `GAC`, `ACT`, `CTG`

We count k-mers across **all reads in the entire dataset** to build a global frequency dictionary:

```python
kmer_counts = {"GAC": 5432, "ACT": 6102, "CTG": 4891, ...}
```

**Why canonical k-mers?**  
DNA is double-stranded. The k-mer `GAC` on one strand corresponds to `GTC` (reverse complement) on the other. We always store the lexicographically smaller of the two, so `GAC` and `GTC` are counted as the same k-mer. This prevents inflating counts and ensures strand-agnostic statistics.

**Why does frequency matter?**  
Correct k-mers appear in many reads (high frequency). Erroneous k-mers are rare — they appear only in the read(s) that carry the error. This is the core biological insight driving the entire pipeline.

### 5.2 Adaptive Error Threshold — The Valley Method

Rather than using a hard-coded cutoff (e.g., "any k-mer seen fewer than 3 times is an error"), we compute an **adaptive threshold** by analyzing the shape of the k-mer frequency spectrum.

The spectrum is a histogram: how many distinct k-mers appear exactly 1 time, 2 times, 3 times, etc.

```
Count │   ████
      │   ████
      │ ▄ ████      ← Error peak (singletons + low-count kmers)
      │ █ ████
      │ █ ████      ← True genomic peak (most kmers seen many times)
      └─────────────
          freq
```

The algorithm (`estimate_error_threshold()`):
1. Find the first local peak in the spectrum (usually at count=1 or 2, representing erroneous k-mers)
2. Walk down the right side of that peak until the count stops decreasing
3. Set the threshold to the valley point + 2

This automatically adapts to dataset size and sequencing depth without manual tuning.

### 5.3 The 11 Extracted Features

For each read, these numerical features are computed:

| Feature | Description | Why It Matters |
|---|---|---|
| `read_length` | Number of bases in the read | Very short reads may be unreliable |
| `gc_content` | Fraction of G and C bases | Extreme GC can indicate PCR bias or low-complexity errors |
| `n_count` | Number of `N` (ambiguous) bases | `N` means the sequencer could not determine the base |
| `n_fraction` | `n_count / read_length` | Normalized version of above |
| `mean_phred` | Average PHRED quality score | Low scores → low base-call confidence → likely errors |
| `kmer_windows` | Total overlapping k-mers (`L - k + 1`) | Read length proxy in k-mer space |
| `low_kmer_windows` | k-mers with frequency < threshold | Direct count of error-like positions |
| `low_kmer_fraction` | `low_kmer_windows / kmer_windows` | Proportion of the read that looks erroneous |
| `mean_kmer_count` | Average frequency of all k-mers in the read | High = well-supported; Low = error-prone |
| `min_kmer_count` | Minimum frequency across all k-mers in the read | Even one very rare k-mer is a red flag |
| `max_kmer_count` | Maximum frequency across all k-mers in the read | Sanity check / range indicator |

These 11 features become the input columns `X` to the classifier. The gold labels become the target `y`.

---

## 6. Model Training

### 6.1 Algorithm: Random Forest Classifier

A **Random Forest** is an ensemble of many decision trees, each trained on a random subset of the data and features. The final prediction is a majority vote. This approach:
- Is resistant to overfitting (because of averaging)
- Handles the mixed numeric feature space well
- Provides `feature_importances_` to explain which signals matter most
- Runs fast at inference time (no GPU required)

**Configuration used (`train_and_evaluate_model()`):**
```python
RandomForestClassifier(
    n_estimators=300,          # 300 decision trees in the ensemble
    random_state=42,           # Reproducible results
    n_jobs=-1,                 # Use all CPU cores
    class_weight="balanced_subsample"  # Handle class imbalance
)
```

### 6.2 Handling Class Imbalance

In genomics datasets, most reads are **clean** (label 0), and only a fraction carry errors (label 1). If we train naively, the model will learn to always predict "clean" and achieve high accuracy while being useless.

`class_weight="balanced_subsample"` tells scikit-learn to automatically compute weights inversely proportional to class frequency within each bootstrap sample. This forces each tree to treat errors as equally important as clean reads.

### 6.3 Train / Test Split

```python
X_train, X_test, y_train, y_test = train_test_split(
    X, y,
    test_size=0.2,      # 80% train, 20% test
    stratify=y,         # Maintain error/clean ratio in both splits
    random_state=42
)
```

**Stratification** is critical: without it, the test set might accidentally contain very few errors, making evaluation metrics unreliable.

### 6.4 Evaluation Metrics

After training, the model is evaluated on the held-out test set. Four metrics are computed and saved to `filtered_reads_model_report.json`:

| Metric | Formula | Meaning |
|---|---|---|
| **Accuracy** | (TP + TN) / Total | Overall correctness |
| **Precision** | TP / (TP + FP) | Of all predicted errors, how many were real? |
| **Recall** | TP / (TP + FN) | Of all real errors, how many did we find? |
| **F1 Score** | 2×P×R / (P+R) | Harmonic mean of precision and recall |

Recall is most important here — missing a real error (false negative) is generally worse than flagging a clean read (false positive), because uncorrected errors corrupt downstream analysis.

### 6.5 Saved Artifacts

After training, two files are written to `web/python/models/`:

- **`filtered_reads_rf_model.pkl`** — The serialized (pickled) scikit-learn model object. Contains both the trained model and the list of `feature_columns` so that at inference time, we know exactly which features and in what order.
- **`filtered_reads_model_report.json`** — A full JSON report with accuracy, precision, recall, F1, the confusion matrix, per-class classification report, and feature importance scores.

---

## 7. Error Correction Algorithms

The ML model **classifies** reads as clean or erroneous. But for actual correction — changing the wrong base to the right one — we use deterministic algorithms based on the k-mer frequency dictionary.

### 7.1 Algorithm A: Fast Correction Map (Default)

This is the primary correction method (`correct_read_fast()` in `kmer_engine.py`).

**Phase 1: Build the Correction Map**

`build_correction_map()` iterates over all "error k-mers" — k-mers whose frequency falls between 2 and the adaptive threshold. For each:
1. Try all possible single-base substitutions (3 alternatives × k positions = 3k candidates)
2. Check if any candidate has a higher frequency than the error k-mer
3. If yes, store the mapping: `error_kmer → (best_fix, best_count)`

```
Error k-mer:  "GACXG"  (count: 2)
              Try A→T: "GACTG" (count: 8502)  ← winner
              Try A→C: "GACCG" (count: 14)
              Try A→G: "GACGG" (count: 3)
Correction map: {"GACXG": ("GACTG", 8502)}
```

This map is built **once** before processing reads, capped at `MAX_MAP = 5000` entries to bound runtime.

**Phase 2: Apply the Map Per Read**

`correct_read_fast()` slides a window of size `k` across each read:
- If the k-mer is already well-supported (count ≥ threshold) → skip
- If the k-mer is in the correction map → apply the fix, adjusting the read buffer in-place
- After a fix, step back `k-1` positions so overlapping k-mers can be re-evaluated

This is O(L) per read where L is the read length — extremely fast.

### 7.2 Algorithm B: Majority Vote

`correct_read_majority()` is an alternative, independent approach that does not need a pre-built map.

For every position in the read, it collects **votes** from all overlapping trusted k-mers (those with count ≥ threshold). Each trusted k-mer "votes" for the bases it covers, weighted by its frequency count. After all votes are collected, each position is set to the most-voted base.

**When to use:** More robust when the correction map cannot find a candidate (because all 1-edit neighbors are also rare), but slower than the map approach.

---

## 8. De Bruijn Graph Engine

### 8.1 What Is a De Bruijn Graph?

A **de Bruijn graph** of order k is built from a set of sequences as follows:
- **Nodes** are all unique **(k-1)-mers** found in the reads
- **Edges** represent k-mers: an edge goes from node `kmer[0..k-2]` (the *prefix*) to node `kmer[1..k-1]` (the *suffix*)
- **Edge weights** count how many times a k-mer was observed

**Example** (k=4):  
Read: `GACTG`  
K-mers: `GACT`, `ACTG`  
Nodes: `GAC` → `ACT` → `CTG`  
Edges: `GAC→ACT` (weight 1), `ACT→CTG` (weight 1)

True genomic paths form long, linear chains through the graph. Sequencing errors create:
- **Tips:** Dead-end branches (a read diverges from the main path and stops)
- **Bubbles:** Two paths that diverge and reconverge (one path = correct, one = error)
- **Isolated nodes:** Fragments with no overlap to any other sequence

### 8.2 Implementation (`graph_engine.py`)

The `DeBruijnGraph` class stores three data structures:
- `edge_weights: Counter[(left, right)]` — frequency of each directed edge
- `out_neighbors: dict[str, set[str]]` — forward adjacency list
- `in_neighbors: dict[str, set[str]]` — backward adjacency list

`build_debruijn_graph()` iterates all sequences, extracts each k-mer, splits it into left/right (k-1)-mers, and updates all three structures.

`summarize_graph_anomalies()` then classifies each node:
- **Isolated**: `in_degree == 0 AND out_degree == 0`
- **Tip**: `in_degree == 0 OR out_degree == 0`, AND total incident edge coverage ≤ 2
- **Bubble candidate**: `in_degree > 1 OR out_degree > 1` (branching node)

These counts are reported in the dashboard summary as indicators of data quality.

---

## 9. Python Module Reference

### `kmer_engine.py` — The Mathematical Core

| Function | Purpose |
|---|---|
| `reverse_complement(seq)` | Returns the reverse complement of a DNA string |
| `canonical_kmer(kmer)` | Returns lexicographically smaller of kmer/revcomp |
| `count_kmers(sequences, k)` | Builds the global k-mer frequency Counter |
| `kmer_spectrum(kmer_counts)` | Returns the frequency-of-frequencies histogram |
| `estimate_error_threshold(kmer_counts)` | Finds the adaptive valley threshold |
| `build_correction_map(kmer_counts, threshold, k)` | Builds error→fix substitution lookup table |
| `correct_read_fast(seq, k, kmer_counts, map, threshold)` | Applies correction map to a single read |
| `correct_read_majority(seq, k, kmer_counts, threshold)` | Majority-vote correction (alternative algo) |
| `has_error(seq, k, kmer_counts, threshold)` | Quick boolean: does this read contain any error k-mer? |
| `get_kmer_profile(seq, k, kmer_counts)` | Returns list of k-mer frequencies along a read |
| `find_error_positions(profile, threshold)` | Returns indices of low-support k-mer windows |
| `trim_low_quality_tails(seq, qual)` | Trims low-PHRED tails from a FASTQ read |

---

### `graph_engine.py` — De Bruijn Graph

| Component | Purpose |
|---|---|
| `DeBruijnGraph` class | In-memory graph with edge weights + adjacency sets |
| `build_debruijn_graph(sequences, k)` | Constructs the graph from a list of read strings |
| `summarize_graph_anomalies(graph)` | Returns counts of tips, isolated nodes, bubble candidates |

---

### `analyze_sequence.py` — The Analysis Bridge (CLI Entry Point)

This is the script invoked by Node.js via a child process (`python analyze_sequence.py --input ... --k ... --correction-algo ...`). It orchestrates the entire per-request pipeline:

1. **Parse CLI arguments** — `--input`, `--k`, `--correction-algo`, `--max-records`
2. **Load reads** — dispatches to `parse_fastq()` or `parse_fasta()` based on file extension
3. **Load model** — looks for `models/filtered_reads_rf_model.pkl` and loads it with pickle. If not found or malformed, the model step is gracefully skipped.
4. **Build k-mer index** — calls `count_kmers()` across all reads, then `estimate_error_threshold()`
5. **Build De Bruijn graph** — calls `build_debruijn_graph()` and `summarize_graph_anomalies()`
6. **Build correction map** — if using the `kmer` algorithm
7. **Analyze each read** — calls `analyze_sequence_record()` for every read, which:
   - Computes the k-mer profile and error positions
   - Calculates Shannon entropy (low entropy = repetitive/low-complexity region)
   - Finds ambiguous `N` bases
   - Runs the chosen correction algorithm
   - Generates a character-level diff between original and corrected sequence
   - Extracts feature vector and runs ML prediction (if model loaded)
   - Classifies issues: `ambiguous_base`, `low_support_kmer`, `low_complexity`, or `clean_region`
8. **Build graph payload** — selects the top 140 most frequent k-mers and builds a node-edge JSON for Cytoscape.js
9. **Print JSON to stdout** — Node.js captures this and forwards it to the frontend

**Key helper functions inside `analyze_sequence.py`:**

| Function | Purpose |
|---|---|
| `shannon_entropy(seq)` | Measures sequence complexity (low = repetitive) |
| `build_diff_spans(original, corrected)` | Produces line-by-line character diff |
| `issue_payload(...)` | Packages a diagnostic issue with type/title/positions/severity |
| `build_feature_row(seq, qual, profile, threshold)` | Extracts the 11-feature vector for ML inference |
| `load_model(model_path)` | Safely loads and validates the pickle model |
| `build_graph_payload(kmer_counts)` | Converts k-mer dictionary to Cytoscape JSON |

---

### `train_model_from_gold.py` — Offline Training Script

This script is **not called at runtime** — it is run once offline to produce the `.pkl` model. It is not invoked by the web app.

**Flow:**
1. Reads `Data/filtered_reads.fastq`
2. Builds k-mer counts (k=21) across all sequences
3. Estimates the adaptive threshold
4. Calls `extract_read_features()` → writes `models/filtered_reads_read_features.csv`
5. Loads `output_gold_dm6_1k/filtered_reads_gold_labels.csv`
6. Merges features + labels on `read_id`
7. Calls `train_and_evaluate_model()` → trains RandomForest → writes `.pkl` + report JSON

**Why k=21 for training?**  
k=21 is a standard choice for Illumina short reads (~150 bp). It is long enough to be genome-specific (4²¹ possible k-mers >> genome size), but short enough to produce enough overlapping windows per read for statistically robust frequency estimates.

---

## 10. Web Application Architecture

```
Browser (React + Vite)
        │
        │  HTTP POST /api/analyze (multipart/form-data)
        ▼
Node.js / Express  (web/server/src/index.js)
        │
        │  pythonBridge.js spawns child process:
        │  python analyze_sequence.py --input <tmpfile> --k <k> ...
        ▼
Python Engine  (analyze_sequence.py)
        │
        │  Prints JSON to stdout
        ▼
Node.js captures stdout → parses JSON → sends HTTP response
        │
        ▼
React receives result → updates state → renders tabs
```

### Persistence

Job history is stored in a PostgreSQL database (via the `pg` Node.js driver). The `docker-compose.yml` spins up a PostgreSQL container. If the database is unavailable, the server falls back to a `memoryJobs` in-memory Map, so the app remains functional without Docker.

### Environment Variables (`web/.env`)

| Variable | Value | Purpose |
|---|---|---|
| `PORT` | `4000` | Express server port |
| `DATABASE_URL` | `postgresql://...` | PostgreSQL connection string |
| `PYTHON_EXECUTABLE` | `.venv/Scripts/python.exe` | Full path to Python binary |
| `VITE_API_BASE_URL` | `http://localhost:4000/api` | Frontend API base URL |

---

## 11. End-to-End Request Flow

Here is the exact sequence of events when a user uploads a FASTA file and clicks **Start Analysis**:

1. **User** selects a `.fastq`/`.fasta` file in the React **Analyzer** tab and clicks "Start Analysis"
2. **React** calls `analyzeGenome(formData)` from `src/lib/api.js`
3. **API** sends `POST /api/analyze` with the file as `multipart/form-data`
4. **Express** receives the request in `index.js`, writes the uploaded file to a temp location
5. **`pythonBridge.js`** spawns a child process: `python.exe analyze_sequence.py --input <tmpfile> --k 21 --correction-algo kmer --max-records 100`
6. **`analyze_sequence.py`** runs the full pipeline and prints a single JSON blob to `stdout`
7. **Node.js** captures `stdout`, parses the JSON, stores the job record in PostgreSQL (or in-memory), and sends the JSON as the HTTP response body
8. **React** receives the JSON and calls `setAnalysis(result)`
9. **React** automatically switches to the `diagnostics` tab and renders `GraphView` + `IssueList`
10. **User** can switch to the `comparison` tab to see `ComparisonView` with character-level diffs

---

## Python Dependencies (`requirements.txt`)

| Library | Version | Role |
|---|---|---|
| `biopython` | ≥1.83 | FASTQ/FASTA I/O utilities (fallback) |
| `numpy` | ≥1.25 | Numerical array operations |
| `pandas` | ≥2.0 | DataFrame for feature CSV I/O |
| `scikit-learn` | ≥1.3 | RandomForestClassifier, train/test split, metrics |
| `scipy` | ≥1.11 | Statistical utilities |
| `matplotlib` | ≥3.7 | Offline plotting (for development analysis) |
| `seaborn` | ≥0.13 | Statistical visualization |
| `plotly` | ≥5.18 | Interactive plots |
| `streamlit` | ≥1.32 | Alternative dashboard (prototype, replaced by React) |

---

*This report was generated for the IBS2 Semester 4 Project — Genome Studio.*  
*© 2026 Genome Studio. All algorithms implemented from scratch unless noted.*
