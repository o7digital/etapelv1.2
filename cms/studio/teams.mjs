import { randomUUID } from 'node:crypto';
import { StudioError } from '../model.mjs';

import { seats } from './public/team-pricing.js';
export { seats };

export function teamsPlan(mode,price) {
  if (mode==='trial') return {mode:'available',limit:seats,monthlyMXN:null,locked:true};
  if (!['preview','active'].includes(mode)) return null;
  const approved = mode==='active' && /^[1-9]\d{0,6}$/.test(String(price));
  return {limit:seats,mode:approved?'active':'preview',monthlyMXN:approved?Number(price):null};
}

export function managesTeam(permissions) {
  return ['read','create','update'].every(action=>permissions?.etapel_advisors?.[action]?.access==='full');
}

const clean = field => typeof field==='string' ? field.trim().replace(/\s+/g,' ') : '';
export function advisorChange(input,id,rows,limit=seats) {
  const existing=id ? rows.find(row=>row.id===id) : null;
  if (id && !existing) throw new StudioError(404,'No se encontró al asesor.');
  if (!input || Object.keys(input).some(k=>!['name','email','area','active','revision'].includes(k)) ||
      typeof input.active!=='boolean' || typeof input.area!=='string' || !Number.isSafeInteger(input.revision))
    throw new StudioError(400,'Revisa los datos del asesor.');
  if ((existing?.revision || 0)!==input.revision) throw new StudioError(409,'El asesor cambió. Actualiza la lista y vuelve a intentarlo.');
  const name=clean(input.name),email=clean(input.email).toLowerCase(),area=clean(input.area);
  if (!name || name.length>100 || area.length>100 || email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new StudioError(400,'Escribe el nombre y un correo válido.');
  if (rows.some(m=>m.id!==id && m.email.toLowerCase()===email))
    throw new StudioError(409,'Este correo ya pertenece a un asesor del equipo.');
  // The unique slot also protects the final seat against simultaneous creates.
  if (input.active && !existing?.slot && rows.filter(m=>m.slot).length>=limit)
    throw new StudioError(409,`Tu plan admite ${limit} asesores. Pausa uno antes de activar otro.`);
  const slot=input.active ? existing?.slot || Array.from({length:seats},(_,i)=>i+1).find(n=>!rows.some(m=>m.slot===n)) : null;
  if (input.active && !slot) throw new StudioError(409,'Ya tienes 15 asesores disponibles. Pausa uno antes de activar otro.');
  return {...(!existing && {id:randomUUID()}),name,email,area,slot,revision:input.revision+1};
}

export function directory(plan,rows) {
  const members=rows.map(({id,name,email,area,slot,revision})=>({id,name,email,area:area||'',active:Boolean(slot),revision}));
  return {...plan,members:members.sort((a,b)=>Number(b.active)-Number(a.active)||a.name.localeCompare(b.name,'es'))};
}

export function assignment(input,lead,team) {
  if (input.advisor_id===undefined) {
    if ((lead.advisor_id || team) && input.owner!==lead.owner)
      throw new StudioError(409,'Actualiza la ficha y selecciona un asesor del equipo.');
    return {};
  }
  if (!team) throw new StudioError(403,'No tienes acceso a las asignaciones de Teams.');
  if (team.locked) {
    if ((input.advisor_id||'')!==(lead.advisor_id||'') || input.owner!==lead.owner)
      throw new StudioError(403,'Activa Teams para cambiar la asignación.');
    return {};
  }
  if (input.advisor_id==='') return {advisor_id:null,owner:''};
  const advisor=team.members.find(row=>row.id===input.advisor_id);
  if (!advisor || (!advisor.active && lead.advisor_id!==advisor.id))
    throw new StudioError(409,'El asesor no está disponible. Selecciona otro.');
  return {advisor_id:advisor.id,owner:advisor.name};
}
