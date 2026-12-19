import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import Stripe from 'stripe';
import { StudioError } from '../model.mjs';
import { quote, seats, tiers } from './public/team-pricing.js';

const day=86400000;
const unavailable=()=>new StudioError(503,'Los pagos de Teams aún no están disponibles. No se realizó ningún cargo.');
export function trialState(start,now) {
  const base={limit:seats,locked:true,monthlyMXN:null,checkout:false};
  if (start==null) return {...base,mode:'available'};
  const end=new Date(start).getTime()+15*day;
  if (!Number.isFinite(end) || !Number.isFinite(now)) throw unavailable();
  const remaining=Math.max(0,Math.ceil((end-now)/day));
  return {...base,mode:remaining?'trial':'expired',locked:!remaining,remaining,endsAt:new Date(end).toISOString()};
}

export function paymentConfig(env) {
  const {TEAMS_STRIPE_KEY:key,TEAMS_STRIPE_WEBHOOK:secret,TEAMS_STRIPE_CUSTOMER:customer,
    TEAMS_PULSE_TENANT:tenant,STUDIO_ORIGIN:origin,TEAMS_STRIPE_MODE:mode}=env;
  if (!['live','test'].includes(mode) || !key?.match(new RegExp('^[sr]k_'+mode+'_')) ||
    !secret?.startsWith('whsec_') || !/^cus_[a-zA-Z0-9]+$/.test(customer) ||
    !/^[a-zA-Z0-9_-]{8,64}$/.test(tenant) || !origin ||
    (env.NODE_ENV==='production' && (mode!=='live'||origin!=='https://studio-production-f1a3.up.railway.app'))) return null;
  const rates=Object.fromEntries(tiers.map(t=>[t.rate,env['TEAMS_PRICE_'+t.rate]]));
  if (!Object.values(rates).every(id=>/^price_[a-zA-Z0-9]+$/.test(id)) || new Set(Object.values(rates)).size!==tiers.length) return null;
  return {key,secret,customer,tenant,rates,origin,live:mode==='live'};
}
const ref=value=>typeof value==='string'?value:value?.id;
function matchesPrice(config,price,rate) {
  return price?.id===config.rates[rate] && price.livemode===config.live && price.currency==='mxn' &&
    price.unit_amount===rate*100 && price.billing_scheme==='per_unit' && price.recurring?.interval==='month' &&
    price.recurring.interval_count===1 && price.recurring.usage_type==='licensed' && !price.transform_quantity;
}

// Never use a success redirect, a client-supplied price or a different Pulse product as proof of payment.
export function paidPlan(config,subscription,now) {
  if (subscription.livemode!==config.live || ref(subscription.customer)!==config.customer ||
      subscription.metadata?.workspace!==config.tenant || subscription.metadata?.module!=='etapel_teams' ||
      subscription.status!=='active' || subscription.pause_collection || subscription.items?.data?.length!==1 ||
      subscription.latest_invoice?.status!=='paid') return null;
  const item=subscription.items.data[0];
  if (!Number.isInteger(item.quantity)||item.quantity<1||item.quantity>seats||!(item.current_period_end*1000>now)) return null;
  const {count,rate,total}=quote(item.quantity);
  if (!matchesPrice(config,item.price,rate)) return null;
  return {mode:'active',locked:false,limit:count,monthlyMXN:total,checkout:false,
    endsAt:new Date(item.current_period_end*1000).toISOString(),renewing:!subscription.cancel_at_period_end};
}

