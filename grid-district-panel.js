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
districtPopup.setAttribute('aria-modal', 'true');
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

let activeMapWrap = null;
let activeShape = null;
let isDistrictModalOpen = false;
let districtLookupVersion = 0;
let scrollState = null;
let inertState = [];

const districtCloseButton = districtPopup.querySelector('.grid-district-popup__close');

function gridCellFromEvent(event) {
  const path = event.composedPath?.() ?? [];
  return path.find((element) => element instanceof Element && element.matches('.grid-cell'))
    ?? event.target.closest?.('.grid-cell')
    ?? null;
}

function focusableElements() {
  return [...districtPopup.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
    .filter((element) => !element.hidden && element.getClientRects().length > 0);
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

  inertState = [...document.body.children]
    .filter((element) => element !== districtModalLayer && 'inert' in element)
    .map((element) => ({ element, inert: element.inert }));
  for (const entry of inertState) entry.element.inert = true;
}

function unlockBackground() {
  for (const entry of inertState) {
    if (entry.element.isConnected) entry.element.inert = entry.inert;
  }
  inertState = [];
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

function closeGridDistrictPopup({ restoreFocus = true } = {}) {
  if (!isDistrictModalOpen) return;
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
  if (restoreFocus && returnTarget?.isConnected) returnTarget.focus({ preventScroll: true });
}

async function showGridDistrictPopup(shape, mapWrap) {
  const cellId = shape.dataset.cell;
  if (!cellId) return;

  if (isDistrictModalOpen) closeGridDistrictPopup({ restoreFocus: false });
  shape.setAttribute('tabindex', '0');
  shape.setAttribute('role', 'button');
  shape.setAttribute('aria-haspopup', 'dialog');
  shape.focus({ preventScroll: true });
  mapWrap.querySelectorAll('.grid-cell--active').forEach((cell) => cell.classList.remove('grid-cell--active'));
  shape.classList.add('grid-cell--active');
  activeMapWrap = mapWrap;
  activeShape = shape;
  isDistrictModalOpen = true;
  const lookupVersion = ++districtLookupVersion;

  const title = shape.querySelector('title')?.textContent || shape.getAttribute('aria-label') || '';
  const metric = String(title).split(' · ').slice(1).join(' · ');
  districtPopup.dataset.cell = cellId;
  districtPopup.querySelector('.grid-district-popup__cell').textContent = cellId;
  districtPopup.querySelector('.grid-district-popup__metric').textContent = metric || '이 지도에 표시된 자료';
  const empty = districtPopup.querySelector('.grid-district-popup__empty');
  const districtList = districtPopup.querySelector('.grid-district-popup__districts');
  empty.hidden = false;
  empty.textContent = '행정동 정보를 불러오는 중입니다.';
  districtList.replaceChildren();

  districtModalLayer.hidden = false;
  districtPopup.hidden = false;
  lockBackground();
  positionDistrictPopup();
  districtCloseButton.focus({ preventScroll: true });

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

  for (const district of districts) {
    const nameText = Array.isArray(district) ? district[0] : district.name;
    const sharePercent = Array.isArray(district) ? district[1] : district.sharePercent;
    const row = document.createElement('li');
    const name = document.createElement('strong');
    const detail = document.createElement('small');
    name.textContent = nameText || '행정동 정보 없음';
    detail.textContent = `${sharePercent ?? '—'}% 격자 면적`;
    row.append(name, detail);
    districtList.append(row);
  }
  empty.hidden = true;
  positionDistrictPopup();
}

districtCloseButton.addEventListener('click', () => closeGridDistrictPopup());
districtBackdrop.addEventListener('click', (event) => {
  if (event.target === districtBackdrop) closeGridDistrictPopup();
});

document.addEventListener('keydown', (event) => {
  if (!isDistrictModalOpen) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeGridDistrictPopup();
    return;
  }
  if (event.key !== 'Tab') return;
  const focusable = focusableElements();
  if (!focusable.length) {
    event.preventDefault();
    districtPopup.focus();
    return;
  }
  const first = focusable[0];
  const last = focusable.at(-1);
  if (event.shiftKey && (document.activeElement === first || !districtPopup.contains(document.activeElement))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (document.activeElement === last || !districtPopup.contains(document.activeElement))) {
    event.preventDefault();
    first.focus();
  }
}, true);

document.addEventListener('focusin', (event) => {
  if (isDistrictModalOpen && !districtPopup.contains(event.target)) districtCloseButton.focus({ preventScroll: true });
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
  mapWrap.addEventListener('mapviewchange', () => {
    if (activeMapWrap === mapWrap) closeGridDistrictPopup({ restoreFocus: false });
  });
}

window.addEventListener('resize', positionDistrictPopup);
window.addEventListener('scroll', positionDistrictPopup, true);
