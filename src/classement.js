import { rankingsPath, riderUrl, trackSlug } from './urls.js';

const organizationSelect=document.querySelector('#organization'),trackSelect=document.querySelector('#track'),pointSelect=document.querySelector('#point'),categorySelect=document.querySelector('#category'),categoryFilter=document.querySelector('#category-filter'),modeSelect=document.querySelector('#mode'),state=document.querySelector('#state'),container=document.querySelector('#rankings'),riderFilters=document.querySelector('#rider-filters'),allRidersFilter=document.querySelector('#all-riders-filter'),femaleFilter=document.querySelector('#female-filter');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const query = new URLSearchParams(location.search);
const requestedTrack = location.pathname.match(rankingsPath)?.[1];
const requestedOrganization = query.get('org');
if (!rankingsPath.test(location.pathname)) {
  history.replaceState(null, '', '/classements' + location.search + location.hash);
}
const organization=['ffc','uci','australia','usabmx'].includes(requestedOrganization)?requestedOrganization:'ffc';organizationSelect.value=organization;document.querySelector('#organization-label').textContent='BMX racing · '+(organization==='australia'?'Australie':organization.toUpperCase());if(organization==='usabmx')pointSelect.value='full_lap';if(organization==='uci'){modeSelect.value='classes';categoryFilter.hidden=false;riderFilters.hidden=true;}
const formatTime=ms=>(Number(ms)/1000).toFixed(3).replace('.',',')+' s';
const pointOptions=Array.from(pointSelect.options,option=>[option.value,option.text]);
const initialPoint = pointSelect.value;
const riderOrganization = organization === 'australia' ? 'pinerivers' : organization;
let rows=[],womenOnly=false,pointsByTrack={},rankingRequest=0;
let tracks = [];

function tracksForSlug(slug) {
  return tracks.filter((track) => trackSlug(track) === slug);
}

function updateRankingAddress() {
  const track = trackSelect.value;
  if (!track) return;
  const slug = trackSlug(track);
  const params = new URLSearchParams();
  if (organization !== 'ffc') params.set('org', organization);
  if (tracksForSlug(slug).length > 1) params.set('piste', track);
  const available = pointsByTrack[track] || [];
  const defaultPoint = available.includes(initialPoint)
    ? initialPoint
    : pointOptions.find(([value]) => available.includes(value))?.[0];
  if (pointSelect.value && pointSelect.value !== defaultPoint) params.set('point', pointSelect.value);
  const search = params.size ? '?' + params : '';
  history.replaceState(null, '', '/classements/' + slug + search + location.hash);
}
function loadTrackRanking(current = pointSelect.value, updateAddress = false) {
  const available=pointsByTrack[trackSelect.value]||[];
  const choices=pointOptions.filter(([value])=>available.includes(value));
  pointSelect.replaceChildren(...choices.map(([value,label])=>new Option(label,value)));
  pointSelect.disabled=!choices.length;
  if(available.includes(current))pointSelect.value=current;
  if (updateAddress) updateRankingAddress();
  loadRanking();
}
async function loadRanking(){const request=++rankingRequest;container.innerHTML='';state.hidden=false;state.textContent='Chargement du classement…';if(!trackSelect.value||!pointSelect.value){state.textContent='Aucun chrono disponible.';return}
  try{const response=await fetch('/api/rankings?org='+organization+'&track='+encodeURIComponent(trackSelect.value)+'&point='+encodeURIComponent(pointSelect.value)),data=await response.json();if(request!==rankingRequest)return;if(!response.ok)throw new Error(data.message||'Classement indisponible.');rows=data.rankings||[];
    const categories=[...new Set(rows.map(r=>r.rider_class||'Non classé'))].sort((a,b)=>a.localeCompare(b,'fr'));const old=categorySelect.value;
    categorySelect.innerHTML='<option value="all">Toutes les catégories</option>'+categories.map(x=>{const row=rows.find(r=>(r.rider_class||'Non classé')===x);return '<option value="'+esc(x)+'">'+esc(classLabel(row||{rider_class:x}))+'</option>'}).join('');if(categories.includes(old))categorySelect.value=old;render();
  }catch(e){if(request!==rankingRequest)return;state.hidden=false;state.textContent=e.message||'Classement indisponible.'}}
