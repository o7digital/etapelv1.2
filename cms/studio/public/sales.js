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

export function mountSales(main,view,{request,notify,escapeHtml:h,icon}) {
  const root = document.createElement('section');
  root.className = 'sales';
  main.replaceChildren(root);
  const $ = selector => root.querySelector(selector);
  let data, leads, inbox, selected, loading = false, dirty = false, saving = false, dragged;
  const avatar = lead => `<span class="sales-avatar ${lead.isLead ? 'identified' : ''}">${lead.isLead ? h(lead.name.slice(0,1).toUpperCase()) : icon('about')}</span>`;
  const identity = lead => `<span class="sales-person">${avatar(lead)}<span><b>${h(lead.name)}</b><small>${h(lead.company || lead.email || lead.phone)}</small></span></span>`;
  const contact = lead => {
    const email = /^[^\s@?&#:]+@[^\s@?&#:]+$/.test(lead.email) ? `<a href="mailto:${h(lead.email)}">${h(lead.email)}</a>` : h(lead.email);
    const phone = lead.phone ? `<a href="tel:${lead.phone.replace(/[^\d+]/g,'')}">${h(lead.phone)}</a>` : '';
    return `<div class="sales-contact">${email} ${phone}</div>`;
  };
  root.innerHTML = `<header class="page-heading">
    <div><p class="eyebrow">ETAPEL · VENTAS</p><h1>${labels[view]}</h1><p class="sales-summary" aria-live="polite"></p></div>
    <div class="sales-actions"><button class="button quiet" data-refresh>Actualizar ↻</button>
      <button class="button dark" data-crm hidden>Abrir o7 PulseCRM ${icon('crm')}</button></div>
    </header>
    <div class="sales-status" role="status"></div>
    <div class="sales-filters" hidden>
      <input type="search" placeholder="Buscar nombre, correo, teléfono o mensaje" aria-label="Buscar en ${labels[view]}">
      <select aria-label="Origen" data-source><option value="">Todos los orígenes</option><option value="olivia">Olivia IA</option><option value="forms">Formularios y Formspree</option></select>
      <select aria-label="Estado" data-filter><option value="">${view === 'inbox' ? 'Todas las solicitudes' : 'Todas las etapas'}</option>
        ${view === 'inbox' ? '<option value="identified">Con lead</option><option value="anonymous">Sin identificar</option>' : ''}
        ${stageOptions()}</select>
      <b data-count aria-live="polite"></b>
    </div>
    <div class="sales-results"><div class="loading-state"><span class="loader"></span><p>Cargando solicitudes…</p></div></div>
    <dialog class="sales-sheet" aria-labelledby="sales-title"></dialog>
    <dialog class="sales-pulse" aria-labelledby="pulse-title">
      <header><b id="pulse-title">o7 PulseCRM</b>
        <a class="button quiet" target="_blank" rel="noopener noreferrer">Abrir en otra pestaña ${icon('arrow')}</a>
        <button class="icon-button" aria-label="Cerrar PulseCRM" data-pulse-close>×</button>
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
    inbox = data.leads.flatMap(lead => lead.events.map(event => ({lead,event})))
      .sort((a,b) => (Date.parse(b.event.at) || 0) - (Date.parse(a.event.at) || 0)).map((item,index) => ({...item,index}));
    const active = leads.filter(lead => !['won','lost'].includes(lead.stage));
    $('.sales-summary').textContent = view === 'crm' ? `${active.length} oportunidades abiertas · ${leads.length} leads en total` :
      `${inbox.length} solicitudes · ${leads.length} leads · ${leads.filter(lead => lead.stage === 'new').length} nuevos`;
    $('[data-crm]').hidden = false;
    $('.sales-filters').hidden = false;
    const warnings = [];
    if (!data.olivia) warnings.push('Olivia IA no está disponible. La lista está incompleta.');
    if (data.formspree === 'pending') warnings.push('Historial de Formspree pendiente de conexión.');
    if (data.formspree === 'error') warnings.push('No se pudo consultar el historial de Formspree.');
    if (data.formspree === 'stale') warnings.push('Formspree no está disponible. Se muestra la última consulta.');
    $('.sales-status').textContent = warnings.join(' ');
  }
  async function refresh(background = false) {
    if (loading || saving || dialog.open || pulse.open || dragged) return;
    loading = true;
    $('[data-refresh]').disabled = true;
    try {
      const latest = await request('/api/sales');
      if (!root.isConnected) return;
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
      ${item.messages.map(m => `<div class="sales-message ${m.role}"><div><b>${roles[m.role]}</b><time>${time(m.at)}</time></div><p>${h(m.content)}</p></div>`).join('')}
    </div>`;
  }
  function showInbox(rows) {
    selected = rows.find(row => row.event === selected?.event) || rows.find(row =>
      row.lead.id === selected?.lead.id && row.event.at === selected.event.at && row.event.source === selected.event.source) || rows[0];
    const {lead,event} = selected;
    const list = rows.map(({lead,event,index}) => `<button class="sales-item" data-thread="${index}" aria-pressed="${selected.event === event}">
      ${avatar(lead)}<span><b>${h(lead.name)}</b><small>${h(event.subject)}</small><span>${sourceTag(event.source)}<time>${date(event.at)}</time></span></span>
    </button>`).join('');
    return `<div class="sales-inbox"><div class="sales-list">${list}</div>
      <article class="sales-reader"><header><div><b>${h(lead.name)}</b> ${lead.isLead ? tag(lead.stage) : ''}${contact(lead)}</div>
      <button class="button orange" data-lead="${lead.id}">${lead.isLead ? 'Ver lead' : 'Crear lead'} →</button></header>
      ${history(event)}</article></div>`;
  }
  function showLeads(rows) {
    return `<div class="sales-table"><div class="sales-row sales-head"><span>Contacto</span><span>Última solicitud</span><span>Etapa</span><span>Seguimiento</span><span></span></div>
    ${rows.map(lead => `<button class="sales-row" data-lead="${lead.id}">
      ${identity(lead)}<span><b>${h(lead.events[0].subject)}</b><small>${date(lead.at)} · ${sources(lead)}</small></span>
      ${tag(lead.stage)}<span>${h(lead.owner || 'Sin asignar')}<small>${nextContact(lead)}</small></span>${icon('arrow')}
    </button>`).join('')}</div>`;
  }
  function board(rows) {
    return `<div class="sales-board">${stages.map(([stage,label]) => {
      const cards = rows.filter(lead => lead.stage === stage);
      return `<section data-stage="${stage}" class="tone-${stage}"><h2>${label}<small>${cards.length}</small></h2>
      ${cards.map(lead => `<button class="sales-card" draggable="true" data-lead="${lead.id}">
        ${identity(lead)}<span class="sales-subject">${h(lead.events[0].subject)}</span>
        <span>${sources(lead)}</span>
        <small>${h(lead.owner || 'Sin asignar')} · ${nextContact(lead)}</small>
      </button>`).join('') || '<div class="sales-drop">Sin leads</div>'}</section>`;
    }).join('')}</div>`;
  }
  function renderResults() {
    const source = $('[data-source]').value, filter = $('[data-filter]').value, query = normalize($('input[type=search]').value.trim());
    const matches = (lead,events) => {
      if (filter === 'identified' ? !lead.isLead : filter === 'anonymous' ? lead.isLead : filter && (!lead.isLead || filter !== lead.stage)) return false;
      if (source && !events.some(e => source === 'forms' ? e.source !== 'olivia' : e.source === source)) return false;
      return !query || normalize([lead.name,lead.email,lead.phone,lead.company,lead.owner,lead.notes,
        ...events.flatMap(e => [e.subject,e.page,...e.details.flat(),...e.messages.map(m => m.content)])].join(' ')).includes(query);
    };
    const rows = view === 'inbox' ? inbox.filter(({lead,event}) => matches(lead,[event])) : leads.filter(lead => matches(lead,lead.events));
    $('[data-count]').textContent = `${rows.length} de ${view === 'inbox' ? inbox.length : leads.length}`;
    const offset = $('.sales-list')?.scrollTop || 0;
    results.innerHTML = !rows.length && (view !== 'crm' || filter || query || source)
      ? '<p class="sales-empty">No hay resultados para esta selección.</p>'
      : view === 'inbox' ? showInbox(rows) : view === 'crm' ? board(rows) : showLeads(rows);
    if ($('.sales-list')) $('.sales-list').scrollTop = offset;
  }
  function openLead(lead) {
    dirty = false;
    dialog.innerHTML = `<header><div><p class="eyebrow">SEGUIMIENTO COMERCIAL</p><h2 id="sales-title">${h(lead.name)}</h2>
      ${lead.company ? `<b>${h(lead.company)}</b>` : ''}${contact(lead)}</div>
      <button type="button" aria-label="Cerrar ficha" class="icon-button" data-close>×</button></header>
      <form data-id="${lead.id}">
        <div class="sales-fields">
          <label>Etapa<select name="stage">${stageOptions(lead.stage)}</select></label>
          <label>Responsable<input name="owner" maxlength="100" value="${h(lead.owner)}" placeholder="Nombre del asesor"></label>
          <label>Próximo contacto<input name="next_contact" type="date" value="${h(lead.next_contact)}"></label>
        </div>
        <label>Notas internas<textarea name="notes" rows="3" maxlength="4000" placeholder="Acuerdos y siguiente paso">${h(lead.notes)}</textarea></label>
        <p class="error" role="alert"></p>
        <footer><button class="button quiet" type="button" data-close>Cancelar</button>
          <button class="button orange" type="submit">${lead.isLead ? 'Guardar seguimiento' : 'Crear lead'}</button></footer>
      </form>
      <h3>Historial de solicitudes · ${lead.events.length}</h3>
      ${lead.events.map(history).join('')}`;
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
      dialog.querySelector('form')?.toggleAttribute('inert',false);
    }
  }
  dialog.addEventListener('cancel',event => {event.preventDefault(); close();});
  dialog.addEventListener('input',() => {dirty = true;});
  dialog.addEventListener('submit',event => {
    event.preventDefault();
    const lead = leadsById(event.target.dataset.id);
    save(lead,Object.fromEntries(new FormData(event.target)));
  });
  const leadsById = id => data.leads.find(lead => lead.id === id);
  $('.sales-filters').addEventListener('input',renderResults);
  root.addEventListener('click',event => {
    const button = event.target.closest('button');
    if (!button || loading || saving) return;
    if (button.hasAttribute('data-crm')) return openPulse();
    if (button.hasAttribute('data-pulse-close')) return pulse.close();
    if (button.hasAttribute('data-refresh')) return refresh();
    if (button.hasAttribute('data-close')) return close();
    if (button.dataset.lead) return openLead(leadsById(button.dataset.lead));
    if (button.dataset.thread) {
      selected = inbox[Number(button.dataset.thread)];
      renderResults();
      if (matchMedia('(max-width: 760px)').matches) $('.sales-reader').scrollIntoView({block:'start'});
      else $('[aria-pressed="true"]').focus({preventScroll:true});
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
    if (dragged.stage !== stage) save(dragged,{stage,owner,notes,next_contact});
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
    get dirty() {return dirty || saving;},
    destroy() {clearInterval(poll); dialog.close(); pulse.close(); root.remove();}
  };
}
