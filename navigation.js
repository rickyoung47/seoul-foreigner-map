const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
if (!prefersReducedMotion) document.body.classList.add('page-arriving');
window.addEventListener('pageshow', () => document.body.classList.remove('page-leaving'));

document.addEventListener('click', (event) => {
  const link = event.target.closest('a[href]');
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.target || link.hasAttribute('download')) return;
  const destination = new URL(link.href, window.location.href);
  if (destination.origin !== window.location.origin || destination.pathname === window.location.pathname) return;
  event.preventDefault();
  if (prefersReducedMotion) {
    window.location.assign(destination.href);
    return;
  }
  document.body.classList.add('page-leaving');
  window.setTimeout(() => window.location.assign(destination.href), 280);
});
