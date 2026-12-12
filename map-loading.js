for (const mapWrap of document.querySelectorAll('.map-card .map-wrap')) {
  const mapTarget = [...mapWrap.children].find((child) => child instanceof HTMLElement && child.id);
  if (!mapTarget) continue;

  const overlay = document.createElement('div');
  overlay.className = 'map-loading-overlay';
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');
  overlay.setAttribute('aria-label', '지도 만드는 중');

  const indicator = document.createElement('div');
  indicator.className = 'map-loading-indicator';

  const pixels = document.createElement('span');
  pixels.className = 'map-loading-pixels';
  pixels.setAttribute('aria-hidden', 'true');
  for (let index = 0; index < 9; index += 1) {
    const pixel = document.createElement('i');
    const row = Math.floor(index / 3);
    const column = index % 3;
    pixel.style.animationDelay = ((column + Math.abs(row - 1)) * 90) + 'ms';
    pixels.append(pixel);
  }

  const label = document.createElement('span');
  label.className = 'map-loading-label';
  label.textContent = '지도 만드는 중';

  const elapsed = document.createElement('span');
  elapsed.className = 'map-loading-elapsed';
  elapsed.setAttribute('aria-hidden', 'true');
  elapsed.textContent = '0.0초';

  indicator.append(pixels, label, elapsed);
  overlay.append(indicator);
  mapWrap.append(overlay);
  mapWrap.setAttribute('aria-busy', 'true');

  const startedAt = Date.now();
  let mapReady = false;
  const timer = window.setInterval(() => {
    const seconds = (Date.now() - startedAt) / 1000;
    elapsed.textContent = seconds < 60
      ? seconds.toFixed(1) + '초'
      : Math.floor(seconds / 60) + '분 ' + (seconds % 60).toFixed(1) + '초';
  }, 100);

  const hideOverlay = () => {
    overlay.hidden = true;
    mapWrap.setAttribute('aria-busy', 'false');
    window.clearInterval(timer);
  };

  const finishLoading = () => {
    if (mapReady) return;
    mapReady = true;
    observer.disconnect();
    const remaining = Math.max(0, 320 - (Date.now() - startedAt));
    window.setTimeout(hideOverlay, remaining);
  };

  const hasFinished = () => Boolean(
    mapTarget.querySelector('svg, .load-error') || mapTarget.textContent.trim(),
  );

  const observer = new MutationObserver(() => {
    if (hasFinished()) finishLoading();
  });
  observer.observe(mapTarget, { childList: true, subtree: true, characterData: true });
  if (hasFinished()) finishLoading();
}
