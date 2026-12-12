const dashboardNumber = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const dashboardPeople = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const dashboardRatio = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 6 });
const dashboardLoading = document.querySelector('#dashboard-loading');
const dashboardLoadingStartedAt = Date.now();
const lodgingCategories = {
  tourism: { label: '관광숙박업', key: 'tourism' },
  cityHomestay: { label: '도시민박업', key: 'cityHomestay' },
  generalLodging: { label: '일반 및 생활 숙박업', key: 'generalLodging' },
  hanok: { label: '한옥체험업', key: 'hanok' },
  all: { label: '모든 숙박업 종류', key: 'total' },
};

let dashboardPopulation = null;
let dashboardDistricts = null;
let dashboardAccommodation = null;
let dashboardSelectedLodging = 'tourism';

function primaryDistrict(cellId) {
  const first = dashboardDistricts?.cells?.[cellId]?.[0];
  const name = Array.isArray(first) ? first[0] : first?.name;
  return name || '행정동 정보 없음';
}

function addEmptyMessage(list, message) {
  const item = document.createElement('li');
  item.className = 'dashboard-list__empty';
  item.textContent = message;
  list.replaceChildren(item);
}

function renderList(list, rows, getTitle, getDetail, { limit = 10, getKey = null } = {}) {
  list.replaceChildren();
  const visibleRows = [];
  const seenKeys = new Set();
  for (const row of rows) {
    const titleText = getTitle(row);
    const key = getKey ? getKey(row) : titleText;
    const uniqueKey = key === '행정동 정보 없음' ? (row.id || row.gridIds?.join('|') || titleText) : key;
    if (seenKeys.has(uniqueKey)) continue;
    seenKeys.add(uniqueKey);
    visibleRows.push({ row, titleText });
    if (visibleRows.length >= limit) break;
  }
  if (!visibleRows.length) {
    addEmptyMessage(list, '표시할 격자 자료가 없습니다.');
    return;
  }
  for (const { row, titleText } of visibleRows) {
    const item = document.createElement('li');
    const content = document.createElement('div');
    content.className = 'dashboard-list__content';
    const title = document.createElement('strong');
    title.className = 'dashboard-list__title';
    title.textContent = titleText;
    const detail = document.createElement('span');
    detail.className = 'dashboard-list__detail';
    detail.textContent = getDetail(row);
    content.append(title, detail);
    item.append(content);
    list.append(item);
  }
}

function renderPopulationDifference() {
  const dayHours = Array.from({ length: 10 }, (_, index) => index + 9);
  const nightHours = [...Array.from({ length: 5 }, (_, index) => index + 19), ...Array.from({ length: 8 }, (_, index) => index)];
  const sumAt = (values, hours) => hours.reduce((sum, hour) => sum + (Number.isFinite(values[hour]) ? values[hour] : 0), 0);
  const rows = Object.entries(dashboardPopulation.cells ?? {})
    .filter(([, values]) => Array.isArray(values) && values.length === 24)
    .map(([id, values]) => {
      const day = sumAt(values, dayHours);
      const night = sumAt(values, nightHours);
      return { id, day, night, difference: Math.abs(day - night) };
    })
    .sort((a, b) => b.difference - a.difference || a.id.localeCompare(b.id, 'ko'));
  renderList(
    document.querySelector('#dashboard-population-list'),
    rows,
    (row) => primaryDistrict(row.id),
    (row) => `${row.day >= row.night ? '주간' : '야간'}이 ${dashboardPeople.format(row.difference)}명 더 많음 · 주간 ${dashboardPeople.format(row.day)}명 / 야간 ${dashboardPeople.format(row.night)}명`,
  );
}

