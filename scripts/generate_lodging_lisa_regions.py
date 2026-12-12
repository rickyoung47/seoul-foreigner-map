"""Build lodging Local Moran high-high cells and lodging-center region lists."""

from __future__ import annotations

import json
import math
import random
import re
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
POPULATION_PATH = ROOT / "data" / "population-grid.json"
ACCOMMODATION_PATH = ROOT / "data" / "accommodation-density-grid.json"
DISTRICTS_PATH = ROOT / "data" / "grid-districts.json"
HOTSPOT_PATH = ROOT / "data" / "hotspot_analysis.json"
OUTPUT_PATH = ROOT / "data" / "lodging-lisa-regions.json"
CELL_SIZE = 25
PERMUTATIONS = 499
P_THRESHOLD = 0.05
CELL_PATTERN = re.compile(r"^.{2}(\d{4})(\d{4})$", re.UNICODE)
TYPES = ("all", "tourism", "cityHomestay", "generalLodging", "hanok")
LABELS = {
    "all": "모든 숙박업 종류",
    "tourism": "관광숙박업",
    "cityHomestay": "도시민박업",
    "generalLodging": "일반 및 생활 숙박업",
    "hanok": "한옥체험업",
}
OFFSETS = tuple(
    (dx, dy)
    for dx in (-CELL_SIZE, 0, CELL_SIZE)
    for dy in (-CELL_SIZE, 0, CELL_SIZE)
    if dx or dy
)


def load_inputs():
    population = json.loads(POPULATION_PATH.read_text(encoding="utf-8"))
    accommodation = json.loads(ACCOMMODATION_PATH.read_text(encoding="utf-8"))
    districts = json.loads(DISTRICTS_PATH.read_text(encoding="utf-8"))
    hotspots = json.loads(HOTSPOT_PATH.read_text(encoding="utf-8"))
    rows = []
    for cell_id, hourly in population.get("cells", {}).items():
        match = CELL_PATTERN.fullmatch(cell_id)
        if not match or not isinstance(hourly, list) or len(hourly) != 24:
            continue
        rows.append((cell_id, int(match.group(1)), int(match.group(2)), hourly))
    rows.sort(key=lambda row: row[0])
    by_position = {(x, y): index for index, (_, x, y, _) in enumerate(rows)}
    neighbors = []
    for _, x, y, _ in rows:
        neighbors.append([
            by_position[(x + dx, y + dy)]
            for dx, dy in OFFSETS
            if (x + dx, y + dy) in by_position
        ])
    return population, accommodation, districts, hotspots, rows, neighbors


def lisa_high_high(rows, neighbors, values, seed):
    count = len(rows)
    mean = sum(values) / count
    variance = sum((value - mean) ** 2 for value in values) / count
    deviation = math.sqrt(variance)
    if deviation == 0:
        return {}, mean
    z_scores = [(value - mean) / deviation for value in values]
    eligible = range(count - 1)
    hotspots = {}
    for index, adjacent in enumerate(neighbors):
        zi = z_scores[index]
        if zi <= 0 or not adjacent:
            continue
        observed_lag = sum(z_scores[item] for item in adjacent) / len(adjacent)
        if observed_lag <= 0:
            continue
        rng = random.Random(seed + index * 7919)
        exceedances = 0
        for _ in range(PERMUTATIONS):
            lag_total = 0.0
            for selected in rng.sample(eligible, len(adjacent)):
                if selected >= index:
                    selected += 1
                lag_total += z_scores[selected]
            if lag_total / len(adjacent) >= observed_lag:
                exceedances += 1
        if (exceedances + 1) / (PERMUTATIONS + 1) <= P_THRESHOLD:
            hotspots[rows[index][0]] = zi * observed_lag
    return hotspots, mean


def district_name(grid_ids, district_cells):
    coverage = defaultdict(float)
    for cell_id in grid_ids:
        entries = district_cells.get(cell_id, [])
        if not isinstance(entries, list):
            continue
        for entry in entries:
            if isinstance(entry, list) and len(entry) >= 2:
                name, share = entry[0], entry[1]
            elif isinstance(entry, dict):
                name = entry.get("name")
                share = entry.get("sharePercent", entry.get("share", 0))
            else:
                continue
            if name:
                try:
                    coverage[str(name)] += max(0.0, float(share)) / 100
                except (TypeError, ValueError):
                    continue
    if not coverage:
        return "행정동 정보 없음", []
    ranked = sorted(coverage.items(), key=lambda item: (-item[1], item[0]))
    names = []
    cumulative = 0.0
    target = len(grid_ids) * 0.51
    for name, share in ranked:
        names.append(name)
        cumulative += share
        if cumulative >= target:
            break
    return " · ".join(names), names


