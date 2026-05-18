"""
kmer_engine.py  -  Fast K-mer Engine (production version)
Automatic Error Correction in Genome Reads

Speed strategy:
    1. count_kmers   - pure Python Counter, fast for up to 50k reads
    2. correction_map - skip singleton k-mers (cnt==1), cap search at 2000 error k-mers
                                            (they all look the same - sequencing artefacts), use only the
                      most-frequent error k-mers for the map
    3. per-read correction - O(read_len) map lookups only
"""

from __future__ import annotations
from collections import Counter

_COMP = str.maketrans("ACGTNacgtn", "TGCANtgcan")
BASES = ("A", "C", "G", "T")


# ─────────────────────────────────────────────────────────────────────────────
#  Strand utilities
# ─────────────────────────────────────────────────────────────────────────────
def reverse_complement(seq: str) -> str:
    return seq.translate(_COMP)[::-1]


def canonical_kmer(kmer: str) -> str:
    rc = kmer.translate(_COMP)[::-1]
    return kmer if kmer <= rc else rc


# ─────────────────────────────────────────────────────────────────────────────
#  K-mer counting
# ─────────────────────────────────────────────────────────────────────────────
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


# ─────────────────────────────────────────────────────────────────────────────
#  Spectrum & threshold
# ─────────────────────────────────────────────────────────────────────────────
def kmer_spectrum(kmer_counts: Counter) -> dict:
    fs = Counter(kmer_counts.values())
    mults = sorted(fs.keys())
    return {
        "multiplicities": mults,
        "spectrum_counts": [fs[m] for m in mults],
        "freq_spectrum": fs,
    }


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


# ─────────────────────────────────────────────────────────────────────────────
#  Build correction map  (smart version)
#
#  Only attempt substitution search for k-mers that:
#    - are above multiplicity-1  (singletons have no correctable neighbours)
#    - have 2 <= cnt < threshold   (the useful error zone)
#    - up to MAX_MAP entries (cap to keep build time < 5s)
# ─────────────────────────────────────────────────────────────────────────────
MAX_MAP = 5_000   # maximum number of error k-mers to look up corrections for


def build_correction_map(kmer_counts: Counter, threshold: int, k: int) -> dict:
    """
    Returns: {error_canonical_kmer: (best_alt_kmer_str, best_count)}
    Only non-singleton error k-mers are searched.
    """
    trans = _COMP
    correction_map: dict = {}

    # Collect non-singleton error k-mers, sorted by count desc (most "recoverable" first)
    candidates = [
        (km, cnt) for km, cnt in kmer_counts.items()
        if cnt >= 2 and cnt < threshold
    ]
    # If nothing above singleton, fall back to all error k-mers up to cap
    if not candidates:
        candidates = [
            (km, cnt) for km, cnt in kmer_counts.items()
            if cnt < threshold
        ]
    candidates.sort(key=lambda x: x[1], reverse=True)
    candidates = candidates[:MAX_MAP]

    for kmer, cnt in candidates:
        best_cnt = cnt
        best_fix = None
        kl = list(kmer)
        for pos in range(k):
            orig = kl[pos]
            for base in BASES:
                if base == orig:
                    continue
                kl[pos] = base
                alt = "".join(kl)
                rc = alt.translate(trans)[::-1]
                ck = alt if alt <= rc else rc
                c = kmer_counts.get(ck, 0)
                if c > best_cnt:
                    best_cnt = c
                    best_fix = alt
                kl[pos] = orig
        if best_fix is not None:
            correction_map[kmer] = (best_fix, best_cnt)

    return correction_map


