const districtPanelData = fetch('data/grid-districts.json?v=20261212-2', { cache: 'no-store' })
  .then((response) => {
    if (!response.ok) throw new Error('격자별 행정동 자료를 불러오지 못했습니다.');
    return response.json();
  })
  .catch((error) => {
    console.error(error);
    return { error };
  });

const districtModalLayer = document.createElement('div');
districtModalLayer.className = 'grid-district-modal-layer';
districtModalLayer.hidden = true;

const districtBackdrop = document.createElement('div');
districtBackdrop.className = 'grid-district-modal-backdrop';
districtBackdrop.setAttribute('aria-hidden', 'true');

const districtPopup = document.createElement('aside');
districtPopup.className = 'grid-district-popup';
districtPopup.setAttribute('role', 'dialog');
districtPopup.setAttribute('aria-modal', 'false');
districtPopup.setAttribute('aria-labelledby', 'grid-district-popup-title');
districtPopup.setAttribute('aria-describedby', 'grid-district-popup-metric');
districtPopup.tabIndex = -1;
districtPopup.hidden = true;
districtPopup.innerHTML = `
  <div class="grid-district-popup__content">
    <header class="grid-district-popup__header">
      <div>
        <h2 id="grid-district-popup-title">격자 행정동 정보</h2>
        <span>250m 격자 · <strong class="grid-district-popup__cell"></strong></span>
      </div>
      <button class="grid-district-popup__close" type="button" aria-label="격자 정보 닫기">×</button>
    </header>
    <p id="grid-district-popup-metric" class="grid-district-popup__metric"></p>
    <p class="grid-district-popup__empty" role="status" aria-live="polite" hidden></p>
    <ul class="grid-district-popup__districts" aria-label="격자가 포함하는 행정동"></ul>
  </div>`;

districtModalLayer.append(districtBackdrop, districtPopup);
document.body.append(districtModalLayer);

const districtHoverTooltip = document.createElement('div');
districtHoverTooltip.className = 'grid-district-hover-tooltip';
districtHoverTooltip.id = 'grid-district-hover-tooltip';
districtHoverTooltip.setAttribute('role', 'tooltip');
districtHoverTooltip.hidden = true;
districtHoverTooltip.innerHTML = `
  <strong class="grid-district-hover-tooltip__cell"></strong>
  <p class="grid-district-hover-tooltip__attractions" hidden></p>
  <p class="grid-district-hover-tooltip__empty" hidden></p>
  <ul class="grid-district-hover-tooltip__districts"></ul>`;
document.body.append(districtHoverTooltip);

let activeMapWrap = null;
let activeShape = null;
let isDistrictModalOpen = false;
let districtLookupVersion = 0;
let scrollState = null;
let hoveredShape = null;
let hoverLookupVersion = 0;

const districtCloseButton = districtPopup.querySelector('.grid-district-popup__close');

function gridCellFromEvent(event) {
  const path = event.composedPath?.() ?? [];
  return path.find((element) => element instanceof Element && element.matches('.grid-cell'))
    ?? event.target.closest?.('.grid-cell')
    ?? null;
}

function relatedTargetIsInside(shape, relatedTarget) {
  return relatedTarget instanceof Node && shape.contains(relatedTarget);
}

function lockBackground() {
  scrollState = {
    x: window.scrollX,
    y: window.scrollY,
    bodyOverflow: document.body.style.overflow,
    htmlOverflow: document.documentElement.style.overflow,
  };
  document.documentElement.style.overflow = 'hidden';
  document.body.style.overflow = 'hidden';
}

function unlockBackground() {
  if (!scrollState) return;
  document.documentElement.style.overflow = scrollState.htmlOverflow;
  document.body.style.overflow = scrollState.bodyOverflow;
  window.scrollTo(scrollState.x, scrollState.y);
  scrollState = null;
}

