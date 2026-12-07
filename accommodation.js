const mapTarget = document.querySelector('#accommodation-map');
const label = document.body.dataset.accommodationLabel || '숙박업';
const type = document.body.dataset.accommodation;
const ns = 'http://www.w3.org/2000/svg';
const countFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const decimalFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const modeButtons = [...document.querySelectorAll('[data-map-mode]')];
let features = null;
let accommodationData = null;
let populationData = null;
let populationRequest = null;
let comparisonData = null;
let comparisonRequest = null;
let currentMode = 'density';

function collectPoints(value, output) {
  if (!Array.isArray(value)) return;
  if (typeof value[0] === 'number' && typeof value[1] === 'number') output.push(value);
  else value.forEach((child) => collectPoints(child, output));
}

function projector(sourceFeatures) {
  const points = [];
  sourceFeatures.forEach((feature) => collectPoints(feature.geometry.coordinates, points));
  const centerLat = points.reduce((sum, point) => sum + point[1], 0) / points.length;
  const cosine = Math.cos(centerLat * Math.PI / 180);
  const xs = points.map(([longitude]) => longitude * cosine);
  const ys = points.map(([, latitude]) => latitude);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const width = 900, height = 610, paddingX = 54, paddingY = 58;
  const scale = Math.min((width - paddingX * 2) / (maxX - minX), (height - paddingY * 2) / (maxY - minY));
  const offsetX = (width - (maxX - minX) * scale) / 2;
  const offsetY = (height - (maxY - minY) * scale) / 2;
  return ([longitude, latitude]) => [offsetX + (longitude * cosine - minX) * scale, height - offsetY - (latitude - minY) * scale];
}

