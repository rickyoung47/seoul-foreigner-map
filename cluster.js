const SVG_NS = 'http://www.w3.org/2000/svg';
const PERMUTATIONS = 19999;
const SIGNIFICANCE = 0.05;
const valueFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const countFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const mapElements = {
  lisa: document.querySelector('#cluster-map'),
  topTwenty: document.querySelector('#top-twenty-map'),
};

let comparisonData = null;
let features = [];
let adjacency = [];
let selectedCode = null;
const maps = new Map();
let lodgingAnalysis = null;
let tourismAnalysis = null;
let topTwentySets = { lodging: new Set(), tourism: new Set() };

function formatDate(date) {
  if (!/^\d{8}$/.test(String(date ?? ''))) return '날짜 정보 없음';
  return `${date.slice(0, 4)}.${date.slice(4, 6)}.${date.slice(6, 8)}`;
}

function formatPeople(value) {
  return Number.isFinite(value) ? `${valueFormat.format(value)}명` : '자료 없음';
}

function formatPValue(value) {
  if (!Number.isFinite(value)) return '—';
  return value < 0.00001 ? '<0.00001' : value.toFixed(5);
}

function readMetric(code, metric) {
  const district = comparisonData?.districts?.[code];
  if (!district) return null;
  const value = metric === 'lodging' ? district.dawnAverage : district.daytimeAverage;
  return Number.isFinite(value) ? value : null;
}

function collectPositions(value, result) {
  if (!Array.isArray(value)) return;
  if (typeof value[0] === 'number' && typeof value[1] === 'number') {
    result.push(value);
    return;
  }
  for (const child of value) collectPositions(child, result);
}

function makeProjector(inputFeatures) {
  const positions = [];
  for (const feature of inputFeatures) collectPositions(feature.geometry.coordinates, positions);
  const centerLat = positions.reduce((sum, point) => sum + point[1], 0) / positions.length;
  const cosine = Math.cos(centerLat * Math.PI / 180);
  const xs = positions.map(([longitude]) => longitude * cosine);
  const ys = positions.map(([, latitude]) => latitude);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const viewSize = 900, padding = 75;
  const scale = Math.min((viewSize - padding * 2) / (maxX - minX), (viewSize - padding * 2) / (maxY - minY));
  const offsetX = (viewSize - (maxX - minX) * scale) / 2;
  const offsetY = (viewSize - (maxY - minY) * scale) / 2;
  return ([longitude, latitude]) => [
    offsetX + (longitude * cosine - minX) * scale,
    viewSize - offsetY - (latitude - minY) * scale,
  ];
}

