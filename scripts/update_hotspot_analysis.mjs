import { readFile, writeFile } from 'node:fs/promises';

const CELL_SIZE = 25;
const MIN_REGION_CELLS = 5;

async function readJson(relativePath) {
  return JSON.parse(await readFile(new URL(relativePath, import.meta.url), 'utf8'));
}

function gridPosition(cellId) {
  const match = String(cellId).match(/^.{2}(\d{4})(\d{4})$/u);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

function upperThreshold(values) {
  const positive = values.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (!positive.length) return Infinity;
  return positive[Math.max(0, positive.length - Math.ceil(positive.length * 0.2))];
}

function districtForCell(districtRows) {
  if (!Array.isArray(districtRows)) return null;
  const [dominant] = districtRows
    .map((row) => Array.isArray(row) ? { name: row[0], share: Number(row[1]) } : { name: row.name, share: Number(row.sharePercent) })
    .filter((row) => row.name && Number.isFinite(row.share))
    .sort((a, b) => b.share - a.share || String(a.name).localeCompare(String(b.name), 'ko'));
  return dominant?.name || null;
}

function connectedRegions(cells, districts) {
  const byPosition = new Map(cells.map((cell) => [cell.x + ',' + cell.y, cell]));
  const offsets = [-CELL_SIZE, 0, CELL_SIZE].flatMap((dx) =>
    [-CELL_SIZE, 0, CELL_SIZE].filter((dy) => dx !== 0 || dy !== 0).map((dy) => [dx, dy]));
  const centers = new Map(cells.filter((cell) => cell.nightCenter || cell.tourismCenter).map((cell) => [cell.id, cell]));
  const visited = new Set();
  const regions = [];

  for (const start of centers.values()) {
    if (visited.has(start.id)) continue;
    const queue = [start];
    const component = [];
    visited.add(start.id);
    for (let index = 0; index < queue.length; index += 1) {
      const cell = queue[index];
      component.push(cell);
      for (const [dx, dy] of offsets) {
        const neighbor = byPosition.get((cell.x + dx) + ',' + (cell.y + dy));
        if (!neighbor || visited.has(neighbor.id) || (!neighbor.nightCenter && !neighbor.tourismCenter)) continue;
        visited.add(neighbor.id);
        queue.push(neighbor);
      }
    }
    if (component.length < MIN_REGION_CELLS) continue;

    const districtCounts = new Map();
    for (const cell of component) {
      const name = districtForCell(districts.cells?.[cell.id]);
      if (name) districtCounts.set(name, (districtCounts.get(name) || 0) + 1);
    }
    const [[dominantDong, dominantDongGridCount] = ['행정동 정보 없음', 0]] = [...districtCounts]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'));
    const gridIds = component.map((cell) => cell.id).sort((a, b) => a.localeCompare(b, 'ko'));
    regions.push({
      dominantDong,
      dominantDongGridCount,
      gridCount: component.length,
      nightCenterGridCount: component.filter((cell) => cell.nightCenter).length,
      tourismCenterGridCount: component.filter((cell) => cell.tourismCenter).length,
      overlapGridCount: component.filter((cell) => cell.nightCenter && cell.tourismCenter).length,
      gridIds,
    });
  }

  return regions.sort((a, b) => b.gridCount - a.gridCount
    || a.dominantDong.localeCompare(b.dominantDong, 'ko')
    || a.gridIds[0].localeCompare(b.gridIds[0], 'ko'))
    .map((region, index) => ({ rank: index + 1, ...region }));
}

async function main() {
  const [population, districts] = await Promise.all([
    readJson('../data/population-grid.json'),
    readJson('../data/grid-districts.json'),
  ]);
  const cells = Object.entries(population.cells || {})
    .map(([id, values]) => {
      const position = gridPosition(id);
      if (!position || !Array.isArray(values) || values.length !== 24) return null;
      return { id, x: position[0], y: position[1], night: Number(values[4]) || 0, day: Number(values[14]) || 0 };
    })
    .filter(Boolean);
  if (!cells.length) throw new Error('250m 생활인구 격자 자료가 비어 있습니다.');

  const nightThreshold = upperThreshold(cells.map((cell) => cell.night));
  const dayThreshold = upperThreshold(cells.map((cell) => cell.day));
  const topNight = new Set(cells.filter((cell) => cell.night > 0)
    .sort((a, b) => b.night - a.night || a.id.localeCompare(b.id, 'ko'))
    .slice(0, Math.ceil(cells.filter((cell) => cell.night > 0).length * 0.2)).map((cell) => cell.id));
  const topDay = new Set(cells.filter((cell) => cell.day > 0)
    .sort((a, b) => b.day - a.day || a.id.localeCompare(b.id, 'ko'))
    .slice(0, Math.ceil(cells.filter((cell) => cell.day > 0).length * 0.2)).map((cell) => cell.id));
  const byPosition = new Map(cells.map((cell) => [cell.x + ',' + cell.y, cell]));
  const neighborOffsets = [-CELL_SIZE, 0, CELL_SIZE].flatMap((dx) =>
    [-CELL_SIZE, 0, CELL_SIZE].filter((dy) => dx !== 0 || dy !== 0).map((dy) => [dx, dy]));
  for (const cell of cells) {
    const neighbors = neighborOffsets.map(([dx, dy]) => byPosition.get((cell.x + dx) + ',' + (cell.y + dy))).filter(Boolean);
    const nightLag = neighbors.length ? neighbors.reduce((sum, neighbor) => sum + neighbor.night, 0) / neighbors.length : 0;
    const dayLag = neighbors.length ? neighbors.reduce((sum, neighbor) => sum + neighbor.day, 0) / neighbors.length : 0;
    cell.nightCenter = topNight.has(cell.id) && nightLag >= nightThreshold;
    cell.tourismCenter = topDay.has(cell.id) && dayLag >= dayThreshold;
  }

  const regions = connectedRegions(cells, districts);
  const payload = {
    source: 'data/population-grid.json + data/grid-districts.json',
    generatedAt: new Date().toISOString(),
    populationLatestDate: population.latestDate,
    populationFromDate: population.fromDate,
    populationDays: population.days,
    cellSizeMeters: 250,
    connectivity: '8방향 인접 격자',
    minimumGridCount: MIN_REGION_CELLS,
    classification: '페이지 3 중심지 로직: 새벽 4시 숙박 중심지 또는 낮 2시 관광 중심지',
    regions,
  };
  const destination = new URL('../data/hotspot_analysis.json', import.meta.url);
  await writeFile(destination, JSON.stringify(payload) + '\n', 'utf8');
  console.log('저장: data/hotspot_analysis.json');
  console.log('연결 구역: ' + regions.length.toLocaleString('ko-KR') + '개');
  for (const region of regions) console.log(region.rank + '. ' + region.dominantDong + ' · ' + region.gridCount + '개 격자');
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
