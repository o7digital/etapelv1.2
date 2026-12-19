import { mountTeam, advisorField } from './teams.js';
import { mountChannel, channelShortcut } from './channel.js';
import { stages } from './stages.js';

const labels = {inbox:'Inbox', leads:'Leads', crm:'CRM'};
const channels = {olivia:'Olivia IA',formspree:'Formspree',web:'Formulario web'};
const roles = {visitor:'Visitante',ai:'Olivia IA',operator:'Asesor'};
const stageName = Object.fromEntries(stages);
const dateFormat = new Intl.DateTimeFormat('es-MX',{timeZone:'America/Mexico_City',day:'numeric',month:'short',year:'numeric'});
const timeFormat = new Intl.DateTimeFormat('es-MX',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit'});
const date = value => Number.isFinite(Date.parse(value)) ? dateFormat.format(new Date(value)) : '—';
const time = value => Number.isFinite(Date.parse(value)) ? timeFormat.format(new Date(value)) : '';
const normalize = value => value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const stageOptions = stage => stages.map(([code,label]) => `<option value="${code}" ${stage === code ? 'selected' : ''}>${label}</option>`).join('');
const tag = stage => `<span class="sales-tag tone-${stage}">${stageName[stage]}</span>`;
const sourceTag = source => `<span class="sales-source source-${source}">${channels[source]}</span>`;
const sources = lead => [...new Set(lead.events.map(item => item.source))].map(sourceTag).join(' ');
const nextContact = lead => lead.next_contact ? date(lead.next_contact + 'T12:00:00Z') : 'Sin fecha';

const shortDate = new Intl.DateTimeFormat('es-MX',{timeZone:'America/Mexico_City',day:'numeric',month:'short'});
const stamp = value => Number.isFinite(Date.parse(value)) ? shortDate.format(new Date(value)) : '—';
const dayKey = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'});
const open = lead => !['won','lost'].includes(lead.stage);
const initials = name => name.trim().split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase();
const portrait = (lead,h,icon) => `<span aria-hidden="true" class="sales-avatar ${lead.isLead ? 'color-'+parseInt(lead.id.slice(0,4),16)%6 : ''}">${lead.isLead ? h(initials(lead.name)) : icon('user')}</span>`;
const entries = data => data.leads.flatMap(lead => lead.events.map(event => ({lead,event})))
  .sort((a,b) => (Date.parse(b.event.at) || 0) - (Date.parse(a.event.at) || 0)).map((item,index) => ({...item,index}));
function warnings(data) {
  const messages = [];
  if (!data.olivia) messages.push('Olivia IA no está disponible. La lista está incompleta.');
  if (data.formspree === 'error') messages.push('No se pudo consultar el historial de Formspree.');
  if (data.formspree === 'stale') messages.push('Formspree no está disponible. Se muestra la última consulta.');
  return messages.join(' ');
}
function volumeChart(inbox, now) {
  const today = Date.parse(dayKey.format(now) + 'T12:00:00Z');
  const days = Array.from({length:14},(_,i)=>new Date(today-(13-i)*86400000));
  const daily = new Map(days.map(d=>[dayKey.format(d),0]));
  for (const {event} of inbox) {
    if (!Number.isFinite(Date.parse(event.at))) continue;
    const key = dayKey.format(new Date(event.at));
    if (daily.has(key)) daily.set(key,daily.get(key)+1);
  }
  const counts = [...daily.values()], max = Math.max(...counts,1);
  const total = counts.reduce((sum,n)=>sum+n,0);
  return `<div class="activity-title"><span><b>${total}</b> ${total===1?'solicitud':'solicitudes'}</span><small>Últimos 14 días</small></div>
    <div class="activity-graph">${days.map((day,i)=>{
      const n = counts[i], height = n ? Math.max(5, n/max*72) : 2;
      return `<div title="${stamp(day.toISOString())} · ${n}" aria-label="${stamp(day.toISOString())}, ${n}">
        <svg viewBox="0 0 32 96" aria-hidden="true"><rect x="5" width="22" rx="4" y="${96-height}" height="${height}"/>
        ${n ? `<text x="16" y="${89-height}" text-anchor="middle">${n}</text>` : ''}</svg>
        <small>${day.getUTCDate()}</small></div>`;
    }).join('')}</div>`;
}
export function salesOverview(data,h,icon,now=new Date()) {
  const inbox = entries(data), recent = inbox.slice(0,4);
  const leads = data.leads.filter(lead=>lead.isLead);
  const totals = [['inbox','Solicitudes',inbox.length],['leads','Leads',leads.length],['crm','En proceso',leads.filter(open).length]];
  const html = `<div class="sales-status" role="status">${warnings(data)}</div>
    <div class="highlights">
    <article class="panel activity"><header><h2>Actividad comercial</h2><a href="#crm">Ver CRM ${icon('forward')}</a></header>
      <div class="totals">${totals.map(([key,label,value])=>`<a href="#${key}"><span>${icon(key)}${label}</span><b>${value}</b></a>`).join('')}</div>
      ${volumeChart(inbox,now)}
    </article>
    <article class="panel latest"><header><h2>Últimas solicitudes</h2><a href="#inbox">Ver todas ${icon('forward')}</a></header>
      ${recent.map(({event,lead},i)=>`<div class="lead-quick"><button data-recent="${i}">${portrait(lead,h,icon)}
        <span><b>${h(lead.name)}</b><small>${h(event.subject)}</small></span><time>${stamp(event.at)}</time>${!data.team?icon('right'):''}</button>
        ${data.team?`<button data-distribute="${i}" aria-label="${lead.owner?'Reasignar':'Asignar'} a ${h(lead.name)}" title="${h(lead.owner||'Asignar lead')}">${icon('teams')}<span>${h(lead.owner?.split(' ')[0]||'Asignar')}</span></button>`:''}</div>`).join('') || '<p class="empty">Aún no hay solicitudes.</p>'}
    </article></div>`;
  return {html,recent:recent.map(({lead,event})=>({lead:{id:lead.id},event:{at:event.at,source:event.source}}))};
}

export function mountSales(main,view,{request,notify,escapeHtml:h,icon,requestedThread,teams}) {
  if (view==='teams') return mountTeam(main,{request,notify,h,icon});
  const channel = () => mountChannel({request,escapeHtml:h,icon,teams,notify});
  if (view === 'olivia') return channel().show(main);
  let conversation;
  const root = document.createElement('section');
  root.className = 'sales';
  main.replaceChildren(root);
  const $ = selector => root.querySelector(selector);
  let data, leads, inbox, selected = requestedThread, loading = false, dirty = false, saving = false, dragged;
  let reading = Boolean(requestedThread);
  const avatar = lead => portrait(lead,h,icon);
  const identity = lead => `<span class="sales-person">${avatar(lead)}<span><b>${h(lead.name)}</b>${lead.company ? `<small>${h(lead.company)}</small>` : ''}</span></span>`;
  const contact = lead => {
    const email = /^[^\s@?&#:]+@[^\s@?&#:]+$/.test(lead.email) ? `<a href="mailto:${h(lead.email)}">${icon('mail')}<span>${h(lead.email)}</span></a>` : h(lead.email);
    const phone = lead.phone ? `<a href="tel:${lead.phone.replace(/[^\d+]/g,'')}">${icon('phone')}<span>${h(lead.phone)}</span></a>` : '';
    return `<div class="sales-contact">${email}${phone}</div>`;
  };
  root.innerHTML = `<header class="page-heading">
    <div><h1>${labels[view]}</h1><p class="sales-summary" aria-live="polite"></p></div>
    <div class="sales-actions"><span data-pending hidden title="El historial de Formspree aún no está conectado.">Formspree pendiente</span>
      <button class="button quiet" aria-label="Actualizar" title="Actualizar" data-refresh>${icon('refresh')}</button>
      ${view==='crm' && teams ? `<a class="button quiet plan-link" href="#teams">${icon('teams')} Plan Teams</a>`:''}
      <button class="button dark" data-crm hidden>${icon('crm')} o7 PulseCRM ${icon('arrow')}</button></div>
    </header>
    <div class="sales-status" role="status"></div>
    <div class="sales-filters" hidden>
      <label class="searchbox">${icon('search')}<input type="search" placeholder="Buscar en ${labels[view]}…" aria-label="Buscar en ${labels[view]}"></label>
      <select aria-label="Origen" data-source><option value="">Todos los orígenes</option><option value="olivia">Olivia IA</option><option value="forms">Formularios y Formspree</option></select>
      <select aria-label="Estado" data-filter ${view==='crm'?'hidden':''}><option value="">${view === 'inbox' ? 'Todas las solicitudes' : 'Todas las etapas'}</option>
        ${view === 'inbox' ? '<option value="identified">Con lead</option><option value="anonymous">Sin identificar</option>' : ''}
        ${stageOptions()}</select>
      <select aria-label="Filtrar por asesor" data-advisor hidden></select>
      <b data-count aria-live="polite"></b>
    </div>
    <div class="sales-results"><div class="loading-state"><span class="loader"></span><p>Cargando solicitudes…</p></div></div>
    <dialog class="sales-sheet" aria-labelledby="sales-title"></dialog>
    <dialog class="sales-pulse" aria-labelledby="pulse-title">
      <header><b id="pulse-title">o7 PulseCRM</b>
        <a class="button quiet" target="_blank" rel="noopener noreferrer">Abrir en otra pestaña ${icon('arrow')}</a>
        ${teams?'<a class="button primary plan-link" href="#teams">Plan Teams</a>':''}
        <button class="icon-button" aria-label="Cerrar PulseCRM"  data-pulse-close>×</button>
      </header>
    </dialog>`;
  const dialog = $('dialog'), results = $('.sales-results');
  const pulse = $('.sales-pulse');
  pulse.addEventListener('close',() => pulse.querySelector('iframe')?.remove());
  function openPulse() {
    const frame = document.createElement('iframe');
    frame.title = 'o7 PulseCRM';
    frame.referrerPolicy = 'no-referrer';
    frame.sandbox = 'allow-forms allow-scripts allow-same-origin allow-popups allow-downloads';
    frame.src = data.crm;
    pulse.querySelector('a').href = data.crm;
    pulse.append(frame);
    pulse.showModal();
  }
  function summary() {
    leads = data.leads.filter(lead => lead.isLead);
    inbox = entries(data);
    const active = leads.filter(open);
    $('.sales-summary').textContent = view === 'crm' ? `${active.length} oportunidades abiertas · ${leads.length} leads en total` :
      `${inbox.length} solicitudes · ${leads.length} leads · ${leads.filter(lead => lead.stage === 'new').length} nuevos`;
    const filter=$('[data-advisor]'), selectedAdvisor=filter.value;
    filter.hidden=!data.team;
    if(data.team) {
      filter.innerHTML='<option value="">Todos los asesores</option><option value="none">Sin asignar</option>'+
        data.team.members.map(m=>`<option value="${h(m.id)}">${h(m.name)}${m.active?'':' · En pausa'}</option>`).join('');
      filter.value=selectedAdvisor;
    }
    $('[data-crm]').hidden = false;
    $('.sales-filters').hidden = false;
    $('[data-pending]').hidden = data.formspree !== 'pending';
    $('.sales-status').textContent = warnings(data);
  }
  async function refresh(background = false) {
    if (loading || saving || dialog.open || pulse.open || dragged || conversation) return;
    loading = true;
    $('[data-refresh]').disabled = true;
    try {
      const latest = await request('/api/sales');
      if (!root.isConnected || dialog.open || pulse.open || dragged || conversation) return;
      if (background && JSON.stringify(data) === JSON.stringify(latest)) return;
      data = latest;
      summary();
      renderResults();
    } catch (error) {
      if (!root.isConnected) return;
      if (background) {
        $('.sales-status').textContent = 'No se pudo actualizar. Se muestra la última consulta.';
        return;
      }
      results.replaceChildren();
      $('.sales-filters').hidden = true;
      $('.sales-status').textContent = error.message;
      $('.sales-summary').textContent = '';
    } finally {
      loading = false;
      $('[data-refresh]').disabled = false;
    }
  }
  function history(item) {
    return `<div class="sales-thread">
      <div class="sales-meta">${sourceTag(item.source)} <span>${date(item.at)} · ${time(item.at)}</span>
      ${item.language ? `<span>${h(item.language.toUpperCase())}</span>` : ''}
      ${item.method ? `<span>Prefiere ${h(item.method)}</span>` : ''}
      ${item.status === 'manual' ? '<span>Atención manual</span>' : ''}</div>
      ${item.page ? `<small class="sales-path">${h(item.page)}</small>` : ''}
      ${item.source === 'olivia' && item.subject && !item.messages.some(m => m.content.includes(item.subject)) ? `<p><b>Solicitud</b> ${h(item.subject)}</p>` : ''}
      ${item.details.map(([label,value]) => `<p><b>${h(label)}</b> ${h(value)}</p>`).join('')}
      ${item.messages.map(m => `<div class="sales-message ${m.role}"><div>${m.role==='ai'?icon('spark'):''}<b>${roles[m.role]}</b><time>${time(m.at)}</time></div><p>${h(m.content)}</p></div>`).join('')}
    </div>`;
  }
  function showInbox(rows) {
    selected = rows.find(row => row.event.chatId && row.event.chatId === selected?.event.chatId) || rows.find(row => row.event === selected?.event) || rows.find(row =>
      row.lead.id === selected?.lead.id && row.event.at === selected.event.at && row.event.source === selected.event.source) || rows[0];
    const {lead,event} = selected;
    const list = rows.map(({lead,event,index}) => `<button class="sales-item" data-thread="${index}" aria-pressed="${selected.event === event}">
      ${avatar(lead)}<span><span><b>${h(lead.name)}</b><time>${stamp(event.at)}</time></span><small>${h(event.subject)}</small>
      <span>${sourceTag(event.source)}${lead.isLead ? tag(lead.stage) : ''}</span></span>
    </button>`).join('');
    return `<div class="sales-inbox panel ${reading?'reading':''}"><div class="sales-list">${list}</div>
      <article class="sales-reader">
      <header><button class="icon-button" aria-label="Volver a las solicitudes" data-back>${icon('right')}</button>
        <div>${identity(lead)}${contact(lead)}</div>
        <button class="button primary" data-lead="${lead.id}">${lead.isLead ? 'Ver lead' : 'Crear lead'} ${icon('forward')}</button>
      </header>
      ${channelShortcut(event,h,icon)}${history(event)}</article></div>`;
  }
  function showLeads(rows) {
    return `<div class="sales-table panel"><div class="sales-row sales-head"><span>Contacto</span><span>Última solicitud</span><span>Etapa</span><span>Seguimiento</span><span></span></div>
    ${rows.map(lead => `<article class="sales-row">
      <div>${identity(lead)}${contact(lead)}</div>
      <div><b title="${h(lead.events[0].subject)}">${h(lead.events[0].subject)}</b><small>${sources(lead)} ${date(lead.at)}</small></div>
      ${tag(lead.stage)}
      <div class="followup">${lead.owner ? h(lead.owner) : 'Sin asignar'}<small>${icon('calendar')} ${nextContact(lead)}</small></div>
      <button class="icon-button" data-lead="${lead.id}" aria-label="Ver ficha de ${h(lead.name)}">${icon('right')}</button>
    </article>`).join('')}</div>`;
  }
  function board(rows, filter) {
    const visible = rows.filter(lead=>!filter || lead.stage===filter);
    return `<div class="sales-board">
      <div class="stage-strip" role="group" aria-label="Filtrar por etapa">
        ${stages.map(([stage,label])=>`<button data-stage="${stage}" class="tone-${stage}" aria-pressed="${filter===stage}">
          <span>${label}</span><b>${rows.filter(lead=>lead.stage===stage).length}</b>
        </button>`).join('')}
      </div>
      <header><h2>${stageName[filter] || 'Todas las oportunidades'}</h2>
        ${filter ? `<button data-clear>Ver todas ${icon('close')}</button>` : ''}
        <small>${icon('move')} Arrastra una ficha a su nueva etapa</small>
      </header>
      <div class="sales-cards">${visible.map(lead=>`<button class="sales-card panel" draggable="true" data-lead="${lead.id}">
        <span class="card-line">${tag(lead.stage)}<time>${stamp(lead.at)}</time>${icon('move')}</span>
        ${identity(lead)}<span class="sales-subject">${h(lead.events[0].subject)}</span>
        ${lead.next_contact && lead.owner ? `<small>${h(lead.owner)}</small>` : ''}
        <span class="card-line">${sources(lead)}<span>${lead.next_contact ? icon('calendar')+' '+nextContact(lead) : h(lead.owner || 'Sin asignar')}</span>${icon('right')}</span>
      </button>`).join('')}</div>
      ${!visible.length ? `<div class="panel sales-empty">${filter ? 'No hay oportunidades en esta etapa.' : 'No hay oportunidades para esta selección.'}</div>` : ''}
    </div>`;
  }
  function renderResults() {
    const source = $('[data-source]').value, filter = $('[data-filter]').value, query = normalize($('input[type=search]').value.trim());
    const advisor = $('[data-advisor]').value;
    const matches = (lead,events) => {
      if (advisor && (advisor==='none' ? Boolean(lead.owner) : lead.advisor_id!==advisor)) return false;
      if (view!=='crm' && (filter === 'identified' ? !lead.isLead : filter === 'anonymous' ? lead.isLead : filter && (!lead.isLead || filter !== lead.stage))) return false;
      if (source && !events.some(e => source === 'forms' ? e.source !== 'olivia' : e.source === source)) return false;
      return !query || normalize([lead.name,lead.email,lead.phone,lead.company,lead.owner,lead.notes,
        ...events.flatMap(e => [e.subject,e.page,...e.details.flat(),...e.messages.map(m => m.content)])].join(' ')).includes(query);
    };
    const rows = view === 'inbox' ? inbox.filter(({lead,event}) => matches(lead,[event])) : leads.filter(lead => matches(lead,lead.events));
    const count = view==='crm' && filter ? rows.filter(lead=>lead.stage===filter).length : rows.length;
    $('[data-count]').textContent = `${count} de ${view === 'inbox' ? inbox.length : leads.length}`;
    const offset = $('.sales-list')?.scrollTop || 0;
    const readerOffset = $('.sales-reader .sales-thread')?.scrollTop || 0;
    const previous = selected;
    results.innerHTML = view === 'crm' ? board(rows,filter) : !rows.length
      ? '<p class="sales-empty panel">No hay resultados para esta selección.</p>'
      : view === 'inbox' ? showInbox(rows) : showLeads(rows);
    if ($('.sales-list')) {
      $('.sales-list').scrollTop = offset;
      if (previous?.event.at===selected.event.at && previous?.lead.id===selected.lead.id)
        $('.sales-reader .sales-thread').scrollTop = readerOffset;
    }
  }
  function leadHistory(lead,chats) {
    return lead.events.map(item => (chats.length>1 ? channelShortcut(item,h,icon) : '') + history(item)).join('');
  }
  function openLead(lead) {
    const chats = lead.events.filter(item=>item.source==='olivia');
    dirty = false;
    dialog.innerHTML = `<header>
      <div>${avatar(lead)}<div><h2 id="sales-title">${h(lead.name)}</h2>
      ${lead.company ? `<b>${h(lead.company)}</b>` : ''}${contact(lead)}</div></div>
      <button type="button" aria-label="Cerrar ficha" class="icon-button" data-close>${icon('close')}</button></header>
      <div class="sheet-body">
      ${channelShortcut(chats[0],h,icon)}
      <form id="sales-followup" data-id="${lead.id}">
        <h3>Seguimiento</h3>
        <div class="sales-fields">
          <label>Etapa<select name="stage">${stageOptions(lead.stage)}</select></label>
          <label>Próximo contacto<input name="next_contact" type="date" value="${h(lead.next_contact)}"></label>
          ${data.team ? advisorField(data.team,lead,h) : `<label>Responsable<input name="owner" maxlength="100" value="${h(lead.owner)}" placeholder="Nombre del asesor"></label>`}
          <label>Notas internas<textarea name="notes" rows="3" maxlength="4000" placeholder="Acuerdos y siguiente paso">${h(lead.notes)}</textarea></label>
        </div>
      </form>
      <h3>Historial de solicitudes · ${lead.events.length}</h3>
      <div data-history>${leadHistory(lead,chats)}</div></div>
      <p class="error" role="alert"></p>
      <footer><button class="button quiet" type="button" data-close>Cancelar</button>
        <button class="button primary" type="submit" form="sales-followup">${icon('check')} ${lead.isLead ? 'Guardar seguimiento' : 'Crear lead'}</button></footer>`;
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  function close() {
    if (saving || dirty && !confirm('¿Descartar los cambios de seguimiento?')) return;
    dirty = false;
    dialog.close();
  }
  async function save(lead, values) {
    if (saving || loading) return;
    saving = true;
    dialog.querySelector('form')?.toggleAttribute('inert',true);
    if(dialog.open) dialog.querySelector('[type=submit]').disabled=true;
    try {
      const changes = await request('/api/sales/' + lead.id,{method:'PATCH',body:JSON.stringify({revision:lead.revision,...values})});
      if (!root.isConnected) return;
      Object.assign(lead,changes,{isLead:true});
      dirty = false;
      dialog.close();
      summary();
      renderResults();
      notify('Seguimiento guardado.');
    } catch (error) {
      if (dialog.open) dialog.querySelector('.error').textContent = error.message;
      else notify(error.message);
    } finally {
      saving = false;
      if(dialog.open) dialog.querySelector('[type=submit]').disabled=false;
      dialog.querySelector('form')?.toggleAttribute('inert',false);
    }
  }
  dialog.addEventListener('cancel',event => {event.preventDefault(); close();});
  dialog.addEventListener('input',() => {dirty = true;});
  dialog.addEventListener('submit',event => {
    event.preventDefault();
    const lead = leadsById(event.target.dataset.id);
    const values=Object.fromEntries(new FormData(event.target));
    if (values.advisor_id==='legacy') delete values.advisor_id;
    save(lead,{owner:lead.owner,...values});
  });
  const leadsById = id => data.leads.find(lead => lead.id === id);
  $('.sales-filters').addEventListener('input',()=>{
    reading=false;
    renderResults();
  });
  root.addEventListener('click',event => {
    if (event.target.closest('a')) return;
    const button = event.target.closest('button') || event.target.closest('.sales-row')?.querySelector('button');
    if (button && !event.target.closest('button') && window.getSelection()?.toString()) return;
    if (!button || saving) return;
    if (button.dataset.channel) {
      conversation = channel().show(root,button.dataset.channel,chat=>{
        conversation = null;
        if (!dialog.open) return refresh(true);
        const lead = leadsById(dialog.querySelector('form').dataset.id);
        const chats = lead.events.filter(item=>item.source==='olivia');
        const item = chats.find(item=>item.chatId===chat?.id);
        if (!item) return;
        Object.assign(item,{status:chat.status,at:chat.receivedAt,messages:chat.messages});
        dialog.querySelector('.sheet-body>.channel-shortcut').outerHTML = channelShortcut(chats[0],h,icon);
        dialog.querySelector('[data-history]').innerHTML = leadHistory(lead,chats);
      });
      return;
    }
    if (loading) return;
    if (button.hasAttribute('data-crm')) return openPulse();
    if (button.hasAttribute('data-pulse-close')) return pulse.close();
    if (button.hasAttribute('data-refresh')) return refresh();
    if (button.hasAttribute('data-close')) return close();
    if (button.hasAttribute('data-back')) {
      reading=false;
      $('.sales-inbox').classList.remove('reading');
      const active = $('.sales-item[aria-pressed=true]');
      active.scrollIntoView({block:'nearest'});
      active.focus({preventScroll:true});
      return;
    }
    if (button.hasAttribute('data-clear') || button.dataset.stage) {
      const filter = $('[data-filter]');
      filter.value = filter.value===button.dataset.stage ? '' : button.dataset.stage || '';
      renderResults();
      $(`[data-stage="${button.dataset.stage || 'new'}"]`).focus({preventScroll:true});
      return;
    }
    if (button.dataset.lead) return openLead(leadsById(button.dataset.lead));
    if (button.dataset.thread) {
      reading=true;
      selected = inbox[Number(button.dataset.thread)];
      renderResults();
      $('.sales-reader .sales-thread').scrollTop=0;
      if (matchMedia('(max-width: 760px)').matches) {
        $('.sales-reader').scrollIntoView({block:'start'});
        $('[data-back]').focus({preventScroll:true});
      }
      else $('.sales-item[aria-pressed="true"]').focus({preventScroll:true});
    }
  });
  root.addEventListener('dragstart',event => {
    const card = event.target.closest('.sales-card');
    if (!card || saving || loading) return;
    dragged = leadsById(card.dataset.lead);
    event.dataTransfer.setData('text/plain',dragged.id);
    event.dataTransfer.effectAllowed = 'move';
  });
  root.addEventListener('dragover',event => {
    const column = event.target.closest('[data-stage]');
    if (column && dragged) {
      event.preventDefault();
      root.querySelectorAll('[data-stage]').forEach(el => el.classList.toggle('drop-target',el === column));
    }
  });
  root.addEventListener('drop',event => {
    const stage = event.target.closest('[data-stage]')?.dataset.stage;
    if (!stage || !dragged) return;
    event.preventDefault();
    const {owner,notes,next_contact} = dragged;
    if (dragged.stage !== stage) save(dragged,{stage,owner,notes,next_contact,...(data.team && dragged.advisor_id && {advisor_id:dragged.advisor_id})});
  });
  root.addEventListener('dragend',() => {
    dragged = null;
    $('.drop-target')?.classList.remove('drop-target');
  });
  refresh();
  const poll = view === 'inbox' && setInterval(() => {
    if (!document.hidden && !root.contains(document.activeElement)) refresh(true);
  },60000);
  return {
    get dirty() {return dirty || saving || conversation?.dirty;},
    destroy() {conversation?.destroy();clearInterval(poll); dialog.close(); pulse.close(); root.remove();}
  };
}
