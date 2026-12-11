import { riderUrl } from './src/urls.js';
import { hideOverlappingLabels, observeChartWidth } from './src/chart-labels.js';

const riderLink = document.querySelector('#daily-rider');
const details = document.querySelector('#daily-rider-details');
const status = document.querySelector('#daily-rider-status');
const chart = document.querySelector('#daily-rider-chart');
const seconds = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const eventDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' });
let dailyFeature;

function svg(tag, attributes = {}, text = '') {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.textContent = text;
  return node;
}

function render(feature) {
  const point = feature.point === 'start' ? 'Départ' : 'Tour complet';
  const eventLabel = eventDate.format(new Date(feature.eventDate));
  const attempts = feature.attempts.map(({ label, timeMs }, i) => ({ label: label || 'M' + (i + 1), timeMs }));
  const values = attempts.map(({ timeMs }) => timeMs);
  const best = Math.min(...values);
  const worst = Math.max(...values);
  const padding = Math.max(10, (worst - best) * 0.1);
  const lower = Math.max(0, best - padding);
  const upper = worst + padding;
  chart.removeAttribute('hidden');
  const width = Math.max(300, Math.min(470, chart.clientWidth));
  const left = 93, right = 23;
  chart.setAttribute('viewBox', '0 0 ' + width + ' 188');
  const x = i => left + (width - left - right) * i / (attempts.length - 1);
  const y = ms => 28 + (upper - ms) * 122 / (upper - lower);

  const title = svg('title', { id: 'daily-chart-title' }, point + ' · ' + feature.name);
  const description = svg('desc', { id: 'daily-chart-description' },
    attempts.map(({ label, timeMs }) => label + ' : ' + seconds.format(timeMs / 1000) + ' s').join(', '));
  const axes = svg('g');
  axes.append(svg('text', { x: 14, y: 89, transform: 'rotate(-90 14 89)', 'text-anchor': 'middle', class: 'preview-axis-title' }, 'Temps (s)'));
  for (const level of [upper, (upper + lower) / 2, lower]) {
    axes.append(
      svg('line', { x1: left - 4, x2: width - right + 4, y1: y(level), y2: y(level), class: 'preview-grid' }),
      svg('text', { x: left - 10, y: y(level) + 5, 'text-anchor': 'end', class: 'preview-time' }, seconds.format(level / 1000)),
    );
  }

  const path = svg('polyline', {
    points: attempts.map(({ timeMs }, i) => x(i) + ',' + y(timeMs)).join(' '),
    class: 'preview-line',
  });
  const points = svg('g', { class: 'preview-points' });
  const labels = svg('g', { class: 'preview-round' });
  attempts.forEach(({ label, timeMs }, i) => {
    const dot = svg('circle', { cx: x(i), cy: y(timeMs), r: 4 });
    dot.append(svg('title', {}, label + ' · ' + seconds.format(timeMs / 1000) + ' s'));
    points.append(dot);
    labels.append(svg('text', { x: x(i), y: 174 }, label));
  });

  riderLink.textContent = feature.name;
  riderLink.href = riderUrl(feature.riderId);
  details.textContent = [feature.event, eventLabel, point].join(' · ');
  chart.replaceChildren(title, description, axes, path, points, labels);
  hideOverlappingLabels(chart, '.preview-round text');
  status.hidden = true;
  riderLink.hidden = false;
  details.hidden = false;
}

async function loadFeaturedRider() {
  try {
    const response = await fetch('/api/featured-rider');
    const { feature } = await response.json();
    if (!response.ok || !(feature?.attempts?.length >= 2)) throw new Error('Données indisponibles');
    render(feature);
    dailyFeature = feature;
    const remaining = Date.parse(feature.refreshAt) - Date.now();
    window.setTimeout(loadFeaturedRider, remaining > 0 ? remaining + 1000 : 60000);
  } catch {
    if (riderLink.hidden) status.textContent = 'Le pilote du jour est momentanément indisponible.';
    window.setTimeout(loadFeaturedRider, 60000);
  }
}

observeChartWidth(chart, () => {
  if (dailyFeature) render(dailyFeature);
});
loadFeaturedRider();
