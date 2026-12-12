const SVG_NS = 'http://www.w3.org/2000/svg';
const populationFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const countFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const gridMapElement = document.querySelector('#comparison-grid-map');
const sleepingToggle = document.querySelector('#comparison-sleeping-toggle');
const touringToggle = document.querySelector('#comparison-touring-toggle');

let populationGridData = null;
let gridShapes = new Map();
let sleepingEnabled = true;
let touringEnabled = true;

function formatDate(date) {
  if (!/^\d{8}$/.test(String(date ?? ''))) return '날짜 정보 없음';
  return `${date.slice(0, 4)}.${date.slice(4, 6)}.${date.slice(6, 8)}`;
}

function formatAverage(value) {
  return Number.isFinite(value) ? `${populationFormat.format(value)}명` : '자료 없음';
}

function gridCoordinates(cellId) {
  const match = String(cellId).match(/^.{2}(\d{4})(\d{4})$/u);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

function categoryLabel(ratio) {
  if (!Number.isFinite(ratio) && ratio !== Infinity) return '배율 계산 불가';
  if (ratio < 1) return '숙박 위주';
  if (ratio > 1) return '관광 위주';
  return '낮·새벽 배율 동일';
}

function rankColor(rank, count, category) {
  const strength = count <= 1 ? 1 : 1 - rank / (count - 1);
  const palettes = {
    sleep: { light: [218, 231, 245], dark: [23, 62, 107] },
    tour: { light: [255, 231, 207], dark: [190, 78, 19] },
  };
  const { light, dark } = palettes[category];
  return `rgb(${light.map((channel, index) => Math.round(channel + (dark[index] - channel) * strength)).join(',')})`;
}

function buildGridMap() {
  const cells = Object.entries(populationGridData.cells ?? {})
    .map(([id, values]) => ({ id, values, position: gridCoordinates(id) }))
    .filter((cell) => cell.position && Array.isArray(cell.values) && cell.values.length === 24)
    .map((cell) => ({ ...cell, x: cell.position[0], y: cell.position[1] }));
  if (!cells.length) throw new Error('250m 격자 자료가 비어 있습니다.');

  const cellSize = 25;
  const minX = Math.min(...cells.map((cell) => cell.x));
  const maxX = Math.max(...cells.map((cell) => cell.x + cellSize));
  const minY = Math.min(...cells.map((cell) => cell.y));
  const maxY = Math.max(...cells.map((cell) => cell.y + cellSize));
  const scale = Math.min(792 / (maxX - minX), 494 / (maxY - minY));
  const left = (900 - (maxX - minX) * scale) / 2;
  const top = (610 - (maxY - minY) * scale) / 2;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'seoul-grid-map');
  svg.setAttribute('viewBox', '0 0 900 610');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', '서울시 250m 격자별 숙박 및 관광 생활인구 비교 지도');
  gridShapes = new Map();

  for (const cell of cells) {
    const shape = document.createElementNS(SVG_NS, 'rect');
    shape.setAttribute('class', 'grid-cell');
    shape.setAttribute('x', (left + (cell.x - minX) * scale).toFixed(2));
    shape.setAttribute('y', (top + (maxY - cell.y - cellSize) * scale).toFixed(2));
    shape.setAttribute('width', (cellSize * scale).toFixed(2));
    shape.setAttribute('height', (cellSize * scale).toFixed(2));
    shape.dataset.cell = cell.id;
    const title = document.createElementNS(SVG_NS, 'title');
    title.textContent = cell.id;
    shape.append(title);
    svg.append(shape);
    gridShapes.set(cell.id, shape);
  }
  gridMapElement.replaceChildren(svg);
}

function gridMetrics(cellId) {
  const values = populationGridData?.cells?.[cellId];
  if (!Array.isArray(values) || values.length !== 24) return null;
  const dawnAverage = values[4];
  const daytimeAverage = values[14];
  const ratio = dawnAverage > 0 ? daytimeAverage / dawnAverage : daytimeAverage > 0 ? Infinity : null;
  return { dawnAverage, daytimeAverage, ratio };
}

