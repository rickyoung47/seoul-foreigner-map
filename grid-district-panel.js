const districtPanelData = fetch('data/grid-districts.json?v=20261212-1', { cache: 'no-store' })
  .then((response) => {
    if (!response.ok) throw new Error('격자별 행정동 자료를 불러오지 못했습니다.');
    return response.json();
  })
  .catch((error) => {
    console.error(error);
    return { error };
  });

function createGridDistrictPopup(mapWrap) {
  const popup = document.createElement('aside');
  popup.className = 'grid-district-popup';
  popup.setAttribute('role', 'status');
  popup.setAttribute('aria-live', 'polite');
  popup.hidden = true;
  popup.innerHTML = `
    <div class="grid-district-popup__content">
      <header class="grid-district-popup__header">
        <div><span>250m 격자</span><strong class="grid-district-popup__cell"></strong></div>
        <button class="grid-district-popup__close" type="button" aria-label="격자 정보 닫기">×</button>
      </header>
      <p class="grid-district-popup__metric"></p>
      <p class="grid-district-popup__empty" hidden></p>
      <ul class="grid-district-popup__districts"></ul>
    </div>`;
  mapWrap.append(popup);
  popup.querySelector('.grid-district-popup__close').addEventListener('click', () => {
    popup.hidden = true;
  });
  mapWrap.addEventListener('mapviewchange', () => {
    popup.hidden = true;
  });
  return popup;
}

function gridCellFromEvent(event) {
  const path = event.composedPath?.() ?? [];
  return path.find((element) => element instanceof Element && element.matches('.grid-cell'))
    ?? event.target.closest?.('.grid-cell')
    ?? null;
}

function positionGridDistrictPopup(popup, mapWrap, shape) {
  const wrapRect = mapWrap.getBoundingClientRect();
  const shapeRect = shape.getBoundingClientRect();
  const centerX = shapeRect.left + shapeRect.width / 2 - wrapRect.left;
  const aboveY = shapeRect.top - wrapRect.top;
  const popupWidth = popup.offsetWidth;
  const popupHeight = popup.offsetHeight;
  const left = Math.max(8, Math.min(mapWrap.clientWidth - popupWidth - 8, centerX - popupWidth / 2));
  const aboveTop = aboveY - popupHeight - 12;
  const belowTop = shapeRect.bottom - wrapRect.top + 12;
  const showBelow = aboveTop < 8;
  const top = showBelow
    ? Math.max(8, Math.min(mapWrap.clientHeight - popupHeight - 8, belowTop))
    : aboveTop;

  popup.classList.toggle('grid-district-popup--below', showBelow);
  popup.style.left = `${left}px`;
  popup.style.top = `${top}px`;
  popup.style.setProperty('--grid-district-arrow-x', `${Math.max(18, Math.min(popupWidth - 18, centerX - left))}px`);
}

function closeOtherGridDistrictPopups(keepPopup) {
  document.querySelectorAll('.grid-district-popup:not([hidden])').forEach((popup) => {
    if (popup !== keepPopup) popup.hidden = true;
  });
}

async function showGridDistrictPopup(shape, mapWrap, popup) {
  const cellId = shape.dataset.cell;
  if (!cellId) return;

  closeOtherGridDistrictPopups(popup);
  mapWrap.querySelectorAll('.grid-cell--active').forEach((cell) => cell.classList.remove('grid-cell--active'));
  shape.classList.add('grid-cell--active');
  popup.dataset.cell = cellId;
  popup.querySelector('.grid-district-popup__cell').textContent = cellId;
  const title = shape.querySelector('title')?.textContent || shape.getAttribute('aria-label') || '';
  const metric = String(title).split(' · ').slice(1).join(' · ');
  popup.querySelector('.grid-district-popup__metric').textContent = metric || '이 지도에 표시된 자료';

  const empty = popup.querySelector('.grid-district-popup__empty');
  const districtList = popup.querySelector('.grid-district-popup__districts');
  empty.hidden = false;
  empty.textContent = '행정동 정보를 불러오는 중입니다.';
  districtList.replaceChildren();
  popup.hidden = false;
  positionGridDistrictPopup(popup, mapWrap, shape);

  const data = await districtPanelData;
  if (popup.dataset.cell !== cellId) return;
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
  positionGridDistrictPopup(popup, mapWrap, shape);
}

const gridDistrictPopups = new Map();
for (const mapWrap of document.querySelectorAll('.map-card .map-wrap')) {
  const popup = createGridDistrictPopup(mapWrap);
  gridDistrictPopups.set(mapWrap, popup);
  mapWrap.addEventListener('click', (event) => {
    const shape = gridCellFromEvent(event);
    if (shape) showGridDistrictPopup(shape, mapWrap, popup);
    else if (!popup.contains(event.target)) popup.hidden = true;
  }, true);
}

document.addEventListener('click', (event) => {
  if (gridCellFromEvent(event) || event.target.closest?.('.grid-district-popup')) return;
  gridDistrictPopups.forEach((popup) => { popup.hidden = true; });
});

window.addEventListener('resize', () => {
  gridDistrictPopups.forEach((popup, mapWrap) => {
    if (popup.hidden) return;
    const shape = mapWrap.querySelector(`.grid-cell[data-cell="${CSS.escape(popup.dataset.cell)}"]`);
    if (shape) positionGridDistrictPopup(popup, mapWrap, shape);
  });
});

window.addEventListener('scroll', () => {
  gridDistrictPopups.forEach((popup) => { popup.hidden = true; });
});
