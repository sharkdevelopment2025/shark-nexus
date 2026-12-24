document.documentElement.classList.add('js');

const toggle = document.querySelector('.nav-toggle');
const nav = document.getElementById('nav');
toggle?.addEventListener('click', () => {
  const open = nav.classList.toggle('open');
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && nav?.classList.contains('open')) { toggle.click(); toggle.focus(); }
});

// confirmation for destructive actions, then a loading state on the pressed button
document.addEventListener('submit', (e) => {
  const form = e.target;
  if (form.dataset.confirm && !window.confirm(form.dataset.confirm)) { e.preventDefault(); return; }
  if (form.method !== 'post') return;
  const button = e.submitter;
  // deferred so the button's own name/value is still submitted
  setTimeout(() => {
    button?.classList.add('busy');
    button?.setAttribute('aria-busy', 'true');
    if (button?.dataset.busy) button.textContent = button.dataset.busy;
  });
});
window.addEventListener('pageshow', () => document.querySelectorAll('.busy').forEach((b) => b.classList.remove('busy')));

const reveals = document.querySelectorAll('.reveal');
if ('IntersectionObserver' in window) {
  const io = new IntersectionObserver((entries) => entries.forEach((entry) => {
    if (entry.isIntersecting) { entry.target.classList.add('in'); io.unobserve(entry.target); }
  }), { rootMargin: '0px 0px -40px 0px' });
  reveals.forEach((el) => io.observe(el));
} else reveals.forEach((el) => el.classList.add('in'));
