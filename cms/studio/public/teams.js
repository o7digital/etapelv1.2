export function advisorField(team,lead,h,preselect) {
  const assigned=preselect ?? lead.advisor_id;
  return `<label>Responsable<select name="advisor_id" aria-label="Responsable">
    <option value="">Sin asignar</option>
    ${!assigned && lead.owner && !lead.advisor_id && preselect===undefined ? `<option value="legacy" selected>${h(lead.owner)} · Anterior</option>` : ''}
    ${team.members.filter(m=>m.active || m.id===lead.advisor_id).map(m=>`<option value="${h(m.id)}" ${assigned===m.id?'selected':''}>
      ${h(m.name)}${m.active?'':' · En pausa'} · ${h(m.area||m.email)}</option>`).join('')}
    </select></label>`;
}

export function assignLead(parent,{team,leads,advisor,request,notify,h,icon,done,fromChat=false}) {
  const modal=document.createElement('dialog');
  modal.className='team-modal';
  modal.setAttribute('aria-label','Asignar lead');
  const $=selector=>modal.querySelector(selector);
  modal.innerHTML=`<form>
    <header><h2>Asignar lead</h2><button class="icon-button" type="button" data-cancel aria-label="Cerrar">${icon('close')}</button></header>
    <label>${fromChat?'Conversación':'Lead'}<select name="lead" ${fromChat?'disabled':''}>
      ${leads.map(row=>`<option value="${h(row.id)}">${h(row.name)} · ${h(row.owner||'Sin asignar')}</option>`).join('')}
    </select></label>
    <div data-responsible></div>
    <p>${fromChat?'Se guardará el seguimiento en CRM. Olivia conserva su estado actual.':'La asignación se aplica al contacto y a sus conversaciones.'}</p>
    <p class="error" role="alert"></p>
    <footer><button class="button quiet" type="button" data-cancel>Cancelar</button>
      <button class="button primary" type="submit">Guardar asignación</button></footer>
  </form>`;
  parent.append(modal);
  let selected,saving=false;
  function select() {
    selected=leads.find(row=>row.id===$('[name=lead]').value);
    $('[data-responsible]').innerHTML=advisorField(team,selected,h,advisor);
  }
  select();
  $('[name=lead]').onchange=select;
  modal.oncancel=event=>{if(saving)event.preventDefault();};
  modal.onclose=()=>modal.remove();
  modal.onclick=event=>{
    event.stopPropagation();
    if (event.target.closest('[data-cancel]') && !saving) modal.close();
  };
  $('form').onsubmit=async event=>{
    event.preventDefault();
    if (saving) return;
    const advisor_id=$('[name=advisor_id]').value;
    if (advisor_id==='legacy' || (!advisor_id && !selected.owner)) {
      $('.error').textContent=team.members.some(m=>m.active)?'Selecciona un asesor.':'Agrega un asesor disponible en Asesores · Teams.';
      return;
    }
    const {id,stage,owner,notes,next_contact,revision}=selected;
    saving=true;
    $('form').inert=true;
    try {
      const values=await request('/api/sales/'+id,{method:'PATCH',body:JSON.stringify({advisor_id,revision,stage,owner,notes,next_contact})});
      if (!modal.isConnected) return;
      Object.assign(selected,values,{isLead:true});
      modal.close();
      done?.(selected);
      notify(values.owner?'Lead asignado a '+values.owner+'.':'Asignación retirada.');
    } catch(error) { $('.error').textContent=error.message; }
    finally { saving=false; $('form').inert=false; }
  };
  modal.showModal();
}