function positionDistrictPopup() {
  if (!isDistrictModalOpen || !activeShape?.isConnected) return;
  const shapeRect = activeShape.getBoundingClientRect();
  const popupWidth = districtPopup.offsetWidth;
  const popupHeight = districtPopup.offsetHeight;
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = document.documentElement.clientHeight;
  const centerX = shapeRect.left + shapeRect.width / 2;
  const left = Math.max(12, Math.min(viewportWidth - popupWidth - 12, centerX - popupWidth / 2));
  const aboveTop = shapeRect.top - popupHeight - 12;
  const belowTop = shapeRect.bottom + 12;
  const showBelow = aboveTop < 12 && belowTop + popupHeight <= viewportHeight - 12;
  const top = showBelow
    ? belowTop
    : Math.max(12, Math.min(viewportHeight - popupHeight - 12, aboveTop));

  districtPopup.classList.toggle('grid-district-popup--below', showBelow);
  districtPopup.style.left = `${left}px`;
  districtPopup.style.top = `${top}px`;
  districtPopup.style.setProperty('--grid-district-arrow-x', `${Math.max(18, Math.min(popupWidth - 18, centerX - left))}px`);
}

function positionDistrictHoverTooltip() {
  if (districtHoverTooltip.hidden || !hoveredShape?.isConnected) return;
  const shapeRect = hoveredShape.getBoundingClientRect();
  const tooltipWidth = districtHoverTooltip.offsetWidth;
  const tooltipHeight = districtHoverTooltip.offsetHeight;
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = document.documentElement.clientHeight;
  const centerX = shapeRect.left + shapeRect.width / 2;
  const left = Math.max(8, Math.min(viewportWidth - tooltipWidth - 8, centerX - tooltipWidth / 2));
  const aboveTop = shapeRect.top - tooltipHeight - 10;
  const belowTop = shapeRect.bottom + 10;
  const showBelow = aboveTop < 8 && belowTop + tooltipHeight <= viewportHeight - 8;
  const top = showBelow
    ? belowTop
    : Math.max(8, Math.min(viewportHeight - tooltipHeight - 8, aboveTop));

  districtHoverTooltip.classList.toggle('grid-district-hover-tooltip--below', showBelow);
  districtHoverTooltip.style.left = `${left}px`;
  districtHoverTooltip.style.top = `${top}px`;
  districtHoverTooltip.style.setProperty('--grid-district-hover-arrow-x', `${Math.max(16, Math.min(tooltipWidth - 16, centerX - left))}px`);
}

function addHoverTooltipDescription(shape) {
  const ids = new Set((shape.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean));
  ids.add(districtHoverTooltip.id);
  shape.setAttribute('aria-describedby', [...ids].join(' '));
}

function removeHoverTooltipDescription(shape) {
  if (!shape) return;
  const ids = (shape.getAttribute('aria-describedby') || '')
    .split(/\s+/)
    .filter((id) => id && id !== districtHoverTooltip.id);
  if (ids.length) shape.setAttribute('aria-describedby', ids.join(' '));
  else shape.removeAttribute('aria-describedby');
}

function districtName(district) {
  return Array.isArray(district) ? district[0] : district.name;
}

