const names = new Intl.DisplayNames('es',{type:'language',fallback:'none'});
const choices = ['es','fr','en','zh','zh-Hant','pt','de','it','ja','ko','ru','ar','hi','nl','tr','uk'];
const languageName = code => {
  const name = code && code!=='und' && names.of(code);
  return name ? name[0].toUpperCase()+name.slice(1) : '';
};
const options = choices.map(code=>`<option value="${code}">${languageName(code)}</option>`).join('');

// The widget locale describes the page. A script hint helps find chats
// before the advisor asks for language detection and translation.
export function scriptHint(text='') {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'ja';
  if (/\p{Script=Hangul}/u.test(text)) return 'ko';
  if (/\p{Script=Han}/u.test(text)) return 'zh';
  return '';
}

export const translationBar = icon => `<div class="chat-languages" hidden>
  <div class="chat-language-pair">
    ${icon('web')}
    <select data-customer aria-label="Idioma del cliente" title="Idioma del cliente y de tus respuestas"></select>
    ${icon('forward')}
    <select data-reader aria-label="Traducir el chat a" title="Idioma de lectura">${options}</select>
  </div>
  <button type="button" role="switch" aria-label="Traducir chat" aria-checked="false" data-translate-chat>Traducir chat</button>
  <div role="status" class="chat-progress"></div>
</div>`;

export function channelLanguages({root,request,h,icon,refresh}) {
  const $ = selector => root.querySelector(selector);
  const bar=$('.chat-languages'), toggle=$('[data-translate-chat]'), reader=$('[data-reader]'), customer=$('[data-customer]');
  const progress=$('.chat-progress'), draft=$('.channel-controls textarea'), preview=$('.chat-preview');
  const detected=new Map(), enabled=new Set();
  let current, generation=0, draftGeneration=0, translating=false, preparing=false, translated=[], ready=false, outgoing='';
  const on = () => enabled.has(current?.id);
  const target = () => customer.value || detected.get(current?.id);
  const post = data => request('/api/sales/olivia/'+current.id+'/translate',{method:'POST',body:JSON.stringify(data)});
  function updatePair() {
    const auto=detected.get(current.id);
    const hint=scriptHint(current.messages.findLast(m=>m.role==='visitor')?.content);
    const label=languageName(auto || hint) || 'Detectar';
    const selected=customer.value;
    if (customer.dataset.label!==label) {
      customer.dataset.label=label;
      customer.innerHTML=`<option value="">${h(label)} · Auto</option>${options}`;
      customer.value=selected;
    }
    toggle.setAttribute('aria-checked',String(on()));
    toggle.textContent=on()?'Traducción activa':'Traducir chat';
  }
  function resetDraft() {
    draftGeneration++;
    preparing=false;
    outgoing='';
    preview.hidden=true;
    preview.replaceChildren();
  }
  async function translate(keep=0) {
    const ticket=++generation;
    resetDraft();
    ready=false;
    translated=translated.slice(0,keep);
    progress.replaceChildren();
    translating=on();
    updatePair();
    refresh();
    if (!translating) return;
    progress.textContent='Traduciendo conversación…';
    try {
      const {messages}=await post({target:reader.value});
      if (ticket!==generation || !root.isConnected) return;
      if (messages.length!==current.messages.length || messages.some((m,i)=>m.at!==current.messages[i].at))
        throw Error('Llegaron nuevos mensajes. Actualiza la conversación.');
      const last=messages.findLast((m,i)=>current.messages[i].role==='visitor' && languageName(m.language));
      if (last) detected.set(current.id,last.language);
      translated=messages;
      ready=true;
      progress.textContent='';
      updatePair();
    } catch(error) {
      if (ticket!==generation || !root.isConnected) return;
      progress.innerHTML=`${h(error.message)} <button type="button" data-retry>Reintentar</button>`;
    } finally {
      if (ticket===generation && root.isConnected) {
        translating=false;
        refresh();
      }
    }
  }
  function sync(chat,changed,updated) {
    if (changed) {
      generation++;
      translated=[];
      translating=false;
      ready=false;
      resetDraft();
      customer.value='';
      progress.textContent='';
    }
    if (current?.mine && !chat?.mine) resetDraft();
    const keep = !changed && updated && current && current.messages.every((m,i)=>
      m.at===chat.messages[i]?.at && m.content===chat.messages[i].content) ? current.messages.length : 0;
    current=chat;
    bar.hidden=!current;
    if (!current) return;
    updatePair();
    if (on() && updated) translate(keep);
  }
  function renderMessage(message,index) {
    const value=translated[index];
    const original=`<p dir="auto">${h(message.content)}</p>`;
    if (!on() || !value || value.text===message.content) return original;
    const source=languageName(value.language);
    return `<p dir="auto" lang="${reader.value}">${h(value.text)}</p>
      <details class="chat-original"><summary>Ver original${source?' · '+h(source):''}</summary>${original}</details>`;
  }
  function controls(busy,allowed) {
    toggle.disabled=customer.disabled=reader.disabled=busy;
    const button=$('.channel-controls form button');
    const label=!on() ? 'Enviar' : preparing ? 'Traduciendo…' : outgoing ? 'Enviar en '+languageName(target()).toLowerCase() : 'Traducir respuesta';
    if (button.textContent.trim()!==label) button.innerHTML=`${icon(on()&&!outgoing?'web':'send')} ${h(label)}`;
    button.disabled=!allowed || busy || !draft.value.trim() || (on() && (preparing || translating || !ready || !target()));
    draft.placeholder=on()?'Escribe tu respuesta y revisa la traducción…':'Escribe tu respuesta para el chat web…';
    if (allowed && on() && ready && !target()) progress.textContent='Elige el idioma del cliente para responder.';
  }
  async function prepare() {
    if (!on() || !ready || !target() || preparing || !current.mine) return;
    const ticket=++draftGeneration;
    const code=target();
    preparing=true;
    refresh(false);
    try {
      const {text}=await post({target:code,draft:draft.value.trim()});
      if (ticket!==draftGeneration || !root.isConnected) return;
      if (!text?.trim()) throw Error('La vista previa está vacía. Vuelve a intentarlo.');
      outgoing=text;
      preview.innerHTML=`<b>Vista previa · ${h(languageName(code))}</b><p dir="auto" lang="${h(code)}">${h(text)}</p>`;
      preview.hidden=false;
    } catch(error) {
      if (ticket===draftGeneration && root.isConnected) {
        preview.textContent=error.message;
        preview.hidden=false;
      }
    } finally {
      if (ticket===draftGeneration && root.isConnected) {
        preparing=false;
        refresh(false);
      }
    }
  }
  toggle.addEventListener('click',()=>{
    if (on()) enabled.delete(current.id); else enabled.add(current.id);
    translate();
  });
  reader.addEventListener('change',()=>{enabled.add(current.id);translate();});
  customer.addEventListener('change',()=>{
    resetDraft();
    if (!on()) {enabled.add(current.id);translate();}
    else {
      if (ready && target()) progress.textContent='';
      refresh(false);
    }
  });
  progress.addEventListener('click',event=>{if (event.target.closest('[data-retry]')) translate();});
  return {
    sync,controls,renderMessage,resetDraft,prepare,
    get outgoing(){return on()?outgoing:draft.value.trim();},
    label(chat){return languageName(detected.get(chat.id)||scriptHint(chat.preview));},
    preview(chat){return current?.id===chat.id && ready ? translated.at(-1)?.text : null;}
  };
}
