const apiRoot = '/api/module4';
const byId = id => document.getElementById(id);
const selected = new Set();
const sidebar = document.querySelector('.campus-sidebar');
const sidebarToggle = sidebar.querySelector('.sidebar-toggle');
const sidebarNavigation = byId('campus-navigation');

function setSidebarOpen(open) {
  sidebarNavigation.hidden = !open;
  sidebarToggle.setAttribute('aria-expanded', String(open));
}

let drag;
let dragged = false;

function placeSidebar(left, top) {
  const width = sidebarToggle.offsetWidth;
  const height = sidebarToggle.offsetHeight;
  const x = Math.max(0, Math.min(left, window.innerWidth - width));
  const y = Math.max(0, Math.min(top, window.innerHeight - height));
  sidebar.style.left = x + 'px';
  sidebar.style.top = y + 'px';
  const opensLeft = x > (window.innerWidth - width) / 2;
  sidebar.classList.toggle('opens-left', opensLeft);
  sidebar.style.setProperty('--sidebar-space', (opensLeft ? x : window.innerWidth - x - width) + 'px');
  sidebar.classList.toggle('opens-up', y > window.innerHeight / 2);
}

sidebarToggle.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0) return;
  const { left, top } = sidebarToggle.getBoundingClientRect();
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left, top };
  dragged = false;
});

window.addEventListener('pointermove', event => {
  if (event.pointerId !== drag?.id) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (!dragged && Math.hypot(dx, dy) < 6) return;
  if (!dragged) {
    dragged = true;
    setSidebarOpen(false);
    sidebarToggle.setPointerCapture(event.pointerId);
  }
  placeSidebar(drag.left + dx, drag.top + dy);
});

for (const type of ['pointerup', 'pointercancel']) {
  window.addEventListener(type, event => {
    if (event.pointerId !== drag?.id) return;
    drag = undefined;
  });
}

window.addEventListener('resize', () => {
  if (!sidebar.style.left) return;
  const { left, top } = sidebarToggle.getBoundingClientRect();
  placeSidebar(left, top);
});

sidebar.addEventListener('pointerenter', event => {
  if (event.pointerType === 'mouse' && !drag) setSidebarOpen(true);
});
sidebar.addEventListener('pointerleave', event => {
  if (event.pointerType === 'mouse' && !sidebarNavigation.querySelector(':focus-visible')) setSidebarOpen(false);
});
sidebarToggle.addEventListener('click', event => {
  if (event.detail !== 0 && dragged) {
    dragged = false;
    return;
  }
  setSidebarOpen(sidebarNavigation.hidden);
});
sidebar.addEventListener('focusout', event => {
  if (!sidebar.contains(event.relatedTarget) && !sidebar.matches(':hover')) setSidebarOpen(false);
});
document.addEventListener('pointerdown', event => {
  if (!sidebar.contains(event.target)) setSidebarOpen(false);
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || sidebarNavigation.hidden) return;
  if (sidebar.contains(document.activeElement)) sidebarToggle.focus();
  setSidebarOpen(false);
});
sidebarNavigation.addEventListener('click', event => {
  const destination = event.target.closest('a');
  if (!destination) return;
  const section = document.querySelector(destination.hash);
  if (section) {
    section.tabIndex = -1;
    section.focus({ preventScroll: true });
  }
  setSidebarOpen(false);
});

const compareButton = byId('compare');
let comparisonRequest;

function element(tag, text, classes) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (classes) node.className = classes;
  return node;
}

function link(text, url) {
  const anchor = element('a', text);
  anchor.href = url;
  return anchor;
}

function card(title, category, description) {
  const column = element('div', '', 'col');
  const article = element('article', '', 'listing h-100');
  const body = element('div', '', 'listing-body');
  if (category) body.append(element('p', category, 'listing-category'));
  body.append(element('h3', title, 'h5'));
  if (description) body.append(element('p', description, 'mb-2'));
  article.append(body);
  column.append(article);
  return { column, article, body };
}

async function get(path, params, signal) {
  const response = await fetch(`${apiRoot}/${path}?${params}`, { signal });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'Unable to load information.');
  return payload;
}