function districtShare(district) {
  const value = Array.isArray(district) ? district[1] : district.sharePercent;
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function orderedDistricts(districts) {
  return [...districts].sort((a, b) => districtShare(b) - districtShare(a)
    || String(districtName(a) || '').localeCompare(String(districtName(b) || ''), 'ko'));
}

function hideDistrictHoverTooltip(shape = null) {
  if (shape && hoveredShape !== shape) return;
  removeHoverTooltipDescription(hoveredShape);
  hoveredShape = null;
  hoverLookupVersion += 1;
  districtHoverTooltip.hidden = true;
  districtHoverTooltip.classList.remove('grid-district-hover-tooltip--below');
}

async function showDistrictHoverTooltip(shape) {
  if (isDistrictModalOpen || !shape?.dataset.cell) return;
  if (hoveredShape === shape && !districtHoverTooltip.hidden) {
    positionDistrictHoverTooltip();
    return;
  }

  hideDistrictHoverTooltip();
  hoveredShape = shape;
  const lookupVersion = ++hoverLookupVersion;
  const cellId = shape.dataset.cell;
  const cellLabel = districtHoverTooltip.querySelector('.grid-district-hover-tooltip__cell');
  const attractionsLabel = districtHoverTooltip.querySelector('.grid-district-hover-tooltip__attractions');
  const empty = districtHoverTooltip.querySelector('.grid-district-hover-tooltip__empty');
  const districtList = districtHoverTooltip.querySelector('.grid-district-hover-tooltip__districts');
  cellLabel.textContent = shape.dataset.popupMetric || '';
  cellLabel.hidden = !cellLabel.textContent;
  let popularAttractions = [];
  try {
    popularAttractions = JSON.parse(shape.dataset.popularAttractions || '[]');
  } catch {
    popularAttractions = [];
  }
  attractionsLabel.textContent = popularAttractions.length
    ? '인기관광지 · ' + popularAttractions.join(' · ')
    : '';
  attractionsLabel.hidden = !popularAttractions.length;
  empty.hidden = false;
  empty.textContent = '행정동 정보를 불러오는 중입니다.';
  districtList.replaceChildren();
  addHoverTooltipDescription(shape);
  districtHoverTooltip.hidden = false;
  positionDistrictHoverTooltip();

  const data = await districtPanelData;
  if (districtHoverTooltip.hidden || hoveredShape !== shape || lookupVersion !== hoverLookupVersion) return;
  if (data.error) {
    empty.textContent = '행정동 정보를 불러오지 못했습니다.';
    positionDistrictHoverTooltip();
    return;
  }

  const districts = data.cells?.[cellId] ?? [];
  if (!districts.length) {
    empty.textContent = '겹치는 행정동 자료가 없습니다.';
    positionDistrictHoverTooltip();
    return;
  }

  for (const district of orderedDistricts(districts)) {
    const nameText = districtName(district);
    const row = document.createElement('li');
    const name = document.createElement('strong');
    name.textContent = nameText || '행정동 정보 없음';
    row.append(name);
    districtList.append(row);
  }
  empty.hidden = true;
  positionDistrictHoverTooltip();
}

function closeGridDistrictPopup({ restoreFocus = true } = {}) {
  if (!isDistrictModalOpen) return;
  const shouldRestoreFocus = restoreFocus && districtPopup.contains(document.activeElement);
  isDistrictModalOpen = false;
  districtLookupVersion += 1;
  districtPopup.hidden = true;
  districtModalLayer.hidden = true;
  districtPopup.classList.remove('grid-district-popup--below');
  activeShape?.classList.remove('grid-cell--active');
  const returnTarget = activeShape;
  activeMapWrap = null;
  activeShape = null;
  unlockBackground();
  if (shouldRestoreFocus && returnTarget?.isConnected) returnTarget.focus({ preventScroll: true });
}

async function showGridDistrictPopup(shape, mapWrap) {
  const cellId = shape.dataset.cell;
  if (!cellId) return;

  hideDistrictHoverTooltip();
  if (isDistrictModalOpen) closeGridDistrictPopup({ restoreFocus: false });
  shape.setAttribute('tabindex', '0');
  shape.setAttribute('role', 'button');
  shape.setAttribute('aria-haspopup', 'dialog');
  mapWrap.querySelectorAll('.grid-cell--active').forEach((cell) => cell.classList.remove('grid-cell--active'));
  shape.classList.add('grid-cell--active');
  activeMapWrap = mapWrap;
  activeShape = shape;
  isDistrictModalOpen = true;
  const lookupVersion = ++districtLookupVersion;

  districtPopup.dataset.cell = cellId;
  const metric = shape.dataset.popupMetric || '';
  const metricElement = districtPopup.querySelector('.grid-district-popup__metric');
  metricElement.textContent = metric;
  metricElement.hidden = !metric;
  const empty = districtPopup.querySelector('.grid-district-popup__empty');
  const districtList = districtPopup.querySelector('.grid-district-popup__districts');
  empty.hidden = false;
  empty.textContent = '행정동 정보를 불러오는 중입니다.';
  districtList.replaceChildren();

  districtModalLayer.hidden = false;
  districtPopup.hidden = false;
  lockBackground();
  positionDistrictPopup();

  const data = await districtPanelData;
  if (!isDistrictModalOpen || lookupVersion !== districtLookupVersion) return;
  if (data.error) {
    empty.textContent = '행정동 정보를 불러오지 못했습니다.';
    return;
  }

  const districts = data.cells?.[cellId] ?? [];
  if (!districts.length) {
    empty.textContent = '겹치는 행정동 자료가 없습니다.';
    return;
  }

  for (const district of orderedDistricts(districts)) {
    const nameText = districtName(district);
    const row = document.createElement('li');
    const name = document.createElement('strong');
    name.textContent = nameText || '행정동 정보 없음';
    row.append(name);
    districtList.append(row);
  }
  empty.hidden = true;
  positionDistrictPopup();
}

districtCloseButton.addEventListener('click', () => closeGridDistrictPopup());

document.addEventListener('keydown', (event) => {
  if (!isDistrictModalOpen) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeGridDistrictPopup();
  }
}, true);

