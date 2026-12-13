const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let arrivalDirection = null;
try {
  arrivalDirection = sessionStorage.getItem('page-transition-direction');
  sessionStorage.removeItem('page-transition-direction');
} catch {}
if (!prefersReducedMotion && arrivalDirection === 'forward') document.body.classList.add('page-arriving-forward');
if (!prefersReducedMotion && arrivalDirection === 'backward') document.body.classList.add('page-arriving-backward');
window.addEventListener('pageshow', (event) => {
  if (event.persisted) document.body.classList.remove('page-leaving-forward', 'page-leaving-backward', 'page-arriving-forward', 'page-arriving-backward');
});

const pageNavigation = [
  { file: 'population.html', number: '01', label: '생활인구' },
  { file: 'compare.html', number: '02', label: '숙박·관광 비교' },
  { file: 'cluster.html', number: '03', label: '중심지 분석' },
  { file: 'lodging.html', number: '04', label: '숙박업 분포 비교' },
  { file: 'next.html', number: '05', label: '대시보드' },
];
const currentFile = window.location.pathname.split('/').filter(Boolean).at(-1) || 'index.html';

for (const nav of document.querySelectorAll('.all-pages-nav')) {
  nav.replaceChildren(...pageNavigation.map((page) => {
    const link = document.createElement('a');
    link.href = page.file;
    if (currentFile !== 'index.html' && page.file === currentFile) link.setAttribute('aria-current', 'page');
    const number = document.createElement('span');
    number.textContent = page.number;
    const label = document.createElement('strong');
    label.textContent = page.label;
    link.append(number, label);
    return link;
  }));
}

document.addEventListener('click', (event) => {
  const link = event.target.closest('.page-arrows a[href], .all-pages-nav a[href], .site-logo[href]');
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.target || link.hasAttribute('download')) return;
  const destination = new URL(link.href, window.location.href);
  if (destination.origin !== window.location.origin || destination.pathname === window.location.pathname) return;
  event.preventDefault();
  if (prefersReducedMotion) {
    window.location.assign(destination.href);
    return;
  }
  let direction;
  if (link.closest('.page-arrows')) {
    direction = link.textContent.includes('←') ? 'backward' : 'forward';
  } else {
    const fromIndex = currentFile === 'index.html' ? -1 : pageNavigation.findIndex((page) => page.file === currentFile);
    const destinationFile = destination.pathname.split('/').filter(Boolean).at(-1);
    const toIndex = pageNavigation.findIndex((page) => page.file === destinationFile);
    direction = toIndex < fromIndex ? 'backward' : 'forward';
  }
  try {
    sessionStorage.setItem('page-transition-direction', direction);
  } catch {}
  document.body.classList.add(direction === 'forward' ? 'page-leaving-forward' : 'page-leaving-backward');
  window.setTimeout(() => window.location.assign(destination.href), 320);
});
