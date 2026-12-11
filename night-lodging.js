const nightLodgingNumberFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const nightLodgingTargets = document.querySelectorAll('.night-lodging-correlation-map');
const nightLodgingCellSize = 25;

function nightLodgingParseGridPosition(id) {
  const match = String(id).match(/^.{2}(\d{4})(\d{4})$/u);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

function nightLodgingMedian(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function nightLodgingPercentiles(rows, property) {
  const ordered = [...rows].sort((a, b) => a[property] - b[property] || a.id.localeCompare(b.id, 'ko'));
  const result = new Map();
  if (ordered.length < 2) return new Map(ordered.map((row) => [row.id, 0.5]));
  for (let start = 0; start < ordered.length;) {
    let end = start + 1;
    while (end < ordered.length && ordered[end][property] === ordered[start][property]) end += 1;
    const percentile = ((start + end - 1) / 2) / (ordered.length - 1);
    for (let index = start; index < end; index += 1) result.set(ordered[index].id, percentile);
    start = end;
  }
  return result;
}

function nightLodgingPearson(rows) {
  if (rows.length < 2) return null;
  const nightMean = rows.reduce((sum, row) => sum + row.night, 0) / rows.length;
  const lodgingMean = rows.reduce((sum, row) => sum + row.lodging, 0) / rows.length;
  let cross = 0, nightSquares = 0, lodgingSquares = 0;
  for (const row of rows) {
    const nightDelta = row.night - nightMean;
    const lodgingDelta = row.lodging - lodgingMean;
    cross += nightDelta * lodgingDelta;
    nightSquares += nightDelta * nightDelta;
    lodgingSquares += lodgingDelta * lodgingDelta;
  }
  const denominator = Math.sqrt(nightSquares * lodgingSquares);
  return denominator > 0 ? cross / denominator : null;
}

function nightLodgingColor(value) {
  const low = [211, 229, 248];
  const high = [10, 47, 94];
  const strength = Math.max(0, Math.min(1, (value - 0.5) / 0.5));
  return 'rgb(' + low.map((channel, index) => Math.round(channel + (high[index] - channel) * strength)).join(',') + ')';
}

function nightLodgingFormatDate(date) {
  return /^\d{8}$/.test(String(date || ''))
    ? date.slice(0, 4) + '.' + date.slice(4, 6) + '.' + date.slice(6, 8)
    : '기준일 정보 없음';
}

function nightLodgingBuildMap(target, population, lodging) {
  const ids = new Set([...Object.keys(population.cells || {}), ...Object.keys(lodging.cells || {})]);
  const rows = [...ids].map((id) => {
    const position = nightLodgingParseGridPosition(id);
    if (!position) return null;
    const populationValues = population.cells?.[id];
    return {
      id,
      x: position[0],
      y: position[1],
      night: Array.isArray(populationValues) && Number.isFinite(Number(populationValues[4])) ? Number(populationValues[4]) : 0,
      lodging: Number(lodging.cells?.[id]) || 0,
    };
  }).filter(Boolean);
  if (!rows.length) throw new Error('상관분석에 사용할 250m 격자 자료가 없습니다.');

  const nightMedian = nightLodgingMedian(rows.map((row) => row.night));
  const lodgingMedian = nightLodgingMedian(rows.map((row) => row.lodging));
  const nightRanks = nightLodgingPercentiles(rows, 'night');
  const lodgingRanks = nightLodgingPercentiles(rows, 'lodging');
  const highHigh = rows.filter((row) => row.night > nightMedian && row.lodging > lodgingMedian);
  const correlation = nightLodgingPearson(rows);
  const minX = Math.min(...rows.map((row) => row.x));
  const maxX = Math.max(...rows.map((row) => row.x + nightLodgingCellSize));
  const minY = Math.min(...rows.map((row) => row.y));
  const maxY = Math.max(...rows.map((row) => row.y + nightLodgingCellSize));
  const scale = Math.min(792 / (maxX - minX), 494 / (maxY - minY));
  const left = (900 - (maxX - minX) * scale) / 2;
  const top = (610 - (maxY - minY) * scale) / 2;
  const highHighIds = new Set(highHigh.map((row) => row.id));
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'seoul-grid-map');
  svg.setAttribute('viewBox', '0 0 900 610');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', '서울시 격자별 야간인구와 관광숙박업 밀도 상관 지도');

  for (const row of rows) {
    const isHighHigh = highHighIds.has(row.id);
    const relativeLevel = Math.sqrt((nightRanks.get(row.id) || 0) * (lodgingRanks.get(row.id) || 0));
    const shape = document.createElementNS(svg.namespaceURI, 'rect');
    shape.setAttribute('class', isHighHigh ? 'grid-cell grid-cell--correlation-high' : 'grid-cell');
    shape.setAttribute('x', (left + (row.x - minX) * scale).toFixed(2));
    shape.setAttribute('y', (top + (maxY - row.y - nightLodgingCellSize) * scale).toFixed(2));
    shape.setAttribute('width', (nightLodgingCellSize * scale).toFixed(2));
    shape.setAttribute('height', (nightLodgingCellSize * scale).toFixed(2));
    shape.setAttribute('fill', isHighHigh ? nightLodgingColor(relativeLevel) : '#f3f4f6');
    shape.dataset.cell = row.id;
    const title = document.createElementNS(svg.namespaceURI, 'title');
    const category = isHighHigh ? '두 지표 모두 중앙값 초과' : '두 지표 모두 중앙값 초과 아님';
    title.textContent = row.id + ' · ' + category
      + ' · 새벽 4시 생활인구 ' + nightLodgingNumberFormat.format(row.night) + '명'
      + ' · 관광숙박업 ' + nightLodgingNumberFormat.format(row.lodging) + '곳';
    shape.append(title);
    svg.append(shape);
  }
  target.replaceChildren(svg);

  const correlationText = Number.isFinite(correlation) ? 'r = ' + correlation.toFixed(3) : 'r 계산 불가';
  document.querySelectorAll('[data-night-lodging-r]').forEach((element) => { element.textContent = correlationText; });
  document.querySelectorAll('[data-night-lodging-count]').forEach((element) => {
    element.textContent = nightLodgingNumberFormat.format(highHigh.length) + '개 격자';
  });
  document.querySelectorAll('[data-night-lodging-summary]').forEach((element) => {
    element.textContent = '야간 중앙값 ' + nightLodgingNumberFormat.format(nightMedian) + '명 · 관광숙박업 중앙값 '
      + nightLodgingNumberFormat.format(lodgingMedian) + '곳 · 상관분석 ' + nightLodgingNumberFormat.format(rows.length) + '개 격자';
  });
  document.querySelectorAll('[data-night-lodging-period]').forEach((element) => {
    element.textContent = nightLodgingFormatDate(population.fromDate) + '–' + nightLodgingFormatDate(population.latestDate)
      + ' · ' + population.days + '일 평균 · 새벽 4시';
  });
  target.dispatchEvent(new CustomEvent('nightlodgingready', { bubbles: true }));
}

async function nightLodgingStart() {
  if (!nightLodgingTargets.length) return;
  try {
    const [populationResponse, lodgingResponse] = await Promise.all([
      fetch('data/population-grid.json', { cache: 'no-store' }),
      fetch('data/lodging-grid.json', { cache: 'no-store' }),
    ]);
    if (!populationResponse.ok || !lodgingResponse.ok) throw new Error('야간인구 또는 관광숙박업 격자 자료를 불러오지 못했습니다.');
    const [population, lodging] = await Promise.all([populationResponse.json(), lodgingResponse.json()]);
    for (const target of nightLodgingTargets) nightLodgingBuildMap(target, population, lodging);
  } catch (error) {
    console.error(error);
    document.querySelectorAll('[data-night-lodging-r]').forEach((element) => { element.textContent = '자료 연결 실패'; });
    document.querySelectorAll('.night-lodging-correlation-map').forEach((target) => {
      target.innerHTML = '<p class="load-error">야간인구·관광숙박업 자료를 불러오지 못했습니다.</p>';
    });
  }
}

nightLodgingStart();
