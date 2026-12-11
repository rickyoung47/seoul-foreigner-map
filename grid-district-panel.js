const districtPanelData = fetch('data/grid-districts.json', { cache: 'no-store' })
  .then((response) => {
    if (!response.ok) throw new Error('격자별 행정동 자료를 불러오지 못했습니다.');
    return response.json();
  })
  .catch((error) => {
    console.error(error);
    return { error };
  });

function createDistrictPanel(mapCard) {
  const panel = document.createElement('aside');
  panel.className = 'grid-district-panel';
  panel.innerHTML = `
    <button class="grid-district-panel__tab" type="button" aria-expanded="false" aria-label="선택 격자의 행정동 정보 열기">
      <span aria-hidden="true">▤</span><span>격자<br>정보</span>
    </button>
    <div class="grid-district-panel__body" aria-live="polite">
      <h2>선택 격자 행정동</h2>
      <p class="grid-district-panel__empty">지도에서 격자를 선택하세요.</p>
      <section class="grid-district-panel__selection" hidden>
        <p class="grid-district-panel__cell"></p>
        <ul class="grid-district-panel__districts"></ul>
      </section>
    </div>`;
  mapCard.append(panel);
  const toggle = panel.querySelector('.grid-district-panel__tab');
  toggle.addEventListener('click', () => setPanelOpen(panel, !panel.classList.contains('is-open')));
  return panel;
}

function setPanelOpen(panel, open) {
  panel.classList.toggle('is-open', open);
  panel.querySelector('.grid-district-panel__tab').setAttribute('aria-expanded', String(open));
  panel.querySelector('.grid-district-panel__tab').setAttribute(
    'aria-label', open ? '선택 격자의 행정동 정보 닫기' : '선택 격자의 행정동 정보 열기',
  );
}

const panelsByCard = new Map();
for (const mapCard of document.querySelectorAll('.map-card')) {
  panelsByCard.set(mapCard, createDistrictPanel(mapCard));
}

document.addEventListener('gridcellselect', async (event) => {
  const { cellId, shape, title } = event.detail || {};
  const mapWrap = event.target.closest('.map-card')?.querySelector('.map-wrap');
  const mapCard = event.target.closest('.map-card');
  const panel = mapCard && panelsByCard.get(mapCard);
  if (!cellId || !panel) return;

  mapWrap?.querySelectorAll('.grid-cell--active').forEach((cell) => cell.classList.remove('grid-cell--active'));
  shape?.classList.add('grid-cell--active');
  setPanelOpen(panel, true);

  const empty = panel.querySelector('.grid-district-panel__empty');
  const selection = panel.querySelector('.grid-district-panel__selection');
  const districtList = panel.querySelector('.grid-district-panel__districts');
  const cellLabel = panel.querySelector('.grid-district-panel__cell');
  cellLabel.textContent = cellId + ' · 250m 격자';
  empty.textContent = '행정동 자료를 불러오는 중입니다.';
  empty.hidden = false;
  selection.hidden = true;

  try {
    const data = await districtPanelData;
    if (data.error) {
      empty.textContent = '행정동 자료를 불러오지 못했습니다.';
      return;
    }
    const districts = data.cells?.[cellId] || [];
    const metric = String(title || '').split(' · ').slice(1).join(' · ') || '이 지도에 표시된 데이터 정보가 없습니다.';
    districtList.replaceChildren();

    if (!districts.length) {
      empty.textContent = '겹치는 행정동 자료가 없습니다.';
      return;
    }

    for (const district of districts) {
      const row = document.createElement('li');
      const name = document.createElement('strong');
      const detail = document.createElement('small');
      name.textContent = district.name;
      detail.textContent = `${district.sharePercent}% 격자 면적 · ${metric}`;
      row.append(name, detail);
      districtList.append(row);
    }
    empty.hidden = true;
    selection.hidden = false;
  } catch (error) {
    console.error(error);
    empty.textContent = '행정동 자료를 불러오지 못했습니다.';
  }
});