def connected_components(ids, position_to_id):
    remaining = set(ids)
    components = []
    while remaining:
        first = remaining.pop()
        match = CELL_PATTERN.fullmatch(first)
        stack = [first]
        component = [first]
        while stack:
            current = stack.pop()
            current_match = CELL_PATTERN.fullmatch(current)
            cx, cy = int(current_match.group(1)), int(current_match.group(2))
            for dx, dy in OFFSETS:
                adjacent = position_to_id.get((cx + dx, cy + dy))
                if adjacent in remaining:
                    remaining.remove(adjacent)
                    component.append(adjacent)
                    stack.append(adjacent)
        components.append(component)
    return components


def make_regions(ids, rows_by_id, position_to_id, accommodation_cells, district_cells, count_key):
    regions = []
    for grid_ids in connected_components(ids, position_to_id):
        total_count = sum(float(accommodation_cells.get(grid_id, {}).get(count_key, 0) or 0) for grid_id in grid_ids)
        total_night = sum(float(rows_by_id[grid_id][4]) for grid_id in grid_ids)
        name, dongs = district_name(grid_ids, district_cells)
        regions.append({
            "name": name,
            "districtNames": dongs,
            "gridCount": len(grid_ids),
            "totalCount": total_count,
            "totalNight": total_night,
            "ratio": total_count / total_night if total_night > 0 else 0,
            "gridIds": sorted(grid_ids),
        })
    regions.sort(key=lambda item: (-item["ratio"], -item["totalCount"], item["name"]))
    for rank, region in enumerate(regions, 1):
        region["rank"] = rank
    return regions


def main():
    population, accommodation, districts, page3, rows, neighbors = load_inputs()
    ids = [row[0] for row in rows]
    accommodation_cells = accommodation.get("cells", {})
    values_by_type = {
        kind: [
            float(accommodation_cells.get(cell_id, {}).get("total" if kind == "all" else kind, 0) or 0)
            for cell_id in ids
        ]
        for kind in TYPES
    }
    scores_by_type = {}
    means = {}
    for type_index, kind in enumerate(TYPES):
        scores, avg = lisa_high_high(rows, neighbors, values_by_type[kind], 20261213 + type_index * 100_003)
        scores_by_type[kind] = scores
        means[kind] = avg
        print(f"{LABELS[kind]}: {len(scores)} LISA high-high cells")

    night_center_ids = set(page3.get("nightHighHighGridIds", []))
    row_by_id = {row[0]: row[3] for row in rows}
    position_to_id = {(row[1], row[2]): row[0] for row in rows}
    district_cells = districts.get("cells", {})
    result_types = {}
    for kind in TYPES:
        density_ids = set(scores_by_type[kind])
        active_ids = density_ids & night_center_ids
        inactive_ids = night_center_ids - density_ids
        result_types[kind] = {
            "label": LABELS[kind],
            "meanCountPerGrid": means[kind],
            "highHighGridIds": sorted(density_ids),
            "highHighScores": scores_by_type[kind],
            "activationGridIds": sorted(active_ids),
            "shortageGridIds": sorted(inactive_ids),
            "activationRegions": make_regions(
                active_ids, row_by_id, position_to_id, accommodation_cells, district_cells,
                "total" if kind == "all" else kind,
            ),
            "shortageRegions": make_regions(
                inactive_ids, row_by_id, position_to_id, accommodation_cells, district_cells,
                "total" if kind == "all" else kind,
            ),
        }

    result = {
        "source": "data/accommodation-density-grid.json + data/population-grid.json + data/hotspot_analysis.json + data/grid-districts.json",
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "cellSizeMeters": 250,
        "neighborhood": "8 adjacent 250 m cells (queen contiguity)",
        "method": "Local Moran's I, row-standardized queen contiguity, conditional randomization high-high clusters",
        "permutations": PERMUTATIONS,
        "pseudoPThreshold": P_THRESHOLD,
        "populationLatestDate": population.get("latestDate"),
        "nightCenterSource": "data/hotspot_analysis.json nightHighHighGridIds (04:00 LISA lodging centers)",
        "nightCenterGridCount": len(night_center_ids),
        "types": result_types,
    }
    OUTPUT_PATH.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Wrote {OUTPUT_PATH.relative_to(ROOT)}")
    for kind, data in result_types.items():
        print(f"{kind}: activation={len(data['activationGridIds'])} cells / {len(data['activationRegions'])} regions; "
              f"shortage={len(data['shortageGridIds'])} cells / {len(data['shortageRegions'])} regions")


if __name__ == "__main__":
    main()
