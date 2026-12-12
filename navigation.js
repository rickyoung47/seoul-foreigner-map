const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
if (!prefersReducedMotion) document.body.classList.add('page-arriving');
window.addEventListener('pageshow', () => document.body.classList.remove('page-leaving'));

const pageNavigation = [
  { file: 'index.html', number: '01', label: '생활인구' },
  { file: 'compare.html', number: '02', label: '숙박·관광 비교' },
  { file: 'cluster.html', number: '03', label: '중심지 분석' },
  { file: 'lodging.html', number: '04', label: '숙박업 분포 비교' },
  { file: 'next.html', number: '05', label: '빈 지도' },
];
const currentFile = window.location.pathname.split('/').filter(Boolean).at(-1) || 'index.html';

for (const nav of document.querySelectorAll('.all-pages-nav')) {
  nav.replaceChildren(...pageNavigation.map((page) => {
    const link = document.createElement('a');
    link.href = page.file;
    if (page.file === currentFile) link.setAttribute('aria-current', 'page');
    const number = document.createElement('span');
    number.textContent = page.number;
    const label = document.createElement('strong');
    label.textContent = page.label;
    link.append(number, label);
    return link;
  }));
}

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
