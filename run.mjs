// End-to-end test against a local SQLite file and a mocked Shopify Admin API.
// Run: npm test   (needs: npm install, then node >= 18)
import { createClient } from '@libsql/client';
import { SignJWT } from 'jose';
import { rmSync } from 'node:fs';
import { createHmac } from 'node:crypto';

const DBFILE = '/tmp/mb-e2e.db';
rmSync(DBFILE, { force: true });
const SHOP = 'test-shop.myshopify.com';
const env = {
  SHOP, SHOPIFY_API_KEY: 'test-key', SHOPIFY_API_SECRET: 'test-secret', API_VERSION: '2026-10', PROXY_PREFIX: '/apps/mb',
  __dbClient: createClient({ url: 'file:' + DBFILE }),
};
const db = env.__dbClient;

/* ---------- legacy data (old Obsidian Bloom tables) ---------- */
await db.executeMultiple(`
  CREATE TABLE vendors (id INTEGER PRIMARY KEY, email TEXT, password_hash TEXT, business_name TEXT, vat TEXT, stripe_account_id TEXT, status TEXT DEFAULT 'active', created_at TEXT);
  CREATE TABLE products (id INTEGER PRIMARY KEY, vendor_id INTEGER, shopify_product_id TEXT, shopify_product_gid TEXT, title TEXT, price TEXT, status TEXT, created_at TEXT);
  CREATE TABLE earnings (id INTEGER PRIMARY KEY, vendor_id INTEGER, order_id TEXT, gross_cents INTEGER, commission_cents INTEGER, net_cents INTEGER, currency TEXT, paid_out INTEGER, created_at TEXT);
  INSERT INTO vendors VALUES (1,'old@ex.com','x','Old Florist','',NULL,'active','2026-01-01');
  INSERT INTO products VALUES (1,1,'555','gid://shopify/Product/555','Old bouquet','100.00','approved','2026-01-02');
  INSERT INTO earnings VALUES (1,1,'900',10000,1500,8500,'ils',0,'2026-01-03');
`);

