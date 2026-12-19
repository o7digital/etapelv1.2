import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createStudioServer } from './server.mjs';
import { salesData, crmLink, readFormspree, formspreeReader, followup } from './sales.mjs';
import { channelManager, operatorAction } from './channel.mjs';
import { channelShortcut } from './public/channel.js';
import { salesOverview } from './public/sales.js';
import { collections } from '../model.mjs';

const chat = {
  id:'one', name:'Visitante Etapel', receivedAt:'2026-11-12T10:00:00Z',
  messages:[{role:'visitor',content:'Quiero una cotización',metadata:{token:'private'}},
    {role:'ai',content:'Hola'}, {role:'system',content:'private'}, {role:'operator',content:'Buen día'}]
};
const form = {etapel_id:'unique',nombre:'Ana',email:'ana@example.com',mensaje:'Filtros',marca_cabina:'Test',_date:'2026-12-18T11:45:01.123456',_status:{private:true}};
const recorded = {id:'unique',received_at:'2026-12-18T11:45:00Z',payload:form};
const values = {stage:'proposal',owner:'Agente',notes:'Llamar',next_contact:'2027-01-07',revision:0};

test('Inbox keeps all conversations but groups identified contacts and reconciles website receipts with Formspree', () => {
  const chats = [chat,{...chat,id:'two',email:' ANA@example.com ',name:'Ana'}, {...chat,id:'three'}];
  const rows = salesData(chats,[recorded],[form,{...form,etapel_id:'another',mensaje:'Otra solicitud'}],[]);
  assert.equal(rows.length,3);
  assert.equal(rows.filter(row => row.isLead).length,1);
  const lead = rows[0];
  assert.deepEqual(lead.events.map(e=>e.source),['formspree','formspree','olivia']);
  assert.deepEqual(lead.events[0].details,[['Marca de cabina','Test']]);
  assert.equal(lead.events[2].chatId,'two');
  assert.match(channelShortcut(lead.events[2],s=>s,()=>''),/data-channel="two"/);
  assert.equal(channelShortcut(lead.events[0]),'');
  assert.deepEqual(lead.events[2].messages.map(m=>m.role),['visitor','ai','operator']);
  assert.ok(!JSON.stringify(rows).includes('private'));
  const [web] = salesData([], [recorded], [], [{id:lead.id,...followup(values)}]);
  assert.equal(web.events[0].source,'web');
  assert.equal(web.notes,values.notes);
  assert.equal(salesData([], [recorded], [{...form,email:'different@example.org'}], []).length,2);
  assert.equal(collections.includes('etapel_submissions'),false);
  assert.equal(collections.includes('etapel_followups'),false);
});

test('Formspree uses the fixed Etapel form, server-side key and offsets, including a provider cap', async () => {
  assert.deepEqual(await formspreeReader('')(),{status:'pending',items:[]});
  const offsets = [];
  const items = await readFormspree('dummy',async (url,options) => {
    assert.equal(url.origin+url.pathname,'https://formspree.io/api/0/forms/xeewlkng/submissions');
    assert.equal(options.redirect,'error');
    assert.equal(options.headers.Authorization,'Basic ' + Buffer.from(':dummy').toString('base64'));
    assert.equal(url.searchParams.get('spam'),'false');
    offsets.push(url.searchParams.get('offset'));
    return Response.json({submissions:offsets.length < 3 ? [{...form,mensaje:String(offsets.length)}] : []});
  });
  assert.deepEqual(offsets,['0','1','2']);
  assert.equal(items.length,2);
  await assert.rejects(readFormspree('dummy',async () => new Response('',{status:403})));
});

test('CRM restricts its destination and validates stage, data size and real calendar dates', () => {
  for (const href of ['http://crm.o7digitalgroup.com','https://crm.o7digitalgroup.com.evil.example','javascript:alert(1)','https://user@crm.o7digitalgroup.com']) {
    assert.equal(crmLink(href),'https://crm.o7digitalgroup.com/');
  }
  assert.equal(crmLink('https://crm.o7digitalgroup.com/demo'),'https://crm.o7digitalgroup.com/demo');
  for (const change of [{stage:'other'},{revision:-1},{admin:true},{notes:'x'.repeat(4001)},{owner:1},{next_contact:'2027-02-29'}]) {
    assert.throws(() => followup({...values,...change}),{status:400});
  }
});