export function teamBilling(env=process.env,db,client) {
  const config=paymentConfig(env);
  const pool=db || (env.STUDIO_TEAMS_DB && new Pool({connectionString:env.STUDIO_TEAMS_DB,
    max:4,connectionTimeoutMillis:4000,idleTimeoutMillis:10000,statement_timeout:8000}));
  pool?.on?.('error',()=>console.error('Teams database unavailable'));
  const stripe=config && (client || new Stripe(config.key,{timeout:6000,maxNetworkRetries:1}));
  async function read() {
    if (!pool) throw unavailable();
    const {rows:[row]}=await pool.query('SELECT now() AS stamp, (SELECT started_at FROM studio_teams.trial) AS started');
    return trialState(row.started,row.stamp.getTime());
  }
  // Each entitlement check uses the current subscription, including after a delayed or out-of-order event.
  async function current() {
    const state=await read();
    if (!config || state.mode!=='expired') return state;
    const subscriptions=await stripe.subscriptions.list({customer:config.customer,status:'all',limit:100,expand:['data.latest_invoice']});
    const existing=subscriptions.data.filter(sub=>!['canceled','incomplete_expired'].includes(sub.status) &&
      (sub.metadata?.module==='etapel_teams' || sub.items.data.some(i=>Object.values(config.rates).includes(i.price.id))));
    if (existing.length===1) return paidPlan(config,existing[0],Date.now()) || {...state,mode:'pending'};
    return {...state,checkout:existing.length===0 && !subscriptions.has_more};
  }
  async function start(user) {
    if (!pool) throw unavailable();
    await pool.query('INSERT INTO studio_teams.trial(started_by) VALUES ($1) ON CONFLICT DO NOTHING',[user]);
    return read();
  }
  async function checkout(user,count,minimum) {
    if (!config || !pool) throw unavailable();
    if (!Number.isInteger(count)||count<1||count>seats||count<minimum)
      throw new StudioError(400,'El número de plazas debe cubrir a todos los asesores disponibles.');
    const {rate}=quote(count);
    const conn=await pool.connect();
    let locked=false;
    try {
      const result=await conn.query('SELECT pg_try_advisory_lock(528741) AS acquired');
      locked=result.rows[0].acquired;
      if (!locked || !(await current()).checkout) throw new StudioError(409,'Actualiza Teams antes de continuar.');
      const price=await stripe.prices.retrieve(config.rates[rate]);
      if (!price.active||!matchesPrice(config,price,rate)) throw unavailable();
      // The attempt survives a server restart even if Stripe times out before returning the session.
      let {rows:[attempt]}=await conn.query("SELECT * FROM studio_teams.checkout WHERE created_at>now()-interval '40 minutes' ORDER BY created_at DESC LIMIT 1");
      if (attempt?.session_id) {
        const previous=await stripe.checkout.sessions.retrieve(attempt.session_id);
        if (previous.status==='expired') attempt=null;
        else if (previous.status==='open' && attempt.seats===count && ref(previous.customer)===config.customer && previous.url)
          return {url:previous.url};
        else throw new StudioError(409,'Ya hay un pago en curso. Revisa su estado o espera a que venza.');
      }
      if (attempt && (attempt.seats!==count || Date.now()-attempt.created_at.getTime()>240000))
        throw new StudioError(409,'Hay un pago en curso. Inténtalo más tarde.');
      if (!attempt) {
        const inserted=await conn.query('INSERT INTO studio_teams.checkout(attempt,seats,requested_by) VALUES ($1,$2,$3) RETURNING *',[randomUUID(),count,user]);
        attempt=inserted.rows[0];
      }
      const metadata={workspace:config.tenant,module:'etapel_teams',attempt:attempt.attempt};
      const session=await stripe.checkout.sessions.create({
        integration_identifier:'hosted_web_0001_zjwhqktp',mode:'subscription',locale:'es-419',
        customer:config.customer,client_reference_id:attempt.attempt,metadata,subscription_data:{metadata},
        line_items:[{price:price.id,quantity:count}],expires_at:Math.floor(attempt.created_at.getTime()/1000)+2100,
        success_url:config.origin+'/#teams',cancel_url:config.origin+'/#teams'
      },{idempotencyKey:'etapel-teams-'+attempt.attempt});
      await conn.query('UPDATE studio_teams.checkout SET session_id=$1 WHERE attempt=$2',[session.id,attempt.attempt]);
      if (!session.url) throw unavailable();
      return {url:session.url};
    } finally {
      if (locked) await conn.query('SELECT pg_advisory_unlock(528741)').then(()=>conn.release(),()=>conn.release(true));
      else conn.release();
    }
  }
  async function webhook(raw,signature) {
    if (!config || !pool) throw unavailable();
    let event;
    try { event=stripe.webhooks.constructEvent(raw,signature,config.secret); }
    catch { throw new StudioError(400,'Firma no válida.'); }
    if (event.livemode!==config.live || ref(event.data.object.customer)!==config.customer ||
      !/^(customer\.subscription\.|invoice\.|checkout\.session\.|charge\.)/.test(event.type)) return;
    // Record delivery only. Neither webhooks nor redirects can independently turn Teams on.
    await pool.query('INSERT INTO studio_teams.receipts(event_id,event_type) VALUES ($1,$2) ON CONFLICT DO NOTHING',[event.id,event.type]);
  }
  return {start,current,checkout,webhook};
}
