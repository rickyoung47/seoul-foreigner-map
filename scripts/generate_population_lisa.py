"""Precompute page 1 Local Moran's I high-high hotspots for all 24 hours."""

from __future__ import annotations

import json
import math
import random
import re
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "data" / "population-grid.json"
DESTINATION = ROOT / "data" / "population-lisa-hotspots.json"
CELL_SIZE = 25
PERMUTATIONS = 499
P_THRESHOLD = 0.05
CELL_PATTERN = re.compile(r"^.{2}(\d{4})(\d{4})$", re.UNICODE)
NEIGHBOR_OFFSETS = tuple(
    (dx, dy)
    for dx in (-CELL_SIZE, 0, CELL_SIZE)
    for dy in (-CELL_SIZE, 0, CELL_SIZE)
    if dx != 0 or dy != 0
)


def load_cells():
    data = json.loads(SOURCE.read_text(encoding="utf-8"))
    cells = []
    for cell_id, values in data.get("cells", {}).items():
        match = CELL_PATTERN.fullmatch(cell_id)
        if match and isinstance(values, list) and len(values) == 24:
            cells.append((cell_id, int(match.group(1)), int(match.group(2)), values))
    by_position = {(x, y): index for index, (_, x, y, _) in enumerate(cells)}
    neighbors = []
    for _, x, y, _ in cells:
        neighbors.append(
            [
                by_position[(x + dx, y + dy)]
                for dx, dy in NEIGHBOR_OFFSETS
                if (x + dx, y + dy) in by_position
            ]
        )
    return data, cells, neighbors


def hourly_hotspots(cells, neighbors, hour):
    values = [float(cell[3][hour]) for cell in cells]
    mean = sum(values) / len(values)
    variance = sum((value - mean) ** 2 for value in values) / len(values)
    standard_deviation = math.sqrt(variance)
    if standard_deviation == 0:
        return []
    z_scores = [(value - mean) / standard_deviation for value in values]
    randomizer = random.Random(20261213 + hour * 1009)
    population_indices = range(len(cells) - 1)
    hotspots = []

    for index, adjacent in enumerate(neighbors):
        zi = z_scores[index]
        if zi <= 0 or not adjacent:
            continue
        observed_lag = sum(z_scores[neighbor] for neighbor in adjacent) / len(adjacent)
        if observed_lag <= 0:
            continue

        exceedances = 0
        degree = len(adjacent)
        for _ in range(PERMUTATIONS):
            selected = randomizer.sample(population_indices, degree)
            lag = 0.0
            for sampled_index in selected:
                if sampled_index >= index:
                    sampled_index += 1
                lag += z_scores[sampled_index]
            if lag / degree >= observed_lag:
                exceedances += 1

        pseudo_p = (exceedances + 1) / (PERMUTATIONS + 1)
        if pseudo_p <= P_THRESHOLD:
            hotspots.append(cells[index][0])
    return hotspots


def main():
    population_data, cells, neighbors = load_cells()
    hours = {
        str(hour): hourly_hotspots(cells, neighbors, hour)
        for hour in range(24)
    }
    result = {
        "method": "Local Moran's I (row-standardized queen contiguity), conditional randomization high-high clusters",
        "neighborhood": "8 adjacent 250 m cells",
        "permutations": PERMUTATIONS,
        "pseudoPThreshold": P_THRESHOLD,
        "populationLatestDate": population_data.get("latestDate"),
        "populationFromDate": population_data.get("fromDate"),
        "populationDays": population_data.get("days"),
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "hours": hours,
    }
    DESTINATION.write_text(
        json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    print(f"Wrote {DESTINATION.relative_to(ROOT)}")
    print("LISA high-high cells by hour:")
    print(" ".join(f"{int(hour):02d}:00={len(ids)}" for hour, ids in sorted(hours.items(), key=lambda row: int(row[0]))))


if __name__ == "__main__":
    main()
