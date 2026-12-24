from typing import List, Tuple

import numpy as np
import pandas as pd

from step05_haversine_filter import compute_geo_features, haversine_km_vectorized


def compute_candidate_geo(
    candidates: List[dict],
    job_lat: float,
    job_lon: float,
    offered_wage: float,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    cand_df = pd.DataFrame([
        {
            "worker_id": c["worker_id"],
            "trade": c["primary_trade"],
            "lat": c["lat"],
            "lon": c["lon"],
            "offered_wage": offered_wage,
        }
        for c in candidates
    ])
    geo_df = compute_geo_features(cand_df, worker_lat=job_lat, worker_lon=job_lon)
    dists = geo_df["distance_km"].to_numpy(dtype=np.float64)
    commutes = geo_df["est_commute_min"].to_numpy(dtype=np.float64)
    wpk = geo_df["wage_per_km"].to_numpy(dtype=np.float64)
    return dists, commutes, wpk


def haversine_distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    return float(haversine_km_vectorized(np.array(lat1), np.array(lon1), np.array(lat2), np.array(lon2)))
