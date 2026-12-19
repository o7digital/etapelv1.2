import test from 'node:test';
import assert from 'node:assert/strict';
import {chatTranslator} from './chat-translation.mjs';
import {scriptHint} from './public/channel-languages.js';

const chat = {id:'one',language:'es',name:'Private Name',email:'private@example.org',messages:[
  {role:'visitor',at:'11:00',content:'我们是汽车油漆的工厂。'},
  {role:'ai',at:'11:01',content:'请联系 advisor@example.org 或 +52 55 1234 5678\nhttps://example.org/contact'},
  {role:'operator',at:'11:02',content:'Usamos SATA 5000.'}
]};
function provider(transform) {
  const calls=[];
  const translate=chatTranslator({key:'key',model:'translator',endpoint:'https://example.org/',fetcher:async (url,options)=>{
    const body=JSON.parse(options.body),messages=JSON.parse(body.input);
    assert.equal(body.store,false);
    assert.equal(options.redirect,'error');
    calls.push({messages,body});
    const rows=Object.fromEntries(messages.map(m=>[m.id,transform(m,body)]));
    return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(rows)}]}]});
  }});
  return {translate,calls};
}

test('Chinese from a Spanish page, complete conversation, protected values and incremental updates',async()=>{
  assert.equal(scriptHint(chat.messages[0].content),'zh');
  assert.equal(scriptHint('東京へ行きたい'),'ja');
  assert.equal(scriptHint('Qué tal'),'');
  const {calls,translate}=provider(m=>({language:m.role==='operator'?'es':'zh',text:m.text
    .replace('我们是汽车油漆的工厂。','Fabricamos pintura para auto.').replace('请联系','Contacto').replace('或','o')}));
  const read=(c=chat,target='es')=>translate('user',c,false,{target});
  const [result,concurrent]=await Promise.all([read(),read()]);
  assert.equal(calls.length,1);
  assert.deepEqual(result,concurrent);
  assert.deepEqual(calls[0].messages.map(m=>m.role),['visitor','ai','operator']);
  assert.doesNotMatch(JSON.stringify(calls[0].messages),/Private Name|@|example.org|1234|5000/);
  assert.match(calls[0].body.instructions,/Mexican Spanish/);
  assert.deepEqual(result.messages,[
    {language:'zh',text:'Fabricamos pintura para auto.',at:'11:00'},
    {language:'zh',text:'Contacto advisor@example.org o +52 55 1234 5678\nhttps://example.org/contact',at:'11:01'},
    {language:'es',text:'Usamos SATA 5000.',at:'11:02'}
  ]);
  assert.deepEqual(await read(),result);
  const next={...chat,messages:[...chat.messages,{role:'visitor',content:'请发目录。',at:'11:03'}]};
  const updated=await read(next);
  assert.deepEqual(updated.messages.slice(0,3),result.messages);
  assert.equal(calls[1].messages.length,1);
  await read(next,'fr');
  assert.match(calls[2].body.instructions,/French/);
  assert.equal(calls[2].messages.length,4);
});

test('A draft is previewed only for its assigned advisor, with no chat or contact data',async()=>{
  const {translate,calls}=provider(m=>({language:'es',text:'请提供目录。'}));
  const manual={...chat,status:'manual',mine:true};
  const reply={target:'zh',draft:'¿Nos comparte su catálogo?'};
  await assert.rejects(translate('user',manual,false,reply),{status:403});
  await assert.rejects(translate('user',{...manual,mine:false},true,reply),{status:403});
  await assert.rejects(translate('user',{...manual,status:'ai'},true,reply),{status:403});
  for(const invalid of [{target:'bad'},{target:['zh']},{draft:' '},{draft:'X'.repeat(4001)},{messages:[]},{actor:'admin'}])
    await assert.rejects(translate('user',manual,true,{...reply,...invalid}),{status:400});
  assert.equal(calls.length,0);
  const preview=await translate('user',manual,true,reply);
  assert.deepEqual(preview,{text:'请提供目录。'});
  assert.deepEqual(calls[0].messages,[{id:'m0',role:'operator',text:reply.draft}]);
  assert.match(calls[0].body.instructions,/Simplified Chinese/);
  assert.equal(manual.messages.length,3);
});

test('Incomplete results and damaged references fail closed. Reordered placeholders remain correct on reuse',async()=>{
  const sample={id:'a',messages:[{role:'visitor',content:'From 25 to 75',at:'12:00'}]};
  for(const text of ['','Solo __KEEP_0__','__KEEP_1__ __KEEP_1__']) {
    const {translate}=provider(()=>({language:'en',text}));
    await assert.rejects(translate('reader',sample,false,{target:'es'}),{status:502});
  }
  const {translate}=provider(()=>({language:'en',text:'Hasta __KEEP_1__ desde __KEEP_0__'}));
  const read=()=>translate('reader',sample,false,{target:'es'});
  assert.equal((await read()).messages[0].text,'Hasta 75 desde 25');
  sample.messages[0].content='From 35 to 85';
  assert.equal((await read()).messages[0].text,'Hasta 85 desde 35');
  await assert.rejects(chatTranslator({})('reader',sample,false,{target:'es'}),{status:503});
});