/* ---------- Shopify mock ---------- */
const calls = [];
let nextId = 1000;
const customers = {}; // email -> {id, tags:Set}
const mock = {
  token: { access_token: 'shpat_1', expires_in: 3600, refresh_token: 'rt_1', refresh_token_expires_in: 7776000, scope: 'x' },
  gql(query, v) {
    const name = (query.match(/(stagedUploadsCreate|fileCreate|productSet|productUpdate|publishablePublish|inventorySetQuantities|customerByIdentifier|customerCreate|tagsAdd|tagsRemove|metaobjectUpsert|metaobjectByHandle|fulfillmentEventCreate|fulfillmentCreate|fulfillmentOrders|webhookSubscriptionCreate|webhookSubscriptions|deliveryProfileCreate|deliveryProfileUpdate|deliveryProfiles|locations|publications|media\(|variants\(first|customer\(id)/) || [])[1];
    calls.push({ name, v });
    switch (name) {
      case 'stagedUploadsCreate': return { stagedUploadsCreate: { stagedTargets: v.input.map((f, i) => ({ url: 'https://upload.test/', resourceUrl: 'https://res.test/' + i + '/' + f.filename, parameters: [{ name: 'key', value: 'k' }] })), userErrors: [] } };
      case 'fileCreate': return { fileCreate: { files: [{ id: 'gid://shopify/MediaImage/1', fileStatus: 'READY', image: { url: 'https://cdn.test/logo.jpg' } }], userErrors: [] } };
      case 'locations': return { locations: { nodes: [{ id: 'gid://shopify/Location/1', isActive: true, fulfillsOnlineOrders: true }] } };
      case 'publications': return { publications: { nodes: [{ id: 'gid://shopify/Publication/9', name: 'Online Store', catalog: { title: 'Online Store' } }] } };
      case 'productSet': {
        const id = v.identifier?.id || 'gid://shopify/Product/' + (nextId++);
        return { productSet: { product: { id, handle: 'p-' + id.split('/').pop(), status: v.input.status, featuredMedia: { preview: { image: { url: 'https://cdn.test/p.jpg' } } },
          variants: { nodes: v.input.variants.map((x, i) => ({ id: id.replace('Product', 'ProductVariant') + '-' + i })) } }, userErrors: [] } };
      }
      case 'productUpdate': return { productUpdate: { product: { id: v.product.id, status: v.product.status }, userErrors: [] } };
      case 'publishablePublish': return { publishablePublish: { userErrors: [] } };
      case 'variants(first': return { product: { variants: { nodes: [{ title: 'קטן', inventoryItem: { id: 'gid://shopify/InventoryItem/1' } }, { title: 'גדול', inventoryItem: { id: 'gid://shopify/InventoryItem/2' } }] } } };
      case 'inventorySetQuantities': return { inventorySetQuantities: { userErrors: [] } };
      case 'media(': return { product: { media: { nodes: [{ id: 'm1', image: { url: 'https://cdn.test/p.jpg' } }] } } };
      case 'customerByIdentifier': { const c = customers[v.identifier.emailAddress]; return { customer: c ? { id: c.id, email: v.identifier.emailAddress, tags: [...c.tags] } : null }; }
      case 'customerCreate': { const id = 'gid://shopify/Customer/' + (nextId++); customers[v.input.email] = { id, tags: new Set(v.input.tags) }; return { customerCreate: { customer: { id }, userErrors: [] } }; }
      case 'tagsAdd': case 'tagsRemove': {
        const c = Object.values(customers).find((x) => x.id === v.id);
        if (c) v.tags.forEach((t) => (name === 'tagsAdd' ? c.tags.add(t) : c.tags.delete(t)));
        return { [name]: { userErrors: [] } };
      }
      case 'customer(id': { const e = Object.entries(customers).find(([, x]) => x.id === v.id); return { customer: e ? { id: v.id, email: e[0], tags: [...e[1].tags] } : null }; }
      case 'metaobjectUpsert': if (!/^[a-z0-9][a-z0-9_-]*$/.test(v.handle.handle)) return { metaobjectUpsert: { metaobject: null, userErrors: [{ field: ['handle'], message: 'Handle is invalid' }] } }; return { metaobjectUpsert: { metaobject: { id: 'gid://shopify/Metaobject/' + v.handle.handle }, userErrors: [] } };
      case 'metaobjectByHandle': return { metaobjectByHandle: { field: { value: 'אבו גוש | ירושלים\nתל אביב יפו | תל אביב\nחיפה | חיפה' } } };
      case 'fulfillmentOrders': return { order: { fulfillmentOrders: { nodes: mock.fulfilled ? [] : [{ id: 'gid://shopify/FulfillmentOrder/1', status: 'OPEN' }] }, fulfillments: mock.fulfilled ? [{ id: 'gid://shopify/Fulfillment/1' }] : [] } };
      case 'fulfillmentEventCreate': return { fulfillmentEventCreate: { fulfillmentEvent: { id: 'e1', status: v.e.status }, userErrors: [] } };
      case 'webhookSubscriptions': return { webhookSubscriptions: { nodes: [] } };
      case 'webhookSubscriptionCreate': return { webhookSubscriptionCreate: { webhookSubscription: { id: 'w' + (nextId++) }, userErrors: [] } };
      case 'deliveryProfiles': return { deliveryProfiles: { nodes: [{ id: 'gid://shopify/DeliveryProfile/1', name: 'General', default: true }, ...(mock.paidProfile ? [{ id: 'gid://shopify/DeliveryProfile/2', name: 'Mercado Bloom – משלוח בתשלום', default: false }] : [])] } };
      case 'deliveryProfileCreate': mock.paidProfile = true; return { deliveryProfileCreate: { profile: { id: 'gid://shopify/DeliveryProfile/2' }, userErrors: [] } };
      case 'deliveryProfileUpdate': return { deliveryProfileUpdate: { profile: { id: v.id }, userErrors: [] } };
      case 'fulfillmentCreate': mock.fulfilled = true; return { fulfillmentCreate: { fulfillment: { id: 'gid://shopify/Fulfillment/1' }, userErrors: [] } };
      default: throw new Error('Unmocked GraphQL: ' + query.slice(0, 80));
    }
  },
};
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  if (url === `https://${SHOP}/admin/oauth/access_token`) {
    const body = new URLSearchParams(init.body);
    calls.push({ name: 'token:' + body.get('grant_type'), v: Object.fromEntries(body) });
    return new Response(JSON.stringify(mock.token), { status: 200 });
  }
  if (url === `https://${SHOP}/admin/api/2026-10/graphql.json`) {
    if (init.headers['X-Shopify-Access-Token'] !== mock.token.access_token) return new Response('{"errors":"auth"}', { status: 401 });
    const { query, variables } = JSON.parse(init.body);
    return new Response(JSON.stringify({ data: mock.gql(query, variables) }), { status: 200 });
  }
  throw new Error('Unexpected fetch ' + url);
};

const { app, default: worker } = await import('../src/index.mjs');

/* ---------- helpers ---------- */
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };
const sessionToken = (aud = env.SHOPIFY_API_KEY) => new SignJWT({ dest: `https://${SHOP}`, iss: `https://${SHOP}/admin`, sub: '42' })
  .setProtectedHeader({ alg: 'HS256' }).setAudience(aud).setIssuedAt().setExpirationTime('1m').sign(new TextEncoder().encode(env.SHOPIFY_API_SECRET));
const admin = async (path, body, tok) => {
  const r = await app.request('/admin-api' + path, {
    method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + (tok || await sessionToken()), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  }, env);
  return { status: r.status, json: await r.json() };
};
function signed(path, customerId = '') {
  const params = { shop: SHOP, logged_in_customer_id: customerId, path_prefix: '/apps/mb', timestamp: String(Math.floor(Date.now() / 1000)) };
  const msg = Object.keys(params).map((k) => `${k}=${params[k]}`).sort().join('');
  const sig = createHmac('sha256', env.SHOPIFY_API_SECRET).update(msg).digest('hex');
  return '/proxy' + path + '?' + new URLSearchParams({ ...params, signature: sig });
}
const proxy = async (path, customerId, body) => {
  const r = await app.request(signed(path, customerId), body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}, env);
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, ct, body: ct.includes('json') ? await r.json() : await r.text() };
};
const webhook = async (topic, payload, good = true) => {
  const raw = JSON.stringify(payload);
  const h = good ? createHmac('sha256', env.SHOPIFY_API_SECRET).update(raw).digest('base64') : 'bad';
  const r = await app.request('/webhooks', { method: 'POST', headers: { 'X-Shopify-Topic': topic, 'X-Shopify-Hmac-Sha256': h, 'X-Shopify-Shop-Domain': SHOP }, body: raw }, env);
  return r.status;
};
const q = async (sql, a = []) => (await db.execute({ sql, args: a })).rows;