function renderAccommodationComparison() {
  const rows = Object.entries(dashboardPopulation.cells ?? {})
    .filter(([, values]) => Array.isArray(values) && values.length === 24)
    .map(([id, values]) => ({
      id,
      night: Number.isFinite(values[4]) ? values[4] : 0,
      day: Number.isFinite(values[14]) ? values[14] : 0,
    }));
  const sleeping = rows.filter((row) => row.day < row.night);
  const touring = rows.filter((row) => row.day > row.night);
  const topBy = (categoryRows, metric) => [...categoryRows]
    .sort((a, b) => b[metric] - a[metric] || a.id.localeCompare(b.id, 'ko'));
  const detail = (row) => `주간 ${dashboardPeople.format(row.day)}명 · 야간 ${dashboardPeople.format(row.night)}명`;
  renderList(document.querySelector('#dashboard-sleep-day-list'), topBy(sleeping, 'day'), (row) => primaryDistrict(row.id), detail);
  renderList(document.querySelector('#dashboard-sleep-night-list'), topBy(sleeping, 'night'), (row) => primaryDistrict(row.id), detail);
  renderList(document.querySelector('#dashboard-tour-day-list'), topBy(touring, 'day'), (row) => primaryDistrict(row.id), detail);
  renderList(document.querySelector('#dashboard-tour-night-list'), topBy(touring, 'night'), (row) => primaryDistrict(row.id), detail);
}

function renderHotspotRegions(analysis, attractionsData) {
  const attractionByCell = new Map();
  for (const attraction of attractionsData.attractions ?? []) {
    const existing = attractionByCell.get(attraction.gridId) ?? [];
    existing.push(attraction);
    attractionByCell.set(attraction.gridId, existing);
  }
  const regions = Array.isArray(analysis.regions) ? [...analysis.regions]
    .sort((a, b) => Number(a.rank) - Number(b.rank)) : [];
  const rows = regions.map((region) => {
    const ids = new Set(region.gridIds ?? []);
    const names = [...ids].flatMap((id) => attractionByCell.get(id) ?? [])
      .sort((a, b) => a.rank - b.rank)
      .map((attraction) => attraction.name);
    const populationSum = [...ids].reduce((regionSum, id) => {
      const values = dashboardPopulation.cells?.[id];
      if (!Array.isArray(values) || !values.length) return regionSum;
      const hourlyAverage = values.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0) / values.length;
      return regionSum + hourlyAverage;
    }, 0);
    return { ...region, populationSum, attractionNames: [...new Set(names)] };
  }).sort((a, b) => b.populationSum - a.populationSum || Number(a.rank) - Number(b.rank));
  renderList(
    document.querySelector('#dashboard-hotspot-list'),
    rows,
    (row) => `${row.dominantDong || '행정동 정보 없음'} · 생활인구 합 ${dashboardPeople.format(row.populationSum)}명`,
    (row) => `${dashboardNumber.format(row.gridCount)}개 격자${row.attractionNames.length ? ' · 인기관광지 ' + row.attractionNames.join(' · ') : ''}`,
    { limit: 20, getKey: (row) => row.dominantDong || '행정동 정보 없음' },
  );
}