function connect(formId, targetId, statusId, path, map, { beforeLoad = () => {}, render = records => records.map(map), readValues = form => new FormData(form) } = {}) {
  const form = byId(formId);
  const target = byId(targetId);
  const status = byId(statusId);
  let request;
  async function load() {
    request?.abort();
    const pending = new AbortController();
    request = pending;
    beforeLoad();
    target.replaceChildren();
    status.textContent = 'Loading…';
    const values = readValues(form);
    const params = new URLSearchParams();
    for (const name of new Set(values.keys())) {
      const value = values.getAll(name).filter(Boolean).join(',');
      if (value) params.set(name, value);
    }
    try {
      const records = await get(path, params, pending.signal);
      if (pending.signal.aborted) return;
      target.replaceChildren(...render(records));
      status.textContent = records.length ? `${records.length} result${records.length === 1 ? '' : 's'}` : 'No results. Try changing your search.';
    } catch (error) {
      if (!pending.signal.aborted) status.textContent = error.message;
    }
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    load();
  });
  form.addEventListener('reset', () => setTimeout(load, 0));
  return load;
}

const facilityForm = byId('facility-form');
let submittedFacilityKeyword = '';
facilityForm.addEventListener('submit', () => {
  submittedFacilityKeyword = facilityForm.elements.q.value;
});

const loadFacilities = connect('facility-form', 'facility-results', 'facility-status', 'facilities', record => {
  const { column, article, body } = card(record.name, record.category, record.description);
  if (record.photo_url) {
    const photo = element('img', '', 'facility-photo');
    photo.src = record.photo_url;
    photo.alt = record.name;
    photo.loading = 'lazy';
    photo.addEventListener('error', () => photo.remove());
    article.prepend(photo);
  }
  const links = element('div', '', 'd-flex flex-wrap gap-3');
  if (record.tour_url) links.append(link('Tour this facility', record.tour_url));
  links.append(link('More about ' + record.name, record.source_url));
  body.append(links);
  return column;
}, {
  readValues(form) {
    const values = new FormData(form);
    values.set('q', submittedFacilityKeyword);
    return values;
  }
});
facilityForm.elements.category.addEventListener('change', loadFacilities);

for (const amenity of ['Wi-Fi', 'Private bathroom', 'Air conditioning', 'Laundry', 'Shuttle', 'Security', 'Pool']) {
  const label = element('label', '', 'd-inline-flex gap-2 align-items-center');
  const field = element('input', '', 'form-check-input mt-0');
  Object.assign(field, { type: 'checkbox', name: 'amenities', value: amenity });
  label.append(field, document.createTextNode(amenity));
  byId('amenities').append(label);
}

const money = value => `RM ${Number(value).toLocaleString('en-MY')}`;
function rent(record) {
  if (record.monthly_rent != null) return `${record.is_starting_price ? 'From ' : ''}${money(record.monthly_rent)} per month`;
  if (record.rent_to != null) return `${money(record.rent_from)}–${money(record.rent_to)} per person (provider range)`;
  if (record.rent_from != null) return `From ${money(record.rent_from)} per person (provider rate)`;
  return 'Ask provider';
}

function amenities(record) {
  const values = typeof record.amenities === 'string' ? JSON.parse(record.amenities) : record.amenities;
  return values.join(', ') || 'Ask provider';
}

function updateSelection() {
  comparisonRequest?.abort();
  byId('comparison').replaceChildren();
  compareButton.disabled = selected.size < 2 || selected.size > 20;
  byId('selection-status').textContent = selected.size
    ? `${selected.size} selected · choose 2–20 listings` : 'Select at least two listings to compare.';
}

function brochureLink(record) {
  const anchor = link('Download brochure', record.brochure_url);
  anchor.target = '_blank';
  anchor.rel = 'noopener';
  return anchor;
}

const loadHousing = connect('housing-form', 'housing-results', 'housing-status', 'accommodation', record => {
  const { column, body } = card(record.name, record.room_type || 'Provider listing');
  body.append(element('p', rent(record), 'fw-semibold mb-1'),
    element('p', `Approx. ${Number(record.distance_km)} km from campus`, 'mb-1'),
    element('p', amenities(record), 'mb-2'));
  const details = element('details', '', 'mt-2');
  details.append(element('summary', 'View accommodation details', 'fw-semibold'));
  if (record.description) details.append(element('p', record.description, 'mt-2 mb-2'));
  if (record.brochure_url) details.append(brochureLink(record));
  body.append(details);
  const label = element('label', '', 'd-flex gap-2 mt-3');
  const box = element('input', '', 'form-check-input');
  box.type = 'checkbox';
  box.setAttribute('aria-label', `Select ${record.name} for comparison`);
  box.addEventListener('change', () => {
    if (box.checked) selected.add(record.id);
    else selected.delete(record.id);
    updateSelection();
  });
  label.append(box, document.createTextNode('Select for comparison'));
  body.append(label);
  return column;
}, { beforeLoad() {
  selected.clear();
  updateSelection();
} });

