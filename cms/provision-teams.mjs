// Pipe the etapel-cms Directus variables to stdin. Only managers get access
// to the directory. Creating a profile never creates a Directus login.
import { readFileSync } from 'node:fs';
const env=JSON.parse(readFileSync(0,'utf8'));
const managerId=process.env.TEAM_MANAGER_ID;
if (env.PUBLIC_URL!=='https://directus-production-dd39.up.railway.app' || !env.ADMIN_PASSWORD ||
    !/^[0-9a-f-]{36}$/.test(managerId||'')) throw Error('Provide the Etapel manager ID and Directus environment.');
let token;
async function api(path,method='GET',data) {
  const response=await fetch(env.PUBLIC_URL+path,{
    method,redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{'Content-Type':'application/json',...(token&&{Authorization:'Bearer '+token})},
    body:JSON.stringify(data)
  });
  if (!response.ok) throw Error(`Teams ${method} ${path.split('/')[1]} HTTP ${response.status}`);
  return response.status===204?null:(await response.json()).data;
}
const session=await api('/auth/login','POST',{email:env.ADMIN_EMAIL,password:env.ADMIN_PASSWORD,mode:'json'});
token=session.access_token;
try {
  const user=await api('/users/'+managerId+'?fields=status,role.name,policies.policy.name');
  if (user.status!=='active' || user.role.name!=='Etapel content editor' ||
      !user.policies.some(p=>p.policy.name==='Etapel Studio sales')) throw Error('Select an active Etapel sales editor.');

  const field=(field,type,schema={})=>({field,type,schema:{is_nullable:false,...schema},meta:{}});
  if (!(await api('/collections')).some(row=>row.collection==='etapel_advisors')) {
    await api('/collections','POST',{collection:'etapel_advisors',schema:{},meta:{hidden:true,accountability:'all'},fields:[
      field('id','string',{max_length:36,is_primary_key:true}),
      field('name','string',{max_length:100}),
      field('email','string',{max_length:254,is_unique:true}),
      field('area','string',{max_length:100,is_nullable:true}),
      field('slot','integer',{is_nullable:true,is_unique:true}),
      field('revision','integer')
    ]});
  }
  if (!(await api('/fields/etapel_followups')).some(f=>f.field==='advisor_id'))
    await api('/fields/etapel_followups','POST',field('advisor_id','string',{max_length:36,is_nullable:true}));

  const label='Etapel Studio team managers';
  const policy=(await api('/policies?limit=-1')).find(p=>p.name===label)
    || await api('/policies','POST',{name:label,app_access:false,admin_access:false});
  const permissions=await api('/permissions?filter[collection][_eq]=etapel_advisors&limit=-1');
  for (const action of ['read','create','update']) {
    if (!permissions.some(p=>p.policy===policy.id && p.action===action)) {
      await api('/permissions','POST',{policy:policy.id,collection:'etapel_advisors',action,fields:['*'],permissions:{}});
    }
  }
  if (!user.policies.some(p=>p.policy.name===label))
    await api('/users/'+managerId,'PATCH',{policies:{create:[{policy:policy.id}],update:[],delete:[]}});
  console.log('Directory, nullable assignment and manager permissions ready.');
} finally {
  await api('/auth/logout','POST',{refresh_token:session.refresh_token});
}
