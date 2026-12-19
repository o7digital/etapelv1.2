import { assignLead } from './teams.js';
import { channelLanguages, translationBar } from './channel-languages.js';

const manager = 'https://olivia-ai.o7digital.com/inbox?client=etapel';
const states = { ai:'Olivia IA', manual:'En atención', solved:'Resuelta' };
const authors = { visitor:'Visitante', ai:'Olivia IA', operator:'Asesor' };
const day = new Intl.DateTimeFormat('es-MX',{timeZone:'America/Mexico_City',day:'numeric',month:'short'});
const hour = new Intl.DateTimeFormat('es-MX',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit'});
const stamp = (format,at) => at && Number.isFinite(Date.parse(at)) ? format.format(new Date(at)) : '';
const normalize = text => text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const label = chat => chat.status === 'manual' && chat.mine ? 'En tus manos' : states[chat.status] || 'Sin estado';

export function channelShortcut(event,h,icon) {
  if (event?.source !== 'olivia' || !event.chatId) return '';
  return `<div class="channel-shortcut"><span>${icon('olivia')}<span><b>Olivia Channel Manager</b>
    <small>${event.status==='manual' ? 'Atención manual' : event.status==='solved' ? 'Chat resuelto' : 'Olivia IA · Toma el control para responder'}</small></span></span>
    <button type="button" class="button primary" data-channel="${h(event.chatId)}">Abrir chat ${icon('forward')}</button></div>`;
}

// The same conversation can be opened over a CRM sheet without discarding
// edits, or in the full workspace with its searchable list of web chats.
export function mountChannel({request,escapeHtml:h,icon,teams,notify}) {
  function show(parent,chatId,onClose) {
    const popup = Boolean(chatId);
    const root = document.createElement(popup?'dialog':'section');
    root.className = 'channel sales'+(popup?' channel-dialog':'');
    root.setAttribute('aria-label','Olivia Channel Manager');
    const $ = selector => root.querySelector(selector);
    const title = popup ? 'h2' : 'h1';
    root.innerHTML = `<header class="page-heading">
        <div><${title}>Olivia Channel Manager</${title}><p class="channel-summary">Chat web de Etapel</p></div>
        <div class="sales-actions"><button type="button" class="button quiet" data-reload aria-label="Actualizar conversaciones">${icon('refresh')}</button>
        <a class="button dark" href="${manager}" target="_blank" rel="noopener noreferrer">Olivia completa ${icon('arrow')}</a>
        ${popup ? `<button type="button" class="icon-button" data-dismiss aria-label="Cerrar chat">${icon('close')}</button>` : ''}</div>
      </header>
      <div class="sales-status" role="status"></div>
      <div class="channel-layout panel">
        ${popup ? '' : `<aside>
          <label class="searchbox">${icon('search')}<input aria-label="Buscar chats" type="search" placeholder="Buscar chats…"></label>
          <div class="channel-filters" role="group" aria-label="Estado del chat">
            ${[['','Todos'],['ai','IA'],['manual','Manual'],['solved','Resueltos']].map(([key,text])=>`<button data-mode="${key}" aria-pressed="${!key}">${text} <b></b></button>`).join('')}
          </div>
          <div class="sales-list"><p class="empty">Cargando chats…</p></div>
        </aside>`}
        ${popup ? '' : '<div class="channel-choose">Selecciona una conversación de la lista.</div>'}
        <article class="channel-reader">
          <div class="channel-person">
            ${popup?'':`<button type="button" class="icon-button" data-chats aria-label="Volver a los chats">${icon('right')}</button>`}
            <div data-identity></div>
            ${teams && !popup ? `<button type="button" class="button quiet" data-assign-chat aria-label="Asignar lead" title="Asignar lead">${icon('teams')}<span>Asignar</span></button>` : ''}
          </div>
          ${translationBar(icon)}
          <div class="sales-thread" tabindex="0" aria-label="Historial de conversación"></div>
          <div class="channel-controls" hidden>
            <div class="channel-mode"></div>
            <div class="chat-preview" role="status" hidden></div>
            <form hidden>
              <textarea rows="2" maxlength="4000" required aria-label="Respuesta al visitante" placeholder="Escribe tu respuesta para el chat web…"></textarea>
              <button class="button primary" type="submit" disabled>${icon('send')} Enviar</button>
            </form>
            <p role="alert"></p>
          </div>
        </article>
      </div>`;
    if (popup) {parent.append(root); root.showModal();}
    else parent.replaceChildren(root);
    const transcript = $('.sales-thread'), composer = $('form'), draft = $('textarea'), submit = $('form button');
    const list = $('.sales-list'), warning = $('.sales-status'), feedback = $('[role=alert]');
    let chats = [], active, filter = '', busy = false, disposed = false, seq = 0, pending, nonce;
    let previousList, previousIdentity, selected = chatId, online = false, canOperate = false;
    const languages = channelLanguages({root,request,h,icon,refresh(redraw=true) {
      controls();
      if (redraw) {
        renderTranscript(false);
        renderList();
      }
    }});
    const dirty = () => busy || Boolean(draft.value.trim());
    const leave = () => !busy && (!dirty() || confirm('¿Descartar el mensaje sin enviar?'));
    const badge = chat => `<span class="channel-badge state-${h(chat.status)}">${label(chat)}</span>`;
    const avatar = chat => chat.email || chat.phone ?
      `<span class="sales-avatar color-1">${h(chat.name.trim().split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase())}</span>` :
      `<span class="sales-avatar">${icon('user')}</span>`;
    function renderList() {
      if (!list) return;
      const term = normalize($('input').value.trim());
      const matches = chats.filter(c=>!term || normalize([c.name,c.email,c.phone,c.preview,c.page,languages.label(c),languages.preview(c)].join(' ')).includes(term));
      for (const button of root.querySelectorAll('[data-mode]')) {
        const mode = button.dataset.mode;
        button.setAttribute('aria-pressed',mode===filter);
        button.querySelector('b').textContent = matches.filter(chat=>!mode || mode===chat.status).length;
      }
      const rows = matches.filter(chat=>!filter || chat.status===filter);
      const html = rows.map(chat=>`<button class="sales-item" data-chat="${h(chat.id)}" aria-pressed="${chat.id===selected}">
        ${avatar(chat)}<span><span><b>${h(chat.name)}</b><time>${stamp(day,chat.receivedAt)}</time></span>
          <small>${h(languages.preview(chat)||chat.preview||chat.page||'Chat web')}</small><span>${badge(chat)}${languages.label(chat)?`<em>${h(languages.label(chat))}</em>`:''}<time>${stamp(hour,chat.receivedAt)}</time></span>
        </span></button>`).join('') || '<p class="empty">Sin conversaciones para esta selección.</p>';
      const shown = !selected || rows.some(chat=>chat.id===selected);
      root.classList.toggle('filtered',!shown && !dirty() && !active?.mine && !root.classList.contains('reading'));
      if (previousList===html) return;
      previousList=html;
      const focus = list.contains(document.activeElement) && document.activeElement.dataset.chat;
      const offset = list.scrollTop;
      list.innerHTML = html;
      list.scrollTop = offset;
      if (focus) list.querySelector(`[data-chat="${focus}"]`)?.focus({preventScroll:true});
    }
    function controls() {
      const mine = active?.status==='manual' && active.mine;
      const enabled = canOperate && mine && online;
      $('.channel-controls').hidden = !active;
      if ($('[data-assign-chat]')) $('[data-assign-chat]').hidden=!active;
      if (!active) return;
      let text,action,caption;
      if (!canOperate) text='Tu cuenta tiene acceso de lectura. Para responder, usa tu cuenta de Olivia.';
      else if (mine) {
        text='Olivia seguirá en pausa aunque cierres el chat.';
        action='ai'; caption='Devolver a Olivia';
      } else if (active.status==='manual') text='Otro asesor atiende este chat. Olivia está en pausa.';
      else {
        text=active.status==='solved'?'Chat resuelto · Puedes reabrirlo para responder.':'Olivia responde automáticamente';
        action='manual'; caption=active.status==='solved'?'Reabrir y atender':'Tomar el control';
      }
      const mode = $('.channel-mode');
      const html = `<span>${icon(mine?'olivia':'spark')}${text}</span>${action?`<button type="button" class="button ${mine?'quiet':'primary'}" data-control="${action}">${icon(mine?'spark':'olivia')}${caption}</button>`:''}`;
      if (mode.dataset.state !== html) {mode.innerHTML=html;mode.dataset.state=html;}
      if (action) mode.querySelector('button').disabled = busy || !online;
      composer.hidden = !enabled && !draft.value && !(canOperate && mine);
      draft.readOnly = busy || !enabled;
      languages.controls(busy,enabled);
    }
    function renderChat(chat) {
      const changed = active?.id !== chat?.id;
      const previous = active;
      active = chat;
      if (changed) {draft.value=''; nonce=null; feedback.textContent='';}
      if (previous?.mine && !chat?.mine && !changed && draft.value) feedback.textContent='Ya no tienes el control. Tu borrador no se envió.';
      if (chat) {
        const detail = [chat.email,chat.phone,chat.page].filter(Boolean).join(' · ');
        const identity = `${avatar(chat)}<div><strong>${h(chat.name)}</strong><small>${h(detail)}</small></div>${badge(chat)}`;
        if (identity!==previousIdentity) $('[data-identity]').innerHTML=identity;
        previousIdentity=identity;
      } else {
        previousIdentity=null;
        $('[data-identity]').textContent = 'Sin conversación';
      }
      const updated = changed || JSON.stringify(previous?.messages)!==JSON.stringify(chat?.messages);
      languages.sync(chat,changed,updated);
      controls();
      if (updated) renderTranscript(changed);
    }
    function renderTranscript(changed) {
      const scroll = changed || transcript.scrollHeight-transcript.scrollTop-transcript.clientHeight<65;
      const offset = transcript.scrollTop;
      let last;
      transcript.innerHTML = (active?.messages||[]).map((message,index)=>{
        const current = stamp(day,message.at);
        const separator = current !== last ? `<div class="channel-date">${current}</div>` : '';
        last = current;
        return `${separator}<div class="sales-message ${h(message.role)}"><div>${message.role==='ai'?icon('spark'):''}<b>${authors[message.role]}</b>
          <time>${stamp(hour,message.at)}</time></div>${languages.renderMessage(message,index)}</div>`;
      }).join('') || '<p class="empty">Aún no hay mensajes.</p>';
      transcript.scrollTop = scroll ? transcript.scrollHeight : offset;
    }
    async function load(id = selected) {
      const requestNumber = ++seq;
      pending = true;
      $('[data-reload]').disabled = true;
      try {
        const data = await request('/api/sales/olivia'+(id?'?id='+encodeURIComponent(id):''));
        if (disposed || requestNumber!==seq) return;
        const chat = data.chats.find(c=>Array.isArray(c.messages));
        if (id && id!==chat?.id) throw Error('No se pudo abrir esta conversación.');
        canOperate=data.canOperate;
        chats=data.chats;
        online=true;
        selected=chat?.id;
        warning.textContent='';
        $('.channel-summary').textContent = popup ? 'Chat web de Etapel' :
          `${chats.length} conversaciones · ${chats.filter(c=>c.status==='manual').length} en atención manual`;
        renderChat(chat);
        renderList();
      } catch(error) {
        if (disposed || requestNumber!==seq) return;
        warning.textContent=error.message;
        online=false;
        if (!active && list && !chats.length) list.innerHTML='';
        controls();
      } finally {
        if (!disposed && requestNumber===seq) {
          pending=false;
          $('[data-reload]').disabled=false;
        }
      }
    }
    async function act(action) {
      if (busy || !active || !online || !canOperate) return;
      if (action==='ai' && !leave()) return;
      const payload = {action};
      if (action==='reply') {
        if (!active.mine || submit.disabled || !draft.value.trim()) return;
        if (!languages.outgoing) return languages.prepare();
        payload.content = languages.outgoing;
        payload.requestId = nonce ??= crypto.randomUUID();
      }
      busy=true;
      seq++; // A read already in flight must not overwrite a newer change.
      feedback.textContent='';
      controls();
      let ok=false;
      try {
        await request('/api/sales/olivia/'+active.id,{method:'POST',body:JSON.stringify(payload)});
        ok=true;
        draft.value='';
        languages.resetDraft();
        nonce=null;
      } catch(error) {
        feedback.textContent=error.message;
      } finally {
        if (!disposed) {
          await load();
          if (disposed) return;
          busy=false;
          controls();
          if (ok && online && active?.mine) {
            draft.focus({preventScroll:true});
            transcript.scrollTop=transcript.scrollHeight;
          }
        }
      }
    }
    function destroy() {
      disposed=true;
      clearInterval(poll);
      document.removeEventListener('visibilitychange',tick);
      if (popup) root.close();
      root.remove();
    }
    function close() {
      if (!leave()) return;
      destroy();
      onClose(active);
    }
    root.addEventListener('cancel',event=>{event.preventDefault();close();});
    root.addEventListener('click',event=>{
      event.stopPropagation();
      const button=event.target.closest('button');
      if (!button || busy) return;
      const data=button.dataset;
      if ('assignChat' in data && active) {
        const id=active.id;
        button.disabled=true;
        request('/api/sales').then(snapshot=>{
          if (disposed || active?.id!==id) return;
          const lead=snapshot.leads.find(l=>l.events.some(event=>event.chatId===id));
          if (!lead || !snapshot.team) throw Error('No se encontró el lead. Actualiza el chat.');
          assignLead(root,{team:snapshot.team,leads:[lead],fromChat:true,request,notify,h,icon});
        }).catch(error=>notify(error.message)).finally(()=>{button.disabled=false;});
        return;
      }
      if ('dismiss' in data) return close();
      if ('reload' in data) return load();
      if ('control' in data) return act(data.control);
      if ('mode' in data) {filter=data.mode; renderList();}
      if ('chats' in data) {
        root.classList.remove('reading');
        renderList();
        list.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
      }
      if (data.chat) {
        if (selected!==data.chat && !leave()) return;
        root.classList.toggle('reading',matchMedia('(max-width:760px)').matches);
        root.classList.remove('filtered');
        if (selected!==data.chat || !active) {
          selected=data.chat;
          online=false;
          renderChat(null);
          renderList();
          load();
        } else transcript.scrollTop = transcript.scrollHeight;
        if (matchMedia('(max-width:760px)').matches) {
          $('.channel-layout').scrollIntoView({block:'start'});
          $('[data-chats]').focus({preventScroll:true});
        }
      }
    });
    $('input')?.addEventListener('input',renderList);
    composer.addEventListener('submit',event=>{event.preventDefault();act('reply');});
    draft.addEventListener('input',()=>{nonce=null;languages.resetDraft();controls();});
    function tick() { if (!document.hidden && !pending && !busy && !disposed) load(); }
    const poll = setInterval(tick,5000);
    document.addEventListener('visibilitychange',tick);
    load();
    return {get dirty(){return dirty();},destroy};
  }
  return {show};
}