function classLabel(r){const name=String(r?.rider_class||r?.category||'—');return r?.category==='u17'&&/^(?:Fille|Garçon|Garcon) (?:15|16) Championnat$/i.test(name)?'U17 · '+name:name}
function isFemale(r){return /femme|fille|female|women|girls/i.test((r.rider_class||'')+' '+(r.category||''))}
function mixGroup(r){const s=(r.rider_class||'')+' '+(r.category||'');if(/u17/i.test(s)||!/(?:elite|u19)/i.test(s))return null;return 'Elite + U19'}
function renderTable(list,title,mixed,index){const target='class-list-'+index,body=[...list].sort((a,b)=>Number(a.best_time_ms)-Number(b.best_time_ms)).map((r,i)=>'<tr><td class="rank">'+(i+1)+'</td><td><a href="'+esc(riderUrl(r.rider_id, riderOrganization))+'">'+esc(r.display_name)+'</a></td><td class="time">'+formatTime(r.best_time_ms)+'</td><td>'+esc(classLabel(r))+'</td><td>'+Number(r.events_count||0)+'</td></tr>').join('');
  return '<section class="category"><div class="category-head"><h2>'+esc(title||'Classement mélangé')+'</h2><button class="group-toggle" type="button" data-target="'+target+'" aria-label="Masquer cette liste" aria-expanded="true" title="Masquer cette liste">▾</button></div><div class="tablewrap" id="'+target+'"><table><thead><tr><th>Place</th><th>Pilote</th><th>Meilleur temps</th><th>Catégorie</th><th>Événements</th></tr></thead><tbody>'+body+'</tbody></table></div></section>'}
function render(){let filtered=rows.filter(r=>categorySelect.value==='all'||(r.rider_class||'Non classé')===categorySelect.value);
  const mixed=modeSelect.value==='mixed';
  const hasWomen=rows.some(isFemale);
  riderFilters.hidden=!mixed||!hasWomen;
  if(!hasWomen)womenOnly=false;
  allRidersFilter.setAttribute('aria-pressed',String(!womenOnly));
  femaleFilter.setAttribute('aria-pressed',String(womenOnly));
  if(mixed&&womenOnly)filtered=filtered.filter(isFemale);
  if(mixed){const bestByRider=new Map();for(const r of filtered){const previous=bestByRider.get(r.rider_id);if(!previous||Number(r.best_time_ms)<Number(previous.best_time_ms))bestByRider.set(r.rider_id,r)}filtered=[...bestByRider.values()]}
  if(!filtered.length){container.innerHTML='';state.hidden=false;state.textContent='Aucun chrono de classement pour cette sélection.';return}state.hidden=true;let output=[];
  const special=mixed&&pointSelect.value==='start'&&/chapelle|troyes|compi[eè]gne|sarrians/i.test(trackSelect.value);
  if(mixed&&!special)output.push(renderTable(filtered,'Toutes catégories mélangées',true,output.length));
  else if(mixed){const groups=new Map(),others=[];for(const r of filtered){const key=mixGroup(r);if(key){if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r)}else others.push(r)}for(const [k,v] of groups)output.push(renderTable(v,'Butte 8 m · '+k,true,output.length));if(others.length)output.push(renderTable(others,'Butte 5 m · Autres catégories',true,output.length))}
  else{const groups=new Map();for(const r of filtered){const k=r.rider_class||'Non classé';if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r)}for(const [k,v] of groups)output.push(renderTable(v,classLabel(v[0]),false,output.length))}
  container.innerHTML=output.join('')}
allRidersFilter.addEventListener('click',()=>{womenOnly=false;render()});
femaleFilter.addEventListener('click',()=>{womenOnly=true;render()});
container.addEventListener('click',e=>{const b=e.target.closest('.group-toggle');if(!b)return;const open=b.getAttribute('aria-expanded')==='true',target=document.getElementById(b.dataset.target);b.setAttribute('aria-expanded',String(!open));b.setAttribute('aria-label',open?'Afficher cette liste':'Masquer cette liste');b.title=open?'Afficher cette liste':'Masquer cette liste';target.hidden=open});
organizationSelect.addEventListener('change', () => {
  const next = organizationSelect.value;
  location.href = next === 'ffc' ? '/classements' : '/classements?org=' + encodeURIComponent(next);
});
trackSelect.addEventListener('change', () => loadTrackRanking(pointSelect.value, true));
pointSelect.addEventListener('change', () => {
  updateRankingAddress();
  loadRanking();
});
categorySelect.addEventListener('change',render);modeSelect.addEventListener('change',()=>{categoryFilter.hidden=modeSelect.value!=='classes';if(modeSelect.value==='mixed')categorySelect.value='all';render()});
fetch('/api/rankings?org=' + organization).then(async (response) => {
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'Pistes indisponibles.');
  tracks = data.tracks || [];
  pointsByTrack = data.pointsByTrack || {};
  trackSelect.replaceChildren(...tracks.map((track) => new Option(track, track)));
  if (requestedTrack) {
    const matches = tracksForSlug(requestedTrack);
    if (!matches.length) {
      trackSelect.value = '';
      pointSelect.disabled = true;
      state.textContent = 'Piste introuvable pour cette organisation. Choisis une autre piste.';
      return;
    }
    const exactTrack = query.get('piste');
    trackSelect.value = matches.includes(exactTrack) ? exactTrack : matches[0];
  }
  loadTrackRanking(query.get('point') || initialPoint);
}).catch((error) => {
  state.textContent = error.message || 'Impossible de charger les pistes.';
});
