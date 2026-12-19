import { teamBilling } from './team-billing.mjs';
import http from 'node:http';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { collections, contentHash, validateRecord, StudioError } from '../model.mjs';
import { pageContext, translationHash, translatePage, approvalWrites } from '../translations.mjs';
import { salesAccess, crmLink, oliviaReader, formspreeReader, salesData, followup } from './sales.mjs';
import { chatTranslator } from './chat-translation.mjs';
import { teamsPlan, managesTeam, directory, advisorChange, assignment } from './teams.mjs';
import { channelManager } from './channel.mjs';
import { previewPath, previewDocument } from './preview.mjs';

export function createStudioServer(options = {}) {
  const config = { cms: process.env.DIRECTUS_URL, secret: process.env.STUDIO_SESSION_SECRET, origin: process.env.STUDIO_ORIGIN, site: process.env.STUDIO_SITE_URL || 'https://etapelv1-2.vercel.app', hook: process.env.VERCEL_DEPLOY_HOOK, translationKey:process.env.OPENAI_API_KEY, translationModel:process.env.TRANSLATION_MODEL || 'gpt-5.4-mini', translationEndpoint:'https://api.openai.com/v1/responses', secure: process.env.NODE_ENV === 'production', ...options };
  if (!config.cms || !config.secret || config.secret.length < 32) throw new Error('Configure Directus and a strong session secret.');
  const olivia = options.olivia || oliviaReader(process.env.OLIVIA_INBOX_URL, process.env.OLIVIA_INBOX_CA);
  const channel = options.channel || channelManager(process.env.OLIVIA_OPERATOR_URL, process.env.OLIVIA_INBOX_CA, process.env.OLIVIA_OPERATOR_IDS);
  const translateChat = chatTranslator({key:config.translationKey,model:config.translationModel,endpoint:config.translationEndpoint});
  const formspree = options.formspree || formspreeReader(process.env.FORMSPREE_READ_KEY);
  const plan = teamsPlan(options.teamsMode ?? process.env.STUDIO_TEAMS_MODE, options.teamsPrice ?? process.env.STUDIO_TEAMS_PRICE_MXN);
  const billing=plan?.mode==='available' ? options.billing || teamBilling() : null;
  async function currentPlan() {
    if (!billing) return plan;
    try { return await billing.current(); }
    catch { return {...plan,mode:'unavailable'}; }
  }
  const crm = crmLink(process.env.STUDIO_CRM_URL);
  const encryptionKey = createHash('sha256').update(config.secret).digest();
  const attempts = new Map();
  let queue = Promise.resolve(), lastPublish = 0;
  const writes = work => { const job = queue.then(work); queue = job.catch(() => {}); return job; };
  function seal(value) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);
    const bytes = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString('base64url');
  }
  function session(req) {
    try {
      const cookie = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('etapel_studio='))?.slice(14);
      if (!cookie || cookie.length > 5000) return null;
      const data = Buffer.from(cookie, 'base64url');
      const decipher = createDecipheriv('aes-256-gcm', encryptionKey, data.subarray(0, 12));
      decipher.setAuthTag(data.subarray(12, 28));
      const value = JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString());
      return value.until > Date.now() ? value : null;
    } catch { return null; }
  }
  function setSession(res, value) {
    const cookie = value ? seal(value) : '';
    if (cookie.length > 3800) throw new StudioError(500, 'No se pudo guardar la sesión.');
    res.setHeader('Set-Cookie', `etapel_studio=${cookie}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${value ? 7 * 86400 : 0}${config.secure ? '; Secure' : ''}`);
  }
  async function api(path, token, method = 'GET', data) {
    const form = data instanceof FormData;
    const response = await fetch(config.cms.replace(/\/$/, '') + path, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(data !== undefined && !form ? { 'Content-Type': 'application/json' } : {}) }, body: data === undefined ? undefined : form ? data : JSON.stringify(data), signal: AbortSignal.timeout(45000), redirect: 'error' });
    const payload = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) {
      if (path === '/auth/login' && response.status === 401)
        throw new StudioError(401, 'Correo o contraseña incorrectos. Si usas el autocompletado, revisa la contraseña guardada.');
      if (response.status === 401) throw new StudioError(401, 'Tu sesión ha terminado. Vuelve a entrar.');
      if (response.status === 403) throw new StudioError(403, 'Tu cuenta no tiene permiso para esta acción.');
      if (response.status === 429) throw new StudioError(429, 'Demasiadas solicitudes. Espera un momento antes de volver a intentar.');
      throw new StudioError(502, 'Directus no pudo completar la solicitud. Inténtalo de nuevo.');
    }
    return payload?.data;
  }
  async function auth(req, res) {
    const s = session(req);
    if (!s) throw new StudioError(401, 'Entra a tu Studio para continuar.');
    if (s.accessUntil < Date.now() + 15000) {
      const next = await api('/auth/refresh', null, 'POST', { refresh_token: s.refresh, mode: 'json' });
      s.access = next.access_token; s.refresh = next.refresh_token; s.accessUntil = Date.now() + next.expires;
      setSession(res, s);
    }
    // Recheck active identity: a revoked or disabled account cannot retain access.
    s.user = await api('/users/me?fields=id,email,first_name,last_name', s.access);
    return s;
  }
  async function bytes(req, limit = 262144) {
    if (Number(req.headers['content-length'] || 0) > limit) throw new StudioError(413, 'El archivo supera el tamaño permitido.');
    const chunks = []; let total = 0;
    for await (const chunk of req) { total += chunk.length; if (total > limit) throw new StudioError(413, 'El archivo supera el tamaño permitido.'); chunks.push(chunk); }
    return Buffer.concat(chunks);
  }
  async function body(req) { try { return JSON.parse((await bytes(req)).toString()); } catch (error) { if (error instanceof StudioError) throw error; throw new StudioError(400, 'Revisa el formulario.'); } }
  const send = (res, value, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); };
  async function all(collection, token) {
    const rows = [];
    for (let offset = 0; ; offset += 1000) {
      const page = await api(`/items/${collection}?limit=1000&offset=${offset}&sort=id`, token);
      if (!Array.isArray(page)) throw new StudioError(502, 'La respuesta del CMS no es válida.');
      rows.push(...page); if (page.length < 1000) break;
    }
    return rows;
  }
  async function loadContent(token) {
    return Object.fromEntries(await Promise.all(collections.map(async name => [name, await all(name, token)])));
  }
  async function salesSnapshot(token,manager) {
    const [chats, web, forms, tracking, advisors, access] = await Promise.all([
      olivia().catch(() => null), all('etapel_submissions',token), formspree(), all('etapel_followups',token),
      manager ? all('etapel_advisors',token) : null, manager ? currentPlan() : null
    ]);
    const team = advisors && directory(access,advisors);
    const leads = salesData(chats || [],web,forms.items,tracking);
    if (team) {
      const names = new Map(team.members.map(member=>[member.id,member.name]));
      const open=new Map();
      for (const lead of leads) {
        lead.owner = names.get(lead.advisor_id) || lead.owner;
        if (lead.advisor_id && !['won','lost'].includes(lead.stage)) open.set(lead.advisor_id,(open.get(lead.advisor_id)||0)+1);
      }
      for (const member of team.members) member.open=open.get(member.id)||0;
    }
    return {leads, team, olivia:chats !== null, formspree:forms.status, crm };
  }
  async function serve(req, res) {
    const url = new URL(req.url, 'http://studio.local'), path = url.pathname;
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data: ${new URL(config.site).origin}; connect-src 'self'; frame-src 'self' https://crm.o7digitalgroup.com; frame-ancestors 'none'; form-action 'self'; base-uri 'none'`);
    if (path === '/health' && req.method === 'GET') return send(res, { ok: true });
    if (path === '/api/config' && req.method === 'GET') return send(res, { site: config.site, publishReady: Boolean(config.hook), translationReady:Boolean(config.translationKey) });
    if (billing && path==='/api/teams/stripe' && req.method==='POST') {
      await billing.webhook(await bytes(req,1048576),req.headers['stripe-signature']);
      return send(res,{received:true});
    }
    if (path.startsWith('/api/')) {
      if (!['GET', 'POST', 'PATCH'].includes(req.method)) throw new StudioError(405, 'Método no permitido.');
      if (req.method !== 'GET' && req.headers.origin !== (config.origin || `http://${req.headers.host}`)) throw new StudioError(403, 'Origen de solicitud no permitido.');
      if (path === '/api/login' && req.method === 'POST') {
        const input = await body(req);
        if (typeof input?.email !== 'string' || !input.email.trim() || typeof input.password !== 'string' || !input.password || input.email.length > 200 || input.password.length > 300) throw new StudioError(400, 'Introduce tu correo y contraseña.');
        const email = input.email.trim().toLowerCase();
        const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0], key = ip + ':' + email;
        if (attempts.size > 2000) for (const [k, v] of attempts) if (v.until < Date.now()) attempts.delete(k);
        const previous = attempts.get(key), ipAttempt = attempts.get(ip);
        if ([previous, ipAttempt].some(a => a?.until > Date.now() && a.count >= 10)) throw new StudioError(429, 'Espera un minuto antes de volver a intentar.');
        for (const k of [key, ip]) { const prev = attempts.get(k); attempts.set(k, { count: prev?.until > Date.now() ? prev.count + 1 : 1, until: Date.now() + 60000 }); }
        const data = await api('/auth/login', null, 'POST', { email, password: input.password, mode: 'json' });
        await api('/users/me?fields=id', data.access_token);
        setSession(res, { access: data.access_token, refresh: data.refresh_token, accessUntil: Date.now() + data.expires, until: Date.now() + 7 * 86400000 });
        attempts.delete(key); return send(res, { ok: true });
      }
      if (path === '/api/logout' && req.method === 'POST') { const s = session(req); if (s?.refresh) await api('/auth/logout', null, 'POST', { refresh_token: s.refresh }).catch(() => {}); setSession(res, null); return send(res, { ok: true }); }
      const s = await auth(req, res);
      if (path === '/api/sales' || path.startsWith('/api/sales/')) {
        const permissions=await api('/permissions/me',s.access);
        const manager=Boolean(plan && managesTeam(permissions));
        if (!salesAccess(permissions)) throw new StudioError(403,'Tu cuenta no tiene acceso a los leads.');
        if (path === '/api/sales' && req.method === 'GET') return send(res,await salesSnapshot(s.access,manager));
        if (['/api/sales/team/trial','/api/sales/team/checkout'].includes(path) && req.method==='POST') {
          if (!manager || !billing) throw new StudioError(403,'Solo los responsables de Teams pueden gestionar el plan.');
          const input=await body(req);
          if (path.endsWith('/trial')) {
            if (input?.confirm!==true || Object.keys(input).length!==1) throw new StudioError(400,'Confirma el inicio de la prueba.');
            return writes(async()=>send(res,await billing.start(s.user.id)));
          }
          if (input?.confirm!==true || !Number.isInteger(input.seats) || Object.keys(input).length!==2)
            throw new StudioError(400,'Confirma las plazas antes de pagar.');
          return writes(async()=>{
            const members=await all('etapel_advisors',s.access);
            return send(res,await billing.checkout(s.user.id,input.seats,members.filter(m=>m.slot).length));
          });
        }
        const member=path.match(/^\/api\/sales\/team\/([a-f0-9-]{36})$/)?.[1];
        if ((path==='/api/sales/team' && req.method==='POST') || (member && req.method==='PATCH')) {
          if (!manager) throw new StudioError(403,'No tienes permiso para administrar el equipo.');
          const input=await body(req);
          return writes(async()=>{
            const access=await currentPlan();
            if (access.locked) throw new StudioError(403,'Activa Teams antes de modificar el equipo.');
            const rows=await all('etapel_advisors',s.access);
            const values=advisorChange(input,member,rows,access.limit);
            const route='/items/etapel_advisors'+(member?'/'+member:'');
            const saved=await api(route,s.access,member?'PATCH':'POST',values);
            return send(res,directory(access,[...rows.filter(row=>row.id!==member),saved]));
          });
        }
        if (path === '/api/sales/olivia' && req.method === 'GET')
          return send(res,await channel.read(s.user.id,url.searchParams.get('id')));
        const translateId = path.match(/^\/api\/sales\/olivia\/([^/]+)\/translate$/)?.[1];
        if (translateId && req.method === 'POST') {
          const input = await body(req);
          const {chats,canOperate} = await channel.read(s.user.id,translateId);
          return send(res,await translateChat(s.user.id,chats.find(c=>c.id===translateId),canOperate,input));
        }
        const chat = path.match(/^\/api\/sales\/olivia\/([^/]+)$/)?.[1];
        if (chat && req.method === 'POST') return send(res,await channel.write(s.user.id,chat,await body(req)));
        const id = path.match(/^\/api\/sales\/([a-f0-9]{64})$/)?.[1];
        if (id && req.method === 'PATCH') {
          const input=await body(req);
          const fields={...input};
          delete fields.advisor_id;
          const values=followup(fields);
          return writes(async () => {
            const snapshot=await salesSnapshot(s.access,manager);
            const current=snapshot.leads.find(lead => lead.id===id);
            if (!current) throw new StudioError(404,'Este contacto no está disponible. Actualiza la lista.');
            if (current.revision !== values.revision - 1) throw new StudioError(409,'Otra persona modificó el seguimiento. Actualiza la lista antes de guardar.');
            Object.assign(values,assignment(input,current,snapshot.team));
            if (current.revision) await api('/items/etapel_followups/' + id,s.access,'PATCH',values);
            else await api('/items/etapel_followups',s.access,'POST',{id,...values});
            return send(res,{...values,advisor_id:('advisor_id' in values ? values.advisor_id : current.advisor_id) || ''});
          });
        }
        throw new StudioError(405,'Método no permitido.');
      }
      if (path === '/api/preview' && req.method === 'GET') {
        const route = url.searchParams.get('page'), template = previewPath(route);
        const response = await fetch(new URL(template, config.site), { signal:AbortSignal.timeout(20000), redirect:'error' });
        if (!response.ok) throw new StudioError(503, 'La vista visual de esta página no está disponible. Vuelve a intentar en unos instantes.');
        if (Number(response.headers.get('content-length')) > 5_000_000) throw new StudioError(502, 'La página supera el tamaño de vista previa.');
        const text = await response.text();
        if (text.length > 5_000_000) throw new StudioError(502, 'La página supera el tamaño de vista previa.');
        const html = previewDocument(JSON.parse(text), route, config.site);
        const siteOrigin = new URL(config.site).origin;
        res.setHeader('X-Frame-Options', 'SAMEORIGIN');
        res.setHeader('Content-Security-Policy', `default-src 'none'; script-src 'none'; style-src 'self' 'unsafe-inline' ${siteOrigin}; img-src 'self' blob: data: ${siteOrigin}; font-src 'self' data: ${siteOrigin}; media-src ${siteOrigin}; frame-ancestors 'self'; form-action 'none'; base-uri ${siteOrigin}; sandbox allow-same-origin`);
        res.writeHead(200, { 'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'private, no-store', 'X-Robots-Tag':'noindex, nofollow' });
        return res.end(html);
      }
      const originalImage = path.match(/^\/api\/media\/([a-zA-Z0-9_-]{1,180})\/image$/);
      if (originalImage && req.method === 'GET') {
        const row = await api(`/items/etapel_media/${originalImage[1]}`, s.access);
        if (!row?.source || !/^\/(?!\/)[^?#]+\.(webp|png|jpe?g|avif)$/i.test(row.source) || row.source.includes('..') || row.source.includes('\\') || new URL(row.source, config.site).origin !== new URL(config.site).origin || (row.file && !/^[a-f\d-]{36}$/i.test(row.file))) throw new StudioError(400, 'Selecciona una fotografía de la biblioteca.');
        const response = await fetch(row.file ? `${config.cms}/assets/${row.file}` : new URL(row.source, config.site), { headers:row.file ? {Authorization:`Bearer ${s.access}`} : {}, signal:AbortSignal.timeout(30000), redirect:'error' });
        const type = response.headers.get('content-type')?.split(';')[0];
        if (!response.ok || !['image/jpeg','image/png','image/webp','image/avif'].includes(type)) throw new StudioError(404, 'Fotografía no disponible.');
        const data = Buffer.from(await response.arrayBuffer());
        if (data.length > 25 * 1024 * 1024) throw new StudioError(413, 'Fotografía demasiado grande.');
        res.writeHead(200, {'Content-Type':type,'Cache-Control':'private, no-store'});
        return res.end(data);
      }
      if (path === '/api/session' && req.method === 'GET') {
        const permissions=await api('/permissions/me',s.access).catch(()=>null);
        const sales=salesAccess(permissions);
        return send(res,{sales,teams:Boolean(plan && sales && managesTeam(permissions)),email:s.user.email,
          name:[s.user.first_name,s.user.last_name].filter(Boolean).join(' ')});
      }
      if (path === '/api/content' && req.method === 'GET') {
        const content = await loadContent(s.access);
        const scopes=[...new Set(content.etapel_texts.filter(row=>row.locale==='es').map(row=>row.page))];
        return send(res, { content, hash: contentHash(content), translationHashes:Object.fromEntries(scopes.map(page=>[page,translationHash(content.etapel_texts.filter(row=>row.locale==='es' && row.page===page))])) });
      }
      if (path === '/api/translations/propose' && req.method === 'POST') return writes(async()=>{
        const input=await body(req);
        if (!input || Object.keys(input).some(key=>!['page','force','locale'].includes(key)) || (input.force!==undefined && typeof input.force!=='boolean')) throw new StudioError(400,'Selecciona la página que quieres traducir.');
        const permissions=await api('/permissions/me',s.access);
        if (!['full','partial'].includes(permissions?.etapel_texts?.update?.access)) throw new StudioError(403,'Tu cuenta no tiene permiso para generar traducciones.');
        const context=pageContext(await all('etapel_texts',s.access),input.page,input.locale);
        if (!input.force && context.targets.some(row=>row.translation?.source_hash===context.hash && row.translation?.state==='pending')) return send(res,{records:context.targets,pending:context.targets.filter(row=>row.translation?.state==='pending').length,cached:true});
        const proposals=await translatePage(context.sources,context.targets,{key:config.translationKey,model:config.translationModel,endpoint:config.translationEndpoint,locale:context.locale,elements:context.elements});
        const current=pageContext(await all('etapel_texts',s.access),input.page,input.locale);
        if (current.hash!==context.hash || context.targets.some(row=>current.targets.find(next=>next.id===row.id)?.revision!==row.revision)) throw new StudioError(409,'El contenido cambió durante la traducción. Vuelve a generar la traducción.');
        const generated_at=new Date().toISOString();
        const updates=context.targets.flatMap(row=>{
          const proposal=proposals.find(proposal=>proposal.id===row.id);
          if(proposal)return [{id:row.id,revision:(row.revision||0)+1,translation:{state:'pending',source_scope:input.page,source_hash:context.hash,source_ids:proposal.source_ids,value:proposal.value,generated_at}}];
          return row.translation?.state==='pending' ? [{id:row.id,revision:(row.revision||0)+1,translation:null}] : [];
        });
        const records=await api('/items/etapel_texts',s.access,'PATCH',updates);
        return send(res,{records,pending:proposals.length,cached:false});
      });
      if (path === '/api/translations/approve' && req.method === 'POST') return writes(async()=>{
        const input=await body(req);
        if (!input || Object.keys(input).some(key=>!['page','values','locale'].includes(key))) throw new StudioError(400,'Revisa los textos que quieres validar.');
        const updates=approvalWrites(await all('etapel_texts',s.access),input);
        const records=updates.length ? await api('/items/etapel_texts',s.access,'PATCH',updates) : [];
        return send(res,{records,approved:updates.length});
      });
      const record = path.match(/^\/api\/records\/(etapel_\w+)(?:\/([a-zA-Z0-9_-]{1,180}))?$/);
      if (record && collections.includes(record[1]) && ['POST','PATCH'].includes(req.method)) return writes(async () => {
        const [, collection, id] = record, input = await body(req);
        if (req.method === 'PATCH' && !id) throw new StudioError(400, 'Falta la ficha.');
        if (req.method === 'POST' && (id || collection === 'etapel_texts')) throw new StudioError(400, 'Utiliza un espacio de contenido existente.');
        const previous = id ? await api(`/items/${collection}/${id}`, s.access) : null;
        if (previous && input.revision !== previous.revision) throw new StudioError(409, 'Otra persona modificó esta ficha. Recarga el contenido antes de guardar.');
        const valid = validateRecord(collection, input, previous);
        if (collection==='etapel_texts' && previous?.locale!=='es' && previous.translation?.state==='pending' && valid.value!==previous.value) throw new StudioError(400,'Valida el borrador desde el panel de traducción.');
        if (collection === 'etapel_products') {
          const families = await all('etapel_families', s.access);
          if (!families.some(r => r.payload.slug === valid.payload.familySlug && r.status === 'published')) throw new StudioError(400, 'Selecciona una familia publicada.');
        }
        if (!id && collection === 'etapel_media') {
          if (!valid.file) throw new StudioError(400, 'Sube una fotografía primero.');
          valid.id = `media-${valid.file}`; valid.source = `/images/studio/${valid.file}`; valid.page = 'Biblioteca'; valid.sort = 0;
        } else if (!id) valid.id = valid.payload.slug;
        if (collection === 'etapel_families' && valid.status !== 'published') {
          const products = await all('etapel_products', s.access);
          if (products.some(r => r.status === 'published' && r.payload.familySlug === valid.payload.slug)) throw new StudioError(400, 'Esta familia contiene productos publicados. Reasígnalos antes de archivarla.');
          if (['pintura-y-aplicacion','enderezado-de-carroceria','desabollado-de-carroceria','mecanica','consumibles-de-pintura'].includes(valid.payload.slug)) throw new StudioError(400, 'Esta familia mantiene enlaces históricos del sitio y debe seguir publicada.');
        }
        const saved = await api(`/items/${collection}${id ? '/' + id : ''}`, s.access, id ? 'PATCH' : 'POST', valid);
        return send(res, saved);
      });
      if (path === '/api/upload' && req.method === 'POST') {
        const type = req.headers['content-type'], accepted = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
        if (!accepted.includes(type)) throw new StudioError(400, 'Utiliza una imagen JPG, PNG, WebP o AVIF.');
        const content = await bytes(req, 25 * 1024 * 1024);
        const valid = type === 'image/jpeg' ? content[0] === 255 && content[1] === 216 : type === 'image/png' ? content.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) : type === 'image/webp' ? content.toString('ascii', 0, 4) === 'RIFF' && content.toString('ascii', 8, 12) === 'WEBP' : content.toString('ascii', 4, 8) === 'ftyp' && /avif|avis/.test(content.toString('ascii', 8, 32));
        if (!valid) throw new StudioError(400, 'El contenido no corresponde a una imagen válida.');
        const form = new FormData(); form.set('title', 'Fotografía Etapel'); form.set('file', new Blob([content], { type }), `etapel.${{ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' }[type]}`);
        const uploaded = await api('/files', s.access, 'POST', form);
        return send(res, { id: uploaded.id });
      }
      const file = path.match(/^\/api\/files\/([a-f\d-]{36})$/i);
      if (file && req.method === 'GET') {
        const response = await fetch(`${config.cms}/assets/${file[1]}`, { headers: { Authorization: `Bearer ${s.access}` }, signal: AbortSignal.timeout(60000), redirect: 'error' });
        const type = response.headers.get('content-type')?.split(';')[0];
        if (!response.ok || !['image/jpeg','image/png','image/webp','image/avif'].includes(type)) throw new StudioError(404, 'Imagen no disponible.');
        const data = Buffer.from(await response.arrayBuffer());
        if (data.length > 25 * 1024 * 1024) throw new StudioError(413, 'Imagen demasiado grande.');
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'private, no-store' }); return res.end(data);
      }
      if (path === '/api/publish' && req.method === 'POST') return writes(async () => {
        // Require content-write access even when a read-only account can log in.
        const permissions = await api('/permissions/me', s.access);
        if (!['full','partial'].includes(permissions?.etapel_texts?.update?.access)) throw new StudioError(403, 'Tu cuenta no tiene permiso para publicar.');
        if (!config.hook) throw new StudioError(503, 'La publicación aún no está conectada.');
        if (Date.now() - lastPublish < 60000) throw new StudioError(429, 'Hay una publicación reciente. Espera un minuto.');
        const content = await loadContent(s.access);
        if (!content.etapel_products.some(r => r.status === 'published') || !content.etapel_families.some(r => r.status === 'published')) throw new StudioError(400, 'Conserva al menos un producto y una familia publicados.');
        const response = await fetch(config.hook, { method: 'POST', signal: AbortSignal.timeout(30000), redirect: 'error' });
        if (!response.ok) throw new StudioError(502, 'Vercel no aceptó la publicación.');
        lastPublish = Date.now();
        return send(res, { requested: true, hash: contentHash(content), message: 'Publicación solicitada. El sitio cambiará cuando termine el build de Vercel.' });
      });
      if (path === '/api/publication' && req.method === 'GET') {
        const response = await fetch(`${config.site}/.well-known/etapel-content.json?check=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(15000), redirect: 'error' });
        return send(res, response.ok ? await response.json() : { hash: null });
      }
      throw new StudioError(404, 'Ruta no disponible.');
    }
    const files = {
      '/photo-viewer.js':['photo-viewer.js','text/javascript'], '/photo-viewer.css':['photo-viewer.css','text/css'],
      '/channel-languages.js':['channel-languages.js','text/javascript'],
      '/channel.js':['channel.js','text/javascript'], '/channel.css':['channel.css','text/css'],
      '/team-pricing.js':['team-pricing.js','text/javascript'], '/team-offer.js':['team-offer.js','text/javascript'],
      '/teams.js':['teams.js','text/javascript'], '/teams.css':['teams.css','text/css'],
      '/sales.js':['sales.js','text/javascript'], '/stages.js':['stages.js','text/javascript'], '/sales.css':['sales.css','text/css'],
      '/': ['index.html', 'text/html'], '/app.js': ['app.js','text/javascript'], '/language-routes.js': ['language-routes.js','text/javascript'], '/visual-editor.js': ['visual-editor.js','text/javascript'], '/visual-editor.css': ['visual-editor.css','text/css'], '/style.css': ['style.css','text/css'], '/logo.svg': ['logo.svg','image/svg+xml'], '/workshop.webp': ['workshop.webp','image/webp'], '/fonts/manrope-studio-wght.ttf': ['fonts/manrope-studio-wght.ttf','font/ttf'], '/fonts/italiana.ttf': ['fonts/italiana.ttf','font/ttf'], ...Object.fromEntries(['painting','precision','jet-x'].map(name=>[`/assets/${name}.webp`,[`assets/${name}.webp`,'image/webp']])) };
    const staticFile = files[path];
    if (!staticFile || !['GET','HEAD'].includes(req.method)) throw new StudioError(404, 'Página no disponible.');
    const data = await readFile(new URL(`./public/${staticFile[0]}`, import.meta.url)).catch(error => {
      const local = { 'logo.svg':'etapel-logo.svg', 'workshop.webp':'images/quienes-etapel-equipo.webp' }[staticFile[0]];
      if (!local) throw error;
      return readFile(new URL(`../../public/${local}`, import.meta.url));
    });
    res.writeHead(200, { 'Content-Type': staticFile[1], 'Cache-Control': 'no-cache', 'X-Robots-Tag': 'noindex, nofollow' });
    res.end(req.method === 'HEAD' ? undefined : data);
  }
  return http.createServer((req, res) => serve(req, res).catch(error => {
    if (res.headersSent) return res.end();
    if (!(error instanceof StudioError)) console.error('Studio request failed:', error.name);
    send(res, { error: error instanceof StudioError ? error.message : 'El servicio no pudo completar la solicitud.' }, error.status || 500);
  }));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) createStudioServer().listen(Number(process.env.PORT || 4381), '0.0.0.0');
