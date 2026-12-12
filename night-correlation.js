const correlationTargets = document.querySelectorAll('.night-correlation-map');
const correlationNumberFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const correlationCellSize = 25;

function parseCorrelationGridPosition(id) {
  const match = String(id).match(/^.{2}(\d{4})(\d{4})$/u);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function percentileRanks(rows, property) {
  const ordered = [...rows].sort((a, b) => a[property] - b[property] || a.id.localeCompare(b.id, 'ko'));
  const ranks = new Map();
  if (ordered.length < 2) return new Map(ordered.map((row) => [row.id, 0.5]));
  for (let start = 0; start < ordered.length;) {
    let end = start + 1;
    while (end < ordered.length && ordered[end][property] === ordered[start][property]) end += 1;
    const rank = ((start + end - 1) / 2) / (ordered.length - 1);
    for (let index = start; index < end; index += 1) ranks.set(ordered[index].id, rank);
    start = end;
  }
  return ranks;
}

function pearson(rows) {
  if (rows.length < 2) return null;
  const nightMean = rows.reduce((sum, row) => sum + row.night, 0) / rows.length;
  const densityMean = rows.reduce((sum, row) => sum + row.density, 0) / rows.length;
  let cross = 0, nightSquares = 0, densitySquares = 0;
  for (const row of rows) {
    const nightDelta = row.night - nightMean;
    const densityDelta = row.density - densityMean;
    cross += nightDelta * densityDelta;
    nightSquares += nightDelta * nightDelta;
    densitySquares += densityDelta * densityDelta;
  }
  const denominator = Math.sqrt(nightSquares * densitySquares);
  return denominator > 0 ? cross / denominator : null;
}

function activeColor(value) {
  const low = [211, 229, 248];
  const high = [10, 47, 94];
  const strength = Math.max(0, Math.min(1, (value - 0.5) / 0.5));
  return 'rgb(' + low.map((channel, index) => Math.round(channel + (high[index] - channel) * strength)).join(',') + ')';
}

function formatDate(date) {
  return /^\d{8}$/.test(String(date || ''))
    ? date.slice(0, 4) + '.' + date.slice(4, 6) + '.' + date.slice(6, 8)
    : '기준일 정보 없음';
}

function renderCorrelationMap(target, population, densityData) {
  const densityName = target.dataset.densityName || '숙박업';
  const populationCells = population.cells || {};
  const densityCells = densityData.cells || {};
  const ids = new Set([...Object.keys(populationCells), ...Object.keys(densityCells)]);
  const rows = [...ids].map((id) => {
    const position = parseCorrelationGridPosition(id);
    if (!position) return null;
    const values = populationCells[id];
    const night = Array.isArray(values) && Number.isFinite(Number(values[4])) ? Number(values[4]) : 0;
    const densityValue = Number(densityCells[id]);
    return { id, x: position[0], y: position[1], night, density: Number.isFinite(densityValue) ? densityValue : 0 };
  }).filter(Boolean);
  if (!rows.length) throw new Error('상관분석에 사용할 250m 격자 자료가 없습니다.');

  const nightMedian = median(rows.map((row) => row.night));
  const densityMedian = median(rows.map((row) => row.density));
  const nightRanks = percentileRanks(rows, 'night');
  const densityRanks = percentileRanks(rows, 'density');
  const highHigh = rows.filter((row) => row.night > nightMedian && row.density > densityMedian);
  const r = pearson(rows);
  const minX = Math.min(...rows.map((row) => row.x));
  const maxX = Math.max(...rows.map((row) => row.x + correlationCellSize));
  const minY = Math.min(...rows.map((row) => row.y));
  const maxY = Math.max(...rows.map((row) => row.y + correlationCellSize));
  const scale = Math.min(792 / (maxX - minX), 494 / (maxY - minY));
  const left = (900 - (maxX - minX) * scale) / 2;
  const top = (610 - (maxY - minY) * scale) / 2;
  const highHighIds = new Set(highHigh.map((row) => row.id));
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'seoul-grid-map');
  svg.setAttribute('viewBox', '0 0 900 610');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', '야간 생활인구와 ' + densityName + ' 밀도의 250m 격자 상관 지도');

  const fragment = document.createDocumentFragment();
  for (const row of rows) {
    const isHighHigh = highHighIds.has(row.id);
    const relativeLevel = Math.sqrt((nightRanks.get(row.id) || 0) * (densityRanks.get(row.id) || 0));
    const shape = document.createElementNS(svg.namespaceURI, 'rect');
    shape.setAttribute('class', isHighHigh ? 'grid-cell grid-cell--correlation-high' : 'grid-cell');
    shape.setAttribute('x', (left + (row.x - minX) * scale).toFixed(2));
    shape.setAttribute('y', (top + (maxY - row.y - correlationCellSize) * scale).toFixed(2));
    shape.setAttribute('width', (correlationCellSize * scale).toFixed(2));
    shape.setAttribute('height', (correlationCellSize * scale).toFixed(2));
    shape.setAttribute('fill', isHighHigh ? activeColor(relativeLevel) : '#f3f4f6');
    shape.dataset.cell = row.id;
    const title = document.createElementNS(svg.namespaceURI, 'title');
    const metric = '야간인구 ' + correlationNumberFormat.format(row.night) + '명'
      + ' · ' + densityName + ' ' + correlationNumberFormat.format(row.density) + '곳';
    shape.dataset.popupMetric = metric;
    shape.setAttribute('aria-label', metric);
    title.textContent = metric;
    shape.append(title);
    fragment.append(shape);
  }
  svg.append(fragment);
  target.replaceChildren(svg);

  const rText = Number.isFinite(r) ? 'r = ' + r.toFixed(3) : 'r 계산 불가';
  document.querySelectorAll('[data-correlation-r]').forEach((element) => { element.textContent = rText; });
  document.querySelectorAll('[data-correlation-count]').forEach((element) => {
    element.textContent = correlationNumberFormat.format(highHigh.length) + '개 격자';
  });
  document.querySelectorAll('[data-correlation-summary]').forEach((element) => {
    element.textContent = '야간 중앙값 ' + correlationNumberFormat.format(nightMedian) + '명 · ' + densityName + ' 중앙값 '
      + correlationNumberFormat.format(densityMedian) + '곳 · 전체 ' + correlationNumberFormat.format(rows.length) + '개 격자';
  });
  document.querySelectorAll('[data-correlation-period]').forEach((element) => {
    element.textContent = formatDate(population.fromDate) + '–' + formatDate(population.latestDate)
      + ' · ' + population.days + '일 평균 · 새벽 4시';
  });
}

