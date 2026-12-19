import { createHash } from 'node:crypto';
import { StudioError } from '../model.mjs';
import { stages } from './public/stages.js';

export function salesAccess(permissions) {
  const followups = permissions?.etapel_followups;
  return permissions?.etapel_submissions?.read?.access === 'full' &&
    ['read','create','update'].every(action => followups?.[action]?.access === 'full');
}

export function crmLink(value) {
  const base = 'https://crm.o7digitalgroup.com/';
  try {
    const url = new URL(value || base);
    if (url.origin === new URL(base).origin && !url.password && !url.username) return url.href;
  } catch {}
  return base;
}

export function oliviaReader(url, ca) {
  let pool;
  return async () => {
    if (!url || !ca) throw Error('Olivia unavailable');
    const { Pool } = await import('pg');
    if (!pool) {
      pool = new Pool({connectionString:url, ssl:{ca}, max:2, connectionTimeoutMillis:6000, statement_timeout:8000});
      pool.on('error', () => console.error('Olivia connection closed'));
    }
    return (await pool.query('SELECT * FROM etapel_studio.inbox ORDER BY "receivedAt" DESC')).rows;
  };
}

// Only the Etapel form is allowed. A failed page must not become a partial
// successful result, or previously loaded leads would disappear silently.
export async function readFormspree(key, fetcher = fetch) {
  const submissions = [], signal = AbortSignal.timeout(20000);
  let lastPage;
  for (;;) {
    const url = new URL('https://formspree.io/api/0/forms/xeewlkng/submissions');
    url.search = new URLSearchParams({limit:'100',offset:String(submissions.length),order:'asc',spam:'false'});
    const r = await fetcher(url, {headers:{Authorization:'Basic ' + Buffer.from(':' + key).toString('base64')},redirect:'error',signal});
    if (!r.ok) throw Error('Formspree unavailable');
    const page = (await r.json()).submissions;
    if (!Array.isArray(page)) throw Error('Unexpected Formspree response');
    if (!page.length) return submissions;
    const fingerprint = hash(JSON.stringify(page));
    if (lastPage === fingerprint) throw Error('Formspree returned a repeated page');
    lastPage = fingerprint;
    submissions.push(...page);
  }
}

export function formspreeReader(key) {
  let cache, pending, expires = 0;
  return async () => {
    if (!key) return {status:'pending',items:[]};
    if (Date.now() >= expires) {
      pending ??= readFormspree(key).then(items => {
        cache = items;
        expires = Date.now() + 60000;
      }).finally(() => { pending = null; });
      try { await pending; }
      catch { return {status:cache ? 'stale' : 'error',items:cache || []}; }
    }
    return {status:'ready',items:cache};
  };
}