function ringPath(ring, project) {
  return ring.map((point, index) => {
    const [x, y] = project(point);
    return `${index === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ') + ' Z';
}

function geometryPath(geometry, project) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.map((polygon) => polygon.map((ring) => ringPath(ring, project)).join(' ')).join(' ');
}

function exteriorRings(geometry) {
  if (geometry.type === 'Polygon') return geometry.coordinates.length ? [geometry.coordinates[0]] : [];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates.map((polygon) => polygon[0]).filter(Boolean);
  return [];
}

function buildQueenAdjacency(inputFeatures) {
  const vertexOwners = new Map();
  inputFeatures.forEach((feature, featureIndex) => {
    for (const ring of exteriorRings(feature.geometry)) {
      for (const [longitude, latitude] of ring) {
        const key = `${longitude.toFixed(6)},${latitude.toFixed(6)}`;
        let owners = vertexOwners.get(key);
        if (!owners) vertexOwners.set(key, owners = new Set());
        owners.add(featureIndex);
      }
    }
  });

  const neighborSets = inputFeatures.map(() => new Set());
  for (const owners of vertexOwners.values()) {
    const indices = [...owners];
    for (let first = 0; first < indices.length; first += 1) {
      for (let second = first + 1; second < indices.length; second += 1) {
        neighborSets[indices[first]].add(indices[second]);
        neighborSets[indices[second]].add(indices[first]);
      }
    }
  }
  return neighborSets.map((neighbors) => [...neighbors]);
}

function createRandom(seed) {
  let state = seed >>> 0 || 0x9e3779b9;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

function shuffle(values, random) {
  const result = Float64Array.from(values);
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

function sampleOtherValuesMean(values, excludedIndex, sampleSize, random, marks, generation) {
  const populationSize = values.length - 1;
  let sum = 0;
  for (let index = populationSize - sampleSize; index < populationSize; index += 1) {
    let candidate = Math.floor(random() * (index + 1));
    if (marks[candidate] === generation) candidate = index;
    marks[candidate] = generation;
    const valueIndex = candidate >= excludedIndex ? candidate + 1 : candidate;
    sum += values[valueIndex];
  }
  return sum / sampleSize;
}

function localClusterType(zScore, spatialLag) {
  if (zScore > 0 && spatialLag > 0) return 'high-high';
  if (zScore < 0 && spatialLag < 0) return 'low-low';
  if (zScore > 0 && spatialLag < 0) return 'high-low';
  if (zScore < 0 && spatialLag > 0) return 'low-high';
  return 'none';
}

function applyFdr(localResults) {
  const sorted = localResults.filter((item) => Number.isFinite(item.pValue)).sort((a, b) => a.pValue - b.pValue);
  let cutoff = 0;
  sorted.forEach((item, index) => {
    if (item.pValue <= SIGNIFICANCE * (index + 1) / sorted.length) cutoff = item.pValue;
  });
  for (const item of localResults) item.significant = cutoff > 0 && item.pValue <= cutoff;
}

async function analyzeMoran(values, queenNeighbors, seed) {
  const featureIndices = values.map((value, index) => Number.isFinite(value) ? index : -1).filter((index) => index >= 0);
  const n = featureIndices.length;
  if (n < 3) return { moranI: null, pValue: null, localByFeature: new Map(), hotspots: new Set(), sampleSize: n };

  const mean = featureIndices.reduce((sum, index) => sum + values[index], 0) / n;
  const deviations = Float64Array.from(featureIndices, (index) => values[index] - mean);
  const sumSquares = deviations.reduce((sum, value) => sum + value * value, 0);
  if (sumSquares <= 0) return { moranI: null, pValue: null, localByFeature: new Map(), hotspots: new Set(), sampleSize: n };

  const slotByFeature = new Map(featureIndices.map((featureIndex, slot) => [featureIndex, slot]));
  const neighborsBySlot = featureIndices.map((featureIndex) => queenNeighbors[featureIndex]
    .map((neighbor) => slotByFeature.get(neighbor))
    .filter((slot) => slot != null));
  const weightedRows = neighborsBySlot.filter((neighbors) => neighbors.length > 0).length;
  if (weightedRows === 0) return { moranI: null, pValue: null, localByFeature: new Map(), hotspots: new Set(), sampleSize: n };

  const secondMoment = sumSquares / n;
  const localStatistics = neighborsBySlot.map((neighbors, slot) => {
    if (!neighbors.length) return { slot, localI: null, lag: null, cluster: 'none', pValue: null, significant: false };
    const lag = neighbors.reduce((sum, neighbor) => sum + deviations[neighbor], 0) / neighbors.length;
    return {
      slot,
      lag,
      localI: deviations[slot] * lag / secondMoment,
      cluster: localClusterType(deviations[slot], lag),
      pValue: null,
      significant: false,
    };
  });

  const globalStatistic = (permuted) => {
    let numerator = 0;
    for (let slot = 0; slot < n; slot += 1) {
      const neighbors = neighborsBySlot[slot];
      if (!neighbors.length) continue;
      let lag = 0;
      for (const neighbor of neighbors) lag += permuted[neighbor];
      numerator += permuted[slot] * lag / neighbors.length;
    }
    return (n / weightedRows) * numerator / sumSquares;
  };

  const observedMoran = globalStatistic(deviations);
  const random = createRandom(seed);
  let globalExtreme = 0;
  for (let permutation = 0; permutation < PERMUTATIONS; permutation += 1) {
    const randomized = shuffle(deviations, random);
    if (Math.abs(globalStatistic(randomized)) >= Math.abs(observedMoran)) globalExtreme += 1;
    if ((permutation + 1) % 250 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  const globalP = (globalExtreme + 1) / (PERMUTATIONS + 1);

  let completedLocalPermutations = 0;
  for (const local of localStatistics) {
    const neighbors = neighborsBySlot[local.slot];
    if (!neighbors.length || !Number.isFinite(local.localI)) continue;
    let extreme = 0;
    const observedAbsolute = Math.abs(local.localI);
    const sampleMarks = new Int32Array(n - 1);
    for (let permutation = 0; permutation < PERMUTATIONS; permutation += 1) {
      const lag = sampleOtherValuesMean(deviations, local.slot, neighbors.length, random, sampleMarks, permutation + 1);
      const permutedLocal = deviations[local.slot] * lag / secondMoment;
      if (Math.abs(permutedLocal) >= observedAbsolute) extreme += 1;
      completedLocalPermutations += 1;
      if (completedLocalPermutations % 20000 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    local.pValue = (extreme + 1) / (PERMUTATIONS + 1);
  }
  applyFdr(localStatistics);

  const localByFeature = new Map();
  const hotspots = new Set();
  localStatistics.forEach((local) => {
    const featureIndex = featureIndices[local.slot];
    localByFeature.set(featureIndex, local);
    if (local.cluster === 'high-high' && local.significant) hotspots.add(featureIndex);
  });
  return { moranI: observedMoran, pValue: globalP, localByFeature, hotspots, sampleSize: n };
}

function selectTopTwenty(values) {
  const ranked = values.map((value, index) => ({ index, value }))
    .filter((item) => Number.isFinite(item.value))
    .sort((a, b) => b.value - a.value || String(features[a.index].properties.name).localeCompare(String(features[b.index].properties.name), 'ko'));
  const count = Math.ceil(ranked.length * 0.2);
  const selected = new Set(ranked.slice(0, count).map((item) => item.index));
  return { selected, count };
}

function buildOverlap(lodgingValues, tourismValues) {
  const lodging = selectTopTwenty(lodgingValues);
  const tourism = selectTopTwenty(tourismValues);
  const intersection = [...lodging.selected].filter((index) => tourism.selected.has(index));
  const union = new Set([...lodging.selected, ...tourism.selected]);
  const ratio = union.size ? intersection.length / union.size : 0;
  topTwentySets = { lodging: lodging.selected, tourism: tourism.selected };
  document.querySelector('#overlap-rate-value').textContent = `${(ratio * 100).toFixed(1)}%`;
  document.querySelector('#overlap-intersection-count').textContent = `${intersection.length}개 행정동`;
  document.querySelector('#overlap-union-count').textContent = `${union.size}개 행정동`;
  document.querySelector('#overlap-cut-count').textContent = `숙박 ${lodging.count}개 · 관광 ${tourism.count}개`;
  applyTopTwentyColors();
}

function lisaLabel(index) {
  const hasLodging = lodgingAnalysis?.hotspots.has(index) ?? false;
  const hasTourism = tourismAnalysis?.hotspots.has(index) ?? false;
  if (hasLodging && hasTourism) return '숙박·관광 High-High 중첩';
  if (hasLodging) return '숙박 High-High';
  if (hasTourism) return '관광 High-High';
  return '유의한 High-High 없음';
}

function createPattern(defs, id) {
  const pattern = document.createElementNS(SVG_NS, 'pattern');
  pattern.setAttribute('id', id);
  pattern.setAttribute('width', '8');
  pattern.setAttribute('height', '8');
  pattern.setAttribute('patternUnits', 'userSpaceOnUse');
  pattern.setAttribute('patternTransform', 'rotate(45)');
  const orange = document.createElementNS(SVG_NS, 'rect');
  orange.setAttribute('width', '4');
  orange.setAttribute('height', '8');
  orange.setAttribute('fill', '#f97316');
  const green = document.createElementNS(SVG_NS, 'rect');
  green.setAttribute('x', '4');
  green.setAttribute('width', '4');
  green.setAttribute('height', '8');
  green.setAttribute('fill', '#16a34a');
  pattern.append(orange, green);
  defs.append(pattern);
}

function applyClusterColors() {
  const shapes = maps.get('lisa')?.shapes;
  if (!shapes) return;
  for (const [index, path] of shapes.entries()) {
    const hasLodging = lodgingAnalysis?.hotspots.has(index) ?? false;
    const hasTourism = tourismAnalysis?.hotspots.has(index) ?? false;
    const fill = hasLodging && hasTourism
      ? 'url(#cluster-lisa-overlap-pattern)'
      : hasLodging ? '#f97316' : hasTourism ? '#16a34a' : '#e6edf3';
    path.setAttribute('fill', fill);
    path.classList.toggle('is-selected', selectedCode === String(features[index].properties.code));
    const code = String(features[index].properties.code);
    const metrics = comparisonData?.districts?.[code];
    const title = path.querySelector('title');
    title.textContent = metrics
      ? `${features[index].properties.name} · 새벽 숙박인구 ${formatPeople(metrics.dawnAverage)} · 낮 관광인구 ${formatPeople(metrics.daytimeAverage)} · ${lisaLabel(index)}`
      : `${features[index].properties.name} · 자료 없음`;
  }
}

function applyTopTwentyColors() {
  const shapes = maps.get('topTwenty')?.shapes;
  if (!shapes) return;
  for (const [index, path] of shapes.entries()) {
    const inLodging = topTwentySets.lodging.has(index);
    const inTourism = topTwentySets.tourism.has(index);
    const fill = inLodging && inTourism
      ? 'url(#cluster-top-twenty-overlap-pattern)'
      : inLodging ? '#f97316' : inTourism ? '#16a34a' : '#e6edf3';
    path.setAttribute('fill', fill);
    path.classList.toggle('is-selected', selectedCode === String(features[index].properties.code));
    const code = String(features[index].properties.code);
    const metrics = comparisonData?.districts?.[code];
    const membership = inLodging && inTourism
      ? '숙박·관광 상위 20% 공통 중심지'
      : inLodging ? '숙박인구 상위 20% 중심지'
        : inTourism ? '관광인구 상위 20% 중심지' : '상위 20% 중심지 아님';
    path.querySelector('title').textContent = metrics
      ? `${features[index].properties.name} · ${membership} · 새벽 숙박인구 ${formatPeople(metrics.dawnAverage)} · 낮 관광인구 ${formatPeople(metrics.daytimeAverage)}`
      : `${features[index].properties.name} · 자료 없음`;
  }
}

function updateMoranCard(prefix, analysis, metricLabel) {
  document.querySelector(`#${prefix}-moran-i`).textContent = Number.isFinite(analysis.moranI) ? analysis.moranI.toFixed(3) : '—';
  document.querySelector(`#${prefix}-moran-p`).textContent = formatPValue(analysis.pValue);
  const countId = prefix === 'lodging' ? '#lodging-hotspot-count' : '#tourism-hotspot-count';
  document.querySelector(countId).textContent = `${countFormat.format(analysis.hotspots.size)}개`;
  const summary = document.querySelector(`#${prefix}-moran-summary`);
  if (!Number.isFinite(analysis.moranI)) {
    summary.textContent = '값이 일정하거나 인접 구역이 부족해 계산할 수 없습니다.';
  } else if (analysis.pValue <= SIGNIFICANCE) {
    const tendency = analysis.moranI > 0 ? '비슷한 인구 규모의 행정동이 모이는' : '서로 다른 인구 규모의 행정동이 이웃하는';
    summary.textContent = `통계적으로 유의한 공간 패턴입니다. ${tendency} 경향이 있습니다 (${metricLabel}, n=${analysis.sampleSize}).`;
  } else {
    summary.textContent = `공간 패턴은 ${analysis.moranI > 0 ? '양의' : '음의'} 방향이지만 순열검정에서 유의하지 않습니다 (${metricLabel}, n=${analysis.sampleSize}).`;
  }
}

function applyMapTransform(mapState) {
  if (!mapState?.group) return;
  const edge = 900;
  const margin = 45;
  const minOffset = edge * (1 - mapState.scale) - margin;
  mapState.offsetX = Math.min(margin, Math.max(minOffset, mapState.offsetX));
  mapState.offsetY = Math.min(margin, Math.max(minOffset, mapState.offsetY));
  mapState.group.setAttribute('transform', `matrix(${mapState.scale} 0 0 ${mapState.scale} ${mapState.offsetX} ${mapState.offsetY})`);
}

function resetMapView(id = 'lisa') {
  const mapState = maps.get(id);
  if (!mapState) return;
  mapState.scale = 1;
  mapState.offsetX = 0;
  mapState.offsetY = 0;
  applyMapTransform(mapState);
}

function pointInSvg(event, svg) {
  const point = svg.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  return point.matrixTransform(svg.getScreenCTM().inverse());
}

function enableMapGestures(svg, mapState) {
  svg.addEventListener('contextmenu', (event) => event.preventDefault());
  svg.addEventListener('pointerdown', (event) => {
    if (event.button !== 2) return;
    event.preventDefault();
    const point = pointInSvg(event, svg);
    mapState.activePan = { pointerId: event.pointerId, startX: point.x, startY: point.y, offsetX: mapState.offsetX, offsetY: mapState.offsetY, moved: false };
    svg.classList.add('is-panning');
    svg.setPointerCapture(event.pointerId);
  });
  svg.addEventListener('pointermove', (event) => {
    if (!mapState.activePan || event.pointerId !== mapState.activePan.pointerId) return;
    const point = pointInSvg(event, svg);
    const deltaX = point.x - mapState.activePan.startX;
    const deltaY = point.y - mapState.activePan.startY;
    if (Math.hypot(deltaX, deltaY) > 2) mapState.activePan.moved = true;
    mapState.offsetX = mapState.activePan.offsetX + deltaX;
    mapState.offsetY = mapState.activePan.offsetY + deltaY;
    applyMapTransform(mapState);
  });
  const finishPan = (event) => {
    if (!mapState.activePan || event.pointerId !== mapState.activePan.pointerId) return;
    if (mapState.activePan.moved) mapState.suppressMapClickUntil = Date.now() + 300;
    mapState.activePan = null;
    svg.classList.remove('is-panning');
    if (svg.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId);
  };
  svg.addEventListener('pointerup', finishPan);
  svg.addEventListener('pointercancel', finishPan);
  svg.addEventListener('wheel', (event) => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    const anchor = pointInSvg(event, svg);
    const nextScale = Math.min(6, Math.max(1, mapState.scale * Math.exp(-event.deltaY * 0.0015)));
    const factor = nextScale / mapState.scale;
    mapState.offsetX = anchor.x - (anchor.x - mapState.offsetX) * factor;
    mapState.offsetY = anchor.y - (anchor.y - mapState.offsetY) * factor;
    mapState.scale = nextScale;
    applyMapTransform(mapState);
  }, { passive: false });
}

function buildMap(id, inputFeatures, ariaLabel) {
  const mapState = {
    shapes: new Map(),
    group: null,
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    activePan: null,
    suppressMapClickUntil: 0,
  };
  maps.set(id, mapState);
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'seoul-map');
  svg.setAttribute('viewBox', '0 0 900 900');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', ariaLabel);
  const defs = document.createElementNS(SVG_NS, 'defs');
  createPattern(defs, `cluster-${id === 'lisa' ? 'lisa' : 'top-twenty'}-overlap-pattern`);
  svg.append(defs);
  const project = makeProjector(inputFeatures);
  mapState.group = document.createElementNS(SVG_NS, 'g');
  const mapContent = document.createElementNS(SVG_NS, 'g');

  inputFeatures.forEach((feature, index) => {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('class', 'dong-shape');
    path.setAttribute('d', geometryPath(feature.geometry, project));
    path.setAttribute('fill-rule', 'evenodd');
    path.setAttribute('fill', '#e6edf3');
    path.setAttribute('tabindex', '0');
    path.setAttribute('role', 'button');
    path.setAttribute('aria-label', feature.properties.name);
    path.setAttribute('aria-pressed', 'false');
    const title = document.createElementNS(SVG_NS, 'title');
    title.textContent = feature.properties.name;
    path.append(title);
    const code = String(feature.properties.code);
    path.addEventListener('click', () => {
      if (Date.now() >= mapState.suppressMapClickUntil) selectDong(code);
    });
    path.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        selectDong(code);
      }
    });
    mapContent.append(path);
    mapState.shapes.set(index, path);
  });
  mapState.group.append(mapContent);
  svg.append(mapState.group);
  mapElements[id].replaceChildren(svg);
  const bounds = mapContent.getBBox();
  const available = 750;
  if (bounds.width > 0 && bounds.height > 0) {
    const fitScale = Math.min(available / bounds.width, available / bounds.height);
    const fitX = 450 - (bounds.x + bounds.width / 2) * fitScale;
    const fitY = 450 - (bounds.y + bounds.height / 2) * fitScale;
    mapContent.setAttribute('transform', `matrix(${fitScale} 0 0 ${fitScale} ${fitX} ${fitY})`);
  }
  enableMapGestures(svg, mapState);
  resetMapView(id);
}