test('Sales requires specific permissions, origin and current revision, persists across requests and can track a visitor',async t => {
  const actor='10000000-0000-4000-8000-000000000000', chatId='20000000-0000-4000-8000-000000000000';
  const received = [];
  const channel=channelManager(null,null,actor,{async query(sql,params) {
    received.push(params);
    return {rows:sql.includes('etapel_studio.operate') ? [{status:'ok'}] : [{id:chatId,messages:[],status:'ai'}]};
  }});
  let allowed = false, disconnected = false, saved, calls = 0;
  const upstream = http.createServer(async(req,res) => {
    const send = data => {res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({data}));};
    const full = {access:'full'};
    if (req.url === '/auth/login') return send({access_token:'test',refresh_token:'refresh',expires:900000});
    if (req.url.startsWith('/users/me')) return send({id:actor,email:'demo@example.org'});
    if (req.url === '/permissions/me') return send(allowed ? {etapel_submissions:{read:full},etapel_followups:{read:full,create:full,update:full}} : {etapel_texts:{update:full}});
    if (req.url.startsWith('/items/etapel_submissions?')) return send([recorded]);
    if (req.url.startsWith('/items/etapel_followups?')) return send(saved ? [saved] : []);
    if (req.url.startsWith('/items/etapel_followups') && ['POST','PATCH'].includes(req.method)) {
      let text = ''; for await (const chunk of req) text += chunk;
      saved = {...saved,...JSON.parse(text)};
      return send(saved);
    }
    res.writeHead(404);res.end();
  });
  await new Promise(resolve => upstream.listen(0,'127.0.0.1',resolve));
  const cms = 'http://127.0.0.1:' + upstream.address().port;
  const server = createStudioServer({cms,secret:'s'.repeat(40),secure:false,
    channel,translationKey:'mock-key',olivia:async () => {calls++; if (disconnected) throw Error(); return [chat];},formspree:formspreeReader('')});
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.closeAllConnections();server.close();upstream.closeAllConnections();upstream.close();});
  const origin = 'http://127.0.0.1:' + server.address().port, url = origin+'/api/sales';
  assert.equal((await fetch(url)).status,401);
  const login = await fetch(origin+'/api/login',{headers:{origin},method:'POST',body:JSON.stringify({email:'demo@example.org',password:'demo'})});
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const read = () => fetch(url,{headers:{cookie}});
  assert.equal((await read()).status,403);
  assert.equal(calls,0);
  const chatUrl = url+'/olivia';
  const sendChat = (input,from=origin) => fetch(chatUrl+'/'+chatId,{method:'POST',headers:{cookie,origin:from},body:JSON.stringify(input)});
  const translate=(input,from=origin)=>fetch(chatUrl+'/'+chatId+'/translate',{method:'POST',headers:{origin:from,cookie},body:JSON.stringify(input)});
  assert.equal((await translate({target:'es'})).status,403);
  assert.equal((await fetch(chatUrl)).status,401);
  assert.equal((await sendChat({action:'manual'})).status,403);
  assert.equal(received.length,0);
  allowed = true;
  assert.equal((await sendChat({action:'manual'},'https://other.example')).status,403);
  assert.equal((await translate({target:'es'},'https://other.example')).status,403);
  assert.equal((await sendChat({action:'manual',actor:'spoofed'})).status,400);
  assert.equal((await fetch(chatUrl+'?id=bad',{headers:{cookie}})).status,400);
  assert.equal(received.length,0);
  const channelResponse = await fetch(chatUrl+'?id='+chatId,{headers:{cookie}});
  assert.equal(channelResponse.headers.get('cache-control'),'no-store');
  assert.equal((await channelResponse.json()).canOperate,true);
  assert.equal((await sendChat({action:'manual'})).status,200);
  assert.deepEqual(received,[[chatId,'studio:'+actor],[chatId,actor,'manual',null,null]]);
  assert.equal((await translate({target:'zh',draft:'Hola'})).status,403);
  const translated=await translate({target:'es'});
  assert.deepEqual(await translated.json(),{messages:[]});
  assert.equal(translated.headers.get('cache-control'),'no-store');
  assert.deepEqual(received.slice(2),[[chatId,'studio:'+actor],[chatId,'studio:'+actor]]);
  const response = await read();
  assert.equal(response.headers.get('cache-control'),'no-store');
  const visitor = (await response.json()).leads.find(l=>!l.isLead);
  const patch = (input,from=origin) => fetch(url+'/'+visitor.id,{method:'PATCH',headers:{cookie,origin:from},body:JSON.stringify(input)});
  assert.equal((await patch(values,'https://other.example')).status,403);
  assert.equal((await patch({...values,stage:'unknown'})).status,400);
  const writes = await Promise.all([patch(values),patch(values)]);
  assert.deepEqual(writes.map(r=>r.status).sort(),[200,409]);
  const updated = (await (await read()).json()).leads.find(l=>l.id===visitor.id);
  assert.equal(updated.isLead,true);
  assert.equal(updated.stage,'proposal');
  const [identified] = salesData([{...chat,email:'new@example.org'}],[],[],[saved]);
  assert.equal(identified.notes,values.notes);
  assert.equal(identified.id,visitor.id);
  assert.equal(updated.revision,1);
  assert.equal((await patch({...values,stage:'won',revision:1})).status,200);
  disconnected = true;
  const fallback = await (await read()).json();
  assert.equal(fallback.olivia,false);
  assert.equal(fallback.leads.length,1);
  allowed = false;
  assert.equal((await sendChat({action:'ai'})).status,403);
  assert.equal(received.length,4);
  assert.equal((await patch(values)).status,403);
});

