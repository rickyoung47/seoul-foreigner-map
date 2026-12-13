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
let dashboardRegionAnalysis = null;
let dashboardSelectedLodging = 'all';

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

function uniqueRegionRows(rows, limit = 10) {
  const seen = new Set();
  const result = [];
  for (const row of rows) {
    const district = primaryDistrict(row.id);
    const regionKey = dashboardDistricts?.cells?.[row.id]?.length ? district : row.id;
    if (seen.has(regionKey)) continue;
    seen.add(regionKey);
    result.push({ ...row, district, regionKey });
    if (result.length >= limit) break;
  }
  return result;
}

function createPopulationBar(label, value, maxValue, tooltipLabel, variant) {
  const row = document.createElement('div');
  row.className = 'dashboard-population-bar-row';
  const rowLabel = document.createElement('span');
  rowLabel.className = 'dashboard-population-bar-label';
  rowLabel.textContent = label;
  const track = document.createElement('span');
  track.className = 'dashboard-population-bar-track';
  const tooltip = tooltipLabel + ': ' + dashboardPeople.format(value) + '명';
  track.title = tooltip;
  track.setAttribute('role', 'img');
  track.setAttribute('aria-label', tooltip);
  const fill = document.createElement('span');
  fill.className = 'dashboard-population-bar-fill dashboard-population-bar-fill--' + variant;
  const width = maxValue > 0 ? Math.max(0, Math.min(100, value / maxValue * 100)) : 0;
  fill.style.width = width + '%';
  track.append(fill);
  row.append(rowLabel, track);
  return row;
}