/* ---------- tests ---------- */
console.log('Install & security');
let r = await app.request('/?shop=' + SHOP + '&host=abc', {}, env);
let html = await r.text();
ok(r.status === 200 && html.includes('content="test-key"') && r.headers.get('content-security-policy').includes(SHOP), 'admin page served with API key + CSP');
r = await admin('/overview', null, await sessionToken('wrong-aud'));
ok(r.status === 401, 'session token for another app is rejected');
r = await admin('/overview');
ok(r.status === 200 && r.json.ok, 'overview works with a valid session token');
ok(calls.some((c) => c.name === 'token:urn:ietf:params:oauth:grant-type:token-exchange' && c.v.expiring === '1'), 'token exchange asks for an expiring offline token');
ok(['ORDERS_CREATE', 'APP_UNINSTALLED'].every((t) => calls.some((c) => c.name === 'webhookSubscriptionCreate' && c.v.topic === t && /\/webhooks$/.test(c.v.sub.uri))), 'first open subscribes orders/create + app/uninstalled webhooks');
ok((await q('SELECT refresh_token FROM mb_shops'))[0].refresh_token === 'rt_1', 'refresh token stored');
ok((await app.request('/proxy/creator?shop=' + SHOP, {}, env)).status === 401, 'unsigned proxy request rejected');
ok((await app.request(signed('/creator').replace(/signature=[0-9a-f]+/, 'signature=00'), {}, env)).status === 401, 'tampered proxy signature rejected');
ok((await webhook('orders/create', { id: 1 }, false)) === 401, 'webhook with bad HMAC rejected');

console.log('Legacy migration');
ok((await q('SELECT COUNT(*) n FROM mb_creators WHERE legacy_vendor_id = 1'))[0].n === 1, 'old vendor copied to mb_creators');
ok((await q('SELECT COUNT(*) n FROM mb_products'))[0].n === 1 && (await q('SELECT COUNT(*) n FROM mb_earnings'))[0].n === 1, 'old products and earnings copied');

console.log('Applications');
r = await proxy('/api/upload-target', '', { files: [{ name: 'a.jpg', type: 'image/jpeg', size: 1000 }, { name: 'x.exe', type: 'application/x', size: 10 }] });
ok(r.body.ok && r.body.targets.length === 1, 'upload target only for images');
const PNG = Buffer.alloc(600, 7).toString('base64');
const doc = async (doc_type, mime = 'image/jpeg') => (await proxy('/api/apply-doc', '', { doc_type, mime, name: doc_type + '.jpg', data: PNG })).body;
r = await proxy('/api/apply-doc', '', { doc_type: 'id_image', mime: 'application/x-msdownload', data: PNG });
ok(!r.body.ok, 'documents: only images or PDF accepted');
r = await proxy('/api/apply-doc', '', { doc_type: 'passport', mime: 'image/jpeg', data: PNG });
ok(!r.body.ok, 'documents: unknown document type rejected');
r = await proxy('/api/apply/creator', '', { name: 'דנה', email: 'Dana@Ex.com', phone: '0501234567', city: 'תל אביב יפו', business: 'הפרחים של דנה', categories: ['זרים'], instagram: '@dana', terms: true });
ok(!r.body.ok && /תעודת עוסק/.test(r.body.error), 'creator without business registration document rejected');
const bizDoc = await doc('business_doc', 'application/pdf');
ok(bizDoc.ok && bizDoc.token, 'business document uploaded privately');
r = await proxy('/api/apply/creator', '', { name: 'דנה', email: 'Dana@Ex.com', phone: '0501234567', city: 'תל אביב יפו', business: 'הפרחים של דנה', categories: ['זרים'], instagram: '@dana', terms: true, images: ['https://res.test/0/a.jpg'], documents: { business_doc: bizDoc.token } });
ok(r.body.ok && /5 ימי עסקים/.test(r.body.message), 'creator application accepted');
r = await proxy('/api/apply/creator', '', { name: 'בלי תנאים', email: 'n@ex.com' });
ok(!r.body.ok, 'application without terms rejected');
ok(customers['dana@ex.com']?.tags.has('creator-pending'), 'applicant saved as customer with creator-pending');
const kDocs = { id_image: (await doc('id_image')).token, license_front: (await doc('license_front')).token, license_back: (await doc('license_back')).token, business_doc: (await doc('business_doc')).token };
const kBody = { name: 'יוסי', email: 'yossi@ex.com', phone: '0529999999', city: 'חיפה', areas: ['תל אביב יפו', 'חיפה'], vehicles: ['קטנוע', 'רכב'], license: 'A1', days: ['ראשון'], terms: true, id_number: '123456782' };
r = await proxy('/api/apply/courier', '', { ...kBody, id_number: '123456789', documents: kDocs });
ok(!r.body.ok && /תעודת זהות/.test(r.body.error), 'courier with an invalid ID number rejected');
r = await proxy('/api/apply/courier', '', { ...kBody, documents: { ...kDocs, license_back: '' } });
ok(!r.body.ok && /אחורי/.test(r.body.error), 'courier with a licence but no licence back photo rejected');
r = await proxy('/api/apply/courier', '', { ...kBody, documents: kDocs });
ok(r.body.ok, 'courier application accepted (ID number, ID photo, licence front/back, business document)');
r = await proxy('/api/apply/courier', '', { ...kBody, email: 'other@ex.com', documents: kDocs });
ok(!r.body.ok, 'a document cannot be reused by another application');
const cust = (e) => customers[e].id.split('/').pop();
r = await proxy('/courier', cust('yossi@ex.com'));
ok(r.ct.includes('application/liquid') && r.body.includes('הבקשה שלך בבדיקה'), 'pending courier sees "under review"');
r = await proxy('/creator', '');
ok(r.body.includes('{{ routes.account_login_url }}'), 'logged-out visitor gets the login prompt');

