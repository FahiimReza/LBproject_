# dataset_loader.py
import glob
import hashlib
from pathlib import Path
from typing import Optional
import pandas as pd

from trade_taxonomy import TRADES, TRADE_TO_ID, canonical_trade, normalize_text

BASE_DIR = Path(__file__).resolve().parent


def compute_file_sha256(path: Path, chunk_size: int = 8 * 1024 * 1024) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while True:
            chunk = f.read(chunk_size)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def load_2m_full(
    csv_name: str = "dhaka_trade_dataset_2m_full.csv",
    sample_per_group: Optional[int] = None,
    random_state: int = 42,
) -> pd.DataFrame:
    full_path = BASE_DIR / csv_name
    if not full_path.exists():
        raise FileNotFoundError(f"Expected dataset at {full_path}")

    df = pd.read_csv(full_path)

    # Attach row-aligned metadata by position when template_group_id is not in the main CSV
    if "template_group_id" not in df.columns:
        meta_files = sorted(glob.glob(str(BASE_DIR / "dhaka_trade_dataset_2m_part*of4_meta.csv")))
        if not meta_files:
            raise FileNotFoundError("Missing row-aligned *_meta.csv files required for group-aware splitting.")
        meta_df = pd.concat(
            [
                pd.read_csv(m, usecols=["row_id", "template_group_id", "lang", "is_hard_negative"])
                for m in meta_files
            ],
            ignore_index=True,
        )
        if len(meta_df) != len(df):
            raise ValueError(
                f"Row count mismatch between {csv_name} ({len(df):,}) and meta sidecars ({len(meta_df):,})."
            )
        if "row_id" in df.columns:
            # Safe merge when row_id actually exists in the main CSV
            meta_df = meta_df.drop_duplicates(subset=["row_id"])
            df = df.merge(meta_df, on="row_id", how="left")
        else:
            # Positional join matching README_splits.md
            for col in ["row_id", "template_group_id", "lang", "is_hard_negative"]:
                df[col] = meta_df[col].to_numpy()

    assert df["template_group_id"].notna().all(), "Null template_group_id values detected after meta join."

    # Optional stratified-by-group downsampling to fit comfortably in 16 GB RAM
    if sample_per_group is not None and sample_per_group > 0:
        import numpy as np
        df = (
            df.assign(_rand=np.random.default_rng(random_state).random(len(df)))
            .sort_values("_rand")
            .groupby("template_group_id", sort=False)
            .head(sample_per_group)
            .drop(columns=["_rand"])
            .reset_index(drop=True)
        )

    # Drop empty texts/labels if any exist
    df = df.dropna(subset=["raw_text", "trade"]).copy()
    df["raw_text"] = df["raw_text"].astype(str)
    df["trade"] = df["trade"].map(canonical_trade)
    df["norm_text"] = df["raw_text"].map(normalize_text)
    df = df[df["norm_text"].str.len() > 0].copy()

    df["template_group"] = df["template_group_id"].astype(str)
    assert df["template_group"].notna().all(), "Null template_group values detected."

    # Deduplicate on normalized text to prevent exact/near-duplicate leakage
    df = df.drop_duplicates(subset=["norm_text"]).reset_index(drop=True)
    df["label_id"] = df["trade"].map(TRADE_TO_ID)

    missing_trades = set(TRADES) - set(df["trade"].unique())
    if missing_trades:
        raise ValueError(f"Missing trades after loading/dedup: {sorted(missing_trades)}")

    return df


if __name__ == "__main__":
    loaded = load_2m_full()
    print(f"Loaded {len(loaded):,} unique rows across {loaded['trade'].nunique()} trades and {loaded['template_group'].nunique()} template groups.")
    print(loaded["trade"].value_counts())
