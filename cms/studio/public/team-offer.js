import { tiers, quote, seats } from './team-pricing.js';

const money=n=>'$'+n.toLocaleString('es-MX');
const date=value=>new Intl.DateTimeFormat('es-MX',{timeZone:'America/Mexico_City',dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
export function statusLabel(team) {
  return {available:'15 días gratis',expired:'Prueba finalizada',pending:'Pago en revisión',
    trial:team.remaining===1?'Último día de prueba':team.remaining+' días de prueba restantes',
    active:'Activo',unavailable:'Sin conexión',preview:'En preparación'}[team.mode];
}
export function description(team) {
  if(team.mode==='trial')return 'Tu prueba termina el '+date(team.endsAt)+' (CDMX). Sin cobro automático.';
  if(team.mode==='active')return money(team.monthlyMXN)+' MXN al mes'+(team.endsAt?' · '+(team.renewing?'Renovación':'Acceso hasta el')+' '+date(team.endsAt):'');
  if(team.mode==='unavailable')return 'No pudimos verificar tu plan. Actualiza para volver a intentarlo.';
  if(team.locked)return 'El historial de tus leads y las asignaciones se conservan.';
  return 'Configura al equipo y asigna leads sin activar ningún cobro.';
}
export function offer(team,active,unassigned,icon) {
  if (!('locked' in team) || team.mode==='unavailable') return '';
  const fresh=team.mode==='available';
  const count=team.mode==='active'?team.limit:seats;
  const minimum=Math.max(1,active);
  return `<details class="team-offer" ${team.locked?'open':''}>
    <summary>${icon('teams')} Pulse CRM · Plan Teams <span>Ver tarifas</span></summary>
    <div class="offer-grid">
      <section class="offer-story">
        <div class="offer-label"><i></i> PULSE CRM &nbsp; / &nbsp; TEAMS</div>
        <h2>${fresh?'Cada lead en<br>buenas manos.':'Tu equipo, a tu medida.'}</h2>
        <p>${unassigned?`Tienes <strong>${unassigned} ${unassigned===1?'lead pendiente':'leads pendientes'}</strong> de asignar. `:''}Elige a tu asesor por zona y carga de trabajo, desde tu celular o computadora.</p>
        <div class="offer-benefits"><span>${icon('teams')} Hasta 15 asesores y una cuenta de gestión incluida</span>
        <span>${icon('crm')} Asignación desde Resumen, CRM y Olivia</span></div>
        ${fresh?`<button class="button" data-start>Probar Teams 15 días gratis ${icon('forward')}</button>
          <small>Sin tarjeta · Sin cobros automáticos</small>`:
          `<b>${statusLabel(team)}</b><small>${description(team)}</small>`}
      </section>
      <section class="offer-rates">
        <div class="offer-head"><h3>Tu mensualidad</h3><small>MXN / mes</small></div>
        <div class="offer-head"><output data-total aria-live="polite"></output><label>Asesores
          <select aria-label="Número de asesores" data-seats>${Array.from({length:seats},(_,i)=>`<option ${i+1===count?'selected':''} ${i+1<minimum?'disabled':''}>${i+1}</option>`).join('')}</select></label>
        </div>
        <div class="offer-head"><span data-formula></span><b data-saving></b></div>
        <table aria-label="Tarifas por volumen"><thead><tr><th>Asesores</th><th>Por asesor</th><th>Equipo al mes</th></tr></thead>
        <tbody>${tiers.map(t=>`<tr data-rate="${t.rate}"><th scope="row">${t.min===t.max?t.max:t.min+' a '+t.max}</th><td>${money(t.rate)}</td>
          <td>${t.min===t.max?'':money(t.min*t.rate)+' – '}${money(t.max*t.rate)}</td></tr>`).join('')}</tbody></table>
        <p>La tarifa del grupo aplica a todas las plazas contratadas. Precios en MXN antes de impuestos.</p>
        ${team.checkout?`<button class="button primary" data-pay>Continuar al pago ${icon('arrow')}</button>`:
          team.mode==='expired'?'<p>El pago en línea aún no está disponible. Tu prueba terminó sin cargos.</p>':
          team.mode==='trial'?'<p>Al finalizar podrás decidir si quieres continuar.</p>':''}
      </section>
    </div></details>`;
}
export function refreshQuote(root) {
  const select=root.querySelector('[data-seats]');
  if(!select) return;
  const {count,rate,total}=quote(Number(select.value));
  root.querySelector('[data-total]').textContent=money(total);
  root.querySelector('[data-formula]').textContent=count+' × '+money(rate)+' MXN';
  root.querySelector('[data-saving]').textContent=rate<tiers[0].rate?'Ahorras '+money(count*(tiers[0].rate-rate))+' vs. tarifa base':'Tarifa base';
  for(const tr of root.querySelectorAll('[data-rate]'))tr.classList.toggle('tier-chosen',Number(tr.dataset.rate)===rate);
  select.onchange=()=>refreshQuote(root);
}
export function confirmPlan(editor,trial,count,icon,submit) {
  const {rate,total}=quote(count);
  editor.innerHTML=`<form><header><h2 id="team-title">${trial?'15 días para tu equipo':'Confirmar mensualidad'}</h2>
    <button class="icon-button" type="button" data-close aria-label="Cerrar">${icon('close')}</button></header>
    ${trial?`<p>La prueba de Etapel empieza al confirmar. Incluye hasta 15 asesores y se puede activar una sola vez para toda la empresa.</p>
      <p>No necesitas tarjeta. Al terminar, las asignaciones se pausarán y conservarás tu historial. Solo pagarás si decides contratar.</p>`:
      `<p>${count} × ${money(rate)} MXN por asesor. Total mensual de <strong>${money(total)} MXN</strong> antes de impuestos. La suscripción se renueva cada mes hasta que la canceles.</p>
      <p>Verifica el total y confirma el pago en Stripe.</p>`}
    <p class="error" role="alert"></p><footer><button type="button" class="button quiet" data-close>Cancelar</button>
      <button class="button primary" type="submit">${trial?'Iniciar prueba gratis':'Ir a Stripe'}</button></footer></form>`;
  editor.querySelector('form').onsubmit=event=>{event.preventDefault();submit(trial,count);};
  editor.showModal();
}
