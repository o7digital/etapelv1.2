import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {teamsPlan,advisorChange,directory,assignment} from './teams.mjs';
import {createStudioServer} from './server.mjs';
import {collections} from '../model.mjs';

const profile={name:' Ana Salas ',email:' ANA@example.org ',area:'CDMX',active:true,revision:0};
test('Teams has 15 active seats and cannot publish a provisional price',()=>{
  assert.equal(teamsPlan('off',500),null);
  for(const price of [undefined,'','1.0','-1',0,'oops'])
    assert.deepEqual(teamsPlan('active',price),{mode:'preview',limit:15,monthlyMXN:null});
  assert.equal(teamsPlan('preview',900).monthlyMXN,null);
  assert.equal(teamsPlan('active','1000').monthlyMXN,1000);
  assert(!collections.includes('etapel_advisors'));
  const rows=[];
  for(let n=0;n<15;n++) rows.push(advisorChange({...profile,email:'sales'+n+'@example.org'},undefined,rows));
  assert.deepEqual(rows.map(row=>row.slot),Array.from({length:15},(_,i)=>i+1));
  assert.throws(()=>advisorChange(profile,null,rows),{status:409});
  Object.assign(rows[5],advisorChange({...profile,email:rows[5].email,revision:1,active:false},rows[5].id,rows));
  const replacement=advisorChange(profile,undefined,rows);
  assert.equal(replacement.slot,6);
  assert.equal(replacement.email,'ana@example.org');
  assert.equal(replacement.name,'Ana Salas');
  rows.push(replacement);
  assert.throws(()=>advisorChange({...profile,revision:2,email:rows[5].email},rows[5].id,rows),{status:409});
  assert.throws(()=>advisorChange({...profile,active:false},undefined,rows),{status:409});
  const team=directory(teamsPlan('preview'),rows);
  assert.equal(team.members.at(-1).active,false);
  assert.throws(()=>assignment({advisor_id:rows[5].id},{},team),{status:409});
  assert.throws(()=>assignment({advisor_id:'unknown'},{},team),{status:409});
  assert.deepEqual(assignment({advisor_id:''},{},team),{advisor_id:null,owner:''});
  assert.throws(()=>assignment({owner:'forged'},{owner:'current'},team),{status:409});
  assert.throws(()=>assignment({advisor_id:rows[0].id},{},null),{status:403});
});

test('Only managers can create advisors or assign leads. Renaming and pausing preserve the assignment.',async t=>{
  const members=[],tracking=[];
  let manager=false;
  const directus=http.createServer(async(req,res)=>{
    const send=data=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({data}));};
    const full={access:'full'},grants={read:full,create:full,update:full};
    const path=req.url.split('?')[0];
    if(path==='/auth/login')return send({access_token:'test',refresh_token:'refresh',expires:900000});
    if(path==='/users/me')return send({id:'manager',email:'m@example.org'});
    if(path==='/permissions/me')return send({etapel_submissions:{read:full},etapel_followups:grants,...(manager&&{etapel_advisors:grants})});
    if(path==='/items/etapel_submissions')return send([]);
    const rows=path.startsWith('/items/etapel_advisors')?members:tracking;
    if(req.method==='GET')return send(rows);
    let body='';for await(const bytes of req)body+=bytes;
    const input=JSON.parse(body);
    if(req.method==='POST'){rows.push(input);return send(input);}
    return send(Object.assign(rows.find(m=>m.id===path.split('/').at(-1)),input));
  });
  await new Promise(resolve=>directus.listen(0,'127.0.0.1',resolve));
  let locked=true,checkoutSeats;
  const billing={
    current:async()=>({mode:locked?'available':'trial',locked,limit:15}),
    start:async user=>{assert.equal(user,'manager');locked=false;return {mode:'trial'};},
    checkout:async(user,seats,active)=>{assert.equal(user,'manager');assert.equal(active,1);checkoutSeats=seats;return {url:'https://checkout.stripe.com/mock'};}
  };
  const server=createStudioServer({billing,cms:'http://127.0.0.1:'+directus.address().port,secret:'x'.repeat(45),secure:false,teamsMode:'trial',
    olivia:async()=>[{id:'chat',name:'Álex',email:'a@example.org',messages:[]}],formspree:async()=>({items:[],status:'pending'})});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.closeAllConnections();server.close();directus.closeAllConnections();directus.close();});
  const origin='http://127.0.0.1:'+server.address().port;
  const login=await fetch(origin+'/api/login',{method:'POST',headers:{origin},body:JSON.stringify({email:'m@example.org',password:'test'})});
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const call=(path,method='GET',input,from=origin)=>fetch(origin+'/api/'+path,{method,headers:{cookie,origin:from},body:JSON.stringify(input)});
  const roster='sales/team';
  assert.equal((await call(roster,'POST',profile)).status,403);
  assert.equal((await (await call('session')).json()).teams,false);
  const start=roster+'/trial',checkout=roster+'/checkout';
  assert.equal((await call(start,'POST',{confirm:true})).status,403);
  assert.equal((await call(checkout,'POST',{confirm:true,seats:15})).status,403);
  manager=true;
  assert.equal((await call(roster,'POST',profile)).status,403);
  assert.equal((await call(start,'POST',{confirm:true},'https://other.example')).status,403);
  assert.equal((await call(start,'POST',{confirm:false})).status,400);
  assert.equal((await call(start,'POST',{confirm:true,days:365})).status,400);
  assert.equal((await call(start,'POST',{confirm:true})).status,200);
  assert.equal((await call(roster,'POST',profile,'https://other.example')).status,403);
  assert.equal((await call(roster,'POST',{...profile,role:'admin'})).status,400);
  assert.equal((await call(roster,'POST',{...profile,email:'bad'})).status,400);
  const duplicate=await Promise.all([call(roster,'POST',profile),call(roster,'POST',profile)]);
  assert.deepEqual(duplicate.map(r=>r.status).sort(),[200,409]);
  assert.equal(members.length,1);
  assert.equal((await call(checkout,'POST',{confirm:true,seats:15,amount:1})).status,400);
  assert.equal(checkoutSeats,undefined);
  assert.equal((await call(checkout,'POST',{confirm:true,seats:15})).status,200);
  assert.equal(checkoutSeats,15);
  const {id}=members[0];
  const read=async()=> (await (await call('sales')).json()).leads[0];
  const lead=await read(),path='sales/'+lead.id;
  const request={advisor_id:id,owner:'Spoofed',revision:0,notes:'Llamar',next_contact:'',stage:'proposal'};
  assert.equal((await call(path,'PATCH',request)).status,200);
  assert.equal((await read()).owner,'Ana Salas');
  locked=true;
  assert.equal((await call(path,'PATCH',{...request,revision:1,advisor_id:''})).status,403);
  assert.equal((await read()).owner,'Ana Salas');
  locked=false;
  const edit={...profile,revision:1,name:'Ana García',active:false};
  assert.equal((await call(roster+'/'+id,'PATCH',edit)).status,200);
  assert.equal((await call(roster+'/'+id,'PATCH',edit)).status,409);
  const after=await read();
  assert.equal(after.advisor_id,id);
  assert.equal(after.owner,'Ana García');
  assert.equal(after.notes,'Llamar');
  assert.equal((await call(path,'PATCH',{...request,revision:1,advisor_id:''})).status,200);
  assert.equal((await read()).owner,'');
  assert.equal((await call(path,'PATCH',{...request,revision:2})).status,409);
  manager=false;
  assert.equal((await call(path,'PATCH',{...request,revision:2})).status,403);
  assert.equal((await (await call('sales')).json()).team,null);
});
