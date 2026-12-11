import { riderPath, riderUrl } from './urls.js';
import { hideOverlappingLabels, observeChartWidth } from './chart-labels.js';

const currentUrl = new URL(location.href);
const pathRiderId = currentUrl.pathname.match(riderPath)?.[1];
const id = pathRiderId || currentUrl.searchParams.get('id');
if (!pathRiderId && id) {
  const canonicalPath = riderUrl(id);
  if (riderPath.test(canonicalPath)) {
    currentUrl.pathname = canonicalPath;
    currentUrl.searchParams.delete('id');
    history.replaceState(null, '', currentUrl);
  }
}

const organization=document.querySelector('#organization'),state=document.querySelector('#state'),session=document.querySelector('#session'),point=document.querySelector('#point'),track=document.querySelector('#track'),tablewrap=document.querySelector('#tablewrap'),statsPanel=document.querySelector('#profile-stats');let data=[];const requestedOrganization=currentUrl.searchParams.get('org');organization.value=['ffc','uci','pinerivers','usabmx'].includes(requestedOrganization)?requestedOrganization:'ffc';if(organization.value==='usabmx')point.value='full_lap';organization.addEventListener('change',()=>{const u=new URL(location.href);if(organization.value==='ffc')u.searchParams.delete('org');else u.searchParams.set('org',organization.value);location.href=u});const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));function categoryLabel(value){return String(value??"").replace(/\s+national(e)?\b/ig,"").replace(/\s+/g," ").trim()||"—"};const labels={start:'Départ',first_straight:'Première ligne droite',full_lap:'Tour complet',other:'Autre'};
const sessionOptions=Array.from(session.options,option=>[option.value,option.text]);
const pointOptions=Array.from(point.options,option=>[option.value,option.text]);
const trackNameOf=row=>row.sessions?.tracks?.name||row.sessions?.track_name;
const hasTime=row=>pointOptions.some(([value])=>row.timing_point===value)&&(row.timing_point!=='start'||Number(row.time_ms)>=500);

function setOptions(select,options,preferred=select.value){
  select.replaceChildren(...options.map(([value,label])=>new Option(label,value)));
  select.disabled=!options.length;
  if(options.some(([value])=>value===preferred))select.value=preferred;
}

function updateProfileFilters(initial=false){
  const valid=data.filter(hasTime);
  const types=new Set(valid.map(row=>row.sessions?.session_type));
  setOptions(session,sessionOptions.filter(([value])=>value==='all'?types.size>1:types.has(value)));
  const sessions=valid.filter(row=>session.value==='all'||row.sessions?.session_type===session.value);
  const trackDates=new Map();
  for(const row of sessions){
    const name=trackNameOf(row),date=row.sessions?.session_date||'';
    if(name&&(!trackDates.has(name)||date<trackDates.get(name)))trackDates.set(name,date);
  }
  const tracks=[...trackDates.keys()].sort((a,b)=>trackDates.get(a).localeCompare(trackDates.get(b))||a.localeCompare(b,'fr'));
  const trackOptions=tracks.map(name=>[name,name]);
  if(sessions.length)trackOptions.push(['all','Toutes les pistes']);
  setOptions(track,trackOptions,initial?(tracks[0]||'all'):track.value);
  const points=new Set(sessions.filter(row=>track.value==='all'||trackNameOf(row)===track.value).map(row=>row.timing_point));
  setOptions(point,pointOptions.filter(([value])=>points.has(value)));
  render();
}
function render(){window.renderTrendChart?.();const shown=data.filter(x=>(session.value==='all'||x.sessions?.session_type===session.value)&&x.timing_point===point.value&&(x.timing_point!=='start'||Number(x.time_ms)>=500)&&(track.value==='all'||trackNameOf(x)===track.value)).sort((a,b)=>String(a.sessions?.session_date||'').localeCompare(String(b.sessions?.session_date||''))||Number(a.phase_order??999)-Number(b.phase_order??999)||Number(a.race_order??0)-Number(b.race_order??0)||String(a.sessions?.title||'').localeCompare(String(b.sessions?.title||''),'fr'));if(!shown.length){state.hidden=false;tablewrap.hidden=true;state.textContent=data.length?'Aucun chrono pour ces filtres.':'Aucun chrono importé pour ce pilote pour le moment.';return}state.hidden=true;tablewrap.hidden=false;document.querySelector('#rows').innerHTML=shown.map(x=>`<tr><td>${esc(x.sessions?.session_date||'—')}</td><td class="time">${(x.time_ms/1000).toFixed(3).replace('.',',')} s</td><td>${esc(categoryLabel(x.rider_class))}</td><td>${esc(x.race_stage ? String(x.race_stage).trim().toUpperCase() : '—')}</td><td>${x.sessions?.source_url?`<a href="${esc(x.sessions.source_url)}" target="_blank" rel="noreferrer">${esc(x.sessions?.tracks?.name||x.sessions?.title||'Sqorz')} ↗</a>`:esc(x.sessions?.tracks?.name||x.sessions?.title||'—')}</td><td><span class="type">${x.sessions?.session_type==='training'?'Entraînement':'Compétition'}</span></td></tr>`).join('')}
for(const select of [session,track])select.addEventListener('change',()=>updateProfileFilters());point.addEventListener('change',render);if(!id){state.textContent='Identifiant pilote manquant.'}else fetch(`/api/profile?id=${encodeURIComponent(id)}&org=${organization.value}`).then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.message||'Profil indisponible');document.querySelector('#name').textContent=[d.rider.first_name,d.rider.last_name].join(' ');document.querySelector('#transponders').textContent=d.rider.transponders?.length?`Transpondeurs : ${d.rider.transponders.join(' · ')}`:'';const clubs=Array.isArray(d.rider.clubs)&&d.rider.clubs.length?d.rider.clubs:(d.rider.club?[d.rider.club]:[]);document.querySelector('#club').textContent=clubs.length?'Clubs : '+clubs.join(' · '):'';data=d.results||[];const stats=d.stats||{};for(const key of ['start_top1','start_top3','start_top10','arrival_top1','arrival_top3','arrival_top10'])document.querySelector('#'+key.replace('_top','-top')).textContent=String(stats[key]||0);statsPanel.hidden=organization.value==='pinerivers';updateProfileFilters(true);void import('../favoris.js').then(({ mountFavoriteButton })=>mountFavoriteButton(id,organization.value)).catch(()=>{})}).catch(e=>{document.querySelector('#name').textContent='Profil indisponible';state.textContent=e.message});