r = await admin('/applications?kind=creator&status=pending');
const appId = r.json.applications[0].id;
r = await admin(`/applications/${appId}/approve`, {});
ok(r.json.ok, 'admin approves creator');
const dana = customers['dana@ex.com'];
ok(dana.tags.has('creator-approved') && !dana.tags.has('creator-pending'), 'customer tag swapped pending → approved');
ok(calls.some((c) => c.name === 'metaobjectUpsert' && c.v.metaobject.fields.find((f) => f.key === 'approved').value === 'true'), 'creator added to the "creators in your area" list');
ok(calls.some((c) => c.name === 'metaobjectUpsert' && c.v.metaobject.capabilities?.publishable?.status === 'ACTIVE' && /^[a-z0-9-]+$/.test(c.v.handle.handle)), 'creator entry is published (ACTIVE) with a valid ASCII handle');
const kAppRow = (await admin('/applications?kind=courier&status=pending')).json.applications[0];
ok(kAppRow.documents.length === 4 && !('data' in kAppRow.documents[0]), 'admin sees the 4 courier documents (without the file in the list)');
r = await admin('/documents/' + kAppRow.documents[0].id);
ok(r.json.ok && r.json.document.data === PNG, 'admin opens a private document');
ok((await app.request('/admin-api/documents/' + kAppRow.documents[0].id, {}, env)).status === 401, 'documents need the admin session');
const kApp = kAppRow.id;
ok((await admin(`/applications/${kApp}/approve`, {})).json.ok, 'admin approves courier');
const kRow = (await q('SELECT vehicle, id_number FROM mb_couriers WHERE email = ?', ['yossi@ex.com']))[0];
ok(kRow.vehicle === 'קטנוע, רכב' && kRow.id_number === '123456782', 'courier saved with several vehicles and the ID number');

