import numpy as np


def apply_temperature_scaling(log_probs: np.ndarray, temperature: float) -> np.ndarray:
    """Apply scalar temperature scaling to 1D or 2D log-probability array."""
    temp = max(float(temperature), 1e-6)
    scaled = log_probs / temp
    scaled = scaled - np.max(scaled, axis=-1, keepdims=True)
    probs = np.exp(scaled)
    return np.asarray(probs / np.sum(probs, axis=-1, keepdims=True), dtype=np.float64)