function updateGridColors() {
  const rows = [...gridShapes.keys()].map((code) => {
    const metrics = gridMetrics(code);
    return metrics ? { code, ...metrics } : null;
  }).filter(Boolean);
  const sleeping = rows.filter((item) => Number.isFinite(item.ratio) && item.ratio < 1)
    .sort((a, b) => a.ratio - b.ratio || a.code.localeCompare(b.code, 'ko'));
  const touring = rows.filter((item) => item.ratio === Infinity || (Number.isFinite(item.ratio) && item.ratio > 1))
    .sort((a, b) => (a.ratio === Infinity ? -1 : b.ratio === Infinity ? 1 : b.ratio - a.ratio) || a.code.localeCompare(b.code, 'ko'));
  const sleepingRanks = new Map(sleeping.map((item, index) => [item.code, index]));
  const touringRanks = new Map(touring.map((item, index) => [item.code, index]));

  for (const [code, shape] of gridShapes) {
    const metrics = gridMetrics(code);
    const sleepRank = sleepingRanks.get(code);
    const tourRank = touringRanks.get(code);
    const fill = metrics?.ratio === 1
      ? '#dbe3ed'
      : sleepRank != null ? rankColor(sleepRank, sleeping.length, 'sleep')
        : tourRank != null ? rankColor(tourRank, touring.length, 'tour')
          : '#f5f8fc';
    const hiddenByFilter = sleepRank != null ? !sleepingEnabled : tourRank != null ? !touringEnabled : false;
    shape.style.display = hiddenByFilter ? 'none' : '';
    shape.setAttribute('fill', fill);
    const label = metrics
      ? code + ' · ' + categoryLabel(metrics.ratio) + ' · 새벽 평균 ' + formatAverage(metrics.dawnAverage) + ' · 낮 평균 ' + formatAverage(metrics.daytimeAverage)
      : code + ' · 자료 없음';
    shape.setAttribute('aria-label', label);
    shape.querySelector('title').textContent = label;
  }
}

function updateGridLabels() {
  const cells = gridShapes.size;
  document.querySelector('#comparison-map-label').textContent = '250m 격자별 숙박·관광 생활인구';
  document.querySelector('#comparison-dong-count').textContent = countFormat.format(cells) + '개 격자';
  document.querySelector('#comparison-average-label').textContent = populationGridData.days + '일 평균';
  document.querySelector('#comparison-date').textContent = formatDate(populationGridData.latestDate);
  document.querySelector('#comparison-mode-note').textContent = '04시와 14시 월평균 비교 · 진할수록 분류 내 비중이 큽니다';
  document.querySelector('#comparison-period').textContent =
    formatDate(populationGridData.fromDate) + '~' + formatDate(populationGridData.latestDate) + ' · ' + populationGridData.days + '일 평균';
}

sleepingToggle.addEventListener('click', () => {
  sleepingEnabled = !sleepingEnabled;
  sleepingToggle.setAttribute('aria-checked', String(sleepingEnabled));
  updateGridColors();
});

touringToggle.addEventListener('click', () => {
  touringEnabled = !touringEnabled;
  touringToggle.setAttribute('aria-checked', String(touringEnabled));
  updateGridColors();
});

async function start() {
  try {
    const response = await fetch('data/population-grid.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('250m 격자 생활인구 자료를 불러오지 못했습니다.');
    populationGridData = await response.json();
    buildGridMap();
    updateGridColors();
    updateGridLabels();
  } catch (error) {
    console.error(error);
    gridMapElement.textContent = '250m 격자 자료를 불러오지 못했습니다.';
    document.querySelector('#comparison-date').textContent = '자료 연결 실패';
    document.querySelector('#comparison-period').textContent = '격자 생활인구 자료를 불러오지 못했습니다.';
  }
}

start();