export function mountTeam(parent,{request,notify,h,icon}) {
  const root=document.createElement('section');
  root.className='sales teams';
  parent.replaceChildren(root);
  const $=selector=>root.querySelector(selector);
  let team,leads,saving=false,dirty=false;
  root.innerHTML=`<header class="page-heading"><div><h1>Asesores</h1><p>Organiza tu equipo y distribuye los leads de Etapel.</p></div>
    <div class="sales-actions">
      <button class="button quiet" data-refresh aria-label="Actualizar equipo">${icon('refresh')}</button>
      <button class="button quiet" disabled data-assign>Asignar lead</button>
      <button class="button primary" disabled data-new>${icon('plus')} Nuevo asesor</button>
    </div></header>
    <div class="sales-status" role="status"></div>
    <div data-roster><div class="loading-state"><span class="loader"></span></div></div>
    <dialog class="team-modal" aria-labelledby="team-title"></dialog>`;
  const editor=$('dialog');
  const initials=name=>name.split(' ').slice(0,2).map(w=>w[0]).join('').toUpperCase();
  const opened=lead=>!['won','lost'].includes(lead.stage);
  function draw() {
    const count=team.members.filter(m=>m.active).length, unassigned=leads.filter(row=>!row.owner && opened(row));
    $('[data-new]').disabled=count>=team.limit;
    $('[data-assign]').disabled=!leads.length || !count;
    const status=team.mode==='active' ? 'Activo' : 'En preparación';
    $('[data-roster]').innerHTML=`<article class="team-summary">
      <div><div class="team-plan">${icon('teams')} Teams <span>${status}</span></div>
      <p>${team.mode==='active' ? `${team.monthlyMXN.toLocaleString('es-MX')} MXN al mes por el equipo` : 'Configura al equipo y asigna leads sin activar ningún cobro.'}</p></div>
      <div class="team-places"><strong>${count} / ${team.limit}</strong> asesores activos
      <div aria-hidden="true">${Array.from({length:team.limit},(_,i)=>`<i class="${i<count?'filled':''}"></i>`).join('')}</div></div>
      <div class="team-remaining"><strong>${unassigned.length}</strong> leads abiertos sin asignar</div>
    </article>
    <div class="panel team-list"><header><h2>Mi equipo</h2><span>${team.members.length} ${team.members.length===1?'asesor':'asesores'}</span></header>
      ${team.members.length?team.members.map((m,i)=>{
        const assigned=leads.filter(lead=>lead.advisor_id===m.id);
        return `<article class="team-row">
          <div class="sales-person"><span class="sales-avatar color-${i%6}">${h(initials(m.name))}</span>
          <span><b>${h(m.name)}</b><small>${h(m.email)}</small></span></div>
          <div class="team-area">${h(m.area||'Sin zona definida')}</div>
          <span class="sales-tag ${m.active?'tone-won':'tone-proposal'}">${m.active?'Disponible':'En pausa'}</span>
          <div class="team-count"><b>${assigned.filter(opened).length} en proceso</b><small>${assigned.length} en total</small></div>
          <div class="team-buttons">
            <button class="button quiet" data-assign="${h(m.id)}" ${!m.active || !leads.length?'disabled':''}>Asignar lead</button>
            <button class="icon-button" aria-label="Editar a ${h(m.name)}" data-member="${h(m.id)}">${icon('edit')}</button>
          </div></article>`;
      }).join(''):`<div class="team-empty"><span>${icon('teams')}</span><h2>Agrega a tu primer asesor</h2>
        <p>Guarda su nombre, correo y zona para asignarle leads desde el CRM, Inbox u Olivia.</p>
        <button class="button primary" data-new>${icon('plus')} Nuevo asesor</button></div>`}
    </div>`;
  }
  async function load(){
    $('[data-refresh]').disabled=true;
    try {
      const data=await request('/api/sales');
      if (!root.isConnected) return;
      if (!data.team) throw Error('No tienes acceso al equipo.');
      team=data.team;
      leads=data.leads.filter(l=>l.isLead).sort((a,b)=>Number(Boolean(a.owner))-Number(Boolean(b.owner)));
      $('.sales-status').textContent=data.olivia?'':'Olivia no está disponible. La lista de leads puede estar incompleta.';
      draw();
    } catch(error) {
      if (!team) $('[data-roster]').replaceChildren();
      $('.sales-status').textContent=error.message;
    } finally { $('[data-refresh]').disabled=false; }
  }
  function edit(member={}) {
    dirty=false;
    editor.innerHTML=`<form>
      <header><h2 id="team-title">${member.id?'Editar asesor':'Nuevo asesor'}</h2>
        <button class="icon-button" type="button" data-close aria-label="Cerrar">${icon('close')}</button></header>
      <label>Nombre completo<input required name="name" maxlength="100" value="${h(member.name)}" autocomplete="off" autofocus></label>
      <label>Correo de trabajo<input type="email" required name="email" maxlength="254" value="${h(member.email)}" autocomplete="off"></label>
      <label>Zona o especialidad (opcional)<input name="area" maxlength="100" value="${h(member.area)}" placeholder="Ej. Monterrey · Cabinas"></label>
      <label class="team-toggle"><input type="checkbox" name="active" ${member.active===false?'':'checked'}>Disponible para nuevas asignaciones</label>
      <p>${member.id?'Al ponerlo en pausa conserva sus leads actuales.':'Se creará una ficha interna. No se enviará una invitación.'}</p>
      <p class="error" role="alert"></p>
      <footer><button type="button" data-close class="button quiet">Cancelar</button>
        <button type="submit" class="button primary">${member.id?'Guardar cambios':'Crear asesor'}</button></footer>
    </form>`;
    editor.querySelector('form').onsubmit=async event=>{
      event.preventDefault();
      if (saving) return;
      const form=event.target, fields=Object.fromEntries(new FormData(form));
      saving=true;
      form.inert=true;
      try {
        team=await request('/api/sales/team'+(member.id?'/'+member.id:''),{
          method:member.id?'PATCH':'POST',
          body:JSON.stringify({...fields,active:fields.active==='on',revision:member.revision||0})
        });
        if (!root.isConnected) return;
        for(const lead of leads) lead.owner=team.members.find(m=>m.id===lead.advisor_id)?.name||lead.owner;
        dirty=false;
        editor.close();
        draw();
        notify(member.id?'Asesor actualizado.':'Asesor agregado.');
      } catch(error) {editor.querySelector('.error').textContent=error.message;}
      finally {saving=false;form.inert=false;}
    };
    editor.showModal();
  }
  function close() {
    if (saving || dirty && !confirm('¿Descartar los cambios del asesor?')) return;
    dirty=false; editor.close();
  }
  editor.oninput=()=>{dirty=true;};
  editor.oncancel=event=>{event.preventDefault();close();};
  root.onclick=event=>{
    const button=event.target.closest('button');
    if(!button || saving) return;
    const data=button.dataset;
    if ('refresh' in data) return load();
    if ('new' in data) return edit();
    if ('close' in data) return close();
    if ('member' in data) return edit(team.members.find(m=>m.id===data.member));
    if ('assign' in data) assignLead(root,{team,leads,advisor:data.assign||undefined,request,notify,h,icon,done:draw});
  };
  load();
  return {get dirty(){return dirty||saving;},destroy(){root.querySelectorAll('dialog').forEach(d=>d.close());root.remove();}};
}
