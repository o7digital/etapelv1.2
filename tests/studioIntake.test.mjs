import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/solicitudes.js';

test('Only native Etapel form fields are accepted and forwarded to the write-only collection',async t => {
  const original = {...process.env};
  process.env.DIRECTUS_URL = 'https://cms.example.org';
  process.env.ETAPEL_FORMS_TOKEN = 'test';
  t.after(()=>{process.env=original;});
  const sent = [];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url.href,'https://cms.example.org/items/etapel_submissions');
    assert.equal(options.headers.Authorization,'Bearer test');
    sent.push(JSON.parse(options.body));
    return new Response(null,{status:204});
  });
  const post = async (body,origin='https://www.etapel.com',method='POST') => {
    const res = {setHeader(){},status(code){this.code=code;return this;},end(){return this.code;}};
    return handler({headers:{origin,'content-type':'application/json'},method,body},res);
  };
  const base = {nombre:'Test',email:'test@example.org',etapel_id:crypto.randomUUID(),injected:true,stage:'won'};
  assert.equal(await post(base,'https://other.example'),403);
  assert.equal(await post(base,undefined,'GET'),405);
  assert.equal(await post(base),400);
  for (const extra of [{tema:'Soporte',empresa:'Taller'},{perfil:'Taller',necesidad:'Equipo'},{marca_cabina:'Marca',modelo_cabina:'Modelo',mantenimiento:'Sí'}]) {
    assert.equal(await post({...base,...extra}),204);
    const {id,payload} = sent.at(-1);
    assert.equal(id,base.etapel_id);
    assert.deepEqual(payload,{nombre:base.nombre,email:base.email,...extra});
  }
  assert.equal(sent.length,3);
});
