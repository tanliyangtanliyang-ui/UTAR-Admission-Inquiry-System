export function initAdmissionNavigation(root) {
  const menu = root.querySelector('.m3-menu');
  const navigation = root.querySelector('.m3-nav');
  if (!menu || !navigation) return;
  const mobile = matchMedia('(max-width: 700px)');
  function close() {
    navigation.dataset.collapsed = 'true';
    menu.setAttribute('aria-expanded', 'false');
  }
  close();
  menu.addEventListener('click', () => {
    const open = menu.getAttribute('aria-expanded') !== 'true';
    menu.setAttribute('aria-expanded', String(open));
    navigation.dataset.collapsed = String(!open);
  });
  navigation.addEventListener('click', event => { if (mobile.matches && event.target.closest('a')) close(); });
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && mobile.matches && menu.getAttribute('aria-expanded') === 'true') { close(); menu.focus(); }
  });
  mobile.addEventListener('change', close);
}
