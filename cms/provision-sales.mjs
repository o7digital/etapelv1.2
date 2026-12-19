// Run with the private Etapel Directus variables. No commercial collection
// belongs to the website build or to the content publication fingerprint.
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
let input = '';
for await (const chunk of process.stdin) input += chunk;
const env = JSON.parse(input);
if (env.PUBLIC_URL !== 'https://directus-production-dd39.up.railway.app' || !env.ADMIN_PASSWORD) throw Error('Use Etapel Directus.');
let token;
async function api(path, method = 'GET', data) {
  const r = await fetch(env.PUBLIC_URL + path, {
    method, redirect:'error', signal:AbortSignal.timeout(30000),
    headers:{'Content-Type':'application/json', ...(token && { Authorization:'Bearer ' + token })},
    body:JSON.stringify(data)
  });
  if (!r.ok) throw Error(`${method} ${path} HTTP ${r.status} ${(await r.json()).errors?.[0]?.extensions?.code}`);
  return r.status === 204 ? null : (await r.json()).data;
}
const session = await api('/auth/login','POST',{email:env.ADMIN_EMAIL,password:env.ADMIN_PASSWORD,mode:'json'});
token = session.access_token;
try {
  const collections = await api('/collections');
  const fields = {
    etapel_submissions: { payload:'json', received_at:'timestamp' },
    etapel_followups: { stage:'string', owner:'string', notes:'text', next_contact:'string', revision:'integer' }
  };
  for (const [collection, spec] of Object.entries(fields)) {
    if (!collections.some(row => row.collection === collection)) {
      await api('/collections','POST',{collection, schema:{}, meta:{hidden:true, accountability:'all'}, fields:[
        {field:'id', type:'string', schema:{is_primary_key:true, is_nullable:false, max_length:80}, meta:{hidden:true}},
        ...Object.entries(spec).map(([field,type]) => ({field,type,schema:{is_nullable:true},meta:{}}))
      ]});
    }
    console.log(collection,'ready');
  }
  const policies = await api('/policies?limit=-1'), permissions = await api('/permissions?limit=-1');
  async function policy(name, grants) {
    const row = policies.find(p => p.name === name) || await api('/policies','POST',{name,admin_access:false,app_access:false});
    for (const [collection, actions] of Object.entries(grants)) for (const action of actions) {
      if (!permissions.some(p => p.policy === row.id && p.collection === collection && p.action === action))
        await api('/permissions','POST',{policy:row.id, collection, action, permissions:{}, fields:['*']});
    }
    return row.id;
  }
  const sales = await policy('Etapel Studio sales', {etapel_submissions:['read'],etapel_followups:['read','create','update']});
  if (process.env.SALES_USER_ID) {
    if (!/^[a-f0-9-]{36}$/.test(process.env.SALES_USER_ID)) throw Error('Invalid Directus user');
    const path = '/users/' + process.env.SALES_USER_ID;
    const user = await api(path + '?fields=status,role.name,policies.policy');
    if (user.status !== 'active' || user.role.name !== 'Etapel content editor') throw Error('Select an active Etapel editor.');
    if (!user.policies.some(p => p.policy === sales)) await api(path, 'PATCH', {policies:{create:[{policy:sales}],update:[],delete:[]}});
    console.log('Sales editor access ready');
  }
  const intake = await policy('Etapel website intake', {etapel_submissions:['create']});
  const roles = await api('/roles?limit=-1');
  const name = 'Etapel website intake';
  const role = roles.find(r => r.name === name) || await api('/roles','POST',{name,policies:[{policy:intake}]});
  if (!(await api('/users?filter[role][_eq]=' + role.id)).length) {
    const key = randomBytes(32).toString('hex');
    await api('/users','POST',{first_name:name,role:role.id,status:'active',token:key});
    const result = spawnSync('vercel',['env','add','ETAPEL_FORMS_TOKEN','production','--sensitive','--yes','--project','prj_fYV6VZoyYyhsqg9wkRYPeqi76qV7'],{input:key,encoding:'utf8'});
    if (result.status !== 0) throw Error('Unable to store the intake token on the Etapel Vercel project.');
    console.log('Create-only token saved in Vercel');
  }
} finally {
  await api('/auth/logout','POST',{refresh_token:session.refresh_token});
}
