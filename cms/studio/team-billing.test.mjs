import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { quote, tiers, seats } from './public/team-pricing.js';
import { advisorChange, assignment } from './teams.mjs';
import { trialState, teamBilling, paymentConfig, paidPlan } from './team-billing.mjs';
import Stripe from 'stripe';

test('MXN volume rate applies to every seat and adding an advisor never reduces the total',()=>{
  for (const count of [-1,0,1.2,'15',16,NaN,null]) assert.throws(()=>quote(count),RangeError);
  assert.deepEqual(Array.from({length:seats},(_,i)=>quote(i+1).total),
    [99,198,297,396,495,534,623,712,801,890,924,1008,1092,1176,1185]);
  assert.equal(quote(15).rate,79);
});
test('one continuous 15-day trial with an exclusive end and no implicit payment',()=>{
  const start=Date.parse('2026-12-31T23:15Z'),end=start+15*86400000;
  assert.equal(trialState(null,start).mode,'available');
  assert.equal(trialState(start,start).remaining,15);
  assert.equal(trialState(start,end-1).remaining,1);
  assert.equal(trialState(start,end).mode,'expired');
  assert.equal(trialState(start,end).checkout,false);
  assert.equal(trialState(start,end).locked,true);
  const lead={advisor_id:'1',owner:'A'};
  assert.deepEqual(assignment(lead,lead,{locked:true}),{});
  assert.throws(()=>assignment({...lead,advisor_id:''},lead,{locked:true}),{status:403});
  assert.throws(()=>advisorChange({name:'A',email:'a@test.mx',area:'MX',active:true,revision:0},null,[{slot:14,email:'b@test.mx'}],1),{status:409});
});
const env={TEAMS_STRIPE_KEY:'sk_test_fixture',TEAMS_STRIPE_MODE:'test',TEAMS_STRIPE_WEBHOOK:'whsec_example',
  TEAMS_STRIPE_CUSTOMER:'cus_mock',TEAMS_PULSE_TENANT:'test-workspace',STUDIO_ORIGIN:'http://localhost',
  ...Object.fromEntries(tiers.map(t=>['TEAMS_PRICE_'+t.rate,'price_'+t.rate]))};
const price={id:'price_79',unit_amount:7900,livemode:false,currency:'mxn',active:true,billing_scheme:'per_unit',
  recurring:{interval:'month',interval_count:1,usage_type:'licensed'}};
const item={quantity:15,current_period_end:2000000000,price};
const subscription={metadata:{workspace:'test-workspace',module:'etapel_teams'},livemode:false,customer:'cus_mock',
  items:{data:[item]},status:'active',latest_invoice:{status:'paid'}};
test('configured workspace, paid invoice, price, period, seats and environment are independently required',()=>{
  assert.equal(paymentConfig({}),null);
  assert.equal(paymentConfig({...env,NODE_ENV:'production'}),null);
  assert.equal(paymentConfig({...env,TEAMS_PRICE_79:env.TEAMS_PRICE_99}),null);
  const config=paymentConfig(env);
  assert.equal(paidPlan(config,subscription,Date.now()).monthlyMXN,1185);
  for(const patch of [{metadata:{}},{latest_invoice:{status:'open'}},{livemode:true},{customer:'cus_else'},
      {status:'past_due'},{status:'canceled'},{pause_collection:{}},
      ...[{quantity:14},{current_period_end:1},{price:{...price,currency:'usd'}},{price:{...price,unit_amount:1}}]
        .map(change=>({items:{data:[{...item,...change}]}}))])
    assert.equal(paidPlan(config,{...subscription,...patch},Date.now()),null);
});
test('webhook requires a signature and ignores other Stripe customers and modes',async()=>{
  const queries=[],service=teamBilling(env,{query:async(...args)=>queries.push(args)},new Stripe(env.TEAMS_STRIPE_KEY));
  await assert.rejects(service.webhook(Buffer.from('{}'),'bad'),{status:400});
  for (const [customer,livemode] of [['cus_else',false],['cus_mock',true],['cus_mock',false]]) {
    const payload=JSON.stringify({id:'evt_mock',type:'invoice.paid',livemode,data:{object:{customer}}});
    const header=Stripe.webhooks.generateTestHeaderString({payload,secret:env.TEAMS_STRIPE_WEBHOOK});
    await service.webhook(Buffer.from(payload),header);
  }
  assert.equal(queries.length,1);
  assert.deepEqual(queries[0][1],['evt_mock','invoice.paid']);
});

const socket=process.env.STUDIO_TEAM_TEST_SOCKET;
test('isolated Postgres locks, durable trial and hosted checkout with simulated Stripe', {skip:!socket},async t=>{
  assert.match(socket,/^\/tmp\/etapelteams\.[A-Za-z0-9]+$/);
  const cfg={host:socket,port:56385,database:'postgres'};
  const owner=new Pool({...cfg,user:'pgtester'}),app=new Pool({...cfg,user:'etapel_teams_app'});
  t.after(async()=>{await app.end();await owner.end();});
  await owner.query(await readFile(new URL('./teams.sql',import.meta.url),'utf8'));
  await owner.query('TRUNCATE studio_teams.trial, studio_teams.checkout, studio_teams.receipts');
  const user='00000000-0000-4000-8000-000000000001';
  let calls=0,paid=false;
  const url='https://checkout.stripe.com/c/pay/mock';
  const stripe={
    subscriptions:{list:async()=>({data:paid?[subscription]:[]})},
    prices:{retrieve:async()=>price},
    checkout:{sessions:{
      create:async(input,opts)=>{
        assert.equal(input.customer,'cus_mock');
        assert.deepEqual(input.line_items,[{price:'price_79',quantity:15}]);
        assert.equal(input.mode,'subscription');
        assert.equal(opts.idempotencyKey,'etapel-teams-'+input.client_reference_id);
        calls++;
        return {id:'cs_test',url};
      },
      retrieve:async()=>({status:'open',customer:'cus_mock',url})
    }}
  };
  const service=teamBilling(env,app,stripe);
  assert.equal((await service.current()).mode,'available');
  const results=await Promise.all(Array.from({length:10},()=>service.start(user)));
  assert.equal(new Set(results.map(r=>r.endsAt)).size,1);
  assert.equal((await teamBilling({},app).current()).mode,'trial');
  await assert.rejects(app.query('UPDATE studio_teams.trial SET started_at=now()'),{code:'42501'});
  await assert.rejects(service.checkout(user,15,1),{status:409});
  await owner.query("UPDATE studio_teams.trial SET started_at=now()-interval '16 days'");
  assert.equal((await service.start(user)).mode,'expired');
  await assert.rejects(service.checkout(user,14,15),{status:400});
  await assert.rejects(teamBilling({},app).checkout(user,15,1),{status:503});
  assert.deepEqual(await service.checkout(user,15,1),{url});
  assert.deepEqual(await service.checkout(user,15,1),{url});
  assert.equal(calls,1);
  paid=true;
  assert.equal((await service.current()).mode,'active');
  await assert.rejects(service.checkout(user,15,1),{status:409});
});