function updateSelection() {
  const featureIndex = features.findIndex((feature) => String(feature.properties.code) === selectedCode);
  const feature = features[featureIndex];
  const metrics = selectedCode ? comparisonData?.districts?.[selectedCode] : null;
  document.querySelector('#cluster-selected-name').textContent = feature?.properties.name ?? '행정동을 선택하세요';
  document.querySelector('#cluster-selected-dawn').textContent = formatPeople(metrics?.dawnAverage);
  document.querySelector('#cluster-selected-day').textContent = formatPeople(metrics?.daytimeAverage);
  document.querySelector('#cluster-selected-lisa').textContent = featureIndex >= 0 ? lisaLabel(featureIndex) : '—';
}

function selectDong(code) {
  selectedCode = code;
  for (const mapState of maps.values()) {
    for (const [index, path] of mapState.shapes) {
      path.classList.toggle('is-selected', String(features[index].properties.code) === selectedCode);
      path.setAttribute('aria-pressed', String(features[index].properties.code) === selectedCode);
    }
  }
  updateSelection();
}

async function setClusterData() {
  const lodgingValues = features.map((feature) => readMetric(String(feature.properties.code), 'lodging'));
  const tourismValues = features.map((feature) => readMetric(String(feature.properties.code), 'tourism'));
  lodgingAnalysis = await analyzeMoran(lodgingValues, adjacency, 8172401);
  updateMoranCard('lodging', lodgingAnalysis, '04시 평균');
  applyClusterColors();
  tourismAnalysis = await analyzeMoran(tourismValues, adjacency, 8172402);
  updateMoranCard('tourism', tourismAnalysis, '14시 평균');
  applyClusterColors();
  buildOverlap(lodgingValues, tourismValues);
}

