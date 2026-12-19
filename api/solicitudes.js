// A write-only copy of the site's native submissions. Formspree confirmation
// is reconciled separately by Studio using the same receipt ID.
const allowed = new Set(['https://www.etapel.com', 'https://etapel.com', 'https://etapelv1-2.vercel.app']);
const fields = ['nombre','empresa','telefono','email','perfil','necesidad','estado','tema','mensaje',
  'producto','marca_cabina','modelo_cabina','mantenimiento','fotos_cabina','pagina','idioma'];
const attempts = new Map();

export default async function handler(req, res) {
  res.setHeader('Cache-Control','no-store');
  if (req.method !== 'POST') return res.status(405).end();
  if (!allowed.has(req.headers.origin)) return res.status(403).end();
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return res.status(415).end();
  const data = req.body;
  if (!data || typeof data !== 'object' || JSON.stringify(data).length > 24000 ||
      typeof data.etapel_id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(data.etapel_id))
    return res.status(400).end();
  const payload = Object.fromEntries(fields.filter(k => typeof data[k] === 'string' && data[k].trim()).map(k => [k,data[k].trim()]));
  if (!payload.nombre || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email || '') || payload.email.length > 254 ||
      !((payload.perfil && payload.necesidad) || (payload.tema && payload.empresa) || (payload.marca_cabina && payload.modelo_cabina && payload.mantenimiento)))
    return res.status(400).end();
  const ip = req.headers['x-vercel-forwarded-for'] || req.socket?.remoteAddress;
  const now = Date.now();
  if (attempts.size > 1000) for (const [key, entry] of attempts) if (entry.until < now) attempts.delete(key);
  if (!attempts.has(ip) || attempts.get(ip).until < now) attempts.set(ip,{count:0,until:now+60000});
  if (++attempts.get(ip).count > 12) return res.status(429).end();
  const { DIRECTUS_URL, ETAPEL_FORMS_TOKEN } = process.env;
  if (!DIRECTUS_URL || !ETAPEL_FORMS_TOKEN) return res.status(503).end();
  try {
    const result = await fetch(new URL('/items/etapel_submissions',DIRECTUS_URL), {
      method:'POST', headers:{ Authorization:'Bearer ' + ETAPEL_FORMS_TOKEN, 'Content-Type':'application/json' },
      body:JSON.stringify({ id:data.etapel_id, received_at:new Date().toISOString(), payload }),
      signal:AbortSignal.timeout(8000), redirect:'error'
    });
    return res.status(result.ok ? 204 : 502).end();
  } catch { return res.status(503).end(); }
}
