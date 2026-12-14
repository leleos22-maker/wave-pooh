const audio = document.getElementById('audio');
const picker = document.getElementById('filePicker');
const tracksEl = document.getElementById('tracks');
const countEl = document.getElementById('trackCount');
const onlineEl = document.getElementById('onlineResults');
const searchForm = document.getElementById('searchForm');
const searchInput = document.getElementById('searchInput');
// Audius read-only discovery endpoints. No user account is needed for ordinary searches;
// public endpoints may apply rate limits, so try the official API and discovery provider.
const API_BASES = [
  'https://discoveryprovider.audius.co/v1',
  'https://api.audius.co/v1'
];
let tracks = [];
let current = -1;
let searchController = null;
let searchVersion = 0;

let playlists = JSON.parse(localStorage.getItem('wave-pooh-playlists') || '[]');
let activePlaylistId = null;
const DB_NAME = 'wave-pooh-library';
const DB_VERSION = 1;
let dbPromise;
function openLibraryDB() {
  if (!('indexedDB' in window)) return Promise.reject(new Error('Armazenamento offline não disponível neste navegador.'));
  if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('audio')) db.createObjectStore('audio', {keyPath:'id'});
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}
async function saveOfflineFile(file, id) {
  const db = await openLibraryDB();
  return new Promise((resolve,reject) => {
    const tx = db.transaction('audio','readwrite');
    tx.objectStore('audio').put({id, blob:file, name:file.name, type:file.type});
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}
async function getOfflineFile(id) {
  const db = await openLibraryDB();
  return new Promise((resolve,reject) => {
    const req = db.transaction('audio','readonly').objectStore('audio').get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}
function persistPlaylists() {
  localStorage.setItem('wave-pooh-playlists', JSON.stringify(playlists));
}
function renderPlaylists() {
  const host = document.getElementById('playlists');
  const count = document.getElementById('playlistCount');
  count.textContent = `${playlists.length} ${playlists.length === 1 ? 'playlist' : 'playlists'}`;
  host.innerHTML = '';
  if (!playlists.length) { host.textContent = 'Crie sua primeira playlist!'; return; }
  playlists.forEach(list => {
    const row = document.createElement('div');
    row.className = 'playlist-row';
    const open = document.createElement('button');
    open.type='button'; open.className='playlist-open';
    open.textContent = `${list.name} · ${list.trackIds.length} músicas`;
    open.addEventListener('click', () => showPlaylist(list.id));
    const del = document.createElement('button');
    del.type='button'; del.className='playlist-delete'; del.textContent='×'; del.title='Excluir playlist';
    del.addEventListener('click', () => {
      if (!confirm(`Excluir a playlist "${list.name}"?`)) return;
      playlists = playlists.filter(x => x.id !== list.id);
      persistPlaylists(); renderPlaylists();
      if (activePlaylistId === list.id) { activePlaylistId=null; document.getElementById('playlistTracks').innerHTML=''; }
    });
    row.append(open,del); host.appendChild(row);
  });
}
function showPlaylist(id) {
  activePlaylistId=id;
  const list=playlists.find(x=>x.id===id);
  const host=document.getElementById('playlistTracks');
  host.innerHTML='';
  if (!list) return;
  const heading=document.createElement('b'); heading.textContent=list.name; host.appendChild(heading);
  const members=list.trackIds.map(id=>tracks.find(t=>t.uid===id)).filter(Boolean);
  if (!members.length) { const empty=document.createElement('p'); empty.className='muted small'; empty.textContent='Ainda não há músicas nesta playlist. Use “＋ Playlist” ao lado de uma faixa.'; host.appendChild(empty); return; }
  members.forEach(track=>{
    const row=document.createElement('div'); row.className='online-item';
    const info=document.createElement('div'); info.className='track-info';
    const title=document.createElement('b'); title.textContent=track.title;
    const artist=document.createElement('span'); artist.textContent=track.artist || '';
    info.append(title,artist);
    const play=document.createElement('button'); play.type='button'; play.textContent='Ouvir';
    play.addEventListener('click',()=>{ const idx=tracks.indexOf(track); if(idx>=0) playAt(idx); });
    row.append(info,play); host.appendChild(row);
  });
}
function attachTrackActions(row, track) {
  const add=document.createElement('button');
  add.type='button'; add.className='playlist-add'; add.textContent='＋ Playlist';
  add.addEventListener('click',()=>{
    if (!playlists.length) { alert('Crie uma playlist primeiro.'); document.getElementById('playlistName').focus(); return; }
    const choice=prompt('Digite o nome da playlist:\\n'+playlists.map(p=>p.name).join('\\n'));
    if (!choice) return;
    const list=playlists.find(p=>p.name.toLowerCase()===choice.trim().toLowerCase());
    if (!list) { alert('Não encontrei essa playlist. Confira o nome.'); return; }
    if (!track.uid) track.uid='track-'+Date.now()+'-'+Math.random().toString(36).slice(2,8);
    if (!tracks.some(t=>t.uid===track.uid)) { tracks.push(track); renderLibrary(); }
    if (!list.trackIds.includes(track.uid)) list.trackIds.push(track.uid);
    persistPlaylists(); renderPlaylists();
    if(activePlaylistId===list.id) showPlaylist(list.id);
  });
  row.appendChild(add);
}
document.getElementById('playlistForm').addEventListener('submit',event=>{
  event.preventDefault();
  const input=document.getElementById('playlistName');
  const name=input.value.trim();
  if(!name) return;
  if(playlists.some(p=>p.name.toLowerCase()===name.toLowerCase())) { alert('Você já tem uma playlist com esse nome.'); return; }
  playlists.push({id:'pl-'+Date.now(),name,trackIds:[]});
  persistPlaylists(); renderPlaylists(); input.value='';
});


function fmt(seconds) {
  if (!Number.isFinite(seconds)) return '0:00';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}
function safeText(value, fallback = '') {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}
function artworkFor(track) {
  const art = track.artwork;
  if (typeof art === 'string') return art;
  if (art && typeof art === 'object') return art['150x150'] || art['480x480'] || art['1000x1000'] || '';
  return '';
}
function renderLibrary() {
  countEl.textContent = `${tracks.length} ${tracks.length === 1 ? 'faixa' : 'faixas'}`;
  if (!tracks.length) {
    tracksEl.innerHTML = '<div class="empty"><div class="empty-icon">♫</div><b>Sua biblioteca começa aqui</b><span>Toque em “Adicionar músicas” para escolher arquivos do seu aparelho ou adicione faixas da busca online.</span></div>';
    return;
  }
  tracksEl.innerHTML = '';
  tracks.forEach((track, index) => {
    const row = document.createElement('div');
    row.className = 'track';
    const art = artworkFor(track);
    row.innerHTML = `<div class="track-cover">♫</div><div class="track-info"><b></b><span></span></div><button aria-label="Tocar">▶</button>`;
    row.querySelector('b').textContent = track.title;
    row.querySelector('span').textContent = track.artist || 'Arquivo local';
    if (art) {
      row.querySelector('.track-cover').style.backgroundImage = `url("${art.replace(/["\\]/g, '')}")`;
      row.querySelector('.track-cover').style.backgroundSize = 'cover';
      row.querySelector('.track-cover').textContent = '';
    }
    row.addEventListener('click', (event) => { if (!event.target.closest('button')) playAt(index); });
    attachTrackActions(row, track);
    if (track.offlineId) {
      const offline=document.createElement('span'); offline.className='offline-label'; offline.textContent='OFFLINE'; row.appendChild(offline);
    }
    tracksEl.appendChild(row);
  });
}
function updatePlayer() {
  const track = tracks[current];
  document.getElementById('nowTitle').textContent = track?.title || 'Nenhuma música';
  document.getElementById('nowArtist').textContent = track?.artist || 'Escolha uma faixa';
  document.getElementById('play').textContent = audio.paused ? '▶' : 'Ⅱ';
  const art = track ? artworkFor(track) : '';
  const cover = document.getElementById('cover');
  cover.style.backgroundImage = art ? `url("${art.replace(/["\\]/g, '')}")` : '';
  cover.style.backgroundSize = 'cover';
  cover.textContent = art ? '' : '♫';
}
async function playAt(index) {
  if (index < 0 || index >= tracks.length) return;
  current = index;
  const track = tracks[index];
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  const source = track.localUrl || track.streamUrl;
  if (!source) return;
  audio.src = source;
  updatePlayer();
  try {
    await audio.play();
  } catch (error) {
    document.getElementById('nowArtist').textContent = 'Toque novamente para iniciar ou faixa indisponível';
    updatePlayer();
  }
}

picker.addEventListener('change', async event => {
  const files=[...event.target.files];
  for (const file of files) {
    const id='local-'+Date.now()+'-'+Math.random().toString(36).slice(2,9);
    const track={uid:id,title:file.name.replace(/\.[^.]+$/, ''),artist:'Arquivo do aparelho',offlineId:id};
    try {
      await saveOfflineFile(file,id);
      const saved=await getOfflineFile(id);
      track.localUrl=URL.createObjectURL(saved.blob);
      tracks.push(track);
    } catch (error) {
      alert('Não consegui guardar este arquivo offline. Verifique o espaço disponível no aparelho.');
      track.localUrl=URL.createObjectURL(file); tracks.push(track);
    }
  }
  renderLibrary(); renderPlaylists();
  if (current < 0 && tracks.length) playAt(0);
  picker.value = '';
});

document.getElementById('play').addEventListener('click', () => {
  if (current < 0 && tracks.length) playAt(0);
  else if (audio.paused) audio.play().catch(() => {});
  else audio.pause();
});
document.getElementById('next').addEventListener('click', () => { if (tracks.length) playAt((current + 1) % tracks.length); });
document.getElementById('prev').addEventListener('click', () => { if (tracks.length) playAt((current - 1 + tracks.length) % tracks.length); });
audio.addEventListener('play', updatePlayer);
audio.addEventListener('pause', updatePlayer);
audio.addEventListener('ended', () => { if (tracks.length) playAt((current + 1) % tracks.length); });
audio.addEventListener('timeupdate', () => {
  document.getElementById('currentTime').textContent = fmt(audio.currentTime);
  document.getElementById('duration').textContent = fmt(audio.duration);
  document.getElementById('progress').value = audio.duration ? audio.currentTime / audio.duration * 100 : 0;
});
audio.addEventListener('error', () => {
  if (current >= 0 && tracks[current]) document.getElementById('nowArtist').textContent = 'Não foi possível carregar esta faixa. Tente outra.';
});
document.getElementById('progress').addEventListener('input', event => {
  if (audio.duration) audio.currentTime = audio.duration * Number(event.target.value) / 100;
});

async function fetchAudius(path, signal) {
  let lastError;
  for (const base of API_BASES) {
    try {
      const response = await fetch(`${base}${path}`, { signal, headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      if (payload && Array.isArray(payload.data)) return { payload, base };
      throw new Error('Resposta inesperada do catálogo');
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      lastError = error;
    }
  }
  throw lastError || new Error('Serviço indisponível');
}
function addOnlineTrack(track, base) {
  const artist = safeText(track.user?.name || track.artist, 'Artista Audius');
  const id = safeText(String(track.id || ''));
  const item = {
    uid: 'audius-'+id,
    title: safeText(track.title, 'Faixa sem título'),
    artist,
    artwork: track.artwork || null,
    duration: Number(track.duration) || 0,
    streamUrl: `${base}/tracks/${encodeURIComponent(id)}/stream`
  };
  tracks.push(item);
  renderLibrary();
  playAt(tracks.length - 1);
}
function renderOnlineResults(items, base) {
  const heading=document.createElement('div'); heading.className='archive-source-heading'; heading.textContent='Audius'; onlineEl.appendChild(heading);
  if (!items.length) {
    const empty=document.createElement('p'); empty.className='muted small'; empty.textContent='Nenhuma faixa encontrada no Audius para esta busca.'; onlineEl.appendChild(empty); return;
  }
  items.forEach(track => {
    if (!track.id) return;
    const row = document.createElement('div');
    row.className = 'online-item';
    const art = artworkFor(track);
    row.innerHTML = '<div class="track-cover">♫</div><div class="track-info"><b></b><span></span></div><button type="button">Ouvir</button>';
    row.querySelector('b').textContent = safeText(track.title, 'Faixa sem título');
    row.querySelector('span').textContent = `${safeText(track.user?.name, 'Artista Audius')} · ${fmt(Number(track.duration))}`;
    if (art) {
      const cover = row.querySelector('.track-cover');
      cover.style.backgroundImage = `url("${art.replace(/["\\]/g, '')}")`;
      cover.style.backgroundSize = 'cover';
      cover.textContent = '';
    }
    row.querySelector('button').addEventListener('click', () => addOnlineTrack(track, base));
    const playlistTrack={uid:'audius-'+String(track.id),title:safeText(track.title,'Faixa sem título'),artist:safeText(track.user?.name,'Artista Audius'),artwork:track.artwork||null,duration:Number(track.duration)||0,streamUrl:`${base}/tracks/${encodeURIComponent(String(track.id))}/stream`};
    attachTrackActions(row, playlistTrack);
    onlineEl.appendChild(row);
  });
}


// Internet Archive: aceita apenas licenças livres identificáveis nos metadados.
const ARCHIVE_SEARCH = 'https://archive.org/advancedsearch.php';
const ARCHIVE_META = 'https://archive.org/metadata/';
function archiveAudioFile(files) {
  if (!Array.isArray(files)) return null;
  const candidates = files.filter(file => {
    const name = String(file.name || '').toLowerCase();
    const format = String(file.format || '').toLowerCase();
    const ext = /\.(mp3|ogg|oga|flac|wav|m4a|aac|opus)$/i.test(name);
    const fmt = /^(vbr mp3|128kbps mp3|64kbps mp3|ogg vorbis|flac|wave|wav|mp3)$/i.test(format);
    const junk = /(spectrogram|spectrum|thumbnail|\.png$|\.jpg$|\.jpeg$|\.xml$|\.json$|\.torrent$|\.sqlite$|\.txt$)/i.test(name);
    return (ext || fmt) && !junk && file.name && file.source !== 'metadata';
  });
  candidates.sort((a,b) => {
    const score = f => (/\.mp3$/i.test(f.name) ? 0 : /\.ogg$/i.test(f.name) ? 1 : /\.flac$/i.test(f.name) ? 2 : 3) + (f.source === 'original' ? 0 : 4);
    return score(a)-score(b);
  });
  return candidates[0] || null;
}
async function searchInternetArchive(query, signal) {
  const terms = query.replace(/[+\-!(){}\[\]^"~*?:\\/]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const phrase = terms.join(' ');
  const q = `mediatype:audio AND (title:"${phrase}" OR creator:"${phrase}" OR subject:"${phrase}")`;
  const params = new URLSearchParams({q, 'fl[]':'identifier,title,creator', rows:'15', page:'1', output:'json'});
  const response = await fetch(`${ARCHIVE_SEARCH}?${params}`, {signal, headers:{Accept:'application/json'}});
  if (!response.ok) throw new Error(`Archive HTTP ${response.status}`);
  const payload = await response.json();
  const docs = payload.response?.docs || [];
  const records = await Promise.all(docs.slice(0,20).map(async doc => {
    try {
      const res = await fetch(`${ARCHIVE_META}${encodeURIComponent(doc.identifier)}`, {signal, headers:{Accept:'application/json'}});
      if (!res.ok) return null;
      const meta = await res.json();
      const md = meta.metadata || {};
      // O Archive usa campos diferentes conforme o item: licenseurl, rights ou license.
      // Só aceitamos declarações explícitas de CC ou domínio público; 'rights reserved' fica de fora.
      const licenseValues = [md.licenseurl, md.rights, md.license]
        .flatMap(value => Array.isArray(value) ? value : [value])
        .filter(value => value != null && String(value).trim());
      const license = licenseValues.map(value => String(value).trim()).join(' · ');
      const hasFreeLicense = licenseValues.some(value => {
        const text = String(value).toLowerCase();
        const ccUrl = /creativecommons\.org\/(licenses|publicdomain|zero)\//i.test(text);
        const ccName = /creative commons/i.test(text) && /(attribution|by-sa|by-nc|by-nd|share.?alike|non.?commercial|no.?derivatives|zero)/i.test(text);
        const publicDomain = /public domain|dom[ií]nio p[uú]blico|cc0|pdm 1\.0/i.test(text);
        return ccUrl || ccName || publicDomain;
      });
      if (!hasFreeLicense) return null;
      const file = archiveAudioFile(meta.files);
      if (!file) return null;
      return {
        uid:`archive-${doc.identifier}-${file.name}`,
        title:safeText(md.title || doc.title,'Faixa do Internet Archive'),
        artist:safeText(md.creator || doc.creator,'Artista independente / acervo'),
        streamUrl:`https://archive.org/download/${encodeURIComponent(doc.identifier)}/${encodeURIComponent(file.name)}`,
        artwork:null, source:'Internet Archive', license,
        archiveUrl:`https://archive.org/details/${encodeURIComponent(doc.identifier)}`
      };
    } catch (e) { if (e.name === 'AbortError') throw e; return null; }
  }));
  return records.filter(Boolean);
}
function renderArchiveResults(items) {
  const heading=document.createElement('div'); heading.className='archive-source-heading';
  heading.textContent='Também encontrados no Internet Archive'; onlineEl.appendChild(heading);
  if (!items.length) {
    const empty=document.createElement('p'); empty.className='muted small';
    empty.textContent='Não encontrei áudio reproduzível com licença livre informada para essa busca.';
    onlineEl.appendChild(empty); return;
  }
  items.forEach(track => {
    const row=document.createElement('div'); row.className='online-item';
    row.innerHTML='<div class="track-cover">♫</div><div class="track-info"><b></b><span></span></div><button type="button">Ouvir</button>';
    row.querySelector('b').textContent=track.title;
    row.querySelector('span').textContent=`${track.artist} · Internet Archive`;
    row.querySelector('button').addEventListener('click',()=>{
      if (!tracks.some(t=>t.uid===track.uid)) tracks.push(track);
      renderLibrary(); playAt(tracks.findIndex(t=>t.uid===track.uid));
    });
    attachTrackActions(row,track); onlineEl.appendChild(row);
  });
}

// ccMixter: consulta a Query API pública e aceita apenas URLs diretas de áudio.
async function searchCcMixter(query, signal) {
  const params = new URLSearchParams({f:'html', t:'links_stream', limit:'15', search_type:'any', search:query});
  const response = await fetch(`https://ccmixter.org/api/query?${params}`, {signal, headers:{Accept:'text/html'}});
  if (!response.ok) throw new Error(`ccMixter HTTP ${response.status}`);
  const html = await response.text();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const candidates = [];
  const audioPattern = /\.(mp3|ogg|oga|wav|flac|m4a|aac|opus)(?:[?#].*)?$/i;
  doc.querySelectorAll('audio[src], audio source[src], a[href]').forEach(el => {
    const raw = el.getAttribute('src') || el.getAttribute('href') || '';
    let url; try { url = new URL(raw, 'https://ccmixter.org/'); } catch { return; }
    const looksLikeAudio = audioPattern.test(url.href) || (/\/(content|files?)\//i.test(url.pathname) && /(download|stream|mp3|audio)/i.test(url.href));
    if (!/^https?:$/.test(url.protocol) || !looksLikeAudio) return;
    const title = safeText(el.getAttribute('title') || el.textContent || 'Faixa do ccMixter', 'Faixa do ccMixter').trim();
    const artist = safeText(el.parentElement?.textContent || '', 'Artista independente').slice(0,90);
    candidates.push({uid:'ccmixter-'+url.href,title,artist,streamUrl:url.href,artwork:null,source:'ccMixter',license:'Consulte a licença na página original'});
  });
  return [...new Map(candidates.map(t=>[t.uid,t])).values()].slice(0,12);
}
function renderCcMixterResults(items) {
  const heading=document.createElement('div'); heading.className='archive-source-heading'; heading.textContent='Também encontrados no ccMixter'; onlineEl.appendChild(heading);
  if (!items.length) { const note=document.createElement('p'); note.className='muted small'; note.textContent='Não encontrei links diretos de áudio reproduzível no ccMixter para esta busca.'; onlineEl.appendChild(note); return; }
  items.forEach(track => {
    const row=document.createElement('div'); row.className='online-item';
    row.innerHTML='<div class="track-cover">♫</div><div class="track-info"><b></b><span></span></div><button type="button">Ouvir</button>';
    row.querySelector('b').textContent=track.title; row.querySelector('span').textContent=`ccMixter · ${track.artist}`;
    row.querySelector('button').addEventListener('click',()=>{ if(!tracks.some(t=>t.uid===track.uid)) tracks.push(track); renderLibrary(); playAt(tracks.findIndex(t=>t.uid===track.uid)); });
    attachTrackActions(row,track); onlineEl.appendChild(row);
  });
}

searchForm.addEventListener('submit', async event => {
  event.preventDefault();
  const query = searchInput.value.trim();
  if (!query) { onlineEl.textContent = 'Digite o nome de uma música, artista ou estilo.'; return; }
  if (searchController) searchController.abort();
  searchController = new AbortController();
  const controller = searchController;
  const thisSearch = ++searchVersion;
  const timeout = setTimeout(() => controller.abort(), 25000);
  onlineEl.innerHTML = '<p class="muted small">Pesquisando separadamente no Audius, Internet Archive e ccMixter…</p>';
  const path = `/tracks/search?query=${encodeURIComponent(query)}&limit=20&sort_method=relevant`;
  const jobs = await Promise.allSettled([
    fetchAudius(path, controller.signal).then(({payload,base}) => ({items:payload.data.filter(track => track && track.id && track.is_streamable !== false),base})),
    searchInternetArchive(query, controller.signal),
    searchCcMixter(query, controller.signal)
  ]);
  if (thisSearch !== searchVersion) { clearTimeout(timeout); return; }
  onlineEl.innerHTML = '';
  if (jobs[0].status === 'fulfilled') renderOnlineResults(jobs[0].value.items, jobs[0].value.base);
  else { const h=document.createElement('div'); h.className='archive-source-heading'; h.textContent='Audius'; onlineEl.appendChild(h); const p=document.createElement('p'); p.className='muted small'; p.textContent='Não foi possível consultar o Audius agora.'; onlineEl.appendChild(p); }
  if (jobs[1].status === 'fulfilled') renderArchiveResults(jobs[1].value);
  else { const h=document.createElement('div'); h.className='archive-source-heading'; h.textContent='Internet Archive'; onlineEl.appendChild(h); const p=document.createElement('p'); p.className='muted small'; p.textContent='A pesquisa no Internet Archive falhou. Tente novamente mais tarde.'; onlineEl.appendChild(p); }
  if (jobs[2].status === 'fulfilled') renderCcMixterResults(jobs[2].value);
  else { const h=document.createElement('div'); h.className='archive-source-heading'; h.textContent='ccMixter'; onlineEl.appendChild(h); const p=document.createElement('p'); p.className='muted small'; p.textContent='A pesquisa no ccMixter falhou. Tente novamente mais tarde.'; onlineEl.appendChild(p); }
  clearTimeout(timeout);
});

document.getElementById('goSearch').addEventListener('click', () => searchInput.focus());
document.getElementById('goLibrary').addEventListener('click', () => document.querySelector('.section').scrollIntoView({ behavior: 'smooth' }));
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
async function restoreOfflineLibrary() {
  try {
    const db=await openLibraryDB();
    const rows=await new Promise((resolve,reject)=>{
      const req=db.transaction('audio','readonly').objectStore('audio').getAll();
      req.onsuccess=()=>resolve(req.result||[]);
      req.onerror=()=>reject(req.error);
    });
    rows.forEach(item=>{
      if(!tracks.some(t=>t.uid===item.id)) tracks.push({uid:item.id,title:item.name.replace(/\.[^.]+$/,''),artist:'Arquivo offline',offlineId:item.id,localUrl:URL.createObjectURL(item.blob)});
    });
  } catch(error) { console.warn('Não foi possível restaurar arquivos offline',error); }
  renderLibrary(); renderPlaylists(); updatePlayer();
}
restoreOfflineLibrary();