async function startCorrelationMaps() {
  if (!correlationTargets.length) return;
  try {
    const populationResponse = await fetch('data/population-grid.json', { cache: 'no-store' });
    if (!populationResponse.ok) throw new Error('야간인구 격자 자료를 불러오지 못했습니다.');
    const population = await populationResponse.json();
    const densityFiles = [...new Set([...correlationTargets].map((target) => target.dataset.densityFile).filter(Boolean))];
    const densityEntries = await Promise.all(densityFiles.map(async (file) => {
      const response = await fetch('data/' + file, { cache: 'no-store' });
      if (!response.ok) throw new Error(file + ' 자료를 불러오지 못했습니다.');
      return [file, await response.json()];
    }));
    const densityData = new Map(densityEntries);
    for (const target of correlationTargets) {
      const file = target.dataset.densityFile;
      const data = densityData.get(file);
      if (!data) throw new Error('격자 자료 이름이 지정되지 않았습니다.');
      renderCorrelationMap(target, population, data);
    }
  } catch (error) {
    console.error(error);
    document.querySelectorAll('[data-correlation-r]').forEach((element) => { element.textContent = '자료 연결 실패'; });
    correlationTargets.forEach((target) => {
      target.innerHTML = '<p class="load-error">야간인구·업소 격자 자료를 불러오지 못했습니다.</p>';
    });
  }
}

startCorrelationMaps();
