// Server-rendered portal pages. Returned as application/liquid so the store's
// own header, footer, fonts and RTL wrap them. Avoid "{{" / "{%" except on purpose.
import { PORTAL_CSS, PORTAL_JS } from './generated.mjs';
import { cityEnglish } from '../cities.mjs';
const enAttr = (c) => { const e = cityEnglish(c); return e.length ? ` data-en="${esc(e.join('|'))}"` : ''; };

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  .replace(/\{\{/g, '{&#123;').replace(/\{%/g, '{&#37;');
export const ils = (cents) => '₪' + (Math.round(Number(cents || 0)) / 100).toLocaleString('he-IL', { maximumFractionDigits: 2 });
const ilsAmount = (n) => '₪' + (Math.round(Number(n || 0) * 100) / 100).toLocaleString('he-IL', { maximumFractionDigits: 2 });
const dt = (s) => { if (!s) return ''; const d = new Date(String(s).replace(' ', 'T') + (String(s).includes('Z') ? '' : 'Z')); return isNaN(d) ? s : d.toLocaleDateString('he-IL', { day: 'numeric', month: 'short', timeZone: 'Asia/Jerusalem' }); };

const PRODUCT_STATUS = {
  pending: ['ממתין לאישור', 'warn'], approved: ['פעיל בחנות', 'ok'], edited: ['פעיל · שינויים בבדיקה', 'ok'],
  rejected: ['נדחה', 'bad'], hidden: ['הוסר מהחנות', ''],
};
// What the creator sees about the delivery of their order (plain words, no internal terms).
const DELIVERY_STATUS = {
  unassigned: ['מחפשים שליח/ה', 'warn'], offered: ['נשלח לשליחים באזור – ממתינים לאישור', 'warn'],
  assigned: ['שליח/ה שובץ/ה – יגיע/תגיע לאסוף', 'info'], picked_up: ['נאסף ממך', 'ok'], on_way: ['בדרך ללקוח/ה', 'ok'],
  delivered: ['נמסר ללקוח/ה', 'ok'], failed: ['בעיה במסירה – אנחנו מטפלים', 'bad'],
};
// What the courier sees.
const COURIER_STATUS = {
  assigned: ['לאיסוף', 'warn'], picked_up: ['נאסף – לצאת לדרך', 'info'], on_way: ['בדרך ללקוח/ה', 'info'],
  delivered: ['נמסר', 'ok'], failed: ['בעיה – לנסות שוב', 'bad'],
};
const PREP_STATUS = { new: ['חדשה – לאשר', 'warn'], accepted: ['בהכנה', 'info'], ready: ['מוכן לאיסוף', 'ok'] };
const tm = (s) => { if (!s) return ''; const d = new Date(String(s).replace(' ', 'T') + (String(s).includes('Z') ? '' : 'Z')); return isNaN(d) ? '' : d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jerusalem' }); };
const iso = (s) => (s ? String(s).replace(' ', 'T') + (String(s).includes('Z') ? '' : 'Z') : '');
const dayFmt = (s) => (s ? String(s).split('-').reverse().join('/') : '');
const prepLabel = (m) => { m = Number(m) || 0; if (!m) return ''; if (m < 60) return m + " דק'"; if (m % 1440 === 0) return m === 1440 ? 'יום' : (m / 1440) + ' ימים'; if (m % 60 === 0) return m === 60 ? 'שעה' : m === 120 ? 'שעתיים' : (m / 60) + ' שעות'; return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + ' שעות'; };
const PREP_CHOICES = [15, 30, 45, 60, 90, 120, 180, 240, 360, 720, 1440, 2880];
const waLink = (p) => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('0')) d = '972' + d.slice(1); return d ? 'https://wa.me/' + d : ''; };
const navLinks = (addr, lat, lng) => {
  const w = lat != null ? `https://waze.com/ul?navigate=yes&ll=${lat},${lng}` : 'https://waze.com/ul?navigate=yes&q=' + encodeURIComponent(addr || '');
  const g = 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(lat != null ? `${lat},${lng}` : (addr || ''));
  return `<a class="mbp-btn mbp-btn--ghost mbp-btn--sm" href="${esc(w)}" target="_blank" rel="noopener">Waze</a><a class="mbp-btn mbp-btn--ghost mbp-btn--sm" href="${esc(g)}" target="_blank" rel="noopener">Google Maps</a>`;
};
function notesPanel(party, notes) {
  if (!notes) return '';
  return `<div class="mbp-notes" data-notes="${party}" data-last="${notes.last || 0}"${notes.seed ? ' data-seed' : ''}>
    <button type="button" class="mbp-bell" data-notes-toggle aria-expanded="false" aria-label="התראות">🔔<span class="mbp-bell__n" data-notes-count${notes.unread ? '' : ' hidden'}>${notes.unread}</span></button>
    <div class="mbp-notes__panel" hidden>
      <div class="mbp-notes__head"><b>התראות</b><button type="button" class="mbp-link" data-notes-allow>הפעלת התראות בדפדפן</button></div>
      <ul class="mbp-notes__list" data-notes-list>${notes.items.length ? notes.items.map((n) => `<li class="${n.read_at ? '' : 'is-new'}"><b>${esc(n.title)}</b>${n.body ? `<span>${esc(n.body)}</span>` : ''}<small>${dt(n.created_at)} ${tm(n.created_at)}</small></li>`).join('') : '<li class="mbp-muted">אין התראות עדיין</li>'}</ul>
    </div></div>`;
}
export const CATEGORIES = ['פרחים', 'זרים', 'עציצים', 'פרחים מיובשים', 'מתנות', 'עיצוב לבית', 'קרמיקה', 'טקסטיל', 'תכשיטים', 'אחר'];
const badge = (map, s) => { const [t, tone] = map[s] || [s, '']; return `<span class="mbp-badge${tone ? ' mbp-badge--' + tone : ''}">${esc(t)}</span>`; };

export function layout(ctx, { title, nav = null, active = '', body, data = {}, notes = null }) {
  const links = nav === 'creator'
    ? [['', 'לוח בקרה'], ['/products', 'המוצרים שלי'], ['/products/new', 'מוצר חדש'], ['/orders', 'הזמנות'], ['/profile', 'החנות שלי']]
    : nav === 'courier' ? [['', 'משלוחים'], ['/history', 'היסטוריה'], ['/profile', 'הפרופיל שלי']] : [];
  const base = `${ctx.prefix}/${nav}`;
  const navHtml = links.length ? `<nav class="mbp-nav" aria-label="ניווט אזור אישי">${links.map(([p, t]) =>
    `<a href="${base}${p}"${active === p ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>` : '';
  const attrs = Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
  return `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Heebo:wght@400;500;600;700&display=swap">
<style>${PORTAL_CSS}</style>
<div class="mbp" data-prefix="${esc(ctx.prefix)}"${attrs}>
  <div class="mbp-wrap">
    <div class="mbp-top"><div><h1>${esc(title)}</h1>${ctx.who ? `<p class="mbp-sub">${esc(ctx.who)}</p>` : ''}</div>${nav ? notesPanel(nav, notes || { items: [], unread: 0, last: 0, seed: true }) : ''}</div>
    ${navHtml}
    ${body}
  </div>
</div>
<script>${PORTAL_JS}</script>`;
}

/* ------------------------------ gates ------------------------------ */
export function loginPage(ctx, area) {
  const label = area === 'courier' ? 'אזור השליחים' : 'אזור היוצרים';
  const join = area === 'courier' ? '/pages/join-couriers' : '/pages/join-creators';
  // routes.account_login_url is rendered by the theme (Liquid) on purpose.
  return layout(ctx, { title: label, body: `
    <div class="mbp-card" style="max-width:520px">
      <h2>יש להתחבר כדי להמשיך</h2>
      <p>ההתחברות היא עם אותו אימייל שאיתו הגשת את הבקשה. נשלח אליך קוד חד-פעמי למייל.</p>
      <div class="mbp-actions">
        <a class="mbp-btn" href="{{ routes.account_login_url }}?return_url=${esc(ctx.prefix)}/${area}">התחברות</a>
        <a class="mbp-btn mbp-btn--ghost" href="${join}">עדיין לא הצטרפת? להגשת בקשה</a>
      </div>
    </div>` });
}
export function statusPage(ctx, area, state, note = '') {
  const join = area === 'courier' ? '/pages/join-couriers' : '/pages/join-creators';
  const msg = {
    pending: ['הבקשה שלך בבדיקה', 'קיבלנו את הבקשה ונחזור אליך בהקדם במייל. אין צורך לשלוח שוב.'],
    rejected: ['הבקשה לא אושרה', note || 'אפשר ליצור איתנו קשר לפרטים נוספים.'],
    suspended: ['החשבון מושהה', 'הגישה לאזור האישי הושהתה. לפרטים צרו קשר.'],
    none: ['לא מצאנו בקשה על האימייל הזה', 'כדי לקבל גישה יש להגיש בקשת הצטרפות. אם כבר הגשת – ודא/י שהתחברת עם אותו אימייל.'],
  }[state];
  return layout(ctx, { title: area === 'courier' ? 'אזור השליחים' : 'אזור היוצרים', body: `
    <div class="mbp-card" style="max-width:560px"><h2>${msg[0]}</h2><p>${esc(msg[1])}</p>
    ${state === 'none' ? `<div class="mbp-actions"><a class="mbp-btn" href="${join}">להגשת בקשה</a></div>` : ''}
    ${state !== 'none' ? `<div class="mbp-actions"><a class="mbp-btn mbp-btn--ghost" href="/pages/contact">צור קשר</a></div>` : ''}</div>` });
}

/* ------------------------------ creator ------------------------------ */
export function creatorDashboard(ctx, { creator, stats, remaining, recent, stripe, todo = {}, notes = null }) {
  const cap = creator.capacity_daily;
  const used = cap ? cap - Math.min(cap, remaining) : 0;
  const t = { fresh: Number(todo.fresh || 0), cooking: Number(todo.cooking || 0), waiting: Number(todo.waiting || 0) };
  return layout(ctx, { title: `שלום, ${creator.name}`, nav: 'creator', active: '', notes, body: `
    ${ctx.flash || ''}
    <a class="mbp-todo${t.fresh ? ' is-hot' : ''}" href="${ctx.prefix}/creator/orders">
      <span><b class="mbp-num">${t.fresh}</b> חדשות לאשר</span><span><b class="mbp-num">${t.cooking}</b> בהכנה</span><span><b class="mbp-num">${t.waiting}</b> מוכנות לאיסוף</span>
      <span class="mbp-todo__go">ללוח ההזמנות ←</span></a>
    <div class="mbp-kpis" role="list">
      ${[['השבוע', stats.week], ['החודש', stats.month], ['6 חודשים', stats.sixmo], ['מתחילת השנה', stats.ytd]].map(([l, v]) =>
        `<div class="mbp-kpi" role="listitem"><small>${l}</small><b>${ils(v)}</b></div>`).join('')}
    </div>
    <div class="mbp-grid mbp-grid--2" style="margin-top:12px">
      <div class="mbp-col">
        <div class="mbp-card"><h2>הזמנות אחרונות</h2>
          ${recent.length ? `<table class="mbp-table"><thead><tr><th>הזמנה</th><th>תאריך</th><th>עיר</th><th title="המחיר שלך פחות עמלה ומשלוח (אם המשלוח על חשבונך)">הרווח שלך (נטו)</th></tr></thead><tbody>
            ${recent.map((o) => `<tr><td>${esc(o.order_name)}</td><td>${dt(o.created_at)}</td><td>${esc(o.city)}</td><td class="mbp-num">${ils(o.net_cents)}</td></tr>`).join('')}
          </tbody></table>` : `<div class="mbp-empty"><b>עוד אין הזמנות</b>ברגע שתגיע הזמנה היא תופיע כאן.</div>`}
          <div class="mbp-actions"><a class="mbp-btn mbp-btn--ghost" href="${ctx.prefix}/creator/orders">לכל ההזמנות</a></div>
        </div>
      </div>
      <div class="mbp-col">
        <div class="mbp-card"><h2>יתרה לתשלום</h2><b style="font-size:26px" class="mbp-num">${ils(stats.owed)}</b>
          <p class="mbp-help">סה"כ הכנסות: ${ils(stats.total)} · ${stats.orders} הזמנות</p>
          ${stripe.enabled ? (stripe.connected && stripe.payouts_enabled
            ? '<p class="mbp-help"><span class="mbp-badge mbp-badge--ok">חשבון תשלומים מחובר</span></p>'
            : `<div class="mbp-actions"><button class="mbp-btn" data-action="creator/stripe">${stripe.connected ? 'השלמת פרטי תשלום' : 'חיבור חשבון לקבלת תשלומים'}</button></div>`) : ''}
        </div>
        <div class="mbp-card"><h2>קיבולת להיום</h2>
          ${cap ? `<p>${used} מתוך ${cap} הזמנות</p><div class="mbp-progress" aria-hidden="true"><span style="width:${Math.min(100, Math.round(used / cap * 100))}%"></span></div>
          <p class="mbp-help">${remaining > 0 ? 'המוצרים שלך זמינים להזמנה.' : 'הגעת לקיבולת היומית – המוצרים יחזרו להיות זמינים מחר.'}</p>`
          : '<p class="mbp-help">לא הוגדרה מגבלה יומית. אפשר להגדיר ב"החנות שלי".</p>'}
        </div>
        <div class="mbp-card"><h2>המוצרים שלי</h2>
          <p>${stats.live} פעילים · ${stats.pending} ממתינים לאישור${stats.rejected ? ' · ' + stats.rejected + ' נדחו' : ''}</p>
          <div class="mbp-actions"><a class="mbp-btn" href="${ctx.prefix}/creator/products/new">+ מוצר חדש</a>
          <a class="mbp-btn mbp-btn--ghost" href="/collections/vendors?q=${encodeURIComponent(creator.vendor)}">צפייה בחנות שלי</a></div>
        </div>
      </div>
    </div>` });
}

export function creatorProducts(ctx, { products }) {
  return layout(ctx, { title: 'המוצרים שלי', nav: 'creator', active: '/products', body: `
    <div class="mbp-card">
      <div class="mbp-actions" style="margin:0 0 12px"><a class="mbp-btn" href="${ctx.prefix}/creator/products/new">+ הוספת מוצר</a></div>
      ${products.length ? `<ul class="mbp-list">${products.map((p) => `
        <li><img class="mbp-thumb" src="${esc(p.image_url || '')}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
          <div class="mbp-grow"><b>${esc(p.title)}</b><span class="mbp-muted">המחיר שלך ${ilsAmount(p.creator_price)} · באתר ${ilsAmount(p.list_price)}</span>
          ${p.status === 'rejected' && p.reject_reason ? `<div class="mbp-muted">סיבה: ${esc(p.reject_reason)}</div>` : ''}</div>
          <div style="display:grid;gap:6px;justify-items:end">${badge(PRODUCT_STATUS, p.status)}
          <a class="mbp-muted" href="${ctx.prefix}/creator/products/${p.id}">עריכה</a></div></li>`).join('')}</ul>`
        : `<div class="mbp-empty"><b>עוד אין מוצרים</b>הוסיפו את המוצר הראשון – אחרי אישור קצר הוא יעלה לחנות.</div>`}
    </div>` });
}

export function productEditor(ctx, { product, media, settings, categories = CATEGORIES }) {
  const d = product?.data || {};
  const ship = d.shipping === 'paid' ? 'paid' : 'free';
  const delivery = Number(settings.uplift_ils) || 0;
  const cats = categories.includes(d.category || '') || !d.category ? categories : [...categories.slice(0, -1), d.category, 'אחר'];
  const opt = d.option && d.option.values?.length ? d.option : null;
  const status = product ? `<div class="mbp-card"><h2>סטטוס</h2>${badge(PRODUCT_STATUS, product.status)}
      ${product.status === 'rejected' && product.reject_reason ? `<p class="mbp-help">סיבת הדחייה: ${esc(product.reject_reason)}. אפשר לתקן ולשמור – המוצר יחזור לבדיקה.</p>` : ''}
      ${['approved', 'edited'].includes(product.status) ? '<p class="mbp-help">שינויים נשמרים מיד באתר ונבדקים על ידינו.</p>' : ''}
      ${product.status === 'pending' ? `<p class="mbp-help">המוצר יעלה לחנות אחרי אישור (בדרך כלל תוך ${esc(settings.review_days)} ימי עסקים).</p>` : ''}</div>`
    : `<div class="mbp-card"><h2>סטטוס</h2><p class="mbp-help">אחרי השמירה המוצר יישלח לאישור ויעלה לחנות לאחר שנאשר אותו.</p></div>`;
  return layout(ctx, {
    title: product ? 'עריכת מוצר' : 'מוצר חדש', nav: 'creator', active: product ? '/products' : '/products/new',
    data: { uplift: delivery, commission: ctx.commission },
    body: `
    <form id="mbp-product" ${product ? `data-id="${product.id}"` : ''} novalidate>
      <div class="mbp-grid mbp-grid--2">
        <div class="mbp-col">
          <div class="mbp-card">
            <div class="mbp-field"><label class="mbp-label" for="mbp-title">שם המוצר</label>
              <input class="mbp-in" id="mbp-title" name="title" required maxlength="120" value="${esc(product?.title || '')}" placeholder="למשל: זר אדמוניות ורודות"></div>
            <div class="mbp-field" style="margin:0"><label class="mbp-label" for="mbp-desc">תיאור</label>
              <textarea id="mbp-desc" name="description" placeholder="מה בזר, גודל, איך לשמור עליו...">${esc(d.description || '')}</textarea></div>
          </div>
          <div class="mbp-card mbp-media"><h2>מדיה</h2>
            <div class="mbp-media__grid"></div>
            <p class="mbp-help">תמונות JPG או PNG, רצוי מרובעות. התמונה הראשונה היא הראשית.</p>
            <script type="application/json" id="mbp-media-data">${JSON.stringify((media || []).map((u) => ({ url: u }))).replace(/</g, '\\u003c')}</script>
          </div>
          <div class="mbp-card"><h2>תמחור ומלאי</h2>
            <div class="mbp-single-price">
              <div class="mbp-row">
                <div class="mbp-field"><label class="mbp-label" for="mbp-price">מחיר ללקוח (₪)</label>
                  <input class="mbp-in" id="mbp-price" name="price" type="number" min="0" step="1" inputmode="decimal" placeholder="0" value="${esc(d.price ?? product?.creator_price ?? '')}"></div>
                <div class="mbp-field"><label class="mbp-label" for="mbp-cmp">מחיר לפני הנחה (רשות)</label>
                  <input class="mbp-in" id="mbp-cmp" name="compareAt" type="number" min="0" step="1" inputmode="decimal" placeholder="—" value="${esc(d.compareAt ?? '')}"></div>
              </div>
              <div class="mbp-field"><label class="mbp-label" for="mbp-stock">כמות זמינה במלאי</label>
                <input class="mbp-in" id="mbp-stock" name="stock" type="number" min="0" step="1" inputmode="numeric" placeholder="ללא הגבלה" value="${esc(d.stock ?? '')}">
                <p class="mbp-help">ריק = ללא הגבלה. כשהכמות נגמרת המוצר מסומן "אזל".</p></div>
            </div>
            <div class="mbp-box" role="radiogroup" aria-labelledby="mbp-ship-l">
              <span class="mbp-label" id="mbp-ship-l">משלוח</span>
              <label class="mbp-radio"><input type="radio" name="shipping" value="free"${ship === 'free' ? ' checked' : ''}>
                <span><b>אני מממן/ת את המשלוח</b><small>המחיר באתר = המחיר שלך. ${ilsAmount(delivery)} להזמנה יורדים מהתשלום שלך.</small></span></label>
              <label class="mbp-radio"><input type="radio" name="shipping" value="paid"${ship === 'paid' ? ' checked' : ''}>
                <span><b>הלקוח משלם את המשלוח</b><small>${ilsAmount(delivery)} מתווספים למחיר המוצר באתר. אתם מקבלים את המחיר שלכם במלואו.</small></span></label>
              <p class="mbp-help">בשתי האפשרויות המשלוח בקופה תמיד חינם ללקוח והמוצר מסומן "משלוח חינם".</p>
              <p class="mbp-tip" data-ship-tip${ship === 'paid' ? '' : ' hidden'}>💡 המחיר באתר יהיה גבוה ב-${ilsAmount(delivery)}. לקוחות משווים מחירים: מימון המשלוח בעצמכם שומר על מחיר נמוך יותר מול יוצרים אחרים באזור.</p>
            </div>
            <div class="mbp-field" style="margin:0"><label class="mbp-label" for="mbp-cost">עלות המוצר עבורך – חומרים ואריזה (רשות, לא מוצג ללקוח)</label>
              <input class="mbp-in" id="mbp-cost" name="cost" type="number" min="0" step="1" inputmode="decimal" placeholder="0" value="${esc(d.cost ?? '')}"></div>
            <table class="mbp-profit" aria-live="polite"><tbody></tbody></table>
            <p class="mbp-help">חישוב הרווח לפי ההזמנה של המחיר הנמוך ביותר. העמלה מחושבת על מחיר המוצר.</p>
          </div>
          <div class="mbp-card"><h2>אפשרויות</h2>
            <label class="mbp-check"><input type="checkbox" id="mbp-has-option" ${opt ? 'checked' : ''}> למוצר יש אפשרויות כמו גודל או כמות פרחים</label>
            <div class="mbp-options" hidden>
              <div class="mbp-field"><label class="mbp-label" for="mbp-optname">שם האפשרות</label>
                <input class="mbp-in" id="mbp-optname" name="optName" value="${esc(opt?.name || 'גודל')}"></div>
              <div class="mbp-opt-head"><span>ערך</span><span>מחיר (₪)</span><span>לפני הנחה</span><span>כמות במלאי</span><span></span></div>
              <div class="mbp-opt-rows">${(opt?.values || []).map((v) => `<div class="mbp-opt-row">
                <input class="mbp-in" name="ov" value="${esc(v.name)}" placeholder="ערך, למשל: גדול" aria-label="ערך">
                <input class="mbp-in" name="op" type="number" min="0" step="1" inputmode="decimal" value="${esc(v.price)}" placeholder="מחיר" aria-label="מחיר">
                <input class="mbp-in" name="oc" type="number" min="0" step="1" inputmode="decimal" value="${esc(v.compareAt || '')}" placeholder="לפני הנחה" aria-label="מחיר לפני הנחה">
                <input class="mbp-in" name="os" type="number" min="0" step="1" inputmode="numeric" value="${esc(v.stock ?? '')}" placeholder="מלאי" aria-label="כמות במלאי">
                <button type="button" class="mbp-icon-btn" data-del aria-label="מחיקת שורה">×</button></div>`).join('')}</div>
              <button type="button" class="mbp-btn mbp-btn--ghost" data-add-row>+ הוספת ערך</button>
              <p class="mbp-help">מלאי ריק = ללא הגבלה.</p>
            </div>
          </div>
        </div>
        <div class="mbp-col">
          ${status}
          <div class="mbp-card"><h2>זמן הכנה</h2>
            <label class="mbp-label" for="mbp-prep">כמה זמן לוקח להכין הזמנה של המוצר?</label>
            <select id="mbp-prep" name="prep_minutes"><option value="">לפי ברירת המחדל (${esc(prepLabel(settings.default_prep_minutes || 60))})</option>
              ${PREP_CHOICES.map((m) => `<option value="${m}"${Number(d.prep_minutes) === m ? ' selected' : ''}>${prepLabel(m)}</option>`).join('')}</select>
            ${d.prep_minutes ? `<p class="mbp-help">${{ approved: '<span class="mbp-badge mbp-badge--ok">אושר</span> זה הזמן שאתם מתחייבים אליו בכל הזמנה.', declined: `<span class="mbp-badge mbp-badge--bad">לא אושר</span> ${esc(d.prep_note || '')} כרגע חל זמן ברירת המחדל.`, pending: '<span class="mbp-badge mbp-badge--warn">ממתין לאישור</span> עד האישור חל זמן ברירת המחדל.' }[d.prep_status || 'pending'] || ''}</p>` : ''}
            <p class="mbp-help">כשמגיעה הזמנה ולוחצים "קיבלתי, מתחיל/ה להכין", השליח/ה מקבל/ת את שעת המוכנות לפי הזמן הזה. הזמן נבדק ומאושר על ידינו.</p>
          </div>
          <div class="mbp-card"><h2>ארגון המוצר</h2>
            <div class="mbp-field"><label class="mbp-label" for="mbp-cat">קטגוריה</label>
              <select id="mbp-cat" name="category">${cats.map((c) => `<option${(d.category || '') === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>
              <div data-cat-other${(d.category || '') === 'אחר' ? '' : ' hidden'} style="margin-top:8px">
                <input class="mbp-in" name="categorySuggest" maxlength="40" value="${esc(d.categorySuggest || '')}" placeholder="איזו קטגוריה חסרה? נבדוק ונוסיף">
              </div></div>
            <div class="mbp-field" style="margin:0"><label class="mbp-label" for="mbp-tags">תגיות</label>
              <input class="mbp-in" id="mbp-tags" name="tags" value="${esc((d.tags || []).join(', '))}" placeholder="ורדים, יום הולדת">
              <p class="mbp-help">מופרדות בפסיק. עוזרות ללקוחות למצוא את המוצר.</p></div>
          </div>
        </div>
      </div>
      <div class="mbp-savebar">
        ${product && product.status !== 'hidden' ? '<button type="button" class="mbp-btn mbp-btn--danger" data-archive>הסרה מהחנות</button>' : '<span></span>'}
        <button type="submit" class="mbp-btn" data-save>שמירה</button>
      </div>
    </form>` });
}

// Orders board ("open bins"): one column per step, the next action on every card.
export function creatorOrders(ctx, { orders }) {
  const stepOf = (o) => {
    const ds = o.delivery_status || 'unassigned';
    if (ds === 'delivered') return 'done';
    if (['picked_up', 'on_way', 'failed'].includes(ds)) return 'out';
    return o.prep_status === 'ready' ? 'ready' : o.prep_status === 'accepted' ? 'cooking' : 'new';
  };
  const cols = [
    ['new', 'חדשות – לאשר', 'לחצו "קיבלתי" כדי להתחייב לזמן ההכנה. השליח/ה מקבל/ת את השעה.'],
    ['cooking', 'בהכנה', 'כשהמוצר ארוז ומוכן – "מוכן לאיסוף".'],
    ['ready', 'מוכן – ממתין לשליח/ה', 'השליח/ה קיבל/ה הודעה לבוא לאסוף.'],
    ['out', 'נאסף / בדרך', 'ההזמנה אצל השליח/ה.'],
    ['done', 'נמסרו', ''],
  ];
  const groups = Object.fromEntries(cols.map(([k]) => [k, []]));
  for (const o of orders) groups[stepOf(o)].push(o);
  groups.done = groups.done.slice(0, 20);
  // Open on the first step that has work in it.
  const startStep = (['new', 'cooking', 'ready', 'out'].find((k) => groups[k].length)) || 'new';
  const STEP_SHORT = { new: 'חדשות', cooking: 'בהכנה', ready: 'מוכן', out: 'בדרך', done: 'נמסרו' };
  const shipLabel = (o) => {
    const ds = o.delivery_status || 'unassigned';
    if (ds === 'unassigned' && o.offered_at) return badge(DELIVERY_STATUS, 'offered');
    return badge(DELIVERY_STATUS, ds);
  };
  const courierCard = (o) => o.courier
    ? `<div class="mbp-who"><span class="mbp-who__ic" aria-hidden="true">🛵</span><div><b>${esc(o.courier.name)}</b><span class="mbp-muted">${esc(o.courier.vehicle || '')}</span></div>
        ${o.courier.phone ? `<a class="mbp-btn mbp-btn--ghost mbp-btn--sm" href="tel:${esc(o.courier.phone)}">חיוג</a>` : ''}${waLink(o.courier.phone) ? `<a class="mbp-btn mbp-btn--ghost mbp-btn--sm" href="${waLink(o.courier.phone)}" target="_blank" rel="noopener">וואטסאפ</a>` : ''}</div>`
    : `<div class="mbp-who mbp-who--none"><span class="mbp-who__ic" aria-hidden="true">⏳</span><div><b>${o.offered_at ? 'ההזמנה נשלחה לשליחים באזור' : 'מחפשים שליח/ה'}</b><span class="mbp-muted">ברגע שמישהו/י יאשר/תאשר – תקבלו את הפרטים כאן.</span></div></div>`;
  const timeline = (o) => {
    const steps = [
      ['הזמנה התקבלה', o.created_at], ['אישרת והתחלת להכין', o.accepted_at], ['מוכן לאיסוף', o.ready_at],
      ['נשלח לשליחים', o.offered_at], ['שליח/ה שובץ/ה', o.assigned_at], ['נאסף', o.picked_at], ['בדרך ללקוח/ה', o.on_way_at], ['נמסר', o.delivered_at],
    ];
    return `<ol class="mbp-tl">${steps.map(([l, t]) => `<li class="${t ? 'is-done' : ''}"><span>${l}</span><small class="mbp-num">${t ? dt(t) + ' ' + tm(t) : '—'}</small></li>`).join('')}</ol>`;
  };
  const money = (o) => {
    const ship = Math.max(0, Number(o.gross_cents || 0) - Number(o.commission_cents || 0) - Number(o.net_cents || 0));
    return `<table class="mbp-profit"><tbody>
      <tr><td>מחיר המוצרים (המחיר שלך)</td><td>${ils(o.gross_cents)}</td></tr>
      <tr><td>עמלת Mercado Bloom</td><td>−${ils(o.commission_cents)}</td></tr>
      ${ship ? `<tr><td>משלוח (על חשבונך)</td><td>−${ils(ship)}</td></tr>` : ''}
      <tr class="is-total"><td>הרווח שלך (נטו)${o.paid_out ? ' · שולם' : ''}</td><td>${ils(o.net_cents)}</td></tr></tbody></table>`;
  };
  const card = (o) => {
    const step = stepOf(o);
    const act = (s, label, cls = '') => `<button class="mbp-btn ${cls}" data-action="creator/orders/${esc(o.order_id)}/${s}">${label}</button>`;
    const due = o.prep_status === 'accepted' && o.ready_by
      ? `<div class="mbp-due" data-due="${esc(iso(o.ready_by))}">⏱ מוכן עד <b class="mbp-num">${tm(o.ready_by)}</b> <span data-due-left></span></div>` : '';
    return `<article class="mbp-ticket mbp-ticket--${step}" id="o${esc(o.order_id)}">
      <header><b>${esc(o.order_name)}</b><span class="mbp-muted" data-ago="${esc(iso(o.created_at))}">${dt(o.created_at)} ${tm(o.created_at)}</span></header>
      <ul class="mbp-ticket__items">${o.items.map((i) => `<li><b class="mbp-num">${i.qty}×</b> ${esc(i.title)}${i.variant && i.variant !== 'Default Title' ? ` <span class="mbp-muted">(${esc(i.variant)})</span>` : ''}</li>`).join('')}</ul>
      <div class="mbp-ticket__meta"><span>📍 ${esc(o.city || '')}</span>${o.deliver_on ? `<span>📅 ${dayFmt(o.deliver_on)}</span>` : ''}${o.prep_minutes ? `<span>⏲ זמן הכנה: ${prepLabel(o.prep_minutes)}</span>` : ''}</div>
      ${o.note ? `<div class="mbp-tip">הערת הלקוח/ה: ${esc(o.note)}</div>` : ''}
      ${due}
      ${step === 'new' ? `<div class="mbp-actions">${act('accept', `קיבלתי, מתחיל/ה להכין${o.prep_minutes ? ' (' + prepLabel(o.prep_minutes) + ')' : ''}`)}${act('ready', 'כבר מוכן לאיסוף', 'mbp-btn--ghost')}</div>` : ''}
      ${step === 'cooking' ? `<div class="mbp-actions">${act('ready', 'מוכן לאיסוף ✓')}</div>` : ''}
      <div class="mbp-ticket__ship"><span class="mbp-label">משלוח</span>${shipLabel(o)}</div>
      ${step !== 'done' ? courierCard(o) : ''}
      <details class="mbp-more"><summary>פרטים מלאים, ציר זמן ותשלום</summary>${timeline(o)}${money(o)}</details>
    </article>`;
  };
  return layout(ctx, { title: 'הזמנות', nav: 'creator', active: '/orders', data: { live: 'orders' }, body: `
    <p class="mbp-help mbp-help--board">מאשרים → מכינים → מוכן לאיסוף → השליח/ה אוסף/ת ומוסר/ת. החליקו הצידה או בחרו שלב.</p>
    <nav class="mbp-steps" aria-label="שלבי ההזמנה">
      ${cols.map(([k], i) => `<button type="button" class="mbp-steps__item mbp-steps__item--${k}${k === startStep ? ' is-on' : ''}" data-step="${k}" aria-controls="mbp-bin-${k}"><span class="mbp-steps__bar" aria-hidden="true"></span><span class="mbp-steps__lbl">${STEP_SHORT[k]} <b class="mbp-num">${groups[k].length}</b></span></button>`).join('')}
    </nav>
    <div class="mbp-board" role="list" data-board data-start="${startStep}">
      ${cols.map(([k, t, help], i) => `<section class="mbp-bin mbp-bin--${k}" id="mbp-bin-${k}" data-bin="${k}" role="listitem" aria-label="${esc(t)}">
        <h2><span class="mbp-bin__dot" aria-hidden="true"></span>${t} <span class="mbp-bin__n mbp-num">${groups[k].length}</span><small class="mbp-bin__pos">${i + 1} מתוך ${cols.length}</small></h2>${help ? `<p class="mbp-help">${help}</p>` : ''}
        ${groups[k].length ? groups[k].map(card).join('') : '<div class="mbp-empty mbp-empty--bin">אין הזמנות בשלב הזה</div>'}
      </section>`).join('')}
    </div>` });
}

export function creatorProfile(ctx, { creator, cities, stripe }) {
  return layout(ctx, { title: 'החנות שלי', nav: 'creator', active: '/profile', body: `
    <form class="mbp-grid mbp-grid--2" data-api="creator/profile">
      <div class="mbp-col">
        <div class="mbp-card"><h2>פרטי החנות</h2>
          <div class="mbp-field" style="display:flex;gap:14px;align-items:center">
            <img class="mbp-logo" src="${esc(creator.logo_url || '')}" alt="" onerror="this.style.visibility='hidden'">
            <div><label class="mbp-label" for="mbp-logo">לוגו</label><input id="mbp-logo" type="file" accept="image/*" data-logo></div></div>
          <div class="mbp-field"><span class="mbp-label">כרטיס החנות באתר</span>
            <div class="mbp-store"><div class="mbp-store__cover" style="background-image:url('${esc(creator.banner_url || '')}')">
              ${creator.promo ? `<span class="mbp-store__promo">${esc(creator.promo)}</span>` : ''}</div>
              <div class="mbp-store__row"><img src="${esc(creator.logo_url || '')}" alt="" onerror="this.style.visibility='hidden'"><b>${esc(creator.name)}</b><span class="mbp-muted">${esc(creator.city || '')}</span></div></div>
            <label class="mbp-label" for="mbp-banner" style="margin-top:10px">תמונת שער / פרסומת (יחס 4:3, למשל 1200×900)</label>
            <input id="mbp-banner" type="file" accept="image/*" data-banner></div>
          <div class="mbp-field"><label class="mbp-label" for="mbp-promo">שורת מבצע על הכרטיס (רשות)</label>
            <input class="mbp-in" id="mbp-promo" name="promo" maxlength="60" value="${esc(creator.promo || '')}" placeholder="למשל: 10% הנחה על זרים השבוע"></div>
          <div class="mbp-field"><label class="mbp-label">שם החנות</label><input class="mbp-in" value="${esc(creator.name)}" disabled>
            <p class="mbp-help">לשינוי שם החנות צרו קשר – השם מופיע על כל המוצרים.</p></div>
          <div class="mbp-field"><label class="mbp-label" for="mbp-city">עיר</label>
            <input class="mbp-in" placeholder="הקלידו לחיפוש (גם באנגלית)" data-filter-for="mbp-city" style="margin-bottom:6px" autocomplete="off" aria-label="חיפוש עיר">
            <select id="mbp-city" name="city">${cities.map((c) => `<option${enAttr(c)}${c === creator.city ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
          <div class="mbp-field"><label class="mbp-label" for="mbp-pickup">כתובת לאיסוף (רחוב ומספר)</label>
            <input class="mbp-in" id="mbp-pickup" name="pickup_address" maxlength="160" value="${esc(creator.pickup_address || '')}" placeholder="למשל: הרצל 12">
            <p class="mbp-help">השליחים רואים את הכתובת הזו על המפה כדי לתכנן את מסלול האיסוף. לא מוצגת ללקוחות.</p></div>
          <div class="mbp-field"><label class="mbp-label" for="mbp-bio">כמה מילים עליך</label>
            <textarea id="mbp-bio" name="bio" maxlength="600">${esc(creator.bio || '')}</textarea></div>
          <div class="mbp-field" style="margin:0"><label class="mbp-label" for="mbp-ig">אינסטגרם או אתר</label>
            <input class="mbp-in" id="mbp-ig" name="instagram" value="${esc(creator.instagram || '')}" dir="ltr"></div>
        </div>
      </div>
      <div class="mbp-col">
        <div class="mbp-card"><h2>קיבולת יומית</h2>
          <label class="mbp-label" for="mbp-cap">כמה הזמנות אפשר להכין ביום?</label>
          <input class="mbp-in" id="mbp-cap" name="capacity_daily" type="number" min="0" max="500" value="${esc(creator.capacity_daily || 0)}">
          <p class="mbp-help">כשמגיעים למספר הזה, המוצרים מסומנים "אזל" עד מחר. 0 = ללא הגבלה.</p></div>
        <div class="mbp-card"><h2>הקישור לחנות שלך</h2>
          <p class="mbp-help">אפשר לשתף ברשתות החברתיות:</p>
          <input class="mbp-in" dir="ltr" readonly value="https://${esc(ctx.shopDomain)}/collections/vendors?q=${encodeURIComponent(creator.vendor)}" onclick="this.select()"></div>
        ${stripe.enabled ? `<div class="mbp-card"><h2>קבלת תשלומים</h2>${stripe.connected && stripe.payouts_enabled
          ? '<span class="mbp-badge mbp-badge--ok">מחובר</span>'
          : `<button type="button" class="mbp-btn" data-action="creator/stripe">${stripe.connected ? 'השלמת פרטים' : 'חיבור חשבון'}</button>`}</div>` : ''}
        <button type="submit" class="mbp-btn mbp-btn--block">שמירה</button>
      </div>
    </form>` });
}

/* ------------------------------ courier ------------------------------ */
// History card (delivered jobs).
function deliveryCard(ctx, d) {
  const a = d.address || {};
  return `<article class="mbp-delivery">
    <div class="mbp-delivery__head"><b>${esc(d.order_name)} · ${esc(d.city)}</b>${badge(COURIER_STATUS, d.status)}</div>
    <div>${esc(d.customer_name)} · <span class="mbp-muted">${esc([a.address1, a.city].filter(Boolean).join(', '))}</span></div>
    ${d.pickups?.length ? `<div class="mbp-muted">איסוף מ: ${d.pickups.map((p) => esc(p.name)).join(' · ')}</div>` : ''}
    <div class="mbp-muted">${dt(d.delivered_at || d.created_at)} · <span class="mbp-num">${ils(d.fee_cents)}</span>${d.paid_out ? ' · שולם' : ''}</div>
  </article>`;
}
const prepLine = (p) => !p ? '<span class="mbp-badge">היוצר/ת עוד לא אישר/ה</span>'
  : p.status === 'ready' ? '<span class="mbp-badge mbp-badge--ok">מוכן לאיסוף ✓</span>'
  : p.status === 'accepted' ? `<span class="mbp-badge mbp-badge--info">בהכנה – מוכן בערך ב-<b class="mbp-num">${tm(p.ready_by)}</b></span>`
  : '<span class="mbp-badge mbp-badge--warn">היוצר/ת עוד לא אישר/ה את ההזמנה</span>';
// Job offers: the first courier to accept gets the job.
function offerCard(d) {
  const pick = (d.pickups || []).map((p) => `<b>${esc(p.name)}</b> <span class="mbp-muted">${esc([p.pickup_address, p.city].filter(Boolean).join(', '))}</span> ${prepLine(p.prep)}`).join('<br>');
  return `<article class="mbp-offer" id="offer-${d.id}">
    <div class="mbp-offer__top"><b>${esc(d.order_name)}</b><span class="mbp-offer__fee mbp-num">${ils(d.fee_cents)}</span></div>
    <div class="mbp-offer__route"><div><span class="mbp-label">איסוף</span>${pick || '—'}</div><div><span class="mbp-label">מסירה</span><b>${esc(d.city)}</b></div></div>
    <div class="mbp-ticket__meta"><span>📅 ${dayFmt(d.deliver_on) || 'היום'}</span>${d.required_vehicle ? `<span><b>חובה: ${esc(d.required_vehicle)}</b></span>` : ''}<span>${(d.items || []).reduce((n, i) => n + Number(i.qty || 1), 0)} פריטים</span></div>
    <div class="mbp-actions"><button class="mbp-btn" data-action="courier/offers/${d.id}/accept">אני לוקח/ת את המשלוח</button>
      <button class="mbp-btn mbp-btn--ghost" data-action="courier/offers/${d.id}/decline" data-confirm="להסיר את ההצעה?">לא מתאים לי</button></div>
    <p class="mbp-help">הראשון/ה שמאשר/ת מקבל/ת את המשלוח. הכתובת המלאה של הלקוח/ה מופיעה אחרי האישור.</p>
  </article>`;
}
// One step of the route strip: a pickup (one per creator, can hold several orders) or a drop-off.
function stepCard(s, i, byId) {
  const n = `<span class="mbp-step__num">${i + 1}</span>`;
  if (s.kind === 'pickup') {
    return `<article class="mbp-step mbp-step--pickup">
      <header>${n}<span class="mbp-step__kind">איסוף</span></header>
      <div class="mbp-who">${s.logo ? `<img src="${esc(s.logo)}" alt="" class="mbp-who__logo" onerror="this.remove()">` : '<span class="mbp-who__ic">🏪</span>'}<div><b>${esc(s.title)}</b><span class="mbp-muted">${esc(s.sub)}${s.exact ? '' : ' (לפי עיר)'}</span></div></div>
      <div class="mbp-actions mbp-actions--tight">${s.phone ? `<a class="mbp-btn mbp-btn--ghost mbp-btn--sm" href="tel:${esc(s.phone)}">חיוג</a>` : ''}${navLinks(s.addr, s.lat, s.lng)}</div>
      ${s.orders.map((o) => `<div class="mbp-step__order"><div class="mbp-step__row"><b>${esc(o.order)}</b>${prepLine(o.prep)}</div>
        <ul class="mbp-ticket__items">${o.items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
        <button class="mbp-btn mbp-btn--block" data-pickup="${o.delivery}">📷 צילום ואישור איסוף</button></div>`).join('')}
    </article>`;
  }
  const d = byId[s.delivery] || {};
  const a = d.address || {};
  const st = d.status;
  const waitPickup = ['assigned', 'failed'].includes(st) && !d.picked_at;
  const act = (status, label, cls = '', confirm = '') => `<button class="mbp-btn ${cls}" data-action="courier/deliveries/${d.id}" data-body='{"status":"${status}"}'${confirm ? ` data-confirm="${esc(confirm)}"` : ''}>${label}</button>`;
  return `<article class="mbp-step mbp-step--drop">
    <header>${n}<span class="mbp-step__kind">מסירה · ${esc(d.order_name)}</span>${badge(COURIER_STATUS, st)}</header>
    <div class="mbp-who"><span class="mbp-who__ic">🏠</span><div><b>${esc(d.customer_name || '')}</b><span class="mbp-muted">${esc([a.address1, a.address2, a.city].filter(Boolean).join(', '))}</span></div></div>
    <div class="mbp-actions mbp-actions--tight">${d.phone ? `<a class="mbp-btn mbp-btn--ghost mbp-btn--sm" href="tel:${esc(d.phone)}">חיוג</a>` : ''}${waLink(d.phone) ? `<a class="mbp-btn mbp-btn--ghost mbp-btn--sm" href="${waLink(d.phone)}" target="_blank" rel="noopener">וואטסאפ</a>` : ''}${navLinks(s.addr, s.lat, s.lng)}</div>
    ${d.deliver_on ? `<div class="mbp-muted">לביצוע ב-<b class="mbp-num">${dayFmt(d.deliver_on)}</b></div>` : ''}
    ${d.required_vehicle ? `<div class="mbp-tip"><b>חובה להגיע עם: ${esc(d.required_vehicle)}</b></div>` : ''}
    ${d.note ? `<div class="mbp-tip">הערה: ${esc(d.note)}</div>` : ''}
    <div class="mbp-muted">תשלום על המשלוח: <b class="mbp-num">${ils(d.fee_cents)}</b></div>
    <div class="mbp-actions">
      ${waitPickup ? '<span class="mbp-muted">קודם לאסוף (שלב קודם במסלול)</span>' : ''}
      ${st === 'picked_up' ? act('on_way', 'יצאתי לדרך ללקוח/ה') : ''}
      ${['picked_up', 'on_way'].includes(st) || (st === 'failed' && d.picked_at) ? act('delivered', 'נמסר ✓', '', 'לאשר שהמשלוח נמסר ללקוח/ה?') : ''}
      ${['assigned', 'picked_up', 'on_way'].includes(st) ? `<button class="mbp-btn mbp-btn--danger mbp-btn--sm" data-problem="${d.id}">בעיה</button>` : ''}
    </div>
  </article>`;
}
// Route map + links: Google Maps gets every stop in order (from the courier's location); Waze takes one stop at a time.
function routeCard(stops, areas = []) {
  const json = esc(JSON.stringify(stops));
  const areaJson = esc(JSON.stringify(areas));
  const missing = stops.filter((s) => s.lat == null).length;
  const empty = !stops.length;
  return `<div class="mbp-card mbp-route${empty ? ' mbp-route--empty' : ''}" data-route="${json}" data-route-areas="${areaJson}">
      <div class="mbp-route__head"><h2>מפת המסלול</h2><span class="mbp-route__sum" data-route-sum></span></div>
      <div class="mbp-route__map" data-route-map role="img" aria-label="מפת איסופים ומסירות"></div>
      <div class="mbp-route__legend"><span><i class="mbp-dot mbp-dot--pickup"></i>איסוף מיוצר/ת</span><span><i class="mbp-dot mbp-dot--drop"></i>מסירה ללקוח/ה</span></div>
      ${empty ? `<p class="mbp-help"><b>אין כרגע משלוחים פתוחים.</b> כשתאשרו משלוח, כל האיסופים והמסירות יופיעו כאן בסדר הנסיעה. כרגע מוצגים האזורים שלך.</p>` : `
      <div class="mbp-actions mbp-route__actions">
        <a class="mbp-btn" data-route-gmaps href="#" target="_blank" rel="noopener">כל המסלול ב-Google Maps</a>
        <a class="mbp-btn mbp-btn--ghost" data-route-waze href="#" target="_blank" rel="noopener">Waze לעצירה הבאה</a>
        <button type="button" class="mbp-btn mbp-btn--ghost" data-route-locate>זמנים מהמיקום שלי</button>
      </div>
      <p class="mbp-help">Google Maps נפתח מהמיקום שלך, דרך כל האיסופים ואז כל הלקוחות לפי הסדר. Waze תומך ביעד אחד בכל פעם – הכפתור מנווט לעצירה הבאה שלא הושלמה.</p>
      <ol class="mbp-route__list" data-route-list></ol>
      ${missing ? `<p class="mbp-help">${missing} כתובות לא אותרו על המפה – הן עדיין כלולות בקישור ל-Google Maps לפי הכתובת.</p>` : ''}`}
    </div>`;
}
export function courierDashboard(ctx, { courier, open, offers = [], stops = [], areas = [], money = {}, stats, stripe, notes = null }) {
  const byId = Object.fromEntries(open.map((d) => [d.id, d]));
  const k = (label, c, n) => `<div class="mbp-kpi"><small>${label}</small><b class="mbp-num">${ils(c)}</b><span class="mbp-muted">${n} משלוחים</span></div>`;
  return layout(ctx, { title: `שלום, ${courier.name}`, nav: 'courier', active: '', notes, data: { live: 'courier' }, body: `
    <div class="mbp-kpis">
      ${k('הרווחת היום', money.day_c, money.day_n || 0)}${k('7 ימים אחרונים', money.week_c, money.week_n || 0)}${k('החודש', money.month_c, money.month_n || 0)}
      <div class="mbp-kpi"><small>יתרה לתשלום</small><b class="mbp-num">${ils(stats.owed)}</b><span class="mbp-muted">${open.length} משלוחים פתוחים</span></div>
    </div>
    <section class="mbp-card" id="offers"><h2>משלוחים חדשים באזור שלך ${offers.length ? `<span class="mbp-bin__n">${offers.length}</span>` : ''}</h2>
      ${offers.length ? `<div class="mbp-offers">${offers.map(offerCard).join('')}</div>` : '<div class="mbp-empty">אין כרגע הצעות פתוחות. כשתגיע הזמנה באזורים שלך תקבל/י הודעה (מייל, SMS והתראה כאן).</div>'}
    </section>
    <section class="mbp-card" id="jobs"><h2>המסלול שלך</h2>
      ${stops.length ? `<p class="mbp-help">המסלול משמאל לימין לפי סדר הנסיעה: איסוף → מסירות. גללו הצידה. בכל איסוף מצלמים את ההזמנה (התמונה נשלחת ללקוח/ה במייל).</p>
        <div class="mbp-flow" dir="ltr">${stops.map((s, i) => `${i ? '<span class="mbp-flow__arrow" aria-hidden="true">→</span>' : ''}<div dir="rtl" class="mbp-flow__cell">${stepCard(s, i, byId)}</div>`).join('')}</div>`
        : '<div class="mbp-empty"><b>אין משלוחים פתוחים</b>משלוחים שתאשרו יופיעו כאן כמסלול: איסוף ← מסירה.</div>'}
    </section>
    <input type="file" accept="image/*" capture="environment" hidden data-pickup-file>
    ${routeCard(stops, areas)}
    <div class="mbp-grid mbp-grid--2" style="margin-top:12px">
      <div class="mbp-col"><div class="mbp-card"><h2>האזורים שלי</h2><p>${(courier.areas || []).map(esc).join(', ') || 'לא הוגדרו'}</p>
        <a class="mbp-btn mbp-btn--ghost" href="${ctx.prefix}/courier/profile">עדכון</a></div></div>
      <div class="mbp-col">${stripe.enabled ? `<div class="mbp-card"><h2>קבלת תשלומים</h2>${stripe.connected && stripe.payouts_enabled
          ? '<span class="mbp-badge mbp-badge--ok">מחובר</span>'
          : `<button class="mbp-btn" data-action="courier/stripe">${stripe.connected ? 'השלמת פרטים' : 'חיבור חשבון'}</button>`}</div>` : ''}</div>
    </div>` });
}
export function courierHistory(ctx, { done }) {
  return layout(ctx, { title: 'היסטוריית משלוחים', nav: 'courier', active: '/history', body: `
    <div class="mbp-card">${done.length ? done.map((d) => deliveryCard(ctx, d)).join('') : '<div class="mbp-empty"><b>עוד אין משלוחים שנמסרו</b></div>'}</div>` });
}
export function courierProfile(ctx, { courier, cities }) {
  const av = courier.availability || {};
  const days = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  return layout(ctx, { title: 'הפרופיל שלי', nav: 'courier', active: '/profile', body: `
    <form class="mbp-grid mbp-grid--2" data-api="courier/profile">
      <div class="mbp-col"><div class="mbp-card"><h2>אזורי חלוקה</h2>
        <input class="mbp-in" placeholder="חיפוש עיר (אפשר גם באנגלית, למשל Tel)" data-filter-for="mbp-areas" style="margin-bottom:8px" autocomplete="off">
        <div class="mbp-checks" id="mbp-areas">${cities.map((c) => `<label class="mbp-check"${enAttr(c)}><input type="checkbox" name="areas" value="${esc(c)}" data-multi${(courier.areas || []).includes(c) ? ' checked' : ''}> ${esc(c)}</label>`).join('')}</div>
      </div></div>
      <div class="mbp-col"><div class="mbp-card"><h2>זמינות</h2>
        <div class="mbp-checks" style="max-height:none">${days.map((d) => `<label class="mbp-check"><input type="checkbox" name="days" value="${d}" data-multi${(av.days || []).includes(d) ? ' checked' : ''}> ${d}</label>`).join('')}</div>
        <div class="mbp-row" style="margin-top:10px"><div><label class="mbp-label" for="mbp-from">משעה</label><input class="mbp-in" id="mbp-from" type="time" name="from" value="${esc(av.from || '')}"></div>
        <div><label class="mbp-label" for="mbp-to">עד שעה</label><input class="mbp-in" id="mbp-to" type="time" name="to" value="${esc(av.to || '')}"></div></div>
        <div class="mbp-field" style="margin-top:10px"><label class="mbp-label" for="mbp-phone">טלפון</label><input class="mbp-in" id="mbp-phone" name="phone" dir="ltr" value="${esc(courier.phone || '')}"></div>
        <div class="mbp-field" style="margin-top:10px"><span class="mbp-label">כלי רכב (אפשר לבחור כמה)</span>
          <div class="mbp-checks" style="max-height:none">${['אופניים', 'קטנוע', 'רכב'].map((v) => `<label class="mbp-check"><input type="checkbox" name="vehicles" value="${v}" data-multi${String(courier.vehicle || '').split(',').map((x) => x.trim()).includes(v) ? ' checked' : ''}> ${v}</label>`).join('')}</div>
          <p class="mbp-help">משלוחים שדורשים רכב גדול יותר (למשל עציצים גדולים) נשלחים רק למי שיש לו את כלי הרכב המתאים.</p></div>
      </div><button type="submit" class="mbp-btn mbp-btn--block">שמירה</button></div>
    </form>` });
}