async function start() {
  const boundariesResponse = await fetch('data/boundaries.json');
  if (!boundariesResponse.ok) throw new Error('서울시 행정동 경계를 불러오지 못했습니다.');
  const boundaries = await boundariesResponse.json();
  features = boundaries.features;
  document.querySelector('#cluster-dong-count').textContent = String(features.length);
  buildMap('lisa', features, '서울시 행정동별 숙박·관광 중심지 LISA 지도');
  buildMap('topTwenty', features, '서울시 행정동별 숙박·관광 인구 상위 20% 중심지 지도');
  adjacency = buildQueenAdjacency(features);

  const dataResponse = await fetch('/api/population-comparison');
  if (!dataResponse.ok) throw new Error('최근 7개 제공일 생활인구 자료를 불러오지 못했습니다.');
  comparisonData = await dataResponse.json();
  const dates = comparisonData.dates ?? [];
  const period = dates.length
    ? `${formatDate(dates[0])}~${formatDate(dates.at(-1))} · ${dates.length}개 제공일 평균`
    : '최근 7개 제공일 평균';
  document.querySelector('#cluster-date').textContent = formatDate(comparisonData.latestDate);
  document.querySelector('#cluster-map-period').textContent = `${period} · 공간 통계 계산 중`;
  await setClusterData();
  document.querySelector('#cluster-map-period').textContent = period;
  updateSelection();
}

document.querySelector('#cluster-map-reset').addEventListener('click', () => resetMapView('lisa'));
document.querySelector('#top-twenty-map-reset').addEventListener('click', () => resetMapView('topTwenty'));
start().catch((error) => {
  console.error(error);
  document.querySelector('#cluster-date').textContent = '자료 연결 실패';
  document.querySelector('#cluster-map-period').textContent = '군집 분석 자료를 불러오지 못했습니다.';
  document.querySelector('#overlap-rate-value').textContent = '자료 없음';
  document.querySelector('#overlap-intersection-count').textContent = '자료 없음';
  document.querySelector('#overlap-union-count').textContent = '자료 없음';
  document.querySelector('#overlap-cut-count').textContent = '자료 없음';
});
