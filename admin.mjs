// JSON API for the embedded admin dashboard. Every call carries the Shopify
// session token (App Bridge) in "Authorization: Bearer <id_token>".
import { Hono } from 'hono';
import { makeDb, DEFAULT_SETTINGS } from '../db.mjs';
import { verifySessionToken, ensureOfflineToken, makeAdmin } from '../shopify.mjs';
import { makeStripe } from '../stripe.mjs';
import {
  decideApplication, setCreatorStatus, applyCapacity, assignDelivery, setDeliveryStatus,
  payout, owed, creatorStats, waReady, sendWhatsApp, dispatchDelivery, canCarry, smsReady, sendSms,
} from '../logic.mjs';
import { sameCity } from '../cities.mjs';

const api = new Hono();
const J = (s) => { try { return JSON.parse(s || 'null'); } catch { return null; } };
const fail = (c, e, code = 400) => c.json({ ok: false, error: String(e?.message || e) }, code);

api.use('*', async (c, next) => {
  const auth = c.req.header('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) return fail(c, 'Missing session token', 401);
  let s;
  try { s = await verifySessionToken(c.env, token); } catch (e) { return fail(c, 'Invalid session: ' + e.message, 401); }
  try {
    const fresh = await ensureOfflineToken(c.env, s.shop, token);
    if (fresh) {
      // First open after install (or re-auth): subscribe orders/create + app/uninstalled.
      // Safe to repeat: existing subscriptions to this URL are skipped.
      const job = makeAdmin(c.env, s.shop).registerWebhooks(new URL(c.req.url).origin)
        .catch((e) => console.error('webhooks', e.message));
      let ctx = null; try { ctx = c.executionCtx; } catch { /* tests */ }
      if (ctx?.waitUntil) ctx.waitUntil(job); else await job;
    }
  } catch (e) { return fail(c, 'Could not authorise with Shopify: ' + e.message, 401); }
  c.set('shop', s.shop);
  await next();
});

api.get('/overview', async (c) => {
  const db = makeDb(c.env);
  const one = (sql, a = []) => db.get(sql, a);
  const [apps, prods, orders, owedC, owedK, active, unassigned, creators, couriers] = await Promise.all([
    one(`SELECT COUNT(*) n FROM mb_applications WHERE status='pending'`),
    one(`SELECT COUNT(*) n FROM mb_products WHERE status IN ('pending','edited')`),
    one(`SELECT COUNT(*) n FROM mb_orders WHERE created_at >= datetime('now','-1 day')`),
    one(`SELECT COALESCE(SUM(net_cents),0) n FROM mb_earnings WHERE paid_out=0`),
    one(`SELECT COALESCE(SUM(fee_cents),0) n FROM mb_deliveries WHERE status='delivered' AND paid_out=0`),
    one(`SELECT COUNT(*) n FROM mb_deliveries WHERE status IN ('assigned','picked_up','on_way')`),
    one(`SELECT COUNT(*) n FROM mb_deliveries WHERE status='unassigned'`),
    one(`SELECT COUNT(*) n FROM mb_creators WHERE status='approved'`),
    one(`SELECT COUNT(*) n FROM mb_couriers WHERE status='approved'`),
  ]);
  const sales = await db.get(`SELECT COALESCE(SUM(gross_cents),0) gross, COALESCE(SUM(commission_cents),0) commission FROM mb_earnings WHERE created_at >= datetime('now','-30 days')`);
  const recent = await db.all(`SELECT order_id, order_name, city, customer_name, total, created_at FROM mb_orders ORDER BY created_at DESC LIMIT 8`);
  return c.json({ ok: true, counts: {
    applications: apps.n, products: prods.n, orders24h: orders.n, owedCreators: owedC.n, owedCouriers: owedK.n,
    activeDeliveries: active.n, unassigned: unassigned.n, creators: creators.n, couriers: couriers.n,
  }, sales30: sales, recent, stripe: makeStripe(c.env).enabled, shop: c.get('shop') });
});

/* ---------------- applications ---------------- */
api.get('/applications', async (c) => {
  const db = makeDb(c.env);
  const { kind = '', status = 'pending' } = c.req.query();
  const rows = await db.all(
    `SELECT * FROM mb_applications WHERE (? = '' OR kind = ?) AND (? = 'all' OR status = ?) ORDER BY id DESC LIMIT 200`,
    [kind, kind, status, status]);
  const docs = rows.length ? await db.all(`SELECT id, application_id, doc_type, name, mime, size FROM mb_documents WHERE application_id IN (${rows.map(() => '?').join(',')})`, rows.map((r) => r.id)) : [];
  return c.json({ ok: true, applications: rows.map((r) => ({ ...r, data: J(r.data) || {}, images: J(r.images) || [],
    documents: docs.filter((d) => d.application_id === r.id) })) });
});
// Opens one private application document (ID, licence, business registration) for the store owner.
api.get('/documents/:id', async (c) => {
  const d = await makeDb(c.env).get('SELECT id, doc_type, name, mime, data FROM mb_documents WHERE id = ?', [Number(c.req.param('id'))]);
  if (!d) return fail(c, 'Not found', 404);
  return c.json({ ok: true, document: d });
});
api.post('/applications/:id/:action', async (c) => {
  const { id, action } = c.req.param();
  const { note = '' } = await c.req.json().catch(() => ({}));
  if (!['approve', 'reject'].includes(action)) return fail(c, 'Unknown action');
  try { return c.json(await decideApplication(c.env, Number(id), action === 'approve', note)); } catch (e) { return fail(c, e); }
});

/* ---------------- creators ---------------- */
api.get('/creators', async (c) => {
  const db = makeDb(c.env);
  const rows = await db.all(`
    SELECT cr.*,
      (SELECT COUNT(*) FROM mb_products p WHERE p.creator_id = cr.id AND p.status IN ('approved','edited')) live,
      (SELECT COUNT(*) FROM mb_products p WHERE p.creator_id = cr.id AND p.status = 'pending') pending,
      (SELECT COALESCE(SUM(net_cents),0) FROM mb_earnings e WHERE e.creator_id = cr.id AND e.paid_out = 0) owed_cents,
      (SELECT COALESCE(SUM(net_cents),0) FROM mb_earnings e WHERE e.creator_id = cr.id) total_cents
    FROM mb_creators cr ORDER BY cr.name`);
  return c.json({ ok: true, creators: rows });
});
api.get('/creators/:id', async (c) => {
  const db = makeDb(c.env);
  const id = Number(c.req.param('id'));
  const creator = await db.get('SELECT * FROM mb_creators WHERE id = ?', [id]);
  if (!creator) return fail(c, 'Not found', 404);
  const products = await db.all('SELECT id, title, status, creator_price, list_price, image_url, handle, updated_at FROM mb_products WHERE creator_id = ? ORDER BY id DESC', [id]);
  const payouts = await db.all(`SELECT * FROM mb_payouts WHERE party='creator' AND party_id = ? ORDER BY id DESC LIMIT 20`, [id]);
  const earnings = await db.all('SELECT * FROM mb_earnings WHERE creator_id = ? ORDER BY id DESC LIMIT 30', [id]);
  return c.json({ ok: true, creator, stats: await creatorStats(db, id), products, payouts, earnings });
});
api.post('/creators/:id', async (c) => {
  const db = makeDb(c.env);
  const id = Number(c.req.param('id'));
  const b = await c.req.json().catch(() => ({}));
  const cur = await db.get('SELECT * FROM mb_creators WHERE id = ?', [id]);
  if (!cur) return fail(c, 'Not found', 404);
  try {
    if (b.status && b.status !== cur.status) await setCreatorStatus(c.env, id, b.status === 'approved' ? 'approved' : 'suspended');
    const capacity = b.capacity_daily != null ? Math.max(0, parseInt(b.capacity_daily, 10) || 0) : cur.capacity_daily;
    const commission = b.commission_pct === '' || b.commission_pct == null ? null : Number(b.commission_pct);
    await db.run('UPDATE mb_creators SET capacity_daily = ?, commission_pct = ?, city = COALESCE(?, city) WHERE id = ?',
      [capacity, commission, b.city ?? null, id]);
    if (capacity !== cur.capacity_daily) await applyCapacity(c.env, id);
    if (b.city != null && b.city !== cur.city) {
      const fresh = await db.get('SELECT * FROM mb_creators WHERE id = ?', [id]);
      await makeAdmin(c.env).upsertCreatorEntry(fresh, fresh.status === 'approved');
    }
    return c.json({ ok: true });
  } catch (e) { return fail(c, e); }
});

/* ---------------- products ---------------- */
api.get('/products', async (c) => {
  const db = makeDb(c.env);
  const { status = 'review' } = c.req.query();
  const where = status === 'review' ? `p.status IN ('pending','edited')` : status === 'all' ? '1=1' : 'p.status = ?';
  const rows = await db.all(
    `SELECT p.*, cr.name creator_name, cr.vendor FROM mb_products p JOIN mb_creators cr ON cr.id = p.creator_id
     WHERE ${where} ORDER BY p.updated_at DESC LIMIT 200`, status === 'review' || status === 'all' ? [] : [status]);
  return c.json({ ok: true, products: rows.map((r) => ({ ...r, data: J(r.data) || {} })) });
});
// Preparation time the creator committed to for a product: approve or decline (with a reason the creator sees).
api.post('/products/:id/prep', async (c) => {
  const db = makeDb(c.env);
  const { decision = '', note = '' } = await c.req.json().catch(() => ({}));
  const p = await db.get('SELECT * FROM mb_products WHERE id = ?', [c.req.param('id')]);
  if (!p) return fail(c, 'Not found', 404);
  const d = J(p.data) || {};
  if (!d.prep_minutes) return fail(c, 'The creator has not set a preparation time.');
  if (!['approve', 'decline'].includes(decision)) return fail(c, 'Unknown decision');
  d.prep_status = decision === 'approve' ? 'approved' : 'declined';
  d.prep_note = decision === 'decline' ? String(note).slice(0, 200) : '';
  await db.run('UPDATE mb_products SET data = ? WHERE id = ?', [JSON.stringify(d), p.id]);
  try {
    await db.run('INSERT INTO mb_notes (party, party_id, title, body, url) VALUES (?,?,?,?,?)', ['creator', p.creator_id,
      decision === 'approve' ? `זמן ההכנה של "${p.title}" אושר` : `זמן ההכנה של "${p.title}" לא אושר`, d.prep_note || '', '/products/' + p.id]);
  } catch (e) { console.error(e); }
  return c.json({ ok: true });
});

api.post('/products/:id/:action', async (c) => {
  const db = makeDb(c.env);
  const { id, action } = c.req.param();
  const { reason = '' } = await c.req.json().catch(() => ({}));
  const p = await db.get('SELECT p.*, cr.status creator_status, cr.email FROM mb_products p JOIN mb_creators cr ON cr.id = p.creator_id WHERE p.id = ?', [id]);
  if (!p) return fail(c, 'Not found', 404);
  const admin = makeAdmin(c.env);
  try {
    if (action === 'approve') {
      if (p.creator_status !== 'approved') return fail(c, 'The creator is suspended.');
      await admin.setStatus(p.shopify_gid, 'ACTIVE');
      await db.run(`UPDATE mb_products SET status='approved', reject_reason=NULL, updated_at=datetime('now') WHERE id=?`, [id]);
      await applyCapacity(c.env, p.creator_id).catch((e) => console.error(e));
    } else if (action === 'reject' || action === 'hide') {
      await admin.setStatus(p.shopify_gid, 'DRAFT');
      await db.run(`UPDATE mb_products SET status=?, reject_reason=?, updated_at=datetime('now') WHERE id=?`, [action === 'reject' ? 'rejected' : 'hidden', reason, id]);
    } else return fail(c, 'Unknown action');
    return c.json({ ok: true });
  } catch (e) { return fail(c, e); }
});

/* ---------------- orders & earnings ---------------- */
// One row per order with everything needed to act on it: delivery step, courier, offers, creators' preparation,
// and which couriers can take it (city + vehicle).
api.get('/orders', async (c) => {
  const db = makeDb(c.env);
  const rows = await db.all(`
    SELECT o.*, d.id delivery_id, d.status delivery_status, d.courier_id, d.offered_at, d.assigned_at, d.picked_at, d.on_way_at, d.delivered_at,
      d.required_vehicle, d.deliver_on, d.pickup_photo, d.failed_note, d.fee_cents, k.name courier_name, k.phone courier_phone,
      (SELECT COUNT(*) FROM mb_offers f WHERE f.delivery_id = d.id) offers_sent,
      (SELECT COUNT(*) FROM mb_offers f WHERE f.delivery_id = d.id AND f.status = 'declined') offers_declined
    FROM mb_orders o LEFT JOIN mb_deliveries d ON d.order_id = o.order_id LEFT JOIN mb_couriers k ON k.id = d.courier_id
    ORDER BY o.created_at DESC LIMIT 200`);
  const names = Object.fromEntries((await db.all('SELECT id, name FROM mb_creators')).map((r) => [r.id, r.name]));
  const couriers = await db.all(`SELECT id, name, city, areas, vehicle FROM mb_couriers WHERE status = 'approved' ORDER BY name`);
  const prep = await db.all(`SELECT * FROM mb_prep WHERE order_id IN (${rows.map(() => '?').join(',') || "''"})`, rows.map((r) => r.order_id));
  return c.json({ ok: true, couriers: couriers.map((k) => ({ id: k.id, name: k.name, city: k.city, vehicle: k.vehicle })),
    orders: rows.map((o) => ({ ...o, line_items: J(o.line_items) || [], creators: (J(o.creator_ids) || []).map((i) => names[i] || i),
      prep: prep.filter((p) => p.order_id === o.order_id).map((p) => ({ ...p, creator: names[p.creator_id] || p.creator_id })),
      matches: couriers.filter((k) => o.city && ((J(k.areas) || []).some((a) => sameCity(a, o.city)) || sameCity(k.city, o.city)) && canCarry(k, o.required_vehicle)).map((k) => k.id),
    })) });
});
api.get('/orders/:id', async (c) => {
  const db = makeDb(c.env);
  const o = await db.get('SELECT * FROM mb_orders WHERE order_id = ?', [c.req.param('id')]);
  if (!o) return fail(c, 'Not found', 404);
  const d = await db.get('SELECT d.*, k.name courier_name, k.phone courier_phone, k.vehicle courier_vehicle FROM mb_deliveries d LEFT JOIN mb_couriers k ON k.id = d.courier_id WHERE d.order_id = ?', [o.order_id]);
  const offers = d ? await db.all('SELECT f.*, k.name FROM mb_offers f JOIN mb_couriers k ON k.id = f.courier_id WHERE f.delivery_id = ? ORDER BY f.id', [d.id]) : [];
  const prep = await db.all('SELECT p.*, cr.name, cr.phone, cr.pickup_address, cr.city FROM mb_prep p JOIN mb_creators cr ON cr.id = p.creator_id WHERE p.order_id = ?', [o.order_id]);
  return c.json({ ok: true, order: { ...o, line_items: J(o.line_items) || [], address: J(o.address) || {} }, delivery: d ? { ...d, address: J(d.address) || {} } : null, offers, prep });
});
api.get('/earnings', async (c) => {
  const db = makeDb(c.env);
  const creators = await db.all(`
    SELECT cr.id, cr.name, cr.email, cr.stripe_account_id,
      COALESCE(SUM(CASE WHEN e.paid_out=0 THEN e.net_cents ELSE 0 END),0) owed_cents,
      COALESCE(SUM(e.net_cents),0) total_cents, COALESCE(SUM(e.commission_cents),0) commission_cents, COUNT(e.id) orders
    FROM mb_creators cr LEFT JOIN mb_earnings e ON e.creator_id = cr.id GROUP BY cr.id ORDER BY owed_cents DESC`);
  const couriers = await db.all(`
    SELECT k.id, k.name, k.email, k.stripe_account_id,
      COALESCE(SUM(CASE WHEN d.status='delivered' AND d.paid_out=0 THEN d.fee_cents ELSE 0 END),0) owed_cents,
      COALESCE(SUM(CASE WHEN d.status='delivered' THEN d.fee_cents ELSE 0 END),0) total_cents,
      COALESCE(SUM(CASE WHEN d.status='delivered' THEN 1 ELSE 0 END),0) delivered
    FROM mb_couriers k LEFT JOIN mb_deliveries d ON d.courier_id = k.id GROUP BY k.id ORDER BY owed_cents DESC`);
  const payouts = await db.all(`SELECT p.*, CASE p.party WHEN 'creator' THEN (SELECT name FROM mb_creators WHERE id=p.party_id) ELSE (SELECT name FROM mb_couriers WHERE id=p.party_id) END name
    FROM mb_payouts p ORDER BY p.id DESC LIMIT 50`);
  return c.json({ ok: true, creators, couriers, payouts, stripe: makeStripe(c.env).enabled });
});
api.post('/payout', async (c) => {
  const { party, id, method = 'manual', reference = '' } = await c.req.json().catch(() => ({}));
  if (!['creator', 'courier'].includes(party)) return fail(c, 'Unknown party');
  try { return c.json(await payout(c.env, party, Number(id), method === 'stripe' ? 'stripe' : 'manual', reference)); } catch (e) { return fail(c, e); }
});

/* ---------------- couriers & deliveries ---------------- */
api.get('/couriers', async (c) => {
  const db = makeDb(c.env);
  const rows = await db.all(`SELECT k.*,
      (SELECT COUNT(*) FROM mb_deliveries d WHERE d.courier_id = k.id AND d.status IN ('assigned','picked_up','on_way')) active,
      (SELECT COUNT(*) FROM mb_deliveries d WHERE d.courier_id = k.id AND d.status = 'delivered') delivered
    FROM mb_couriers k ORDER BY k.name`);
  for (const r of rows) r.owed_cents = await owed(db, 'courier', r.id);
  return c.json({ ok: true, couriers: rows.map((r) => ({ ...r, areas: J(r.areas) || [], availability: J(r.availability) || {} })) });
});
api.post('/couriers/:id', async (c) => {
  const db = makeDb(c.env);
  const id = Number(c.req.param('id'));
  const b = await c.req.json().catch(() => ({}));
  const cur = await db.get('SELECT * FROM mb_couriers WHERE id = ?', [id]);
  if (!cur) return fail(c, 'Not found', 404);
  const fee = b.fee_ils === '' || b.fee_ils == null ? null : Number(b.fee_ils);
  const areas = Array.isArray(b.areas) ? JSON.stringify(b.areas) : cur.areas;
  const status = b.status === 'suspended' ? 'suspended' : b.status === 'approved' ? 'approved' : cur.status;
  await db.run('UPDATE mb_couriers SET fee_ils = ?, areas = ?, status = ? WHERE id = ?', [fee, areas, status, id]);
  if (status !== cur.status) {
    try {
      const a = makeAdmin(c.env);
      if (status === 'approved') await a.tagCustomer({ email: cur.email }, ['courier-approved'], ['courier-suspended']);
      else await a.tagCustomer({ email: cur.email }, ['courier-suspended'], ['courier-approved']);
    } catch (e) { console.error(e); }
  }
  return c.json({ ok: true });
});
api.get('/deliveries', async (c) => {
  const db = makeDb(c.env);
  const { status = 'open' } = c.req.query();
  const where = status === 'open' ? `d.status IN ('unassigned','assigned','picked_up','on_way','failed')` : status === 'all' ? '1=1' : 'd.status = ?';
  const rows = await db.all(`SELECT d.*, k.name courier_name FROM mb_deliveries d LEFT JOIN mb_couriers k ON k.id = d.courier_id
    WHERE ${where} ORDER BY d.id DESC LIMIT 300`, ['open', 'all'].includes(status) ? [] : [status]);
  return c.json({ ok: true, deliveries: rows.map((r) => ({ ...r, address: J(r.address) || {} })) });
});
api.post('/deliveries/:id/assign', async (c) => {
  const { courier_id } = await c.req.json().catch(() => ({}));
  try {
    if (courier_id === 'auto' || courier_id === 'tender' || courier_id === 'direct') {
      const r = await dispatchDelivery(c.env, Number(c.req.param('id')), courier_id === 'auto' ? null : courier_id);
      return c.json(r, r.ok ? 200 : 400);
    }
    await assignDelivery(c.env, Number(c.req.param('id')), courier_id ? Number(courier_id) : null);
    return c.json({ ok: true });
  } catch (e) { return fail(c, e); }
});
api.post('/deliveries/:id/status', async (c) => {
  const { status, note = '' } = await c.req.json().catch(() => ({}));
  if (!['assigned', 'picked_up', 'on_way', 'delivered', 'failed'].includes(status)) return fail(c, 'Unknown status');
  try { return c.json(await setDeliveryStatus(c.env, Number(c.req.param('id')), status, null, { note })); } catch (e) { return fail(c, e); }
});

/* ---------------- settings ---------------- */
api.get('/settings', async (c) => {
  const s = await makeDb(c.env).settings();
  return c.json({ ok: true, settings: s, env: {
    stripe: makeStripe(c.env).enabled, email: !!(c.env.RESEND_API_KEY && c.env.NOTIFY_FROM), proxy: c.env.PROXY_PREFIX || '/apps/mb', shop: c.get('shop'),
    whatsapp: waReady(c.env), sms: smsReady(c.env),
  } });
});
api.post('/settings', async (c) => {
  const db = makeDb(c.env);
  const b = await c.req.json().catch(() => ({}));
  for (const k of Object.keys(DEFAULT_SETTINGS)) {
    if (b[k] === undefined) continue;
    let v = String(b[k]).trim();
    if (['commission_pct', 'uplift_ils', 'courier_fee_ils', 'review_days'].includes(k)) v = String(Math.max(0, Number(v) || 0));
    if (['tender_minutes', 'default_prep_minutes'].includes(k)) { const n = Math.round(Number(v)); v = n > 0 ? String(n) : DEFAULT_SETTINGS[k]; }
    if (k === 'dispatch_mode') v = v === 'direct' ? 'direct' : 'tender';
    if (['auto_assign_couriers', 'enforce_capacity', 'weekend_queue', 'whatsapp_enabled', 'sms_enabled'].includes(k)) v = v === '1' || v === 'true' ? '1' : '0';
    if (['wa_template_creator', 'wa_template_courier', 'wa_template_offer'].includes(k)) v = v.toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (k === 'wa_lang') v = v.replace(/[^A-Za-z_]/g, '') || 'he';
    await db.setSetting(k, v);
  }
  return c.json({ ok: true });
});
// Sends Meta's built-in "hello_world" test template to check the WhatsApp connection.
api.post('/whatsapp-test', async (c) => {
  const { to = '' } = await c.req.json().catch(() => ({}));
  if (!waReady(c.env)) return fail(c, 'WhatsApp is not connected (WHATSAPP_TOKEN / WHATSAPP_PHONE_ID secrets are missing).');
  const sent = await sendWhatsApp(c.env, to, 'hello_world', 'en_US');
  return sent ? c.json({ ok: true }) : fail(c, 'WhatsApp did not accept the message. Check the number, the token and the Cloudflare logs.');
});
api.post('/sms-test', async (c) => {
  const { to = '' } = await c.req.json().catch(() => ({}));
  if (!smsReady(c.env)) return fail(c, 'SMS is not connected (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_FROM secrets are missing).');
  return (await sendSms(c.env, to, 'Mercado Bloom: בדיקת SMS')) ? c.json({ ok: true }) : fail(c, 'The SMS was not accepted. Check the number and the Cloudflare logs.');
});
api.post('/resync', async (c) => {
  const db = makeDb(c.env);
  const admin = makeAdmin(c.env);
  const out = { creators: 0, errors: [] };
  for (const cr of await db.all('SELECT * FROM mb_creators')) {
    try {
      const id = await admin.upsertCreatorEntry(cr, cr.status === 'approved');
      await db.run('UPDATE mb_creators SET metaobject_id = ? WHERE id = ?', [id, cr.id]);
      out.creators++;
    } catch (e) { out.errors.push(cr.name + ': ' + e.message); }
  }
  return c.json({ ok: true, ...out });
});

export default api;