function enhanceGridCells(mapWrap) {
  for (const shape of mapWrap.querySelectorAll('.grid-cell')) {
    if (shape.dataset.districtDialogReady) continue;
    shape.dataset.districtDialogReady = 'true';
    shape.setAttribute('tabindex', '0');
    shape.setAttribute('role', 'button');
    shape.setAttribute('aria-haspopup', 'dialog');
    const title = shape.querySelector('title')?.textContent;
    if (title) shape.setAttribute('aria-label', title);
    shape.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      showGridDistrictPopup(shape, mapWrap);
    });
  }
}

for (const mapWrap of document.querySelectorAll('.map-card .map-wrap')) {
  enhanceGridCells(mapWrap);
  new MutationObserver(() => enhanceGridCells(mapWrap)).observe(mapWrap, { childList: true, subtree: true });
  mapWrap.addEventListener('click', (event) => {
    const shape = gridCellFromEvent(event);
    if (shape) showGridDistrictPopup(shape, mapWrap);
  }, true);
  mapWrap.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'touch') return;
    const shape = gridCellFromEvent(event);
    if (!shape || relatedTargetIsInside(shape, event.relatedTarget)) return;
    showDistrictHoverTooltip(shape);
  });
  mapWrap.addEventListener('pointerout', (event) => {
    const shape = gridCellFromEvent(event);
    if (!shape || relatedTargetIsInside(shape, event.relatedTarget)) return;
    hideDistrictHoverTooltip(shape);
  });
  mapWrap.addEventListener('focusin', (event) => {
    const shape = gridCellFromEvent(event);
    if (shape) showDistrictHoverTooltip(shape);
  });
  mapWrap.addEventListener('focusout', (event) => {
    const shape = gridCellFromEvent(event);
    if (shape && !relatedTargetIsInside(shape, event.relatedTarget)) hideDistrictHoverTooltip(shape);
  });
  mapWrap.addEventListener('mapviewchange', () => {
    hideDistrictHoverTooltip();
    if (activeMapWrap === mapWrap) closeGridDistrictPopup({ restoreFocus: false });
  });
}

window.addEventListener('resize', positionDistrictPopup);
window.addEventListener('scroll', positionDistrictPopup, true);
window.addEventListener('resize', positionDistrictHoverTooltip);
window.addEventListener('scroll', positionDistrictHoverTooltip, true);
