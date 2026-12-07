const mapWrappers = document.querySelectorAll('.map-card .map-wrap');

function attachMapInteractions(mapWrap) {
  const popup = document.createElement('div');
  popup.className = 'map-interaction-popup';
  popup.setAttribute('role', 'status');
  popup.setAttribute('aria-live', 'polite');
  popup.hidden = true;
  mapWrap.append(popup);

  const observeSvg = (svg) => {
    if (!(svg instanceof SVGSVGElement) || svg.dataset.interactionsReady) return;
    svg.dataset.interactionsReady = 'true';
    svg.dataset.initialViewBox = svg.getAttribute('viewBox') || '0 0 900 610';
    svg.addEventListener('wheel', (event) => {
      if (event.deltaY === 0) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      popup.hidden = true;

      const current = svg.viewBox.baseVal;
      const base = svg.dataset.initialViewBox.split(/[ ,]+/).map(Number);
      const factor = Math.exp(Math.max(-0.35, Math.min(0.35, event.deltaY * 0.0012)));
      const nextWidth = Math.min(base[2], Math.max(base[2] / 6, current.width * factor));
      const nextHeight = nextWidth * current.height / current.width;
      const point = svg.createSVGPoint();
      point.x = event.clientX;
      point.y = event.clientY;
      const anchor = point.matrixTransform(svg.getScreenCTM().inverse());
      let x = anchor.x - (anchor.x - current.x) * (nextWidth / current.width);
      let y = anchor.y - (anchor.y - current.y) * (nextHeight / current.height);
      x = Math.max(base[0], Math.min(base[0] + base[2] - nextWidth, x));
      y = Math.max(base[1], Math.min(base[1] + base[3] - nextHeight, y));
      svg.setAttribute('viewBox', `${x} ${y} ${nextWidth} ${nextHeight}`);
    }, { capture: true, passive: false });

    svg.addEventListener('dblclick', (event) => {
      event.preventDefault();
      svg.setAttribute('viewBox', svg.dataset.initialViewBox);
      popup.hidden = true;
    });
  };

  const observeMaps = () => mapWrap.querySelectorAll('svg').forEach(observeSvg);
  observeMaps();
  new MutationObserver(observeMaps).observe(mapWrap, { childList: true, subtree: true });

  mapWrap.addEventListener('click', (event) => {
    const shape = event.target.closest?.('.dong-shape');
    if (!shape) return;
    const title = shape.querySelector('title')?.textContent ?? shape.getAttribute('aria-label');
    if (!title) return;
    const name = title.split(' · ')[0];
    popup.textContent = name;
    popup.hidden = false;

    const mapRect = mapWrap.getBoundingClientRect();
    const shapeRect = shape.getBoundingClientRect();
    const popupWidth = popup.offsetWidth;
    const popupHeight = popup.offsetHeight;
    const left = Math.max(popupWidth / 2 + 8, Math.min(mapRect.width - popupWidth / 2 - 8, shapeRect.left - mapRect.left + shapeRect.width / 2));
    const above = shapeRect.top - mapRect.top - 8;
    const top = above >= popupHeight ? above : shapeRect.bottom - mapRect.top + popupHeight + 8;
    popup.style.left = `${left}px`;
    popup.style.top = `${Math.min(mapRect.height - 8, Math.max(popupHeight + 8, top))}px`;
  });
}

mapWrappers.forEach(attachMapInteractions);
