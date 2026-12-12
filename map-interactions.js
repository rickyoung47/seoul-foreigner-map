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
    let activeDrag = null;
    let suppressClickUntil = 0;

    const currentBox = () => {
      const { x, y, width, height } = svg.viewBox.baseVal;
      return { x, y, width, height };
    };
    const baseBox = () => {
      const [x, y, width, height] = svg.dataset.initialViewBox.split(/[ ,]+/).map(Number);
      return { x, y, width, height };
    };
    const setViewBox = ({ x, y, width, height }) => svg.setAttribute('viewBox', `${x} ${y} ${width} ${height}`);

    svg.addEventListener('wheel', (event) => {
      if (event.deltaY === 0) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      popup.hidden = true;
      mapWrap.dispatchEvent(new Event('mapviewchange'));

      const current = currentBox();
      const base = baseBox();
      const factor = Math.exp(Math.max(-0.35, Math.min(0.35, event.deltaY * 0.0012)));
      const width = Math.min(base.width, Math.max(base.width / 6, current.width * factor));
      const height = width * current.height / current.width;
      const point = svg.createSVGPoint();
      point.x = event.clientX;
      point.y = event.clientY;
      const anchor = point.matrixTransform(svg.getScreenCTM().inverse());
      let x = anchor.x - (anchor.x - current.x) * (width / current.width);
      let y = anchor.y - (anchor.y - current.y) * (height / current.height);
      x = Math.max(base.x, Math.min(base.x + base.width - width, x));
      y = Math.max(base.y, Math.min(base.y + base.height - height, y));
      setViewBox({ x, y, width, height });
    }, { capture: true, passive: false });

    svg.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      const box = currentBox();
      activeDrag = {
        pointerId: event.pointerId,
        target: event.target.closest?.('.dong-shape, .grid-cell') ?? null,
        startX: event.clientX,
        startY: event.clientY,
        box,
        moved: false,
      };
      svg.classList.add('is-dragging');
      svg.setPointerCapture(event.pointerId);
    }, true);

    svg.addEventListener('pointermove', (event) => {
      if (!activeDrag || event.pointerId !== activeDrag.pointerId) return;
      const dx = event.clientX - activeDrag.startX;
      const dy = event.clientY - activeDrag.startY;
      if (Math.hypot(dx, dy) > 4 && !activeDrag.moved) {
        activeDrag.moved = true;
        mapWrap.dispatchEvent(new Event('mapviewchange'));
      }
      if (!activeDrag.moved) return;

      const rect = svg.getBoundingClientRect();
      const base = baseBox();
      const { box } = activeDrag;
      const marginX = box.width >= base.width ? 40 : 0;
      const marginY = box.height >= base.height ? 40 : 0;
      const x = Math.max(base.x - marginX, Math.min(base.x + base.width - box.width + marginX, box.x - dx * box.width / rect.width));
      const y = Math.max(base.y - marginY, Math.min(base.y + base.height - box.height + marginY, box.y - dy * box.height / rect.height));
      setViewBox({ ...box, x, y });
      popup.hidden = true;
    }, true);

    const finishDrag = (event) => {
      if (!activeDrag || event.pointerId !== activeDrag.pointerId) return;
      const drag = activeDrag;
      activeDrag = null;
      svg.classList.remove('is-dragging');
      if (svg.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId);
      if (event.type === 'pointercancel') {
        if (drag.moved) suppressClickUntil = Date.now() + 400;
        return;
      }
      if (drag.moved) {
        suppressClickUntil = Date.now() + 400;
        return;
      }
      if (drag.target?.isConnected) {
        drag.target.dispatchEvent(new MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          view: window,
        }));
        suppressClickUntil = Date.now() + 100;
      }
    };
    svg.addEventListener('pointerup', finishDrag, true);
    svg.addEventListener('pointercancel', finishDrag, true);
    svg.addEventListener('click', (event) => {
      if (Date.now() < suppressClickUntil) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);

    svg.addEventListener('dblclick', (event) => {
      event.preventDefault();
      setViewBox(baseBox());
      popup.hidden = true;
      mapWrap.dispatchEvent(new Event('mapviewchange'));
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
    popup.textContent = title.split(' · ')[0];
    popup.hidden = false;
  });
}

mapWrappers.forEach(attachMapInteractions);
