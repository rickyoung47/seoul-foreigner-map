const comparisonToggle = document.querySelector('#population-comparison-toggle');
const comparisonPanel = document.querySelector('#population-comparison-panel');
const differenceList = document.querySelector('#population-difference-list');
const populationMap = document.querySelector('#map');
const populationMapWrap = populationMap?.closest('.map-wrap');
const peopleFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
let populationDataForComparison = null;
let gridDistrictDataForComparison = null;
let focusedDifferenceCell = null;
let focusedDifferenceButton = null;
let originalDifferenceViewBox = null;

const dayHours = Array.from({ length: 10 }, (_, index) => index + 9);
const nightHours = [...Array.from({ length: 5 }, (_, index) => index + 19), ...Array.from({ length: 8 }, (_, index) => index)];

function hourlyTotal(values, hours) {
  return hours.reduce((total, hour) => total + (Number.isFinite(values[hour]) ? values[hour] : 0), 0);
}

function primaryDistrict(cellId) {
  const first = gridDistrictDataForComparison?.cells?.[cellId]?.[0];
  const name = Array.isArray(first) ? first[0] : first?.name;
  return name || '행정동 정보 없음';
}

function clearDifferenceFocus({ returnFocus = false } = {}) {
  if (!focusedDifferenceCell) return;
  const shape = [...(populationMap?.querySelectorAll('.grid-cell') ?? [])]
    .find((cell) => cell.dataset.cell === focusedDifferenceCell);
  shape?.classList.remove('grid-cell--population-focus');
  focusedDifferenceButton?.setAttribute('aria-pressed', 'false');
  const svg = populationMap?.querySelector('svg');
  if (svg) svg.setAttribute('viewBox', svg.dataset.initialViewBox || '0 0 900 610');
  focusedDifferenceCell = null;
  focusedDifferenceButton = null;
  originalDifferenceViewBox = null;
  populationMapWrap?.dispatchEvent(new Event('mapviewchange'));
  if (returnFocus) populationMap?.focus({ preventScroll: true });
}

function focusDifferenceCell(cellId, button) {
  const svg = populationMap?.querySelector('svg');
  const shape = [...(populationMap?.querySelectorAll('.grid-cell') ?? [])]
    .find((cell) => cell.dataset.cell === cellId);
  if (!svg || !shape) return;

  if (!focusedDifferenceCell) originalDifferenceViewBox = svg.dataset.initialViewBox || '0 0 900 610';
  if (focusedDifferenceCell) {
    [...populationMap.querySelectorAll('.grid-cell')]
      .find((cell) => cell.dataset.cell === focusedDifferenceCell)
      ?.classList.remove('grid-cell--population-focus');
  }
  shape.classList.add('grid-cell--population-focus');
  focusedDifferenceCell = cellId;
  focusedDifferenceButton?.setAttribute('aria-pressed', 'false');
  focusedDifferenceButton = button;
  focusedDifferenceButton.setAttribute('aria-pressed', 'true');

  const x = Number(shape.getAttribute('x'));
  const y = Number(shape.getAttribute('y'));
  const width = Number(shape.getAttribute('width'));
  const height = Number(shape.getAttribute('height'));
  const viewWidth = 90;
  const viewHeight = viewWidth * 610 / 900;
  const centerX = x + width / 2;
  const centerY = y + height / 2;
  svg.setAttribute('viewBox', `${centerX - viewWidth / 2} ${centerY - viewHeight / 2} ${viewWidth} ${viewHeight}`);
  populationMapWrap?.dispatchEvent(new Event('mapviewchange'));
}

function makeDifferenceRow(row, rank) {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'population-difference-button';
  button.setAttribute('aria-pressed', 'false');

  const district = document.createElement('strong');
  district.className = 'population-difference-district';
  district.textContent = row.district || primaryDistrict(row.id);
  const detail = document.createElement('span');
  detail.className = 'population-difference-detail';
  const daytimeStronger = row.day >= row.night;
  detail.textContent = `${daytimeStronger ? '주간' : '야간'} 생활인구가 ${peopleFormat.format(row.difference)}명 더 많음 · 주간 ${peopleFormat.format(row.day)}명 / 야간 ${peopleFormat.format(row.night)}명`;
  button.setAttribute('aria-label', `${rank}위 ${district.textContent}, ${detail.textContent}. 지도에서 보기`);
  button.append(district, detail);
  button.addEventListener('click', () => focusDifferenceCell(row.id, button));
  item.append(button);
  return item;
}

function renderDifferenceList() {
  if (!populationDataForComparison || !gridDistrictDataForComparison) return;
  const rankedRows = Object.entries(populationDataForComparison.cells ?? {})
    .filter(([, values]) => Array.isArray(values) && values.length === 24)
    .map(([id, values]) => {
      const day = hourlyTotal(values, dayHours);
      const night = hourlyTotal(values, nightHours);
      return { id, day, night, difference: Math.abs(day - night) };
    })
    .sort((a, b) => b.difference - a.difference || a.id.localeCompare(b.id, 'ko'));
  const rows = [];
  const seenDistricts = new Set();
  for (const row of rankedRows) {
    row.district = primaryDistrict(row.id);
    const districtKey = row.district === '행정동 정보 없음' ? `grid:${row.id}` : row.district;
    if (seenDistricts.has(districtKey)) continue;
    seenDistricts.add(districtKey);
    rows.push(row);
    if (rows.length >= 10) break;
  }

  if (!rows.length) {
    differenceList.innerHTML = '<li class="population-difference-empty">생활인구 격자 자료가 없습니다.</li>';
    return;
  }
  differenceList.replaceChildren(...rows.map((row, index) => makeDifferenceRow(row, index + 1)));
}

comparisonToggle.addEventListener('click', () => {
  const expanded = comparisonToggle.getAttribute('aria-expanded') !== 'true';
  comparisonToggle.setAttribute('aria-expanded', String(expanded));
  comparisonPanel.hidden = !expanded;
});

populationMapWrap?.addEventListener('click', (event) => {
  if (!focusedDifferenceCell) return;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest('.grid-cell')) return;
  clearDifferenceFocus({ returnFocus: true });
});

document.addEventListener('click', (event) => {
  if (!focusedDifferenceCell) return;
  const target = event.target instanceof Element ? event.target : null;
  if (!target || target.closest('#population-difference-list, #map, .time-panel, .page-arrows, .all-pages-nav, button, a, input')) return;
  clearDifferenceFocus({ returnFocus: true });
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !focusedDifferenceCell) return;
  event.preventDefault();
  clearDifferenceFocus({ returnFocus: true });
});

async function startComparison() {
  populationDataForComparison = window.populationGridData;
  if (!populationDataForComparison) {
    window.addEventListener('populationgridready', (event) => {
      populationDataForComparison = event.detail;
      renderDifferenceList();
    }, { once: true });
  } else {
    renderDifferenceList();
  }

  try {
    const response = await fetch('data/grid-districts.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('격자별 행정동 자료를 불러오지 못했습니다.');
    gridDistrictDataForComparison = await response.json();
    if (populationDataForComparison) renderDifferenceList();
  } catch (error) {
    console.error(error);
    document.querySelector('#population-comparison-count').textContent = '행정동 정보 연결 실패';
    gridDistrictDataForComparison = { cells: {} };
    if (populationDataForComparison) renderDifferenceList();
  }
}

startComparison();