console.log('Creator portal');
r = await proxy('/creator', cust('dana@ex.com'));
ok(r.body.includes('שלום, הפרחים של דנה') && r.body.includes('data-prefix="/apps/mb"'), 'approved creator sees the dashboard');
ok(!/\{\{(?! routes)/.test(r.body), 'no stray Liquid in the page');
r = await proxy('/creator', cust('yossi@ex.com'));
ok(r.body.includes('לא מצאנו בקשה'), 'a courier cannot open the creator area');
r = await proxy('/api/creator/products', cust('dana@ex.com'), { title: 'זר אדמוניות', description: 'שורה\n\nפסקה', category: 'זרים', tags: 'ורוד, אביב', option: { name: 'גודל', values: [{ name: 'קטן', price: '150' }, { name: 'גדול', price: '250', compareAt: '300' }] }, media: ['https://res.test/0/a.jpg'] });
ok(r.body.ok, 'creator creates a product: ' + (r.body.message || r.body.error));
const ps = calls.filter((c) => c.name === 'productSet').pop().v.input;
ok(ps.status === 'DRAFT' && ps.vendor === 'הפרחים של דנה', 'product created as DRAFT under the creator name');
ok(ps.variants[0].price === '150.00' && ps.variants[1].price === '250.00' && ps.variants[1].compareAtPrice === '300.00', 'creator funds delivery: site price = the creator\'s price');
ok(ps.tags.includes('משלוח-חינם'), 'free-shipping product is tagged for the store badge');
ok(calls.some((c) => c.name === 'deliveryProfileUpdate' && c.v.id === 'gid://shopify/DeliveryProfile/1' && c.v.profile.variantsToAssociate.length === 2), 'free-shipping variants stay in the free (general) delivery profile');
ok(ps.productOptions[0].name === 'גודל' && ps.variants[0].inventoryQuantities[0].quantity === 9999, 'options + inventory set');
r = await proxy('/api/creator/products', cust('dana@ex.com'), { title: 'כד קרמיקה', price: '120', stock: '5', shipping: 'paid', cost: '40', category: 'קטגוריה שלא קיימת', media: ['https://res.test/0/b.jpg'] });
const ps2 = calls.filter((c) => c.name === 'productSet').pop().v.input;
ok(r.body.ok && ps2.variants[0].price === '145.00' && ps2.variants[0].inventoryQuantities[0].quantity === 5, '"client pays": ₪25 added to the product price (₪120 → ₪145), stock 5 → inventory 5');
ok(calls.filter((c) => c.name === 'deliveryProfileUpdate').pop().v.id === 'gid://shopify/DeliveryProfile/1', '"client pays" product also ships free at checkout (general profile)');
ok(ps2.productType === 'אחר' && ps2.tags.includes('משלוח-חינם') && !ps2.tags.includes('משלוח-בתשלום'), 'unknown category falls back to "אחר"; every product shows free shipping');
const kd = JSON.parse((await q(`SELECT data FROM mb_products WHERE title = 'כד קרמיקה'`))[0].data);
ok(kd.shipping === 'paid' && kd.stock === 5 && kd.cost === 40, 'shipping mode, stock and cost saved');
r = await proxy('/api/creator/products', cust('dana@ex.com'), { title: 'בלי תמונה', price: '100' });
ok(!r.body.ok, 'new product without an image is rejected');
const pid = (await q(`SELECT id FROM mb_products WHERE title = 'זר אדמוניות'`))[0].id;
r = await proxy('/creator/products/' + pid, cust('dana@ex.com'));
ok(r.body.includes('id="mbp-product"') && r.body.includes('ממתין לאישור'), 'editor shows the product as pending');
r = await proxy('/creator/products/' + pid, cust('yossi@ex.com'));
ok(!r.body.includes('id="mbp-product"'), 'others cannot open the editor');

console.log('Product approval');
r = await admin('/products?status=review');
ok(r.json.products.length === 2, 'both products wait in the review queue');
r = await admin(`/products/${pid}/approve`, {});
ok(r.json.ok && calls.some((c) => c.name === 'publishablePublish' && c.v.input[0].publicationId === 'gid://shopify/Publication/9'), 'approve → ACTIVE + published to Online Store');
r = await proxy('/api/creator/products/' + pid, cust('dana@ex.com'), { title: 'זר אדמוניות', price: '160', category: 'זרים', media: null });
ok(r.body.ok && (await q('SELECT status FROM mb_products WHERE id = ?', [pid]))[0].status === 'edited', 'editing a live product keeps it live and flags it');
ok(calls.filter((c) => c.name === 'productSet').pop().v.input.status === 'ACTIVE' && !('files' in calls.filter((c) => c.name === 'productSet').pop().v.input), 'live edit stays ACTIVE and keeps media');

console.log('Capacity');
r = await proxy('/api/creator/profile', cust('dana@ex.com'), { city: 'תל אביב יפו', bio: 'פרחים', capacity_daily: '2', logo_resource: 'https://res.test/0/logo.jpg' });
ok(r.body.ok, 'creator saves profile with capacity 2 and a logo');
let inv = calls.filter((c) => c.name === 'inventorySetQuantities').pop();
ok(inv && inv.v.input.quantities[0].quantity === 2 && inv.v.input.quantities[0].changeFromQuantity === null && inv.v.key, 'inventory set to 2 with idempotency key');

console.log('Orders, earnings, deliveries');
const order = { id: 7001, name: '#1001', currency: 'ILS', total_price: '350.00', created_at: new Date().toISOString(),
  line_items: [{ product_id: Number(calls.find((c) => c.name === 'productSet').v.identifier?.id?.split('/').pop() || (await q('SELECT shopify_product_id FROM mb_products WHERE id=?', [pid]))[0].shopify_product_id), price: '150.00', quantity: 2, title: 'זר אדמוניות', variant_title: 'קטן' }],
  total_shipping_price_set: { shop_money: { amount: '0.00' } },
  email: 'Roni@ex.com',
  shipping_address: { first_name: 'רוני', last_name: 'כהן', address1: 'דיזנגוף 1', city: 'תל אביב', phone: '0541111111' } };
// A second approved courier in the same area (for the "first to accept wins" test).
await q(`INSERT INTO mb_couriers (email, name, phone, city, areas, vehicle, status, customer_id) VALUES ('avi@ex.com', 'אבי', '0520000000', 'תל אביב יפו', '["תל אביב יפו"]', 'אופניים', 'approved', '777')`);
customers['avi@ex.com'] = { id: 'gid://shopify/Customer/777', tags: new Set(['courier-approved']) };
const aviId = (await q(`SELECT id FROM mb_couriers WHERE email = 'avi@ex.com'`))[0].id;
ok((await webhook('orders/create', order)) === 200, 'orders/create accepted');
const e = (await q('SELECT * FROM mb_earnings WHERE order_id = ?', ['7001']))[0];
ok(e && e.gross_cents === 30000 && e.commission_cents === 6900 && e.net_cents === 20600, 'earnings: ₪150×2 = ₪300, 23% commission, ₪25 free delivery paid by creator → ₪206 net');
inv = calls.filter((c) => c.name === 'inventorySetQuantities').pop();
ok(inv.v.input.quantities[0].quantity === 0, 'capacity reached → products sold out');
const del = (await q('SELECT * FROM mb_deliveries WHERE order_id = ?', ['7001']))[0];
ok(del && del.status === 'unassigned' && del.offered_at && del.fee_cents === 2500, 'tender: the order in "תל אביב" was offered to the couriers of "תל אביב יפו" (no "no courier" error)');
const offers1 = await q('SELECT * FROM mb_offers WHERE delivery_id = ?', [del.id]);
ok(offers1.length === 2 && offers1.every((o) => o.status === 'sent'), 'both couriers covering the city got the job offer');
ok((await q(`SELECT status, prep_minutes FROM mb_prep WHERE order_id = '7001'`))[0]?.status === 'new', 'the creator has a new order to accept');
ok((await q(`SELECT COUNT(*) n FROM mb_notes WHERE party = 'courier'`))[0].n >= 2, 'couriers got an in-app notification about the offer');
ok((await q(`SELECT email FROM mb_orders WHERE order_id = '7001'`))[0].email === 'roni@ex.com', 'customer email kept for delivery updates');
await webhook('orders/create', order);
ok((await q('SELECT COUNT(*) n FROM mb_earnings WHERE order_id = ?', ['7001']))[0].n === 1, 'duplicate webhook does not double-count');

console.log('Courier portal: tender, pickup, delivery');
const yossi = cust('yossi@ex.com');
r = await proxy('/courier', yossi);
ok(r.body.includes('#1001') && r.body.includes('אני לוקח/ת את המשלוח') && r.body.includes('הפרחים של דנה'), 'courier sees the offer with the pickup creator and an accept button');
r = await proxy('/api/courier/offers/' + del.id + '/accept', yossi, {});
ok(r.body.ok, 'first courier accepts the offer');
r = await proxy('/api/courier/offers/' + del.id + '/accept', cust('avi@ex.com'), {});
ok(!r.body.ok && /כבר נלקח/.test(r.body.error), 'second courier is told the delivery was already taken');
ok((await q(`SELECT title FROM mb_notes WHERE party = 'courier' AND party_id = ? ORDER BY id DESC LIMIT 1`, [aviId]))[0].title.includes('כבר נלקח'), 'the other courier gets a "taken" notification');
ok((await q('SELECT status, courier_id FROM mb_deliveries WHERE id = ?', [del.id]))[0].status === 'assigned', 'delivery assigned to the first courier');
ok((await q(`SELECT title FROM mb_notes WHERE party = 'creator' ORDER BY id DESC LIMIT 1`))[0].title.includes('שליח/ה שובץ/ה'), 'creator is told which courier is coming');
r = await proxy('/creator/orders', cust('dana@ex.com'));
ok(r.body.includes('יוסי') && r.body.includes('קיבלתי, מתחיל/ה להכין') && r.body.includes('הרווח שלך (נטו)'), 'creator board: courier card, accept button, clear earnings label');
r = await proxy('/api/creator/orders/7001/accept', cust('dana@ex.com'), {});
ok(r.body.ok && /מוכנה עד/.test(r.body.message), 'creator accepts and commits to a ready time');
ok((await q(`SELECT title FROM mb_notes WHERE party = 'courier' AND party_id = ? ORDER BY id DESC LIMIT 1`, [del.courier_id || (await q('SELECT courier_id FROM mb_deliveries WHERE id = ?', [del.id]))[0].courier_id]))[0].title.includes('התחיל/ה להכין'), 'courier is told preparation started (with ready time)');
r = await proxy('/api/creator/orders/7001/ready', cust('dana@ex.com'), {});
ok(r.body.ok && (await q(`SELECT status FROM mb_prep WHERE order_id = '7001'`))[0].status === 'ready', 'creator marks ready for pickup');
r = await proxy('/courier', yossi);
ok(r.body.includes('מוכן לאיסוף ✓') && r.body.includes('צילום ואישור איסוף') && r.body.includes('data-route-gmaps') && r.body.includes('dir="ltr"'), 'courier route strip: pickup card (ready, photo button) → drop-off, Google Maps route');
ok(r.body.includes('הרווחת היום') && r.body.includes('7 ימים אחרונים'), 'courier sees earnings for today / 7 days / month');
r = await proxy('/api/courier/deliveries/' + del.id, yossi, { status: 'delivered' });
ok(!r.body.ok, 'cannot skip straight to delivered');
r = await proxy('/api/courier/deliveries/' + del.id, yossi, { status: 'picked_up' });
ok(!r.body.ok && /לצלם/.test(r.body.error), 'pickup needs a photo');
r = await proxy('/api/courier/deliveries/' + del.id, yossi, { status: 'picked_up', photo_resource: 'https://res.test/0/pick.jpg' });
ok(r.body.ok, 'picked up with a photo');
const fc = calls.filter((c) => c.name === 'fulfillmentCreate').pop();
ok(fc && fc.v.f.notifyCustomer === true && fc.v.f.trackingInfo.url === 'https://cdn.test/logo.jpg', 'Shopify fulfilment at pickup (customer: "on its way"), photo linked');
ok((await q('SELECT pickup_photo FROM mb_deliveries WHERE id = ?', [del.id]))[0].pickup_photo === 'https://cdn.test/logo.jpg', 'pickup photo saved');
ok((await proxy('/api/courier/deliveries/' + del.id, yossi, { status: 'on_way' })).body.ok, 'on the way');
ok(calls.filter((c) => c.name === 'fulfillmentEventCreate').pop()?.v.e.status === 'OUT_FOR_DELIVERY', 'customer sees "out for delivery"');
ok((await proxy('/api/courier/deliveries/' + del.id, yossi, { status: 'delivered' })).body.ok, 'delivered');
ok(calls.filter((c) => c.name === 'fulfillmentEventCreate').pop()?.v.e.status === 'DELIVERED', 'customer sees "delivered" (not "on the way")');
r = await proxy('/api/courier/deliveries/' + del.id, cust('dana@ex.com'), { status: 'failed' });
ok(r.status === 403, 'a creator cannot change deliveries');
r = await proxy('/api/notes/creator', cust('dana@ex.com'));
ok(r.body.ok && r.body.items.some((n) => n.title.includes('נמסר')), 'creator notifications API lists every step');
r = await proxy('/courier/profile', yossi);
ok(r.body.includes('אבו גוש') && r.body.includes('data-en="Tel Aviv'), 'courier profile lists cities, searchable in English');
{ // direct mode + tender timeout + clear reason when nobody covers the city
  const { sameCity } = await import('../src/cities.mjs');
  ok(sameCity('תל אביב', 'תל אביב יפו') && sameCity('Tel Aviv', 'תל אביב-יפו') && sameCity('פתח תקוה', 'פתח תקווה') && !sameCity('רמת גן', 'רמת השרון'), 'city names match across spellings and English');
  const { dispatchDelivery, tenderSweep } = await import('../src/logic.mjs');
  await q(`INSERT INTO mb_deliveries (order_id, order_name, city, address, status, fee_cents) VALUES ('8001', '#T1', 'אילת', '{}', 'unassigned', 2500)`);
  const far = (await q(`SELECT id FROM mb_deliveries WHERE order_id = '8001'`))[0].id;
  r = await admin('/deliveries/' + far + '/assign', { courier_id: 'tender' });
  ok(!r.json.ok && /אילת/.test(r.json.error_he) && /No approved courier/.test(r.json.error), 'no courier in the city: a clear reason (Hebrew + English)');
  await q(`INSERT INTO mb_deliveries (order_id, order_name, city, address, status, fee_cents) VALUES ('8002', '#T2', 'Tel Aviv', '{}', 'unassigned', 2500)`);
  const t2 = (await q(`SELECT id FROM mb_deliveries WHERE order_id = '8002'`))[0].id;
  ok((await dispatchDelivery(env, t2)).sent === 2, 'English city name reaches the Hebrew-area couriers');
  await q(`UPDATE mb_deliveries SET offered_at = datetime('now','-30 minutes') WHERE id = ?`, [t2]);
  ok((await tenderSweep(env)) === 1 && (await q('SELECT status FROM mb_deliveries WHERE id = ?', [t2]))[0].status === 'assigned', 'nobody accepted in time → given to the least busy courier');
  ok((await q(`SELECT COUNT(*) n FROM mb_offers WHERE delivery_id = ? AND status = 'sent'`, [t2]))[0].n === 0, 'open offers closed after the timeout');
  r = await admin('/orders');
  const o1 = r.json.orders.find((o) => o.order_id === '7001');
  ok(o1 && o1.matches.length === 2 && o1.prep[0].status === 'ready' && o1.delivery_status === 'delivered', 'admin orders: delivery, prep and matching couriers in one row');
  r = await admin('/orders/7001');
  ok(r.json.ok && r.json.offers.length === 2 && r.json.delivery.pickup_photo, 'admin order details: offers, photo, timeline data');
}
console.log('Payouts & settings');
r = await admin('/earnings');
const dRow = r.json.creators.find((x) => x.name === 'הפרחים של דנה');
ok(dRow.owed_cents === 20600 && r.json.couriers[0].owed_cents === 2500, 'owed amounts for creator and courier');
ok((await admin('/payout', { party: 'creator', id: dRow.id, method: 'manual', reference: 'BIT-1' })).json.ok, 'creator marked paid');
ok((await admin('/payout', { party: 'courier', id: r.json.couriers[0].id, method: 'manual' })).json.ok, 'courier marked paid');
ok(!(await admin('/payout', { party: 'creator', id: dRow.id, method: 'manual' })).json.ok, 'nothing left to pay');
ok(!(await admin('/payout', { party: 'creator', id: dRow.id, method: 'stripe' })).json.ok, 'Stripe payout refused when not set up');
{ // "client pays" product: no delivery deducted, stock goes down
  const kp = (await q(`SELECT * FROM mb_products WHERE title = 'כד קרמיקה'`))[0];
  await webhook('orders/create', { id: 7002, name: '#1002', currency: 'ILS', total_price: '145.00', created_at: new Date().toISOString(),
    line_items: [{ product_id: Number(kp.shopify_product_id), price: '145.00', quantity: 1, title: 'כד קרמיקה', variant_title: 'Default Title' }],
    total_shipping_price_set: { shop_money: { amount: '0.00' } },
    shipping_address: { first_name: 'רוני', address1: 'דיזנגוף 1', city: 'תל אביב יפו' } });
  const e2 = (await q('SELECT * FROM mb_earnings WHERE order_id = ?', ['7002']))[0];
  ok(e2 && e2.gross_cents === 12000 && e2.commission_cents === 2760 && e2.net_cents === 9240, 'client paid delivery in the price (₪145): creator part ₪120 − 23% = ₪92.40 net, nothing deducted');
  ok(JSON.parse((await q('SELECT data FROM mb_products WHERE id = ?', [kp.id]))[0].data).stock === 4, 'creator stock 5 → 4 after the order');
  await admin('/payout', { party: 'creator', id: dRow.id, method: 'manual' });
}
{ // Vehicle rules: plants need a car. A courier with only a scooter is not auto-assigned.
  ok((await admin('/settings', { vehicle_rules: 'אחר: רכב' })).json.ok, 'vehicle rule saved');
  await q(`UPDATE mb_couriers SET vehicle = 'קטנוע' WHERE email = 'yossi@ex.com'`);
  const kp = (await q(`SELECT * FROM mb_products WHERE title = 'כד קרמיקה'`))[0];
  const big = { id: 7003, name: '#1003', currency: 'ILS', total_price: '145.00', created_at: new Date().toISOString(),
    line_items: [{ product_id: Number(kp.shopify_product_id), price: '145.00', quantity: 1, title: 'כד קרמיקה', variant_title: 'Default Title' }],
    shipping_address: { first_name: 'רוני', address1: 'דיזנגוף 1', city: 'תל אביב יפו' } };
  await webhook('orders/create', big);
  let d3 = (await q('SELECT * FROM mb_deliveries WHERE order_id = ?', ['7003']))[0];
  ok(d3.required_vehicle === 'רכב' && d3.status === 'unassigned', 'order needing a car is not given to a scooter-only courier');
  await q(`UPDATE mb_couriers SET vehicle = 'קטנוע, רכב' WHERE email = 'yossi@ex.com'`);
  ok((await admin('/deliveries/' + d3.id + '/assign', { courier_id: 'direct' })).json.ok, 'courier with a car is assigned (direct)');
  r = await proxy('/courier', cust('yossi@ex.com'));
  ok(r.body.includes('חובה להגיע עם: רכב'), 'courier area shows the vehicle the order needs');
  ok(!(await q('SELECT COUNT(*) n FROM mb_offers WHERE delivery_id = ? AND courier_id = ?', [d3.id, aviId]))[0].n, 'bicycle courier was never offered the car-only order');
  const { requiredVehicle, canCarry } = await import('../src/logic.mjs');
  ok(requiredVehicle({ vehicle_rules: 'זרים: קטנוע\nעציצים: רכב' }, ['זרים', 'עציצים']) === 'רכב', 'largest vehicle wins when an order mixes categories');
  ok(canCarry({ vehicle: 'רכב' }, 'קטנוע') && !canCarry({ vehicle: 'אופניים' }, 'קטנוע'), 'a car can take a scooter job, a bicycle cannot');
  await admin('/settings', { vehicle_rules: '' });
}
{ // WhatsApp: off until the secrets are set; template message with the order details when on.
  ok(!(await admin('/settings')).json.env.whatsapp, 'WhatsApp shows as not connected without secrets');
  const { sendWhatsApp } = await import('../src/logic.mjs');
  const sent = []; const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, o) => { if (String(u).includes('graph.facebook.com')) { sent.push({ u: String(u), b: JSON.parse(o.body) }); return new Response('{}', { status: 200 }); } return realFetch(u, o); };
  const ok1 = await sendWhatsApp({ WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_ID: '42' }, '050-1234567', 'mb_new_order', 'he', ['דנה', '#1', '2 × זר', 'היום']);
  globalThis.fetch = realFetch;
  ok(ok1 && sent[0].u.endsWith('/42/messages') && sent[0].b.to === '972501234567' && sent[0].b.template.components[0].parameters.length === 4, 'WhatsApp template sent to the Israeli number in international format');
}
ok((await admin('/settings', { commission_pct: '12', uplift_ils: '30', auto_assign_couriers: '0' })).json.ok, 'settings saved');
const s = (await admin('/settings')).json.settings;
ok(s.commission_pct === '12' && s.uplift_ils === '30' && s.auto_assign_couriers === '0', 'settings read back');
ok((await admin('/creators/' + dRow.id, { status: 'suspended', capacity_daily: 3, commission_pct: '' })).json.ok, 'creator suspended');
r = await proxy('/creator', cust('dana@ex.com'));
ok(r.body.includes('החשבון מושהה'), 'suspended creator is locked out');
ok(calls.filter((c) => c.name === 'productUpdate').pop().v.product.status === 'DRAFT', 'suspending unpublishes their products');
ok((await admin('/resync', {})).json.creators >= 1, 'resync creator list');
ok((await admin('/overview')).json.counts.creators === 1, 'overview counts');

console.log('Old URLs & cron');
r = await app.request('/signup', {}, env);
ok(r.status === 301 && r.headers.get('location') === `https://${SHOP}/pages/join-creators`, '/signup → join page');
r = await app.request('/dashboard', {}, env);
ok(r.headers.get('location') === `https://${SHOP}/apps/mb/creator`, '/dashboard → creator area');
const waits = []; await worker.scheduled({}, env, { waitUntil: (p) => waits.push(p) }); await Promise.all(waits);
ok((await q(`SELECT value FROM mb_settings WHERE key = 'capacity_day'`)).length === 1, 'cron starts the new capacity day');

// Weekend queue: Fri/Sat (Israel time) → Sunday
{ const { deliveryDay } = await import('../src/db.mjs');
  ok(deliveryDay(new Date('2026-11-20T10:00:00Z')) === '2026-11-22', 'Friday order is planned for Sunday');
  ok(deliveryDay(new Date('2026-11-21T10:00:00Z')) === '2026-11-22', 'Saturday order is planned for Sunday');
  ok(deliveryDay(new Date('2026-11-19T10:00:00Z')) === '2026-11-19', 'Thursday order stays the same day');
  ok(deliveryDay(new Date('2026-11-20T10:00:00Z'), false) === '2026-11-20', 'weekend queue can be turned off'); }
ok((await q(`SELECT deliver_on FROM mb_deliveries LIMIT 1`))[0]?.deliver_on?.length === 10, 'deliveries store the planned delivery day');

console.log('Preparation time');
{ await q(`UPDATE mb_creators SET status = 'approved' WHERE email = 'dana@ex.com'`);
  const pid2 = (await q(`SELECT id FROM mb_products WHERE title = 'זר אדמוניות'`))[0].id;
  r = await proxy('/api/creator/products/' + pid2, cust('dana@ex.com'), { title: 'זר אדמוניות', price: '160', category: 'זרים', media: null, prep_minutes: '120' });
  let pd = JSON.parse((await q('SELECT data FROM mb_products WHERE id = ?', [pid2]))[0].data);
  ok(r.body.ok && pd.prep_minutes === 120 && pd.prep_status === 'pending', 'creator sets a 2-hour preparation time → waits for approval');
  r = await proxy('/creator/products/' + pid2, cust('dana@ex.com'));
  ok(r.body.includes('name="prep_minutes"') && r.body.includes('ממתין לאישור'), 'editor shows the preparation time and its status');
  ok((await admin('/products/' + pid2 + '/prep', { decision: 'approve' })).json.ok, 'admin approves the preparation time');
  pd = JSON.parse((await q('SELECT data FROM mb_products WHERE id = ?', [pid2]))[0].data);
  ok(pd.prep_status === 'approved', 'preparation time approved');
  const { productPrep } = await import('../src/logic.mjs');
  ok(productPrep(pd, 60) === 120 && productPrep({ prep_minutes: 30, prep_status: 'pending' }, 60) === 60, 'orders use the approved time, otherwise the default');
  r = await proxy('/api/creator/products/' + pid2, cust('dana@ex.com'), { title: 'זר אדמוניות', price: '160', category: 'זרים', media: null, prep_minutes: '30' });
  ok(JSON.parse((await q('SELECT data FROM mb_products WHERE id = ?', [pid2]))[0].data).prep_status === 'pending', 'changing the time sends it back to review');
  ok((await admin('/settings', { dispatch_mode: 'direct', tender_minutes: '0' })).json.ok, 'dispatch mode saved');
  const s2 = (await admin('/settings')).json.settings;
  ok(s2.dispatch_mode === 'direct' && s2.tender_minutes === '10', 'direct mode stored; invalid timeout falls back to 10 minutes');
  r = await proxy('/creator', cust('dana@ex.com'));
  ok(r.body.includes('חדשות לאשר') && r.body.includes('data-notes="creator"'), 'creator dashboard: to-do strip and notification bell');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