const trim = value => typeof value === 'string' ? value.trim() : '';
const hash = text => createHash('sha256').update(text).digest('hex');
const keys = {
  perfil:'Perfil', estado:'Estado', necesidad:'Necesidad', tema:'Tema', producto:'Producto',
  marca_cabina:'Marca de cabina', modelo_cabina:'Modelo de cabina', mantenimiento:'Mantenimiento',
  fotos_cabina:'Fotos de cabina', modelo_sata:'Modelo SATA', referencia_sata:'Referencia SATA',
  cantidad:'Cantidad', numero_de_serie_sata:'Serie', detalles_refaccion:'Refacción', conversacion:'Conversación'
};
function formEvent(data, at, source) {
  const email = trim(data.email || data._replyto || data.correo);
  const subject = trim(data.origen || data.tema || data.producto || data.necesidad || data._subject || data.subject) || 'Contacto';
  const details = Object.entries(keys).flatMap(([k,label]) => trim(data[k]) ? [[label,trim(data[k])]] : []);
  return {
    source, at, email, subject, details,
    name: [trim(data.nombre || data.name),trim(data.apellidos)].filter(Boolean).join(' '),
    phone:trim(data.telefono || data.phone), company:trim(data.empresa || data.company),
    method:trim(data.medio_de_contacto), page:trim(data.pagina).split(/[?#]/)[0], language:trim(data.idioma),
    messages:[{role:'visitor', content:trim(data.mensaje || data.message) || subject,at}]
  };
}

function chatEvent(chat) {
  const messages = (chat.messages || []).filter(m => ['visitor','ai','operator'].includes(m.role))
    .map(({role, content, at}) => ({role,content,at}));
  return {
    source:'olivia',chatId:chat.id,at:chat.receivedAt,subject:trim(chat.need) || messages.findLast(m => m.role === 'visitor')?.content || 'Conversación',
    name:trim(chat.name),email:trim(chat.email),phone:trim(chat.phone),method:trim(chat.method),
    page:trim(chat.page),language:trim(chat.language),status:chat.status,details:[],messages
  };
}

// One entry per request in Inbox, one card per identifiable contact in CRM.
// An anonymous conversation stays separate until an advisor starts tracking it.
export function salesData(chats, web, submissions, followups) {
  const people = new Map(), tracking = new Map(followups.map(row => [row.id,row]));
  function add(event, originId) {
    const phone = event.phone.replace(/\D/g,'');
    const identity = event.email ? 'email:' + event.email.toLowerCase() : phone.length >= 7 ? 'phone:' + phone : originId;
    const id = hash(identity);
    if (!people.has(id)) people.set(id, {id,events:[]});
    const person = people.get(id);
    // Keep notes if a previously anonymous visitor leaves contact details.
    const original = hash(originId);
    if (!tracking.has(person.id) && tracking.has(original)) person.id = original;
    person.events.push(event);
  }
  for (const chat of chats) add(chatEvent(chat),'chat:' + chat.id);
  const receipts = new Map(web.map(row => [row.id,row]));
  for (const data of submissions) {
    const copy = receipts.get(data.etapel_id);
    const match = copy && trim(copy.payload.email).toLowerCase() === trim(data.email).toLowerCase();
    if (match) receipts.delete(data.etapel_id);
    const date = trim(data._date);
    const at = date && !/(Z|[+-]\d\d:?\d\d)$/i.test(date) ? date + 'Z' : date;
    const item = formEvent(match ? {...copy.payload,...data} : data, at, 'formspree');
    add(item,'form:' + JSON.stringify(item));
  }
  for (const {id,payload,received_at} of receipts.values()) add(formEvent(payload,received_at,'web'),'web:' + id);
  const newest = (a,b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0);
  const leads = [];
  for (const {id,events} of people.values()) {
    events.sort(newest);
    const row = tracking.get(id);
    const contact = field => events.find(e => e[field])?.[field] || '';
    const email = contact('email'), phone = contact('phone');
    const name = events.find(e => e.name && e.name !== 'Visitante Etapel')?.name || email || phone || 'Visitante ' + id.slice(0,5).toUpperCase();
    leads.push({
      id, name, email, phone, company:contact('company'), at:events[0].at, events,
      isLead:Boolean(email || phone || row || events.some(e => e.source !== 'olivia')),
      stage:stages.some(([code]) => code === row?.stage) ? row.stage : 'new',
      advisor_id:row?.advisor_id || '', owner:row?.owner || '', notes:row?.notes || '', next_contact:row?.next_contact || '', revision:row?.revision || 0
    });
  }
  return leads.sort(newest);
}

export function followup(input) {
  const validString = (value, max) => typeof value === 'string' && value.length <= max;
  const bad = () => { throw new StudioError(400,'Revisa los datos de seguimiento.'); };
  if (!input || Object.keys(input).some(k => !['revision','stage','notes','owner','next_contact'].includes(k))) bad();
  const {stage, owner, notes, next_contact, revision} = input;
  if (!stages.some(([code]) => code === stage) || !validString(owner,100) || !validString(notes,4000) ||
      !validString(next_contact,10) || !Number.isSafeInteger(revision) || revision < 0) bad();
  if (next_contact && (!/^\d{4}-\d{2}-\d{2}$/.test(next_contact) || !Number.isFinite(Date.parse(next_contact)) ||
      new Date(next_contact).toISOString().slice(0,10) !== next_contact)) bad();
  return {stage,owner:owner.trim(),notes:notes.trim(),next_contact,revision:revision+1};
}
