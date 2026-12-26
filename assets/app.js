'use strict';
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const st = { me: null, guild: null, gid: null, tab: 'over', bot: null, busy: new Set(), voice: null, voiceBusy: false, voiceNotice: '', priv: null, privBusy: false };
const LABELS = { ban: 'Ban', kick: 'Expulsion', mute: 'Mute', warn: 'Avertissement', unban: 'Débannissement', unmute: 'Unmute', clearwarnings: 'Avertissements effacés', automod: 'Auto-modération' };
const SETTINGS = [['logChannelId', 'Salon des logs'], ['startupChannelId', 'Salon de démarrage'], ['suggestionChannelId', 'Salon des suggestions'], ['birthdayChannelId', 'Salon des anniversaires'], ['bugReportChannelId', 'Salon des bug reports'], ['confessionChannelId', 'Salon des confessions']];

async function api(route, { params = {}, body } = {}) {
  const url = 'api.php?' + new URLSearchParams({ r: route, ...params });
  const options = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': st.me ? st.me.csrf : '' }, body: JSON.stringify(body) };
  const res = await fetch(url, options);
  if (res.status === 401) return null;
  let data;
  try { data = await res.json(); } catch { throw new Error('Réponse illisible du serveur'); }
  if (!res.ok) throw new Error(data.error || 'Erreur');
  return data;
}
// Attend le résultat d'une action envoyée au bot. Le site garde la requête ouverte (8 s au plus) et répond dès que le bot a fini :
// résultat en une fraction de seconde au lieu de sondages toutes les 2 s. Si le site ne sait pas attendre (ancienne version),
// on revient à un sondage toutes les 400 ms. Retourne l'action terminée (done ou failed), ou null après ~55 s.
async function waitAction(id, maxMs = 55000) {
  const end = Date.now() + maxMs;
  while (Date.now() < end) {
    const started = Date.now();
    const a = await api('action', { params: { id, wait: '1' } });
    if (!a) throw new Error('Session expirée. Reconnecte-toi.');
    if (a.status === 'done' || a.status === 'failed') return a;
    const took = Date.now() - started;
    if (took < 400) await new Promise((r) => setTimeout(r, 400 - took));
  }
  return null;
}
const toast = (t) => { const e = $('#toast'); e.textContent = t; e.className = 'toast on'; clearTimeout(toast.t); toast.t = setTimeout(() => { e.className = 'toast'; }, 2600); };
const ini = (n) => esc([...String(n)][0] || '?').toUpperCase();
const avatar = (g) => g.icon ? `<img class="av" src="${esc(g.icon)}" alt="">` : `<div class="av">${ini(g.name)}</div>`;
const num = (n) => new Intl.NumberFormat('fr-FR').format(n);
const date = (t) => new Date(t).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
const dur = (s) => s >= 86400 ? Math.floor(s / 86400) + ' j ' + Math.floor(s % 86400 / 3600) + ' h' : Math.floor(s / 3600) + ' h ' + Math.floor(s % 3600 / 60) + ' min';
const size = (n) => n >= 1073741824 ? (n / 1073741824).toFixed(2) + ' Go' : n >= 1048576 ? (n / 1048576).toFixed(1) + ' Mo' : Math.round(n / 1024) + ' Ko';
const ago = (ts) => { const s = Math.max(0, Math.round(Date.now() / 1000 - ts)); return s < 90 ? 'il y a ' + s + ' s' : s < 5400 ? 'il y a ' + Math.round(s / 60) + ' min' : 'il y a ' + Math.round(s / 3600) + ' h'; };