function parseGridPosition(cellId) {
  const match = String(cellId).match(/^.{2}(\d{4})(\d{4})$/u);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

function average(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function lodgingRows() {
  const ids = new Set([
    ...Object.keys(dashboardPopulation.cells ?? {}),
    ...Object.keys(dashboardAccommodation.cells ?? {}),
  ]);
  return [...ids].map((id) => {
    if (!parseGridPosition(id)) return null;
    const population = dashboardPopulation.cells?.[id];
    const counts = dashboardAccommodation.cells?.[id] ?? {};
    return {
      id,
      night: Array.isArray(population) && Number.isFinite(Number(population[4])) ? Number(population[4]) : 0,
      tourism: Number(counts.tourism) || 0,
      cityHomestay: Number(counts.cityHomestay) || 0,
      generalLodging: Number(counts.generalLodging) || 0,
      hanok: Number(counts.hanok) || 0,
      total: (Number(counts.tourism) || 0) + (Number(counts.cityHomestay) || 0)
        + (Number(counts.generalLodging) || 0) + (Number(counts.hanok) || 0),
    };
  }).filter(Boolean);
}

function renderLodgingRankings() {
  const category = lodgingCategories[dashboardSelectedLodging];
  const rows = lodgingRows();
  const nightAverage = average(rows.map((row) => row.night));
  const lodgingAverage = average(rows.map((row) => row[category.key]));

  const ratios = rows.filter((row) => row.night > nightAverage && row.night > 0)
    .map((row) => ({ ...row, ratio: row[category.key] / row.night }))
    .sort((a, b) => b.ratio - a.ratio || a.id.localeCompare(b.id, 'ko'));
  document.querySelector('#dashboard-ratio-title').textContent = `야간인구 대비 ${category.label} 비율 상위 10개 격자`;
  document.querySelector('#dashboard-ratio-note').textContent = `${category.label} 개수 ÷ 야간인구 · 야간인구가 전체 평균을 초과한 격자`;
  renderList(
    document.querySelector('#dashboard-ratio-list'),
    ratios,
    (row) => primaryDistrict(row.id),
    (row) => `${dashboardRatio.format(row.ratio)}곳/명 · ${dashboardNumber.format(row[category.key])}곳 / 야간인구 ${dashboardPeople.format(row.night)}명`,
  );

  const highNightRows = rows.filter((row) => row.night >= nightAverage && row[category.key] <= lodgingAverage)
    .sort((a, b) => b.night - a.night || a.id.localeCompare(b.id, 'ko'));
  document.querySelector('#dashboard-high-night-title').textContent = `야간인구는 평균 이상, ${category.label} 개수는 평균 이하`;
  document.querySelector('#dashboard-high-night-note').textContent = `${category.label} 개수의 격자 평균 이하`;
  document.querySelector('#dashboard-high-night-count').textContent = `조건에 맞는 격자 총 ${dashboardNumber.format(highNightRows.length)}개`;
  renderList(
    document.querySelector('#dashboard-high-night-list'),
    highNightRows,
    (row) => primaryDistrict(row.id),
    (row) => `야간인구 ${dashboardPeople.format(row.night)}명 · ${dashboardNumber.format(row[category.key])}곳`,
  );
}

for (const tab of document.querySelectorAll('[data-dashboard-lodging-type]')) {
  tab.addEventListener('click', () => {
    dashboardSelectedLodging = tab.dataset.dashboardLodgingType;
    document.querySelectorAll('[data-dashboard-lodging-type]').forEach((candidate) => {
      candidate.setAttribute('aria-pressed', String(candidate === tab));
    });
    if (dashboardPopulation && dashboardAccommodation) renderLodgingRankings();
  });
}

async function loadDashboard() {
  try {
    const paths = [
      'data/population-grid.json',
      'data/grid-districts.json',
      'data/hotspot_analysis.json',
      'data/popular_tourist_attractions.json',
      'data/accommodation-density-grid.json',
    ];
    const responses = await Promise.all(paths.map((path) => fetch(path, { cache: 'no-store' })));
    const failedPath = paths[responses.findIndex((response) => !response.ok)];
    if (failedPath) throw new Error(`대시보드 자료를 불러오지 못했습니다: ${failedPath}`);
    const [population, districts, hotspots, attractions, accommodation] = await Promise.all(responses.map((response) => response.json()));
    dashboardPopulation = population;
    dashboardDistricts = districts;
    dashboardAccommodation = accommodation;
    renderPopulationDifference();
    renderAccommodationComparison();
    renderHotspotRegions(hotspots, attractions);
    renderLodgingRankings();
  } catch (error) {
    console.error(error);
    for (const selector of ['#dashboard-population-list', '#dashboard-sleep-day-list', '#dashboard-sleep-night-list', '#dashboard-tour-day-list', '#dashboard-tour-night-list', '#dashboard-hotspot-list', '#dashboard-ratio-list', '#dashboard-high-night-list']) {
      addEmptyMessage(document.querySelector(selector), '요약 자료를 불러오지 못했습니다.');
    }
  } finally {
    const remaining = Math.max(0, 320 - (Date.now() - dashboardLoadingStartedAt));
    window.setTimeout(() => {
      dashboardLoading.hidden = true;
    }, remaining);
  }
}

loadDashboard();