test('Studio overview counts requests by Mexico City calendar day and groups repeat leads',()=>{
  const first = {...chat,email:'customer@example.org',receivedAt:'2026-12-06T06:00:00Z'};
  const latest = {...first,id:'two',receivedAt:'2026-12-20T05:59:59Z',name:'<Customer>'};
  const leads=salesData([first,latest,{...chat,id:'three',receivedAt:'2026-12-06T05:59:59Z'}],[],[],[]);
  leads[0].stage='won';
  const escape = value=>value.replaceAll('<','&lt;');
  const now=new Date('2026-12-20T05:59:59Z');
  const {html,recent}=salesOverview({leads,olivia:true,formspree:'pending'},escape,()=>'',now);
  assert.match(html,/Solicitudes<\/span><b>3<\/b>/);
  assert.match(html,/Leads<\/span><b>1<\/b>/);
  assert.match(html,/En proceso<\/span><b>0<\/b>/);
  assert.match(html,/<b>2<\/b> solicitudes/);
  assert.doesNotMatch(html,/<Customer>|customer@example.org/);
  assert.equal(recent[0].event.at,latest.receivedAt);
  assert.equal(recent[0].lead.id,recent[1].lead.id);
  assert.notEqual(recent[1].lead.id,recent[2].lead.id);
});

test('Studio overview signals incomplete activity and shows an empty recent list',()=>{
  const {html,recent}=salesOverview({leads:[],olivia:false,formspree:'stale'},String,()=> '');
  assert.deepEqual(recent,[]);
  assert.match(html,/Olivia IA no está disponible/);
  assert.match(html,/última consulta/);
  assert.match(html,/Aún no hay solicitudes/);
  assert.doesNotMatch(html,/NaN/);
});

test('Channel Manager validates replies, enforces advisor access and surfaces ownership changes',async()=>{
  const id='10000000-0000-4000-8000-000000000000', actor='20000000-0000-4000-8000-000000000000';
  const payload={action:'reply',content:' Hola ',requestId:'30000000-0000-4000-8000-000000000000'};
  assert.deepEqual(operatorAction(payload),['reply','Hola',payload.requestId]);
  for (const change of [{action:'solved'},{requestId:''},{requestId:[id]},{content:23},{content:'  '},
      {content:'x'.repeat(4001)},{content:'\0'},{client:'other'},{actor},{attachment:{}}]) {
    assert.throws(()=>operatorAction({...payload,...change}),{status:400});
  }
  const calls=[];
  const channel=channelManager(null,null,actor,{async query(sql,values){
    calls.push(values);
    return {rows:sql.includes('etapel_studio.operate') ? [{status:'busy'}] : []};
  }});
  await assert.rejects(channel.write(id,id,payload),{status:403});
  await assert.rejects(channel.write(actor,'invalid',payload),{status:400});
  assert.equal(calls.length,0);
  assert.equal((await channel.read(id,null)).canOperate,false);
  await assert.rejects(channel.read(actor,id),{status:404});
  await assert.rejects(channel.write(actor,id,payload),{status:409});
  assert.deepEqual(calls.at(-1),[id,actor,'reply','Hola',payload.requestId]);
  await assert.rejects(channelManager().write(actor,id,payload),{status:403});
});