function renderPopulationBarList(list, rows, options = {}) {
  const limit = options.limit ?? 10;
  const metric = options.metric ?? 'both';
  const commonRegionKeys = options.commonRegionKeys ?? new Set();
  const visibleRows = options.preUnique ? rows.slice(0, limit) : uniqueRegionRows(rows, limit);
  list.replaceChildren();
  if (!visibleRows.length) {
    addEmptyMessage(list, '표시할 지역이 없습니다.');
    return;
  }
  const maxDay = Number.isFinite(options.maxDay)
    ? options.maxDay
    : Math.max(0, ...visibleRows.map((row) => row.day));
  const maxNight = Number.isFinite(options.maxNight)
    ? options.maxNight
    : Math.max(0, ...visibleRows.map((row) => row.night));
  for (const row of visibleRows) {
    const item = document.createElement('li');
    const title = document.createElement('strong');
    title.className = 'dashboard-list__title';
    title.textContent = row.district || primaryDistrict(row.id);
    if (commonRegionKeys.has(row.regionKey)) {
      const badge = document.createElement('span');
      badge.className = 'dashboard-list__common-badge';
      badge.textContent = '공통 상위 지역';
      item.append(title, badge);
    } else {
      const bars = document.createElement('div');
      bars.className = 'dashboard-population-bars';
      if (metric === 'both' || metric === 'day') {
        bars.append(createPopulationBar('주간', row.day, maxDay, options.dayTooltipLabel ?? '주간인구', 'day'));
      }
      if (metric === 'both' || metric === 'night') {
        bars.append(createPopulationBar('야간', row.night, maxNight, options.nightTooltipLabel ?? '야간인구', 'night'));
      }
      item.append(title, bars);
    }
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
  const note = document.querySelector('#dashboard-population-note');
  if (note) note.textContent = '09–18시 주간 합계와 19–07시 야간 합계를 막대로 비교합니다.';
  renderPopulationBarList(
    document.querySelector('#dashboard-population-list'),
    rows,
    {
      dayTooltipLabel: '주간 생활인구 (09–18시 합)',
      nightTooltipLabel: '야간 생활인구 (19–07시 합)',
      maxDay: Math.max(0, ...rows.map((row) => row.day)),
      maxNight: Math.max(0, ...rows.map((row) => row.night)),
    },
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
  const sleeping = rows.filter((row) => row.day < row.night)
    .sort((a, b) => b.night - a.night || a.id.localeCompare(b.id, 'ko'));
  const touring = rows.filter((row) => row.day > row.night)
    .sort((a, b) => b.day - a.day || a.id.localeCompare(b.id, 'ko'));
  const lodgingTop = uniqueRegionRows(sleeping, 10);
  const tourismTop = uniqueRegionRows(touring, 10);
  const sharedMaxDay = Math.max(0, ...rows.map((row) => row.day));
  const sharedMaxNight = Math.max(0, ...rows.map((row) => row.night));
  const tourismRegionKeys = new Set(tourismTop.map((row) => row.regionKey));
  const commonRegionKeys = new Set(lodgingTop
    .filter((row) => tourismRegionKeys.has(row.regionKey))
    .map((row) => row.regionKey));
  renderPopulationBarList(
    document.querySelector('#dashboard-sleep-night-list'),
    lodgingTop,
    {
      limit: 10, preUnique: true, maxDay: sharedMaxDay, maxNight: sharedMaxNight,
      metric: 'day', commonRegionKeys,
      dayTooltipLabel: '주간인구 (14시 월평균)', nightTooltipLabel: '야간인구 (04시 월평균)',
    },
  );
  renderPopulationBarList(
    document.querySelector('#dashboard-tour-day-list'),
    tourismTop,
    {
      limit: 10, preUnique: true, maxDay: sharedMaxDay, maxNight: sharedMaxNight,
      metric: 'night', commonRegionKeys,
      dayTooltipLabel: '주간인구 (14시 월평균)', nightTooltipLabel: '야간인구 (04시 월평균)',
    },
  );

  const summarySleep = document.querySelector('#dashboard-summary-sleep');
  const summaryTour = document.querySelector('#dashboard-summary-tour');
  if (summarySleep) summarySleep.textContent = lodgingTop.map((row) => row.district).join(', ');
  if (summaryTour) summaryTour.textContent = tourismTop.map((row) => row.district).join(', ');

  const sharedRegions = lodgingTop.filter((row) => tourismRegionKeys.has(row.regionKey));
  const sharedNames = sharedRegions.map((row) => row.district);
  const overlapSentence = document.querySelector('#dashboard-summary-overlap-sentence');
  const overlapNames = document.querySelector('#dashboard-summary-overlap-names');
  if (overlapSentence) {
    overlapSentence.textContent = `숙박 상위 10곳과 관광 상위 10곳 중 겹치는 곳은 ${sharedNames.join(', ')} ${sharedNames.length}곳뿐입니다.`;
  }
  if (overlapNames) overlapNames.textContent = sharedNames.join(', ');
  const sharedCount = document.querySelector('#dashboard-overlap-count');
  if (sharedCount) sharedCount.textContent = '두 목록 공통 지역 ' + dashboardNumber.format(sharedRegions.length) + '곳';
  renderPopulationBarList(
    document.querySelector('#dashboard-overlap-list'),
    sharedRegions,
    {
      limit: 10, preUnique: true, maxDay: sharedMaxDay, maxNight: sharedMaxNight,
      metric: 'none', commonRegionKeys,
      dayTooltipLabel: '주간인구 (14시 월평균)', nightTooltipLabel: '야간인구 (04시 월평균)',
    },
  );
}

function renderHotspotRegions(analysis, attractionsData) {
  const attractionByCell = new Map();
  for (const attraction of attractionsData.attractions ?? []) {
    const existing = attractionByCell.get(attraction.gridId) ?? [];
    existing.push(attraction);
    attractionByCell.set(attraction.gridId, existing);
  }
  const rows = (Array.isArray(analysis.regions) ? analysis.regions : []).map((region) => {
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

  const list = document.querySelector('#dashboard-hotspot-list');
  list.replaceChildren();
  const maximumPopulation = Math.max(0, ...rows.map((row) => row.populationSum));
  const seenDistricts = new Set();
  const visibleRows = [];
  for (const row of rows) {
    const key = row.dominantDong || row.gridIds?.[0] || 'unknown-' + row.rank;
    if (seenDistricts.has(key)) continue;
    seenDistricts.add(key);
    visibleRows.push(row);
    if (visibleRows.length >= 20) break;
  }
  if (!visibleRows.length) {
    addEmptyMessage(list, '표시할 지역이 없습니다.');
    return;
  }
  for (const row of visibleRows) {
    const item = document.createElement('li');
    const content = document.createElement('div');
    content.className = 'dashboard-list__content';
    const title = document.createElement('strong');
    title.className = 'dashboard-list__title';
    title.textContent = row.dominantDong || '행정동 정보 없음';
    const detail = document.createElement('span');
    detail.className = 'dashboard-list__detail';
    detail.textContent = dashboardNumber.format(row.gridCount) + '개 격자'
      + (row.attractionNames.length ? ' · 인기관광지 ' + row.attractionNames.join(' · ') : '');
    content.append(title, detail);

    const track = document.createElement('span');
    track.className = 'dashboard-region-population-bar';
    const tooltip = '생활인구 합계: ' + dashboardPeople.format(row.populationSum) + '명';
    track.title = tooltip;
    track.setAttribute('role', 'img');
    track.setAttribute('aria-label', tooltip);
    const fill = document.createElement('span');
    fill.className = 'dashboard-region-population-bar__fill';
    const width = maximumPopulation > 0 ? Math.max(0, Math.min(100, row.populationSum / maximumPopulation * 100)) : 0;
    fill.style.width = width + '%';
    const value = document.createElement('strong');
    value.className = 'dashboard-region-population-bar__value';
    value.textContent = dashboardNumber.format(row.populationSum);
    track.append(fill, value);
    item.append(content, track);
    list.append(item);
  }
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

function renderLegacyLodgingRankings() {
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

function renderLodgingRankings() {
  const category = lodgingCategories[dashboardSelectedLodging];
  const regions = dashboardRegionAnalysis?.types?.[dashboardSelectedLodging];
  const activeRows = regions?.activationRegions ?? [];
  const shortageRows = regions?.shortageRegions ?? [];
  document.querySelector('#dashboard-ratio-title').textContent = '활성화 지역';
  document.querySelector('#dashboard-ratio-note').textContent = `국지 공간 군집 분석에서 ${category.label} 밀집 지역과 3페이지 숙박 중심지 군집이 겹치는 연결 구역 · 숙박업 수 ÷ 야간인구 순`;
  renderList(
    document.querySelector('#dashboard-ratio-list'),
    activeRows,
    (region) => region.name,
    (region) => `${dashboardRatio.format(region.ratio)}곳/명 · 숙박업 ${dashboardNumber.format(region.totalCount)}곳 / 야간인구 ${dashboardPeople.format(region.totalNight)}명 · ${region.gridCount}격자`,
    { limit: Infinity, getKey: (region) => region.gridIds.join('|') },
  );

  document.querySelector('#dashboard-high-night-title').textContent = '숙박업 부족 지역';
  document.querySelector('#dashboard-high-night-note').textContent = `${category.label} 밀집 군집에는 포함되지 않고 숙박 중심지 군집에 포함되는 격자를 연결한 구역`;
  document.querySelector('#dashboard-high-night-count').textContent = `${dashboardNumber.format(shortageRows.length)}개 연결 구역`;
  renderList(
    document.querySelector('#dashboard-high-night-list'),
    shortageRows,
    (region) => region.name,
    (region) => `${dashboardRatio.format(region.ratio)}곳/명 · 숙박업 ${dashboardNumber.format(region.totalCount)}곳 / 야간인구 ${dashboardPeople.format(region.totalNight)}명 · ${region.gridCount}격자`,
    { limit: Infinity, getKey: (region) => region.gridIds.join('|') },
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

const overlapToggle = document.querySelector('#dashboard-overlap-toggle');
const overlapPanel = document.querySelector('#dashboard-overlap-panel');
if (overlapToggle && overlapPanel) {
  overlapToggle.addEventListener('click', () => {
    const expanded = overlapToggle.getAttribute('aria-expanded') !== 'true';
    overlapToggle.setAttribute('aria-expanded', String(expanded));
    overlapToggle.setAttribute('aria-selected', String(expanded));
    overlapPanel.hidden = !expanded;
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
      'data/lodging-lisa-regions.json',
    ];
    const responses = await Promise.all(paths.map((path) => fetch(path, { cache: 'no-store' })));
    const failedPath = paths[responses.findIndex((response) => !response.ok)];
    if (failedPath) throw new Error(`대시보드 자료를 불러오지 못했습니다: ${failedPath}`);
    const [population, districts, hotspots, attractions, accommodation, regionAnalysis] = await Promise.all(responses.map((response) => response.json()));
    dashboardPopulation = population;
    dashboardDistricts = districts;
    dashboardAccommodation = accommodation;
    dashboardRegionAnalysis = regionAnalysis;
    renderPopulationDifference();
    renderAccommodationComparison();
    renderHotspotRegions(hotspots, attractions);
    renderLodgingRankings();
  } catch (error) {
    console.error(error);
    for (const selector of ['#dashboard-population-list', '#dashboard-sleep-night-list', '#dashboard-tour-day-list', '#dashboard-overlap-list', '#dashboard-hotspot-list', '#dashboard-ratio-list', '#dashboard-high-night-list']) {
      addEmptyMessage(document.querySelector(selector), '요약 자료를 불러오지 못했습니다.');
    }
    for (const selector of ['#dashboard-summary-sleep', '#dashboard-summary-tour', '#dashboard-summary-overlap-names']) {
      const summary = document.querySelector(selector);
      if (summary) summary.textContent = '요약 자료를 불러오지 못했습니다.';
    }
    const overlapSentence = document.querySelector('#dashboard-summary-overlap-sentence');
    if (overlapSentence) overlapSentence.textContent = '겹치는 상위 지역을 계산하지 못했습니다.';
  } finally {
    const remaining = Math.max(0, 320 - (Date.now() - dashboardLoadingStartedAt));
    window.setTimeout(() => {
      dashboardLoading.hidden = true;
    }, remaining);
  }
}

loadDashboard();