function geometryPath(geometry, project) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.map((polygon) => polygon.map((ring) => ring.map((point, index) => {
    const [x, y] = project(point);
    return `${index ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ') + ' Z').join(' ')).join(' ');
}

function densityColor(value, maximum) {
  const stops = [[249, 251, 254], [183, 204, 228], [34, 75, 126]];
  const strength = maximum > 0 ? Math.sqrt(Math.max(0, Math.min(1, value / maximum))) : 0;
  const scaled = strength * (stops.length - 1);
  const index = Math.min(stops.length - 2, Math.floor(scaled));
  const fraction = scaled - index;
  const rgb = stops[index].map((channel, i) => Math.round(channel + (stops[index + 1][i] - channel) * fraction));
  return `rgb(${rgb.join(',')})`;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function percentileRank(value, values) {
  if (values.length < 2) return 0.5;
  let below = 0, equal = 0;
  for (const candidate of values) {
    if (candidate < value) below += 1;
    else if (candidate === value) equal += 1;
  }
  return (below + Math.max(0, equal - 1) / 2) / (values.length - 1);
}

function interpolateColor(start, end, strength) {
  const rgb = start.map((channel, index) => Math.round(channel + (end[index] - channel) * strength));
  return `rgb(${rgb.join(',')})`;
}

function pearson(records) {
  if (records.length < 2) return null;
  const meanNight = records.reduce((sum, row) => sum + row.night, 0) / records.length;
  const meanDensity = records.reduce((sum, row) => sum + row.density, 0) / records.length;
  let covariance = 0, nightVariance = 0, densityVariance = 0;
  for (const row of records) {
    const nightDelta = row.night - meanNight;
    const densityDelta = row.density - meanDensity;
    covariance += nightDelta * densityDelta;
    nightVariance += nightDelta ** 2;
    densityVariance += densityDelta ** 2;
  }
  const denominator = Math.sqrt(nightVariance * densityVariance);
  return denominator ? covariance / denominator : null;
}

function setModeButtons(mode) {
  currentMode = mode;
  for (const button of modeButtons) button.setAttribute('aria-pressed', String(button.dataset.mapMode === mode));
}

function setLegend(mode) {
  const legend = document.querySelector('#accommodation-legend');
  if (mode === 'density') {
    legend.className = 'density-legend';
    legend.innerHTML = '<span>낮음</span><i></i><span>높음</span><small>업소 수 / km² × 100</small>';
  } else if (mode === 'stay-overlap') {
    legend.className = 'relationship-legend stay-overlap-legend';
    legend.innerHTML = '<span class="relationship-legend__key"><i class="stay-density-key--navy"></i>숙박하는 동네 · 민박 밀도 상위 20%</span><span class="relationship-legend__key"><i class="stay-density-key--orange"></i>숙박하는 동네 · 민박 밀도 상위 20% 미만</span>';
  } else {
    legend.className = 'relationship-legend';
    legend.innerHTML = '<span class="relationship-legend__key"><i class="relationship-legend__black"></i>기준 미달·자료 없음</span><span class="relationship-legend__key"><i class="relationship-legend__color"></i>두 지표 모두 중앙값 초과</span><div class="relationship-legend__ramp"><span>연함</span><i></i><span>진함</span><small>두 값의 상대 수준</small></div>';
  }
}

function drawMap(mode = currentMode) {
  if (!features) return;
  const project = projector(features);
  const densities = new Map();
  let maximum = 0;
  for (const feature of features) {
    const code = String(feature.properties.code);
    const count = Number(accommodationData?.countsByDong?.[code] ?? 0);
    const area = Number(accommodationData?.areaKm2ByDong?.[code] ?? 1);
    const density = area > 0 ? count / area * 100 : 0;
    densities.set(code, { count, area, density });
    maximum = Math.max(maximum, density);
  }

  const records = [];
  if (mode === 'relationship' && populationData) {
    for (const feature of features) {
      const code = String(feature.properties.code);
      const metric = densities.get(code);
      const night = Number(populationData.districts?.[code]?.values?.[4]);
      if (!metric || !Number.isFinite(night) || metric.area <= 0) continue;
      records.push({ code, night, ...metric });
    }
  }

  const nightMedian = records.length ? median(records.map((row) => row.night)) : 0;
  const densityMedian = records.length ? median(records.map((row) => row.density)) : 0;
  const nightValues = records.map((row) => row.night);
  const densityValues = records.map((row) => row.density);
  const comparisonRows = new Map(records.map((row) => [row.code, row]));
  const correlation = records.length ? pearson(records) : null;
  const topDensityCodes = new Set([...densities.entries()]
    .filter(([, metric]) => Number.isFinite(metric.density))
    .sort(([codeA, metricA], [codeB, metricB]) => metricB.density - metricA.density || codeA.localeCompare(codeB))
    .slice(0, Math.ceil(densities.size * 0.2))
    .map(([code]) => code));
  const sleepingCodes = new Set();
  if (mode === 'stay-overlap' && comparisonData?.districts) {
    for (const feature of features) {
      const code = String(feature.properties.code);
      const averages = comparisonData.districts[code];
      if (averages && Number.isFinite(averages.dawnAverage) && averages.dawnAverage > 0
        && Number.isFinite(averages.daytimeAverage) && averages.daytimeAverage / averages.dawnAverage < 1) {
        sleepingCodes.add(code);
      }
    }
  }
  const overlapCount = [...sleepingCodes].filter((code) => topDensityCodes.has(code)).length;

  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 900 610');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('aria-label', mode === 'density'
    ? `서울시 행정동별 ${label} 밀도`
    : mode === 'stay-overlap'
      ? '서울시 숙박 중심 행정동과 외국인관광도시민박업 상위 20% 중첩 지도'
      : `서울시 행정동별 04시 생활인구와 ${label} 밀도 비교`);

  for (const feature of features) {
    const code = String(feature.properties.code);
    const metric = densities.get(code);
    const row = comparisonRows.get(code);
    const isSleeping = sleepingCodes.has(code);
    const overlaps = isSleeping && topDensityCodes.has(code);
    const bothHigh = Boolean(mode === 'relationship' && row && row.night > nightMedian && row.density > densityMedian);
    const rank = row ? Math.min(percentileRank(row.night, nightValues), percentileRank(row.density, densityValues)) : 0;
    const strength = bothHigh ? Math.max(0, Math.min(1, (rank - 0.5) * 2)) : 0;
    const fill = mode === 'density'
      ? densityColor(metric?.density ?? 0, maximum)
      : mode === 'stay-overlap'
        ? overlaps ? '#183b68' : isSleeping ? '#f2c18d' : '#f5f8fc'
        : bothHigh ? interpolateColor([29, 75, 128], [20, 52, 91], strength) : '#f5f8fc';
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('class', 'dong-shape');
    path.setAttribute('d', geometryPath(feature.geometry, project));
    path.setAttribute('fill-rule', 'evenodd');
    path.setAttribute('fill', fill);
    const title = document.createElementNS(ns, 'title');
    if (mode === 'density') {
      title.textContent = `${feature.properties.name} · ${label} ${countFormat.format(metric?.count ?? 0)}개 · 면적 ${decimalFormat.format(metric?.area ?? 0)}km² · 밀도 ${decimalFormat.format(metric?.density ?? 0)}개/100km²`;
    } else if (mode === 'stay-overlap') {
      const averages = comparisonData?.districts?.[code];
      title.textContent = `${feature.properties.name} · ${overlaps ? '숙박 중심·민박 밀도 상위 20% 중첩' : isSleeping ? '숙박 중심·민박 밀도 상위 20% 미만' : '숙박 중심 아님'} · 민박 밀도 ${decimalFormat.format(metric?.density ?? 0)}개/100km²${averages ? ` · 새벽 ${countFormat.format(averages.dawnAverage)}명 · 낮 ${countFormat.format(averages.daytimeAverage)}명` : ''}`;
    } else if (row) {
      title.textContent = `${feature.properties.name} · 04시 인구 ${countFormat.format(row.night)}명 · ${label} ${countFormat.format(row.count)}개 · 밀도 ${decimalFormat.format(row.density)}개/100km² · ${bothHigh ? `두 지표 모두 중앙값 초과, 상대 수준 ${Math.round(strength * 100)}%` : '두 지표 중 하나 이상 중앙값 이하'}`;
    } else {
      title.textContent = `${feature.properties.name} · 비교 자료 없음`;
    }
    path.append(title);
    svg.append(path);
  }

  mapTarget.replaceChildren(svg);
  document.querySelector('#accommodation-dong-count').textContent = `${features.length}개 행정동`;
  setLegend(mode);
  if (mode === 'density') {
    document.querySelector('#accommodation-status').textContent = `최대 ${decimalFormat.format(maximum)}개/100km²`;
    document.querySelector('#accommodation-map-note').textContent = '영업 중인 업소 수 / km²';
    mapTarget.setAttribute('aria-label', `서울시 행정동별 ${label} 밀도 지도`);
  } else if (mode === 'stay-overlap') {
    document.querySelector('#accommodation-status').textContent = `숙박 중심 ${sleepingCodes.size}개 동 · 상위 20% 중첩 ${overlapCount}개 동`;
    document.querySelector('#accommodation-map-note').textContent = '남색: 숙박 중심이면서 민박 밀도 상위 20% · 연한 주황: 숙박 중심이지만 민박 밀도 상위 20% 미만';
    mapTarget.setAttribute('aria-label', '서울시 숙박 중심 행정동과 민박업 밀도 상위 20% 중첩 지도');
  } else {
    document.querySelector('#accommodation-status').textContent = Number.isFinite(correlation) ? `Pearson r ${correlation.toFixed(3)}` : 'Pearson r 계산 불가';
    document.querySelector('#accommodation-map-note').textContent = '두 지표가 모두 중앙값을 넘는 동만 표시';
    mapTarget.setAttribute('aria-label', `서울시 행정동별 04시 생활인구와 ${label} 밀도 비교 지도`);
  }
}

async function ensureComparisonData() {
  if (comparisonData) return comparisonData;
  if (!comparisonRequest) {
    comparisonRequest = fetch('/api/population-comparison').then(async (response) => {
      if (!response.ok) throw new Error('최근 7개 제공일 숙박·관광 비교 자료를 불러오지 못했습니다.');
      comparisonData = await response.json();
      return comparisonData;
    }).catch((error) => {
      comparisonRequest = null;
      throw error;
    });
  }
  return comparisonRequest;
}

async function ensurePopulation() {
  if (populationData) return populationData;
  if (!populationRequest) {
    populationRequest = fetch('/api/population').then(async (response) => {
      if (!response.ok) throw new Error('04시 생활인구 자료를 불러오지 못했습니다.');
      populationData = await response.json();
      return populationData;
    }).catch((error) => {
      populationRequest = null;
      throw error;
    });
  }
  return populationRequest;
}

async function selectMode(mode) {
  setModeButtons(mode);
  if (mode === 'relationship') {
    document.querySelector('#accommodation-status').textContent = '04시 자료 연결 중';
    try {
      await ensurePopulation();
      if (currentMode === 'relationship') drawMap('relationship');
    } catch (error) {
      console.error(error);
      setModeButtons('density');
      drawMap('density');
      document.querySelector('#accommodation-status').textContent = '04시 자료 연결 실패';
      document.querySelector('#accommodation-map-note').textContent = '자료 연결을 확인해 주세요.';
    }
  } else if (mode === 'stay-overlap') {
    document.querySelector('#accommodation-status').textContent = '숙박 중심 행정동 비교 중';
    try {
      await ensureComparisonData();
      if (currentMode === 'stay-overlap') drawMap('stay-overlap');
    } catch (error) {
      console.error(error);
      if (currentMode !== 'stay-overlap') return;
      setModeButtons('density');
      drawMap('density');
      document.querySelector('#accommodation-status').textContent = '비교 자료 연결 실패';
      document.querySelector('#accommodation-map-note').textContent = '최근 7개 제공일 숙박·관광 비교 자료를 불러오지 못했습니다.';
    }
  } else {
    drawMap(mode);
  }
}

modeButtons.forEach((button) => button.addEventListener('click', () => selectMode(button.dataset.mapMode)));

async function start() {
  try {
    const boundaryResponse = await fetch('data/boundaries.json');
    if (!boundaryResponse.ok) throw new Error('행정동 경계 자료를 불러오지 못했습니다.');
    const boundaryData = await boundaryResponse.json();
    features = boundaryData.features;
    document.querySelector('#accommodation-dong-count').textContent = `${features.length}개 행정동`;
    drawMap('density');
    document.querySelector('#accommodation-status').textContent = '업소 수 불러오는 중';
    const groups = type === 'homestay' ? [1, 2, 3] : [null];
    const dataResponses = await Promise.all(groups.map((group) => fetch(
      `/api/accommodations?type=${encodeURIComponent(type)}${group ? `&group=${group}` : ''}`,
    )));
    if (dataResponses.some((response) => !response.ok)) throw new Error(`${label} 자료를 불러오지 못했습니다.`);
    const dataGroups = await Promise.all(dataResponses.map((response) => response.json()));
    accommodationData = {
      ...dataGroups[0],
      countsByDong: Object.fromEntries(Object.keys(dataGroups[0].countsByDong ?? {}).map((code) => [
        code,
        dataGroups.reduce((sum, group) => sum + Number(group.countsByDong?.[code] ?? 0), 0),
      ])),
      activeRecords: dataGroups.reduce((sum, group) => sum + Number(group.activeRecords ?? 0), 0),
      mappedLocations: dataGroups.reduce((sum, group) => sum + Number(group.mappedLocations ?? 0), 0),
      missingCoordinateLocations: dataGroups.reduce((sum, group) => sum + Number(group.missingCoordinateLocations ?? 0), 0),
    };
    drawMap('density');
    modeButtons.forEach((button) => { button.disabled = false; });
  } catch (error) {
    console.error(error);
    document.querySelector('#accommodation-status').textContent = '자료 연결 실패';
    document.querySelector('#accommodation-map-note').textContent = `${label} 자료를 불러오지 못했습니다.`;
  }
}

modeButtons.forEach((button) => { button.disabled = true; });
start();