# ─────────────────────────────────────────────────────────────────────────────
#  Per-read correction using map  (O(read_len) per read)
# ─────────────────────────────────────────────────────────────────────────────
def correct_read_fast(seq: str, k: int, kmer_counts: Counter,
                      correction_map: dict, threshold: int) -> tuple[str, int]:
    trans = _COMP
    seq = seq.upper()
    buf = list(seq)
    corrections = 0
    get_cm = correction_map.get
    get_kc = kmer_counts.get
    n = len(buf)
    i = 0
    while i <= n - k:
        km = "".join(buf[i : i + k])
        if "N" in km:
            i += 1
            continue
        rc = km.translate(trans)[::-1]
        ck = km if km <= rc else rc
        if get_kc(ck, 0) >= threshold:
            i += 1
            continue
        entry = get_cm(ck)
        if entry is None:
            i += 1
            continue
        fixed_km, _ = entry
        changed = False
        for j in range(k):
            if j < len(fixed_km) and fixed_km[j] != buf[i + j]:
                buf[i + j] = fixed_km[j]
                changed = True
        if changed:
            corrections += 1
            i = max(0, i - k + 1)
        else:
            i += 1
    return "".join(buf), corrections


# ─────────────────────────────────────────────────────────────────────────────
#  Majority-vote (alternative algorithm)
# ─────────────────────────────────────────────────────────────────────────────
def correct_read_majority(seq: str, k: int, kmer_counts: Counter,
                           threshold: int) -> tuple[str, int]:
    trans = _COMP
    seq = seq.upper()
    n = len(seq)
    corrections = 0
    votes: list[Counter] = [Counter() for _ in range(n)]
    get = kmer_counts.get
    for i in range(n - k + 1):
        km = seq[i : i + k]
        if "N" in km:
            continue
        rc = km.translate(trans)[::-1]
        ck = km if km <= rc else rc
        cnt = get(ck, 0)
        if cnt < threshold:
            continue
        for j, base in enumerate(km):
            votes[i + j][base] += cnt
    buf = list(seq)
    for pos in range(n):
        if not votes[pos]:
            continue
        maj = votes[pos].most_common(1)[0][0]
        if maj != buf[pos]:
            buf[pos] = maj
            corrections += 1
    return "".join(buf), corrections


# ─────────────────────────────────────────────────────────────────────────────
#  Utilities
# ─────────────────────────────────────────────────────────────────────────────
def has_error(seq: str, k: int, kmer_counts: Counter, threshold: int) -> bool:
    trans = _COMP
    seq = seq.upper()
    get = kmer_counts.get
    for i in range(len(seq) - k + 1):
        km = seq[i : i + k]
        if "N" in km:
            continue
        rc = km.translate(trans)[::-1]
        ck = km if km <= rc else rc
        if get(ck, 0) < threshold:
            return True
    return False


def get_kmer_profile(seq: str, k: int, kmer_counts: Counter,
                     canonical: bool = True) -> list[int]:
    profile = []
    seq = seq.upper()
    trans = _COMP
    get = kmer_counts.get
    for i in range(len(seq) - k + 1):
        km = seq[i : i + k]
        if "N" in km:
            profile.append(0)
            continue
        if canonical:
            rc = km.translate(trans)[::-1]
            km = km if km <= rc else rc
        profile.append(get(km, 0))
    return profile


def find_error_positions(profile: list[int], threshold: int) -> list[int]:
    return [i for i, c in enumerate(profile) if c < threshold]


def trim_low_quality_tails(seq: str, qual: str, min_q: int = 20,
                            window: int = 4) -> tuple[str, str]:
    if len(seq) <= window:
        return seq, qual
    qs = [ord(c) - 33 for c in qual]
    L = len(qs)
    left = 0
    while left + window <= L:
        if sum(qs[left : left + window]) / window >= min_q:
            break
        left += 1
    right = L
    while right - window >= left:
        if sum(qs[right - window : right]) / window >= min_q:
            break
        right -= 1
    return seq[left:right], qual[left:right]


# Legacy alias
def correct_read_kmer(seq: str, k: int, kmer_counts: Counter,
                      threshold: int, canonical: bool = True) -> tuple[str, int]:
    cm = build_correction_map(
        Counter({canonical_kmer(seq.upper()[i:i+k]): kmer_counts.get(canonical_kmer(seq.upper()[i:i+k]), 0)
                 for i in range(len(seq)-k+1) if "N" not in seq.upper()[i:i+k]}),
        threshold, k
    )
    return correct_read_fast(seq, k, kmer_counts, cm, threshold)