function bars(rows) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return rows.length ? rows.map(([n, v]) => `<div class="bar"><span title="${esc(n)}">${esc(n)}</span><i style="width:${Math.max(3, v / max * 100)}%"></i><em>${num(v)}</em></div>`).join('') : '<div class="empty">Pas encore de données.</div>';
}
function over(g) {
  const s = g.stats;
  return `<div class="grid">${[['Membres', g.members], ['Messages comptés', s.messages], ['Sanctions', s.cases], ['Membres avertis', s.warned], ['Giveaways', s.giveaways], ['Sondages', s.polls], ['Rappels', s.reminders], ['Mots interdits', s.bannedWords]].map(([l, n]) => `<div class="card"><div class="n">${num(n)}</div><div class="l">${l}</div></div>`).join('')}</div>
<div class="two"><div class="card"><h3>Membres les plus actifs</h3>${bars(g.top.map((t) => [t.name, t.count]))}</div><div class="card"><h3>Types de sanctions</h3>${bars(Object.entries(g.kinds).map(([k, v]) => [LABELS[k] || k, v]))}</div></div>`;
}
function modTab(g) {
  return `<div class="card"><h3>Dernières sanctions</h3>${g.logs.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Date</th><th>Type</th><th>Membre</th><th>Modérateur</th><th>Raison</th></tr></thead><tbody>${g.logs.map((l) => `<tr><td data-label="Date">${l.case ? '#' + l.case + ' ' : ''}${date(l.at)}</td><td data-label="Type"><span class="tag">${esc(LABELS[l.type] || l.type)}</span></td><td data-label="Membre">${esc(l.user)}</td><td data-label="Modérateur">${esc(l.moderator)}</td><td data-label="Raison">${esc(l.reason)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Aucune sanction enregistrée.</div>'}</div>`;
}
function setTab(g) {
  const off = (f) => st.busy.has(f) ? ' disabled' : '';
  return `<div class="card">${SETTINGS.map(([f, l]) => `<div class="row"><div>${l}</div><select data-f="${f}"${off(f)}><option value="">Désactivé</option>${g.channels.map((c) => `<option value="${esc(c.id)}"${g.settings[f] === c.id ? ' selected' : ''}>#${esc(c.name)}</option>`).join('')}</select></div>`).join('')}
<div class="row inline"><div>Anti-spam<div class="sub" style="margin:0">Bloque le flood de messages.</div></div><button class="sw${g.settings.antiSpam ? ' on' : ''}" data-b="antiSpam" aria-label="Anti-spam"${off('antiSpam')}></button></div>
<div class="row inline"><div>Niveaux<div class="sub" style="margin:0">XP en discutant et récompenses de rôle${g.isPro ? '' : ' (avantage Pro : inactif tant que le serveur n\'est pas Pro)'}.</div></div><button class="sw${g.settings.levelsEnabled ? ' on' : ''}" data-b="levelsEnabled" aria-label="Niveaux"${off('levelsEnabled')}></button></div>
<div class="row inline"><div>Messages de niveau<div class="sub" style="margin:0">Annonce les montées de niveau dans le salon. Éteint : les niveaux continuent en silence.</div></div><button class="sw${g.settings.levelMessages ? ' on' : ''}" data-b="levelMessages" aria-label="Messages de niveau"${off('levelMessages')}></button></div></div>
<p class="sub" style="margin-top:12px">Un changement part vers le bot et s'applique en quelques secondes. Pour le reste, utilise les commandes du bot (<code>${esc(g.prefix || 'k!')}help</code>).</p>`;
}
// Onglet "Fonctions" : les champs viennent du schéma envoyé par le bot (tickets, vérification, starboard, journal, anti-abus, vocaux).
const DIAG = { ok: 'OK', todo: 'À régler', off: 'Non utilisé' };
function fnControl(g, f) {
  const lock = (f.pro && !g.isPro) || st.busy.has(f.key);
  const dis = lock ? ' disabled' : '';
  const v = g.config[f.key];
  const opts = (list, noneLabel) => `<option value="">${noneLabel}</option>${list.map((x) => `<option value="${esc(x.id)}"${v === x.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}`;
  if (f.type === 'bool') return `<button class="sw${v ? ' on' : ''}" data-fb="${esc(f.key)}" aria-label="${esc(f.label)}"${dis}></button>`;
  if (f.type === 'int') return `<input class="text" type="number" data-fi="${esc(f.key)}" min="${f.min}" max="${f.max}" step="1" value="${esc(v ?? '')}" style="width:90px"${dis}>`;
  if (f.type === 'text') return `<input class="text" data-ft="${esc(f.key)}" maxlength="${f.max}" value="${esc(v ?? '')}" style="width:220px"${dis}>`;
  if (f.type === 'enum') return `<select data-ff="${esc(f.key)}"${dis}>${f.values.map((x) => `<option value="${esc(x.value)}"${v === x.value ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select>`;
  const lists = { role: [g.roles || [], 'Aucun'], voice: [g.voiceChannels || [], 'Aucun'], category: [g.categories || [], 'Aucune'], 'text-channel': [g.channels || [], 'Désactivé'] };
  const [list, none] = lists[f.type] || [[], 'Aucun'];
  return `<select data-ff="${esc(f.key)}"${dis}>${opts(list, none)}</select>`;
}
function fnTab(g) {
  if (!g.schema) return '<div class="card"><div class="empty">Le bot est trop ancien pour cet onglet : mets Kernel à jour.</div></div>';
  const diag = (g.diag || []).filter((d) => d.state !== 'off');
  const diagCard = `<div class="card" style="margin-bottom:18px"><h3>Diagnostic des permissions du bot</h3>${diag.length ? diag.map((d) => `<div class="row inline"><div>${esc(d.feature)}${d.problems.length ? `<div class="sub" style="margin:0">${d.problems.map(esc).join('<br>')}</div>` : ''}</div><span class="tag">${DIAG[d.state]}</span></div>`).join('') : '<div class="empty">Rien à vérifier : aucune de ces fonctions n\'est utilisée.</div>'}<div class="sub" style="margin-top:8px">Ce test regarde les permissions. Il ne remplace pas un essai réel.</div></div>`;
  const sections = g.schema.map((sec) => `<div class="card" style="margin-bottom:18px"><h3>${esc(sec.title)}${sec.pro ? ' <span class="tag">Pro</span>' : ''}</h3>${sec.help ? `<div class="sub" style="margin-bottom:8px">${esc(sec.help)}</div>` : ''}${sec.pro && !g.isPro ? '<div class="sub" style="margin-bottom:8px">Avantage Pro : inactif tant que le serveur n\'est pas Pro.</div>' : ''}${sec.fields.map((f) => `<div class="row"><div>${esc(f.label)}${f.pro && !sec.pro ? ' <span class="tag">Pro</span>' : ''}</div>${fnControl(g, f)}</div>`).join('')}</div>`).join('');
  return diagCard + sections + '<p class="sub">Un changement part vers le bot et s\'applique en quelques secondes. Le bot refuse ce qui n\'est pas permis (rôle trop haut, salon introuvable...) et te dit pourquoi. Les listes (multiplicateurs, salons sans XP, salons de création supplémentaires) se règlent avec les commandes.</p>';
}
function botTab(b) {
  const mine = new Set(st.me.guilds.map((g) => g.id));
  const bl = b.blacklist || { users: [], guilds: [] };
  const rows = (b.servers || []).map((s) => `<tr data-srv="${esc((s.name + ' ' + s.id + ' ' + (s.ownerId || '')).toLowerCase())}"><td data-label="Nom"><b>${esc(s.name)}</b>${mine.has(s.id) ? ' <span class="tag">tu le gères</span>' : ''}</td><td data-label="ID" class="id">${esc(s.id)}</td><td data-label="Membres">${num(s.members)}</td><td data-label="Pro">${s.isPro ? '<span class="tag">Pro</span>' : 'Non'}</td><td data-label="Propriétaire" class="id">${esc(s.ownerId || '?')}</td><td data-label="Arrivé le">${s.joinedAt ? date(s.joinedAt) : '?'}</td><td class="full"><div class="actions"><button class="btn2" data-pro="${esc(s.id)}" data-on="${s.isPro ? '0' : '1'}" data-name="${esc(s.name)}">${s.isPro ? 'Retirer le Pro' : 'Activer le Pro'}</button><button class="btn2" data-leave="${esc(s.id)}" data-name="${esc(s.name)}">Quitter</button><button class="btn2 danger" data-leave="${esc(s.id)}" data-name="${esc(s.name)}" data-bl="1">Quitter + blacklist</button></div></td></tr>`).join('');
  const servers = `<div class="card" style="margin-bottom:18px"><h3>Serveurs du bot (${num((b.servers || []).length)})</h3><div class="sub" style="margin-bottom:10px">Tu vois la liste de tous les serveurs. Leur contenu (membres, sanctions, réglages) reste privé : tu ne gères que ceux où tu as la permission. « Activer le Pro » donne la version Pro à ce serveur : toi seul peux le faire. « Quitter » fait partir le bot ; le propriétaire du serveur est prévenu en message privé.</div><input class="text" id="srvFilter" placeholder="Chercher un nom ou un identifiant" autocomplete="off" style="width:100%;margin-bottom:10px">${rows ? `<div class="scroll"><table class="stack"><thead><tr><th>Nom</th><th>ID</th><th>Membres</th><th>Pro</th><th>Propriétaire</th><th>Arrivé le</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="empty">Aucun serveur.</div>'}</div>`;
  const userRows = bl.users.map((u) => `<tr><td data-label="ID" class="id">${esc(u.id)}</td><td data-label="Raison">${esc(u.reason || '-')}</td><td data-label="Depuis">${u.at ? date(u.at) : '?'}</td><td class="full"><div class="actions"><button class="btn2" data-unbl="${esc(u.id)}">Retirer</button></div></td></tr>`).join('');
  const guildRows = bl.guilds.map((x) => `<tr><td data-label="Serveur">${esc(x.name || '?')}</td><td data-label="ID" class="id">${esc(x.id)}</td><td data-label="Raison">${esc(x.reason || '-')}</td><td class="full"><div class="actions"><button class="btn2" data-ungbl="${esc(x.id)}">Retirer</button></div></td></tr>`).join('');
  const blacklist = `<div class="two"><div class="card"><h3>Membres blacklistés (${bl.users.length})</h3><div class="sub" style="margin-bottom:6px">Un membre blacklisté ne peut plus utiliser aucune commande ni aucun bouton du bot, sur aucun serveur.</div><form id="blForm" class="formline"><input class="text" id="blId" inputmode="numeric" maxlength="20" placeholder="ID Discord du membre" autocomplete="off"><input class="text" id="blReason" maxlength="100" placeholder="Raison (facultatif)" autocomplete="off"><button class="btn" type="submit">Blacklister</button></form>${userRows ? `<div class="scroll" style="margin-top:12px"><table class="stack"><thead><tr><th>ID</th><th>Raison</th><th>Depuis</th><th></th></tr></thead><tbody>${userRows}</tbody></table></div>` : '<div class="empty">Aucun membre blacklisté.</div>'}</div>
<div class="card"><h3>Serveurs blacklistés (${bl.guilds.length})</h3><div class="sub" style="margin-bottom:6px">Le bot quitte ces serveurs et refuse d'y revenir. Pour en ajouter un : « Quitter + blacklist » dans la liste ci-dessus.</div>${guildRows ? `<div class="scroll"><table class="stack"><thead><tr><th>Serveur</th><th>ID</th><th>Raison</th><th></th></tr></thead><tbody>${guildRows}</tbody></table></div>` : '<div class="empty">Aucun serveur blacklisté.</div>'}</div></div>`;
  const cells = [['État', b.online ? 'En ligne' : 'Hors ligne'], ['Serveurs', b.guilds], ['Membres', b.users], ['Serveurs Pro', b.pro], ['Latence', b.ping + ' ms'], ['Mémoire', b.memoryMb + ' Mo'], ['Actif depuis', dur(b.uptime)], ['Version', b.version]];
  const sto = b.storage, ex = b.export;
  const exLabel = !ex ? 'Aucune copie faite' : ({ offered: 'Copie proposée au bot, en attente', running: 'Copie vers le bot en cours', done: 'Dernière copie : ' + date((ex.finishedAt || 0) * 1000) + ' (' + num(ex.files) + ' fichiers, ' + size(ex.bytes) + ')', failed: 'Dernière copie échouée : ' + esc(ex.message || ''), cancelled: 'Copie annulée (place libérée)' }[ex.state] || '');
  const storage = sto ? `<div class="card" style="margin-bottom:18px"><h3>Stockage du site</h3><div class="bar" style="grid-template-columns:90px minmax(0,1fr) 70px"><span>${size(sto.usedBytes)}</span><i style="width:${Math.max(2, Math.min(100, sto.percent))}%;background:${sto.percent >= 90 ? 'var(--bad)' : 'var(--accent)'}"></i><em>${sto.percent} %</em></div><div class="fresh" style="margin:6px 0 0">Limite ${size(sto.limitBytes)} : fichiers ${size(sto.fileBytes)}, base ${size(sto.dbBytes)}. ${exLabel}. Près de la limite, tout est copié vers le bot automatiquement.</div></div>` : '';
  return `<div class="grid">${cells.map(([l, n]) => `<div class="card"><div class="n" style="font-size:${String(n).length > 8 ? 18 : 26}px">${typeof n === 'number' ? num(n) : esc(n)}</div><div class="l">${l}</div></div>`).join('')}</div><div class="fresh">Dernier contact du bot : ${b.lastSeen ? ago(b.lastSeen) : 'jamais'}</div>${messagesCard(b)}${servers}${blacklist}${storage}`;
}

// Action du propriétaire du bot (quitter un serveur, blacklist) : envoyée au bot, qui revérifie que c'est bien lui, puis confirme.
async function ownerAct(op, target, extra = {}) {
  try {
    const { id } = await api('owner', { body: { op, target, ...extra } });
    toast('Envoyé au bot...');
    const a = await waitAction(id);
    if (a && a.status === 'done') { toast(a.message || 'Fait'); st.bot = await api('bot'); draw(); return true; }
    if (a && a.status === 'failed') throw new Error(a.message || 'Refusé par le bot');
    throw new Error('Pas de réponse du bot pour l\'instant : l\'action reste en attente');
  } catch (e) { toast(e.message); return false; }
}

function wireBotTab() {
  document.querySelectorAll('[data-leave]').forEach((e) => {
    e.onclick = async () => {
      const bl = e.dataset.bl === '1';
      if (!confirm(`Faire quitter le bot du serveur « ${e.dataset.name} » ?${bl ? '\nIl sera blacklisté : le bot refusera d\'y revenir.' : ''}\nLe propriétaire du serveur sera prévenu en message privé.`)) return;
      const reason = prompt('Raison (facultative, communiquée au propriétaire du serveur) :', '');
      if (reason === null) return;
      e.disabled = true;
      await ownerAct('leave', e.dataset.leave, { reason, blacklist: bl });
      e.disabled = false;
    };
  });
  document.querySelectorAll('[data-pro]').forEach((e) => {
    e.onclick = async () => {
      const on = e.dataset.on === '1';
      if (!confirm(`${on ? 'Activer' : 'Retirer'} la version Pro sur « ${e.dataset.name} » ?`)) return;
      e.disabled = true;
      await ownerAct('pro', e.dataset.pro, { pro: on });
      e.disabled = false;
    };
  });
  document.querySelectorAll('[data-unbl]').forEach((e) => { e.onclick = () => ownerAct('bl_remove', e.dataset.unbl); });
  document.querySelectorAll('[data-ungbl]').forEach((e) => { e.onclick = () => ownerAct('gbl_remove', e.dataset.ungbl); });
  const form = $('#blForm');
  if (form) {
    form.onsubmit = async (event) => {
      event.preventDefault();
      const id = $('#blId').value.trim();
      if (!/^\d{17,20}$/.test(id)) return toast('Identifiant invalide : 17 à 20 chiffres');
      if (!confirm(`Blacklister le membre ${id} ? Il ne pourra plus utiliser le bot.`)) return;
      if (await ownerAct('bl_add', id, { reason: $('#blReason').value.trim() })) { /* la page est redessinée avec la nouvelle liste */ }
    };
  }
  const filter = $('#srvFilter');
  if (filter) {
    filter.oninput = () => {
      const q = filter.value.trim().toLowerCase();
      document.querySelectorAll('[data-srv]').forEach((row) => { row.hidden = q !== '' && !row.dataset.srv.includes(q); });
    };
  }
}

function voiceRoom(room) {
  const memberOptions = room.present.map(m => '<option value="' + esc(m.id) + '">' + esc(m.name) + '</option>').join('');
  const saves = room.saves || [];
  const slotText = x => 'Emplacement ' + x.slot + (x.active ? ' (actif)' : '') + ' : ' + esc(x.summary);
  const saveOptions = saves.map(x => '<option value="' + x.slot + '">' + slotText(x) + '</option>').join('');
  const loadOptions = saves.filter(x => !x.empty).map(x => '<option value="' + x.slot + '">' + slotText(x) + '</option>').join('');
  const saveForms = '<form data-voice-form="save"><label>Sauvegarder dans<select name="slot" required>' + saveOptions + '</select></label>'
    + '<button class="btn2" type="submit"' + (saves.length ? '' : ' disabled') + '>Sauvegarder</button></form>'
    + '<form data-voice-form="load"><label>Charger une sauvegarde<select name="slot" required><option value="">Choisir une sauvegarde</option>' + loadOptions + '</select></label>'
    + '<button class="btn2" type="submit"' + (loadOptions ? '' : ' disabled') + '>Charger</button></form>';
  const listSection = (list, title, members) => {
    const rows = members.map(m => '<li><span>' + esc(m.name) + '</span><button type="button" class="btn2" data-voice-remove="' + list
      + '" data-member="' + esc(m.id) + '" aria-label="Retirer ' + esc(m.name) + '">Retirer</button></li>').join('');
    return '<section><h3>' + title + '</h3>' + (rows ? '<ul class="voice-list">' + rows + '</ul>' : '<p class="sub">Liste vide</p>')
      + '<form data-voice-form="list" data-list="' + list + '" class="formline"><label>ID Discord du membre'
      + '<input class="text" name="memberId" required pattern="[0-9]{17,20}" maxlength="20" inputmode="numeric" list="voice-members-' + esc(room.roomId)
      + '"></label><button class="btn2" type="submit">Ajouter</button></form></section>';
  };
  const modeOptions = Object.entries({ ouvert: 'Ouvert', ferme: 'Fermé', prive: 'Privé' })
    .map(([value, label]) => '<option value="' + value + '"' + (value === room.mode ? ' selected' : '') + '>' + label + '</option>').join('');
  const media = [['micro', 'Micro'], ['video', 'Vidéo et partage d’écran'], ['sons', 'Soundboard']].map(([key, label]) => {
    const off = room.disabled.includes(key);
    return '<button type="button" class="btn2" data-voice-media="' + key + '" data-enable="' + (off ? '0' : '1')
      + '" aria-pressed="' + String(off) + '">' + label + ' · ' + (off ? 'Restriction active' : 'Selon Discord') + '</button>';
  }).join('');
  const candidates = room.present.map(m => '<option value="' + esc(m.id) + '" label="' + esc(m.name) + '"></option>').join('');
  return '<article class="card voice-card" data-voice-room="' + esc(room.roomId) + '" data-voice-guild="' + esc(room.guildId) + '">'
    + '<h2>' + esc(room.name) + '</h2><p class="sub">' + esc(room.guildName) + '</p>'
    + '<fieldset class="voice-controls"' + (st.voiceBusy ? ' disabled' : '') + '>'
    + '<div class="voice-grid"><form data-voice-form="settings"><h3>Réglages du salon</h3>'
    + '<label>Nom<input class="text" name="name" required maxlength="100" value="' + esc(room.name) + '"></label>'
    + '<label>Places (0 = illimité)<input class="text" name="limit" type="number" min="0" max="99" step="1" required value="' + esc(room.limit) + '"></label>'
    + '<button class="btn2" type="submit">Appliquer le nom et les places</button></form>'
    + '<section><form data-voice-form="mode"><label>Accès<select name="mode">' + modeOptions + '</select></label><button class="btn2" type="submit">Appliquer l’accès</button></form>'
    + '<form data-voice-form="status"><label>Statut vocal<input class="text" name="status" maxlength="500" value="' + esc(room.status) + '"></label>'
    + '<button class="btn2" type="submit">Mettre à jour le statut</button></form></section>'
    + listSection('allowed', 'Liste blanche', room.allowed) + listSection('blocked', 'Liste noire', room.blocked) + '</div>'
    + '<datalist id="voice-members-' + esc(room.roomId) + '">' + candidates + '</datalist>'
    + '<section><h3>Restrictions audio et vidéo</h3><div class="actions voice-actions">' + media + '</div></section>'
    + '<div class="voice-grid"><form data-voice-form="transfer"><label>Transférer le contrôle<select name="memberId" required>'
    + '<option value="">Choisir un membre présent</option>' + memberOptions + '</select></label>'
    + '<button class="btn2" type="submit"' + (memberOptions ? '' : ' disabled') + '>Transférer</button></form>'
    + '<form data-voice-form="disconnect"><label>Déconnecter un membre<select name="memberId" required>'
    + '<option value="">Choisir un membre présent</option>' + memberOptions + '</select></label>'
    + '<button class="btn2 danger" type="submit"' + (memberOptions ? '' : ' disabled') + '>Déconnecter</button></form>'
    + saveForms
    + '<section><h3>Actions du salon</h3><div class="actions voice-actions">'
    + '<button type="button" class="btn2 danger" data-voice-act="reset">Réinitialiser le vocal</button>'
    + '<button type="button" class="btn2 danger" data-voice-act="clearSaves">Supprimer mes sauvegardes</button>'
    + '<button type="button" class="btn2 danger" data-voice-act="purge">Déconnecter des membres</button></div></section>'
    + '</div></fieldset></article>';
}

function voiceTab() {
  const toolbar = '<div class="voice-toolbar"><p class="sub">Rejoins ton vocal temporaire sur Discord pour le contrôler ici.</p>'
    + '<button class="btn2" id="voiceRefresh"' + (st.voiceBusy ? ' disabled' : '') + '>Actualiser</button></div>';
  const feedback = st.voiceBusy ? 'Kernel traite la demande…' : st.voiceNotice;
  const status = '<p class="sub voice-feedback" role="status">' + esc(feedback || '') + '</p>';
  if (st.voice === null) return toolbar + status;
  if (!st.voice.length) return toolbar + status + '<div class="empty">Aucun vocal à toi parmi tes connexions actives.</div>';
  return toolbar + status + st.voice.map(voiceRoom).join('');
}

async function voiceAct(op, scope = {}, data = {}) {
  if (st.voiceBusy) return;
  const redraw = () => { if (st.tab === 'voice') draw(); };
  st.voiceBusy = true;
  st.voiceNotice = '';
  redraw();
  try {
    const queued = await api('voice', { body: { op, ...scope, data } });
    if (!queued) throw new Error('Session expirée. Reconnecte-toi.');
    const action = await waitAction(queued.id);
    if (!action) throw new Error('Kernel n’a pas confirmé la demande. Actualise le panneau.');
    if (action.status === 'failed') throw new Error(action.message || 'Action refusée par Kernel.');
    if (!Array.isArray(action.data?.rooms)) throw new Error('Réponse incomplète. Actualise le panneau.');
    st.voice = action.data.rooms;
    st.voiceNotice = action.message || '';
    return;
  } catch (error) {
    st.voice = null;
    st.voiceNotice = error.message;
  } finally {
    st.voiceBusy = false;
    redraw();
  }
}

function wireVoiceTab() {
  $('#voiceRefresh').onclick = () => voiceAct('listRooms');
  for (const card of document.querySelectorAll('[data-voice-room]')) {
    const scope = { roomId: card.dataset.voiceRoom, guildId: card.dataset.voiceGuild };
    for (const form of card.querySelectorAll('[data-voice-form]')) {
      form.onsubmit = event => {
        event.preventDefault();
        const op = form.dataset.voiceForm;
        const data = Object.fromEntries(new FormData(form));
        if (op === 'settings') data.limit = Number(data.limit);
        if (op === 'save' || op === 'load') data.slot = Number(data.slot);
        if (op === 'list') Object.assign(data, { list: form.dataset.list, enabled: true });
        if (op === 'transfer' && !confirm('Transférer le contrôle du vocal à ce membre ?')) return;
        if (op === 'disconnect') { if (!confirm('Déconnecter ce membre du vocal ?')) return; data.confirmed = true; }
        voiceAct(op, scope, data);
      };
    }
    for (const button of card.querySelectorAll('[data-voice-remove]')) {
      button.onclick = () => voiceAct('list', scope, { list: button.dataset.voiceRemove, memberId: button.dataset.member, enabled: false });
    }
    for (const button of card.querySelectorAll('[data-voice-media]')) {
      button.onclick = () => voiceAct('media', scope, { key: button.dataset.voiceMedia, enabled: button.dataset.enable === '1' });
    }
    for (const button of card.querySelectorAll('[data-voice-act]')) {
      button.onclick = () => {
        const op = button.dataset.voiceAct;
        if (op === 'purge' && !confirm('Déconnecter les membres ? Les administrateurs et la liste blanche restent dans le vocal.')) return;
        if (op === 'reset' && !confirm('Réinitialiser le vocal ? Nom et places par défaut, accès ouvert, listes et restrictions vidées. Les membres présents restent.')) return;
        if (op === 'clearSaves' && !confirm('Supprimer toutes tes sauvegardes ? Tes prochains vocaux auront les réglages par défaut.')) return;
        voiceAct(op, scope, ['purge', 'reset', 'clearSaves'].includes(op) ? { confirmed: true } : {});
      };
    }
  }
}


// Onglet « Mes données » : copie, suppression et refus du suivi. Le bot applique ; le site ajoute ou efface sa propre partie.
function privacyTab() {
  const off = st.privBusy ? ' disabled' : '';
  const p = st.priv;
  const kept = p && p.kept ? `<div class="banner"><b>Tes données sont supprimées</b> (${num(p.servers)} serveur(s)).${p.kept.length ? `<br>Gardé :<ul>${p.kept.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>` : '';
  return `${kept}<div class="card">
<div class="row"><div>Copie de mes données<div class="sub" style="margin:0">Un fichier JSON avec ce que le bot et le site gardent sur toi.</div></div><button class="btn2" data-priv="export"${off}>Télécharger</button></div>
<div class="row"><div>Suivi de mon activité<div class="sub" style="margin:0">Messages comptés, temps en vocal et XP. ${!p ? 'État inconnu : le bot n\'a pas répondu.' : p.optedOut ? '<b>Refusé</b> : rien n\'est compté.' : '<b>Actif</b>.'}</div></div>${p && p.optedOut ? `<button class="btn2" data-priv="optin"${off}>Accepter</button>` : `<button class="btn2" data-priv="optout"${off}>Refuser</button>`}</div>
<div class="row"><div>Supprimer mes données<div class="sub" style="margin:0">Sur tous les serveurs. Définitif. Les sanctions restent, pour la sécurité des serveurs.</div></div><button class="btn2 danger" data-priv="erase"${off}>Supprimer</button></div></div>
<p class="sub" style="margin-top:12px">Aussi possible avec <code>k!donnees</code> en message privé au bot. Autre demande : <a href="contact.php">Contact</a>. Détails : <a href="legal.php?p=confidentialite">politique de confidentialité</a>.</p>`;
}
async function privacyAct(op, extra = {}) {
  if (st.privBusy) return;
  st.privBusy = true; draw();
  try {
    const sent = await api('privacy', { body: { op, ...extra } });
    if (!sent) throw new Error('Session expirée. Reconnecte-toi.');
    const a = await waitAction(sent.id);
    if (!a) throw new Error('Pas de réponse du bot pour l\'instant. Réessaie plus tard.');
    if (a.status === 'failed') throw new Error(a.message || 'Refusé par le bot');
    if (op === 'export') {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([JSON.stringify(a.data, null, 2)], { type: 'application/json' }));
      link.download = 'mes-donnees-kernel.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      toast('Fichier prêt');
    } else {
      st.priv = { optedOut: Boolean(st.priv && st.priv.optedOut), ...a.data };
      if (op !== 'status') toast('Fait');
    }
  } catch (e) { toast(e.message); }
  finally { st.privBusy = false; if (st.tab === 'priv') draw(); }
}
function wirePrivacyTab() {
  document.querySelectorAll('[data-priv]').forEach((e) => {
    e.onclick = () => {
      const op = e.dataset.priv;
      if (op === 'erase' && !confirm('Supprimer définitivement tes données sur tous les serveurs ?\nPense à télécharger une copie avant.')) return;
      privacyAct(op, op === 'erase' ? { confirmed: true } : {});
    };
  });
}

// Messages reçus par les formulaires publics (propriétaire du bot seulement).
function messagesCard(b) {
  const missing = b.legalMissing || [];
  const todo = missing.length ? `<div class="banner"><b>Pages légales à compléter</b> dans inc/config.php :<ul>${missing.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';
  const items = (b.messages || []).map((m) => `<div class="row" style="display:block"><b>${m.kind === 'report' ? 'Signalement' : 'Contact'} n° ${m.id}</b> <span class="tag">${m.closedAt ? 'Répondu' : 'À traiter'}</span> <span class="sub">${date(m.at * 1000)}</span>
<div class="sub" style="margin:4px 0">${[m.reason, m.location, m.name, m.email, m.userId && 'Discord ' + m.userId].filter(Boolean).map(esc).join(' - ') || 'Anonyme'}</div><p class="pre">${esc(m.message)}</p>
${m.closedAt ? `<p class="pre"><b>Ta réponse :</b> ${esc(m.decision)}</p>` : `<form data-reply="${m.id}"><textarea class="text" rows="3" minlength="10" maxlength="3000" required aria-label="Réponse au message ${m.id}" placeholder="${m.kind === 'report' ? 'Décision, faits retenus et raison (loi ou conditions d\'utilisation)' : 'Ta réponse'}"></textarea><button class="btn" type="submit" style="margin-top:8px">Répondre et clore</button></form>`}</div>`).join('');
  return `${todo}<div class="card" style="margin-bottom:18px"><h3>Messages et signalements</h3><div class="sub" style="margin-bottom:6px">La personne lit ta réponse avec son code de suivi : aucun e-mail n'est envoyé.</div>${items || '<div class="empty">Aucun message.</div>'}</div>`;
}
function wireMessages() {
  document.querySelectorAll('[data-reply]').forEach((form) => {
    form.onsubmit = async (event) => {
      event.preventDefault();
      const button = form.querySelector('button');
      button.disabled = true;
      try {
        await api('message_reply', { body: { id: Number(form.dataset.reply), decision: form.querySelector('textarea').value.trim() } });
        toast('Réponse enregistrée');
        st.bot = await api('bot');
        draw();
      } catch (e) { toast(e.message); button.disabled = false; }
    };
  });
}

async function pick(id) {
  st.gid = id; st.guild = null; if (['bot', 'voice', 'priv'].includes(st.tab)) st.tab = 'over'; draw();
  try { st.guild = await api('guild', { params: { id } }); } catch (e) { toast(e.message); }
  draw();
}
async function tab(t) {
  st.tab = t;
  if (t === 'voice') { st.voice = null; draw(); return voiceAct('listRooms'); }
  if (t === 'priv') { draw(); return privacyAct('status'); }
  if (t === 'bot') { try { st.bot = await api('bot'); } catch (e) { toast(e.message); } }
  draw();
}

function draw() {
  const m = st.me, g = st.guild;
  const tabs = [...(st.gid ? [['over', 'Vue d\'ensemble'], ['mod', 'Modération'], ['set', 'Paramètres'], ['fn', 'Fonctions']] : []), ['voice', 'Mes vocaux'], ['priv', 'Mes données'], ...(m.owner ? [['bot', 'Bot']] : [])];
  let body = '<div class="empty">Chargement...</div>', title = 'Choisis un serveur', sub = '', banner = '', fresh = '';
  if (st.tab === 'voice') { title = 'Mes vocaux'; body = voiceTab(); }
  else if (st.tab === 'priv') { title = 'Mes données'; body = privacyTab(); }
  else if (st.tab === 'bot' && st.bot) { title = 'Le bot'; sub = 'État global (propriétaire uniquement).'; body = botTab(st.bot); }
  else if (g) {
    title = esc(g.name); sub = num(g.members) + ' membres' + (g.isPro ? ' - Pro' : '');
    body = st.tab === 'mod' ? modTab(g) : st.tab === 'set' ? setTab(g) : st.tab === 'fn' ? fnTab(g) : over(g);
    fresh = `<div class="fresh">Données du bot : ${ago(g.updatedAt)}</div>`;
    if (g.botOnline === false) banner = '<div class="banner">Le bot ne répond pas en ce moment : les changements seront appliqués à son retour (10 min maximum).</div>';
  } else if (!st.gid && st.tab !== 'bot') body = '<div class="empty">Aucun serveur disponible : il faut la permission « Gérer le serveur » et que le bot y soit présent.</div>';
  const av = m.user.avatar ? `<img class="av" style="width:22px;height:22px;vertical-align:middle" src="https://cdn.discordapp.com/avatars/${esc(m.user.id)}/${esc(m.user.avatar)}.png?size=32" alt=""> ` : '';
  $('#root').innerHTML = `<div class="app"><aside><div class="head"><div class="brand"><b>Kernel</b> Dashboard</div><div class="me">${av}<span>${esc(m.user.name)}</span> - <a href="logout.php">Déconnexion</a></div></div><div class="srvlist">${m.guilds.map((x) => `<button class="srv${x.id === st.gid ? ' on' : ''}" data-g="${esc(x.id)}">${avatar(x)}<span>${esc(x.name)}</span></button>`).join('')}</div><div class="sp"></div></aside>
  <main><h1>${title}</h1><div class="sub">${sub}</div>${banner}${st.gid || m.owner || ['voice', 'priv'].includes(st.tab) ? `<div class="tabs">${tabs.map(([k, l]) => `<button class="tab${k === st.tab ? ' on' : ''}" data-t="${k}">${l}</button>`).join('')}</div>` : ''}${fresh}${body}</main></div>`;
  document.querySelectorAll('[data-g]').forEach((e) => { e.onclick = () => pick(e.dataset.g); });
  document.querySelectorAll('[data-t]').forEach((e) => { e.onclick = () => tab(e.dataset.t); });
  document.querySelectorAll('select[data-f]').forEach((e) => { e.onchange = () => save(e.dataset.f, e.value || null); });
  document.querySelectorAll('[data-b]').forEach((e) => { e.onclick = () => save(e.dataset.b, !g.settings[e.dataset.b]); });
  document.querySelectorAll('select[data-ff]').forEach((e) => { e.onchange = () => save(e.dataset.ff, e.value || null); });
  document.querySelectorAll('[data-fb]').forEach((e) => { e.onclick = () => save(e.dataset.fb, !g.config[e.dataset.fb]); });
  document.querySelectorAll('input[data-fi]').forEach((e) => { e.onchange = () => save(e.dataset.fi, Number(e.value)); });
  document.querySelectorAll('input[data-ft]').forEach((e) => {
    e.onchange = () => save(e.dataset.ft, e.value.trim() || null);
    e.onkeydown = (event) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        e.blur();
      }
    };
  });
  if (st.tab === 'bot') { wireBotTab(); wireMessages(); }
  if (st.tab === 'priv') wirePrivacyTab();
  if (st.tab === 'voice') wireVoiceTab();
}

// Un changement est envoyé au bot : on attend sa confirmation (quelques secondes) avant de l'afficher comme appliqué.
async function save(field, value) {
  const gid = st.gid;
  st.busy.add(field); draw();
  try {
    const { id, botOnline } = await api('settings', { body: { guildId: gid, field, value } });
    toast(botOnline ? 'Envoyé au bot...' : 'Bot hors ligne : changement en attente');
    const a = await waitAction(id);
    if (a && a.status === 'done') { if (st.guild && st.gid === gid) { if (st.guild.config && field in st.guild.config) st.guild.config[field] = value; else st.guild.settings[field] = value; } toast('Appliqué'); return; }
    if (a && a.status === 'failed') throw new Error(a.message || 'Refusé par le bot');
    throw new Error('Pas de réponse du bot pour l\'instant, le changement reste en attente');
  } catch (e) { toast(e.message); }
  finally { st.busy.delete(field); if (st.gid === gid) draw(); }
}

function loading(text) {
  $('#root').innerHTML = `<div class="center"><div><h1><b style="color:var(--accent)">Kernel</b> Dashboard</h1><p class="sub">${esc(text)}</p></div></div>`;
}

// Lien de connexion en un clic (envoyé par le bot) : le code est dans la partie après le # de l'adresse. Cette partie ne part
// jamais vers le serveur ; on l'efface de la barre d'adresse tout de suite pour qu'elle ne reste pas dans l'historique.
function takeCodeFromHash() {
  const found = /^#code=([A-Za-z0-9-]{8,12})$/.exec(location.hash);
  if (!found) return null;
  history.replaceState(null, '', location.pathname + location.search);
  return found[1];
}

function login(status, linkError) {
  $('#root').innerHTML = `<div class="center"><div><h1><b style="color:var(--accent)">Kernel</b> Dashboard</h1><p class="sub">Gère ton serveur depuis le navigateur : statistiques, modération, réglages.</p>
${status.oauth ? '<p><a class="btn" href="login.php">Se connecter avec Discord</a></p>' : ''}
<div class="card" style="text-align:left"><b>${status.oauth ? 'Ou avec un code' : 'Se connecter'}</b>
${linkError ? `<div class="banner" style="margin:10px 0">Le lien n'a pas marché : ${esc(linkError)}</div>` : ''}
<ol style="padding-left:20px;margin:10px 0"><li>Écris <code>k!dashboard</code> au bot, <b>en message privé</b>.</li><li><b>Sur téléphone</b> : touche le bouton <b>Ouvrir le tableau de bord</b> du message, tu es connecté en un clic.</li><li><b>Sinon</b> : tape ici le code de 8 lettres.</li></ol>
<form id="codeForm" class="codebox"><input id="code" maxlength="12" autocomplete="off" autocapitalize="characters" inputmode="text" spellcheck="false" placeholder="ABCD-EFGH"><button class="btn" type="submit">Connexion</button></form>
<div id="codeError" class="fresh" style="margin:8px 0 0;color:var(--bad)"></div>
<div class="fresh" style="margin:8px 0 0">Le code et le lien valent 5 minutes et ne servent qu'une fois. En te connectant, tu acceptes les <a href="legal.php?p=cgu">conditions d'utilisation</a>. Ne les donne à personne : ils ouvrent ton accès.${status.botOnline === false ? '<br><b>Le bot ne répond pas en ce moment : ils ne marcheront qu\'à son retour.</b>' : ''}</div></div></div></div>`;
  $('#codeForm').onsubmit = async (event) => {
    event.preventDefault();
    const box = $('#codeError');
    box.textContent = '';
    try {
      await api('login', { body: { code: $('#code').value } });
      location.reload();
    } catch (e) { box.textContent = e.message; }
  };
}

(async () => {
  try {
    const linkCode = takeCodeFromHash();
    let linkError = '';
    if (linkCode) {
      loading('Connexion en cours...');
      try { await api('login', { body: { code: linkCode } }); } catch (e) { linkError = e.message; }
    }
    const s = await api('status');
    const me = await api('me');
    if (!me) return login(s, linkError);
    st.me = me;
    if (me.guilds.length) st.gid = me.guilds[0].id;
    else if (me.owner) { st.tab = 'bot'; st.bot = await api('bot'); }
    else { st.tab = 'voice'; }
    draw();
    if (st.gid) { st.guild = await api('guild', { params: { id: st.gid } }); draw(); }
    else if (st.tab === 'voice') await voiceAct('listRooms');
  } catch (e) { $('#root').innerHTML = `<div class="center"><div><h1>Kernel Dashboard</h1><p class="sub">${esc(e.message)}</p></div></div>`; }
})();