compareButton.addEventListener('click', async () => {
  comparisonRequest?.abort();
  const pending = new AbortController();
  comparisonRequest = pending;
  const region = byId('comparison');
  region.replaceChildren(element('p', 'Loading comparison…'));
  try {
    const rows = await get('accommodation/compare', new URLSearchParams({ ids: [...selected].join(',') }), pending.signal);
    if (pending.signal.aborted) return;
    const table = element('table', '', 'table align-middle table-bordered');
    table.append(element('caption', 'Selected accommodation options', 'caption-top'));
    const header = table.createTHead().insertRow();
    for (const title of ['Feature', ...rows.map(row => row.name)]) {
      const cell = element('th', title);
      cell.scope = 'col';
      header.append(cell);
    }
    const body = table.createTBody();
    const fields = [
      ['Rent', rent],
      ['Room type', row => row.room_type || 'Ask provider'],
      ['Distance from campus', row => `Approx. ${Number(row.distance_km)} km`],
      ['Amenities', amenities],
      ['Accommodation details', row => row.description || 'Ask provider'],
      ['Brochure', row => row.brochure_url ? brochureLink(row) : 'Unavailable']
    ];
    for (const [label, value] of fields) {
      const row = body.insertRow();
      const heading = element('th', label);
      heading.scope = 'row';
      row.append(heading);
      for (const record of rows) row.insertCell().append(value(record));
    }
    const wrapper = element('div', '', 'table-responsive');
    wrapper.tabIndex = 0;
    wrapper.setAttribute('aria-label', 'Scroll accommodation comparison');
    wrapper.append(table);
    region.replaceChildren(element('h3', 'Accommodation comparison', 'h4'), wrapper);
    region.focus();
  } catch (error) {
    if (!pending.signal.aborted) region.replaceChildren(element('p', error.message, 'text-danger'));
  }
});

function studentLifeCard(record) {
  const { column, body } = card(record.name || record.question, record.category, record.description || record.answer);
  if (record.email) {
    const email = element('p', '', 'mb-1');
    email.append(link(record.email, `mailto:${record.email}`));
    body.append(email);
  }
  for (const number of record.phone?.split('\n') || []) {
    const dialable = number.match(/^([+\d -]+?)(?: ext\. (\d+))?$/);
    const line = element('p', '', 'mb-1');
    if (number.startsWith('WhatsApp ')) {
      line.append(link(number, 'https://wa.me/' + number.replace(/[^0-9]/g, '')));
    } else if (dialable) {
      const [, digits, extension] = dialable;
      const phone = digits.replace(/[^+\d]/g, '');
      line.append(link(number, 'tel:' + phone + (extension ? ';ext=' + extension : '')));
    } else line.textContent = number;
    body.append(line);
  }
  const isClub = byId('life-form').elements.type.value === 'clubs';
  const sourceLabel = lifeForm.elements.type.value === 'faqs' ? 'UTAR reference' : 'Official source';
  if (record.source_url) body.append(link(isClub ? 'Visit club page' : sourceLabel, record.source_url));
  else if (isClub) body.append(element('p', 'Official club page unavailable', 'small text-secondary mb-0'));
  return column;
}

const lifeForm = byId('life-form');
const loadLife = connect('life-form', 'life-results', 'life-status', 'student-life', studentLifeCard, {
  render(records) {
    if (lifeForm.elements.type.value !== 'events') return records.map(studentLifeCard);
    const isPast = record => record.category.startsWith('Past event');
    const current = records.filter(record => !isPast(record)).map(studentLifeCard);
    const past = records.filter(isPast).map(studentLifeCard);
    if (!past.length) return current;
    const divider = element('div', '', 'col-12 w-100');
    divider.append(element('hr', '', 'mt-4 mb-3'), element('h3', 'Past events', 'h5 mb-0'));
    return [...current, divider, ...past];
  }
});
const topicCategories = { clubs: byId('club-category'), faqs: byId('faq-category') };
for (const label of Object.values(topicCategories)) label.querySelector('select').addEventListener('change', loadLife);
lifeForm.elements.type.addEventListener('change', () => {
  for (const [topic, label] of Object.entries(topicCategories)) {
    const active = lifeForm.elements.type.value === topic;
    const select = label.querySelector('select');
    label.hidden = !active;
    select.disabled = !active;
    select.value = '';
  }
  lifeForm.elements.q.value = '';
  loadLife();
});

loadFacilities();
loadHousing();
loadLife();
