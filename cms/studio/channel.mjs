import { createHash } from 'node:crypto';
import { StudioError } from '../model.mjs';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const invalid = () => { throw new StudioError(400,'Revisa la conversación y el mensaje.'); };

export function operatorAction(input) {
  const action = input?.action;
  if (!['manual','ai','reply'].includes(action)) invalid();
  if (action !== 'reply') {
    if (Object.keys(input).length !== 1) invalid();
    return [action,null,null];
  }
  if (Object.keys(input).length !== 3 || typeof input.content !== 'string' ||
      !input.content.trim() || input.content.length > 4000 || input.content.includes('\0') ||
      typeof input.requestId !== 'string' || !uuid.test(input.requestId)) invalid();
  return [action,input.content.trim(),input.requestId];
}

export function channelManager(url, ca, users, database) {
  const operators = new Set((users || '').split(',').map(id=>id.trim()).filter(id=>uuid.test(id)));
  let pool = database;
  async function query(sql, params) {
    try {
      if (!pool) {
        if (!url || !ca) throw Error('Missing operator connection');
        const { Pool } = await import('pg');
        pool = new Pool({connectionString:url,ssl:{ca},max:2,connectionTimeoutMillis:5000,statement_timeout:6500});
        pool.on('error',()=>console.error('Channel Manager connection closed'));
      }
      return (await pool.query(sql,params)).rows;
    } catch {
      throw new StudioError(503,'No se pudo conectar con Olivia. Vuelve a intentarlo.');
    }
  }
  return {
    async read(actor,id) {
      if (id !== null && !uuid.test(id)) invalid();
      // Only the selected transcript travels to the browser. Never send the
      // assigned operator, internal messages or widget credentials.
      const rows = await query(`SELECT id,name,phone,email,language,page,status,"receivedAt",preview,
        COALESCE(advisor = $2,false) AS mine,
        CASE WHEN id = COALESCE($1::uuid,(SELECT id FROM etapel_studio.web_chats
          ORDER BY "receivedAt" DESC,id LIMIT 1)) THEN COALESCE(messages,'[]'::jsonb) END AS messages
        FROM etapel_studio.web_chats ORDER BY "receivedAt" DESC,id`,[id,'studio:'+actor]);
      if (id && !rows.some(row=>row.id===id)) throw new StudioError(404,'Esta conversación ya no está disponible.');
      const chats = rows.map(row => {
        const short = createHash('sha256').update('chat:'+row.id).digest('hex').slice(0,5).toUpperCase();
        const name = row.name && row.name!=='Visitante Etapel' ? row.name : row.email || row.phone || 'Visitante '+short;
        return {...row,name};
      });
      return {chats, canOperate:operators.has(actor)};
    },
    async write(actor,id,input) {
      if (!operators.has(actor)) throw new StudioError(403,'Tu cuenta no tiene permiso para responder en Olivia.');
      if (!uuid.test(id)) invalid();
      const values = operatorAction(input);
      const [result] = await query('SELECT etapel_studio.operate($1,$2,$3,$4,$5) AS status',[id,actor,...values]);
      if (result.status === 'missing') throw new StudioError(404,'No se encontró el chat de Etapel.');
      if (result.status === 'busy') throw new StudioError(409,'El control del chat cambió. Revisa quién lo atiende antes de responder.');
      if (result.status !== 'ok') invalid();
      return {ok:true};
    }
  };
}