window.renderTrendChart = function () {
  const panel = document.querySelector('#chart-card');
  if (!panel) return;
  const pointKey = point.value;
  panel.hidden = track.value === 'all' || !['start', 'first_straight', 'full_lap'].includes(pointKey);
  if (panel.hidden) return;
  const pointRows = data.filter(x =>
    x.timing_point === pointKey && (pointKey !== 'start' || Number(x.time_ms) >= 500) &&
    trackNameOf(x) === track.value &&
    (session.value === 'all' || x.sessions?.session_type === session.value)
  );
    const stageOf = row => row.race_stage || (() => {
    const parts=String(row.source_result_id||'').split(':').slice(2,-1);
    const code=String(parts[1]||parts[0]||'').toUpperCase();
    const round=/[MR]([1-3])$/.exec(code);
    if(round)return 'R'+round[1];
    if(/32F$/.test(code))return '32F';if(/16F$/.test(code))return '16F';if(/8F$/.test(code))return '8F';if(/4F$/.test(code))return '4F';if(/2F$/.test(code))return '2F';if(/1F$/.test(code))return '1F';if(/LCQ/.test(code))return 'LCQ';if(/^TT/.test(code))return 'TT';return '—';
  })();
  const points=[...pointRows].sort((a,b)=>
    String(a.sessions?.session_date||'').localeCompare(String(b.sessions?.session_date||''))||
    Number(a.phase_order??80)-Number(b.phase_order??80)||
    Number(a.race_order??0)-Number(b.race_order??0)||
    String(a.sessions?.title||'').localeCompare(String(b.sessions?.title||''),'fr')||
    String(a.source_result_id||'').localeCompare(String(b.source_result_id||''))
  );
  const trackName = track.options[track.selectedIndex]?.text || track.value;
  document.querySelector('#chart-title').textContent =
    'Évolution — ' + ({start:'départ',first_straight:'première ligne droite',full_lap:'tour complet'}[pointKey] || pointKey) + ' · ' + trackName;
  const chart = document.querySelector('#chart');
  if (!points.length) {
    chart.innerHTML = '<p class="chart-label">Aucun temps disponible pour cette sélection.</p>';
    return;
  }
  const width = Math.max(300, Math.min(900, chart.clientWidth));
  const height = Math.max(180, Math.round(width * 0.4));
  const left = 104, right = 26, top = 20, bottom = 56;
  const axisCenter = (top + height - bottom) / 2;
  const values = points.map(x => Number(x.time_ms));
  let domainMin = Math.min(...values), domainMax = Math.max(...values);
  if (pointKey === 'start') {
    const windowMs = 150;
    const sorted = [...values].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    domainMin = median - windowMs / 2;
    domainMax = median + windowMs / 2;
  }
  const spread = domainMax - domainMin || 1;
  const isVisible = value => pointKey !== 'start' || (value >= domainMin && value <= domainMax);
  const x = i => points.length === 1 ? (left + width - right) / 2 : left + i * (width - left - right) / (points.length - 1);
  const y = value => top + (domainMax - value) * (height - top - bottom) / spread;
  const fmt = value => (value / 1000).toFixed(3).replace('.', ',');
  let svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="Évolution des temps par départ, première ligne droite ou tour complet">';
  for (let i = 0; i < 3; i++) {
    const gy = top + i * (height - top - bottom) / 2;
    const value = domainMax - spread * i / 2;
    svg += '<line x1="' + left + '" y1="' + gy + '" x2="' + (width - right) + '" y2="' + gy + '" stroke="#e6ebe3"/>';
    svg += '<text class="chart-tick" text-anchor="end" x="' + (left - 10) + '" y="' + (gy + 5) + '">' + fmt(value) + '</text>';
  }
  svg += '<text class="chart-axis" text-anchor="middle" transform="rotate(-90 14 ' + axisCenter + ')" x="14" y="' + axisCenter + '">Temps (s)</text>';
  const paths = [];
  let path = '', previousVisibleDate = null;
  points.forEach((p, i) => {
    if (!isVisible(Number(p.time_ms))) return;
    const date = p.sessions?.session_date || '—';
    if (path && date !== previousVisibleDate) {
      paths.push(path);
      path = '';
    }
    if (!path) path = 'M' + x(i) + ' ' + y(p.time_ms);
    else path += ' L' + x(i) + ' ' + y(p.time_ms);
    previousVisibleDate = date;
  });
  if (path) paths.push(path);
  paths.forEach(d => {
    svg += '<path d="' + d + '" fill="none" stroke="#1f5b42" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>';
  });
  const dailyTrainingCounts = new Map();
  const stageLabels = points.map(p => {
    if (p.sessions?.session_type === 'training') {
      const day = p.sessions?.session_date || '—';
      const next = (dailyTrainingCounts.get(day) || 0) + 1;
      dailyTrainingCounts.set(day, next);
      return String(next);
    }
    return stageOf(p);
  });
  points.forEach((p, i) => {
    if (!isVisible(Number(p.time_ms))) return;
    const date = p.sessions?.session_date || '—';
    const stage = stageLabels[i];
    const title = esc(date + ' · ' + (p.sessions?.title || 'Course') + ' · ' + stage + ' · ' + fmt(p.time_ms) + ' s');
    svg += '<circle cx="' + x(i) + '" cy="' + y(p.time_ms) + '" r="5" fill="#c8f169" stroke="#1f5b42" stroke-width="2"><title>' + title + '</title></circle>';
    svg += '<text class="chart-stage" text-anchor="middle" x="' + x(i) + '" y="' + (height - bottom + 22) + '">' + esc(stage) + '</text>';
  });
  const dayGroups = [];
  points.forEach((p, i) => {
    const day = p.sessions?.session_date || '—';
    const last = dayGroups[dayGroups.length - 1];
    if (last && last.day === day) last.end = i;
    else dayGroups.push({ day, start: i, end: i });
  });
  dayGroups.forEach(group => {
    const parsedDate = new Date(group.day + 'T00:00:00');
    const dayLabel = Number.isNaN(parsedDate.getTime())
      ? group.day
      : new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(parsedDate).replace('.', '');
    const center = (x(group.start) + x(group.end)) / 2;
    svg += '<text class="chart-date" text-anchor="middle" x="' + center + '" y="' + (height - bottom + 43) + '">' + esc(dayLabel) + '</text>';
  });
  svg += '</svg>';
  chart.innerHTML = svg;
  const graph = chart.querySelector('svg');
  hideOverlappingLabels(graph, '.chart-stage');
  hideOverlappingLabels(graph, '.chart-date');
};

observeChartWidth(document.querySelector('#chart'), window.renderTrendChart);
