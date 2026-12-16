/* Mercado Bloom portal client (runs on the storefront under the app proxy). No template literals on purpose. */
(function () {
  var root = document.querySelector('.mbp');
  if (!root) return;
  var prefix = root.getAttribute('data-prefix') || '/apps/mb';
  var uplift = Number(root.getAttribute('data-uplift') || 0);
  var commission = Number(root.getAttribute('data-commission') || 0);

  function $(sel, el) { return (el || document).querySelector(sel); }
  function $all(sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); }
  function money(n) { return '₪' + (Math.round(Number(n || 0) * 100) / 100).toLocaleString('he-IL'); }

  function toast(msg, bad) {
    var t = $('.mbp-toast') || document.createElement('div');
    t.className = 'mbp-toast' + (bad ? ' mbp-toast--bad' : '');
    t.textContent = msg; t.setAttribute('role', 'status');
    document.body.appendChild(t);
    clearTimeout(t._h); t._h = setTimeout(function () { t.remove(); }, 4200);
  }
  function api(path, body) {
    return fetch(prefix + '/api/' + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body || {}), credentials: 'same-origin'
    }).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: 'HTTP ' + r.status }; });
    }).then(function (j) { if (!j.ok) throw new Error(j.error || 'שגיאה'); return j; });
  }
  function busy(btn, on) {
    if (!btn) return;
    btn.disabled = on; btn.setAttribute('aria-busy', on ? 'true' : 'false');
    if (on) { btn._t = btn.textContent; btn.textContent = 'רגע...'; } else if (btn._t) btn.textContent = btn._t;
  }

  /* ---------- uploads: staged targets, browser posts straight to Shopify storage ---------- */
  function uploadFiles(files) {
    var list = Array.prototype.slice.call(files).filter(function (f) { return /^image\//.test(f.type) && f.size < 20 * 1024 * 1024; });
    if (!list.length) return Promise.resolve([]);
    return api('upload-target', { files: list.map(function (f) { return { name: f.name, type: f.type, size: f.size }; }) })
      .then(function (j) {
        return Promise.all(j.targets.map(function (t, i) {
          var fd = new FormData();
          t.parameters.forEach(function (p) { fd.append(p.name, p.value); });
          fd.append('file', list[i]);
          return fetch(t.url, { method: 'POST', body: fd }).then(function (r) {
            if (!r.ok) throw new Error('העלאת התמונה נכשלה');
            return t.resourceUrl;
          });
        }));
      });
  }
  window.MBUpload = uploadFiles;

  /* ---------- product editor ---------- */
  var form = $('#mbp-product');
  if (form) {
    var media = JSON.parse(($('#mbp-media-data') || {}).textContent || '[]'); // [{url, kept:true} | {url, resource}]
    var mediaChanged = false;
    var grid = $('.mbp-media__grid', form);
    function drawMedia() {
      grid.innerHTML = '';
      media.forEach(function (m, i) {
        var d = document.createElement('div'); d.className = 'mbp-media__item';
        var img = document.createElement('img'); img.src = m.preview || m.url; img.alt = ''; d.appendChild(img);
        var x = document.createElement('button'); x.type = 'button'; x.className = 'mbp-media__x'; x.setAttribute('aria-label', 'הסרת תמונה'); x.textContent = '×';
        x.addEventListener('click', function () { media.splice(i, 1); mediaChanged = true; drawMedia(); });
        d.appendChild(x); grid.appendChild(d);
      });
      var add = document.createElement('label'); add.className = 'mbp-media__add';
      add.innerHTML = '<input type="file" accept="image/*" multiple hidden><span>+</span><small>הוספת תמונות</small>';
      add.querySelector('input').addEventListener('change', function (e) {
        var files = e.target.files; if (!files.length) return;
        add.classList.add('is-busy');
        uploadFiles(files).then(function (urls) {
          urls.forEach(function (u, k) { media.push({ url: u, resource: true, preview: URL.createObjectURL(files[k]) }); });
          mediaChanged = true; drawMedia();
        }).catch(function (err) { toast(err.message, true); add.classList.remove('is-busy'); });
      });
      grid.appendChild(add);
    }
    drawMedia();

    var hasOpt = $('#mbp-has-option', form), optBox = $('.mbp-options', form), single = $('.mbp-single-price', form);
    function syncOpt() { optBox.hidden = !hasOpt.checked; single.hidden = hasOpt.checked; }
    hasOpt.addEventListener('change', syncOpt); syncOpt();
    var rows = $('.mbp-opt-rows', form);
    function rowHtml() {
      return '<div class="mbp-opt-row"><input class="mbp-in" name="ov" placeholder="ערך, למשל: גדול" aria-label="ערך">' +
        '<input class="mbp-in" name="op" type="number" min="0" step="1" inputmode="decimal" placeholder="מחיר" aria-label="מחיר">' +
        '<input class="mbp-in" name="oc" type="number" min="0" step="1" inputmode="decimal" placeholder="לפני הנחה" aria-label="מחיר לפני הנחה">' +
        '<input class="mbp-in" name="os" type="number" min="0" step="1" inputmode="numeric" placeholder="מלאי" aria-label="כמות במלאי">' +
        '<button type="button" class="mbp-icon-btn" data-del aria-label="מחיקת שורה">×</button></div>';
    }
    $('[data-add-row]', form).addEventListener('click', function () { rows.insertAdjacentHTML('beforeend', rowHtml()); });
    rows.addEventListener('click', function (e) { if (e.target.hasAttribute('data-del')) { e.target.closest('.mbp-opt-row').remove(); preview(); } });
    if (!rows.children.length) { rows.insertAdjacentHTML('beforeend', rowHtml()); rows.insertAdjacentHTML('beforeend', rowHtml()); }

    function shipMode() { var r = $('input[name=shipping]:checked', form); return r ? r.value : 'free'; }
    function preview() {
      var prices = hasOpt.checked
        ? $all('input[name=op]', rows).map(function (i) { return Number(i.value); }).filter(function (n) { return n > 0; })
        : [Number($('[name=price]', form).value)].filter(function (n) { return n > 0; });
      var tip = $('[data-ship-tip]', form); if (tip) tip.hidden = shipMode() !== 'paid';
      var body = $('.mbp-profit tbody', form); if (!body) return;
      var price = prices.length ? Math.min.apply(null, prices) : 0;
      var cost = Number(($('[name=cost]', form) || {}).value || 0);
      var fee = Math.round(price * commission) / 100;
      var ship = shipMode() === 'free' ? uplift : 0;
      var site = shipMode() === 'paid' ? price + uplift : price;
      var profit = price - fee - ship - cost;
      function row(label, val, cls) { return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + label + '</td><td>' + val + '</td></tr>'; }
      body.innerHTML =
        row('מחיר באתר (כולל משלוח)', money(site)) +
        (site !== price ? row('המחיר שלך', money(price)) : '') +
        row('עמלת Mercado Bloom (' + commission + '%)', '−' + money(fee)) +
        row(ship ? 'משלוח (על חשבונך)' : 'משלוח (כלול במחיר, הלקוח משלם ' + money(uplift) + ')', ship ? '−' + money(ship) : money(0)) +
        row('עלות המוצר', cost ? '−' + money(cost) : money(0)) +
        row('הרווח שלך להזמנה', money(profit), 'is-total' + (profit < 0 ? ' is-neg' : ''));
    }
    var catSel = $('[name=category]', form), catOther = $('[data-cat-other]', form);
    if (catSel && catOther) catSel.addEventListener('change', function () { catOther.hidden = catSel.value !== 'אחר'; });
    form.addEventListener('input', preview); form.addEventListener('change', preview); preview();

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = $('[data-save]');
      var body = {
        id: form.getAttribute('data-id') || null,
        title: $('[name=title]', form).value.trim(),
        description: $('[name=description]', form).value,
        category: $('[name=category]', form).value,
        tags: $('[name=tags]', form).value,
        price: $('[name=price]', form).value,
        compareAt: $('[name=compareAt]', form).value,
        stock: $('[name=stock]', form).value,
        cost: $('[name=cost]', form).value,
        prep_minutes: ($('[name=prep_minutes]', form) || {}).value || '',
        shipping: shipMode(),
        categorySuggest: ($('[name=categorySuggest]', form) || {}).value || '',
        option: null,
        media: mediaChanged ? media.map(function (m) { return m.url; }) : null
      };
      if (hasOpt.checked) {
        var vals = $all('.mbp-opt-row', rows).map(function (r) {
          return { name: $('[name=ov]', r).value.trim(), price: $('[name=op]', r).value, compareAt: $('[name=oc]', r).value, stock: $('[name=os]', r).value };
        }).filter(function (v) { return v.name; });
        body.option = { name: $('[name=optName]', form).value.trim() || 'גודל', values: vals };
      }
      if (!body.title) { toast('יש למלא שם מוצר', true); return; }
      busy(btn, true);
      api(body.id ? 'creator/products/' + body.id : 'creator/products', body).then(function (j) {
        toast(j.message || 'נשמר');
        setTimeout(function () { location.href = prefix + '/creator/products'; }, 900);
      }).catch(function (err) { toast(err.message, true); busy(btn, false); });
    });

    var arch = $('[data-archive]');
    if (arch) arch.addEventListener('click', function () {
      if (!confirm('להסיר את המוצר מהחנות?')) return;
      busy(arch, true);
      api('creator/products/' + form.getAttribute('data-id') + '/archive').then(function () { location.href = prefix + '/creator/products'; })
        .catch(function (err) { toast(err.message, true); busy(arch, false); });
    });
  }

  /* ---------- generic JSON forms: <form data-api="creator/profile"> ---------- */
  $all('form[data-api]').forEach(function (f) {
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = f.querySelector('[type=submit]');
      var data = {};
      $all('input,select,textarea', f).forEach(function (el) {
        if (!el.name) return;
        if (el.type === 'checkbox') {
          if (el.hasAttribute('data-multi')) { (data[el.name] = data[el.name] || []); if (el.checked) data[el.name].push(el.value); }
          else data[el.name] = el.checked;
        } else if (el.multiple) data[el.name] = $all('option', el).filter(function (o) { return o.selected; }).map(function (o) { return o.value; });
        else data[el.name] = el.value;
      });
      var logo = f.querySelector('input[type=file][data-logo]');
      var chain = Promise.resolve();
      if (logo && logo.files.length) chain = uploadFiles(logo.files).then(function (u) { data.logo_resource = u[0]; });
      var banner = f.querySelector('input[type=file][data-banner]');
      if (banner && banner.files.length) chain = chain.then(function () { return uploadFiles(banner.files); }).then(function (u) { data.banner_resource = u[0]; });
      busy(btn, true);
      chain.then(function () { return api(f.getAttribute('data-api'), data); })
        .then(function (j) { toast(j.message || 'נשמר'); busy(btn, false); if (j.reload) setTimeout(function () { location.reload(); }, 700); })
        .catch(function (err) { toast(err.message, true); busy(btn, false); });
    });
  });

  /* ---------- action buttons: <button data-action="courier/deliveries/3" data-body='{"status":"delivered"}'> ---------- */
  $all('[data-action]').forEach(function (b) {
    b.addEventListener('click', function () {
      var q = b.getAttribute('data-confirm');
      if (q && !confirm(q)) return;
      busy(b, true);
      api(b.getAttribute('data-action'), JSON.parse(b.getAttribute('data-body') || '{}')).then(function (j) {
        if (j.url) { location.href = j.url; return; }
        toast(j.warning || j.message || 'עודכן', !!j.warning);
        setTimeout(function () { location.reload(); }, 800);
      }).catch(function (err) { toast(err.message, true); busy(b, false); });
    });
  });

  /* ---------- courier route map: pickups and drop-offs in the best driving order ---------- */
  // Map: Leaflet + OpenStreetMap tiles. Driving times: OSRM public router, with a straight-line estimate as fallback.
  // Order: nearest next stop, where a drop-off can only come after all of its pickups. Then a quick 2-opt pass.
  (function () {
    var card = $('[data-route]');
    if (!card) return;
    var stops = [];
    try { stops = JSON.parse(card.getAttribute('data-route') || '[]'); } catch (e) { return; }
    var mapEl = $('[data-route-map]', card), listEl = $('[data-route-list]', card), sumEl = $('[data-route-sum]', card);
    var gmaps = $('[data-route-gmaps]', card), locBtn = $('[data-route-locate]', card);
    var located = stops.filter(function (s) { return s.lat != null && s.lng != null; });
    var unlocated = stops.filter(function (s) { return s.lat == null || s.lng == null; });
    var map = null, layer = null, line = null, start = null;

    function km(a, b) {
      var R = 6371, toR = Math.PI / 180;
      var dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
      var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
      return 2 * R * Math.asin(Math.sqrt(h)) * 1.35; // road distance is roughly 35% longer than a straight line
    }
    function feasible(seq) {
      var seen = {};
      for (var i = 0; i < seq.length; i++) {
        var deps = seq[i].after || [];
        for (var j = 0; j < deps.length; j++) if (!seen[deps[j]] && located.some(function (x) { return x.id === deps[j]; })) return false;
        seen[seq[i].id] = true;
      }
      return true;
    }
    function length(seq) {
      var d = 0, prev = start;
      seq.forEach(function (s) { if (prev) d += km(prev, s); prev = s; });
      return d;
    }
    function plan() {
      var left = located.slice(), done = {}, seq = [], cur = start;
      while (left.length) {
        var ready = left.filter(function (s) {
          return (s.after || []).every(function (id) { return done[id] || !located.some(function (x) { return x.id === id; }); });
        });
        if (!ready.length) ready = left;
        var best = ready[0], bestD = Infinity;
        ready.forEach(function (s) {
          var d = cur ? km(cur, s) : (s.kind === 'pickup' ? 0 : 1); // with no start point, begin at a pickup
          if (d < bestD) { bestD = d; best = s; }
        });
        seq.push(best); done[best.id] = true; cur = best;
        left.splice(left.indexOf(best), 1);
      }
      // 2-opt: reverse segments when it makes the route shorter and keeps every pickup before its drop-off
      var improved = true, guard = 0;
      while (improved && guard++ < 40) {
        improved = false;
        for (var i = 0; i < seq.length - 1; i++) {
          for (var k = i + 1; k < seq.length; k++) {
            var cand = seq.slice(0, i).concat(seq.slice(i, k + 1).reverse(), seq.slice(k + 1));
            if (feasible(cand) && length(cand) + 0.05 < length(seq)) { seq = cand; improved = true; }
          }
        }
      }
      return seq;
    }
    function hhmm(d) { return d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jerusalem' }); }
    function esc(t) { var d = document.createElement('div'); d.textContent = t == null ? '' : String(t); return d.innerHTML; }
    var STOP_MIN = 5; // minutes at each stop (parking, handing over)

    function render(seq, legsSec, geometry) {
      var t = Date.now(), totalKm = 0, prev = start;
      if (!listEl) return;
      listEl.innerHTML = '';
      seq.forEach(function (s, i) {
        var legMin = legsSec ? legsSec[i] / 60 : (prev ? km(prev, s) / 35 * 60 : 0);
        if (prev) totalKm += km(prev, s);
        t += legMin * 60000;
        var li = document.createElement('li');
        li.className = 'mbp-route__stop mbp-route__stop--' + s.kind;
        var nav = 'https://waze.com/ul?navigate=yes&ll=' + s.lat + ',' + s.lng;
        li.innerHTML = '<span class="mbp-route__num">' + (i + 1) + '</span>' +
          '<div class="mbp-route__info"><b>' + (s.kind === 'pickup' ? 'איסוף: ' : 'מסירה: ') + esc(s.title) + '</b>' +
          '<span class="mbp-muted">' + esc(s.sub) + ' · ' + esc(s.order || (s.orders || []).map(function (o) { return o.order; }).join(', ')) + '</span>' +
          (s.exact ? '' : '<span class="mbp-muted">מיקום לפי עיר בלבד</span>') + '</div>' +
          '<div class="mbp-route__eta"><b class="mbp-num">' + hhmm(new Date(t)) + '</b><a href="' + nav + '" target="_blank" rel="noopener">ניווט</a></div>';
        listEl.appendChild(li);
        t += STOP_MIN * 60000;
        prev = s;
      });
      unlocated.forEach(function (s) {
        var li = document.createElement('li');
        li.className = 'mbp-route__stop mbp-route__stop--' + s.kind + ' mbp-route__stop--nopin';
        li.innerHTML = '<span class="mbp-route__num">?</span><div class="mbp-route__info"><b>' + (s.kind === 'pickup' ? 'איסוף: ' : 'מסירה: ') + esc(s.title) + '</b><span class="mbp-muted">' + esc(s.sub) + ' · ' + esc(s.order || (s.orders || []).map(function (o) { return o.order; }).join(', ')) + '</span></div>';
        listEl.appendChild(li);
      });
      var mins = Math.round((t - Date.now()) / 60000);
      if (sumEl) sumEl.textContent = seq.length + ' עצירות · כ-' + Math.round(totalKm) + ' ק"מ · כ-' + (mins >= 60 ? Math.floor(mins / 60) + ' ש\' ' : '') + (mins % 60) + ' דק\'';
      // Google Maps: from the courier's location (no origin = "my location"), through every pickup, then every customer.
      // Stops without coordinates are passed by address, so nothing is skipped. Google allows up to 9 stops in between.
      var all = seq.concat(unlocated);
      var ptsOf = function (s) { return s.lat != null ? s.lat + ',' + s.lng : (s.addr || s.sub || ''); };
      var pts = all.map(ptsOf).filter(Boolean);
      if (gmaps && pts.length) {
        var dest = pts[pts.length - 1], way = pts.slice(0, -1).slice(0, 9);
        gmaps.href = 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(dest) +
          (start ? '&origin=' + start.lat + ',' + start.lng : '') +
          (way.length ? '&waypoints=' + encodeURIComponent(way.join('|')) : '');
      }
      var waze = $('[data-route-waze]', card);
      if (waze && all.length) {
        var nx = all[0];
        waze.href = nx.lat != null ? 'https://waze.com/ul?navigate=yes&ll=' + nx.lat + ',' + nx.lng : 'https://waze.com/ul?navigate=yes&q=' + encodeURIComponent(nx.addr || nx.sub || '');
        waze.textContent = 'Waze לעצירה הבאה: ' + (nx.kind === 'pickup' ? 'איסוף ' : 'מסירה ') + (nx.title || '');
      }
      if (!map || !window.L) return;
      layer.clearLayers();
      if (start) window.L.circleMarker([start.lat, start.lng], { radius: 7, color: '#1a73e8', fillColor: '#1a73e8', fillOpacity: 1 }).addTo(layer).bindTooltip('אני כאן');
      seq.forEach(function (s, i) {
        var icon = window.L.divIcon({ className: '', html: '<span class="mbp-pin mbp-pin--' + s.kind + '">' + (i + 1) + '</span>', iconSize: [28, 28], iconAnchor: [14, 14] });
        window.L.marker([s.lat, s.lng], { icon: icon }).addTo(layer).bindPopup('<b>' + esc(s.title) + '</b><br>' + esc(s.sub));
      });
      var path = geometry || (start ? [[start.lat, start.lng]] : []).concat(seq.map(function (s) { return [s.lat, s.lng]; }));
      if (line) line.remove();
      line = window.L.polyline(path, { color: '#111', weight: 4, opacity: .75 }).addTo(map);
      var b = window.L.latLngBounds(path.length ? path : seq.map(function (s) { return [s.lat, s.lng]; }));
      if (b.isValid()) map.fitBounds(b, { padding: [28, 28], maxZoom: 15 });
    }
    function route() {
      var seq = plan();
      render(seq, null, null);
      var pts = (start ? [start] : []).concat(seq);
      if (pts.length < 2 || pts.length > 25) return;
      var url = 'https://router.project-osrm.org/route/v1/driving/' + pts.map(function (p) { return p.lng + ',' + p.lat; }).join(';') + '?overview=full&geometries=geojson';
      fetch(url).then(function (r) { return r.json(); }).then(function (j) {
        if (!j.routes || !j.routes[0]) return;
        var legs = j.routes[0].legs.map(function (l) { return l.duration; });
        if (!start) legs.unshift(0);
        var geo = j.routes[0].geometry.coordinates.map(function (c) { return [c[1], c[0]]; });
        render(seq, legs, geo);
      }).catch(function () { /* keep the straight-line estimate */ });
    }
    var areas = [];
    try { areas = JSON.parse(card.getAttribute('data-route-areas') || '[]'); } catch (e) { areas = []; }
    function boot() {
      if (window.L && mapEl) {
        map = window.L.map(mapEl, { scrollWheelZoom: false, attributionControl: true });
        window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
        layer = window.L.layerGroup().addTo(map);
        if (located.length) {
          map.setView([located[0].lat, located[0].lng], 12);
        } else if (areas.length) {
          // No deliveries yet: show the courier's areas so the map is never empty
          areas.forEach(function (a) {
            window.L.circle([a.lat, a.lng], { radius: 2500, color: '#111', weight: 1, fillColor: '#111', fillOpacity: .08 }).addTo(layer).bindTooltip(esc(a.name), { permanent: true, direction: 'center', className: 'mbp-area-label' });
          });
          var ab = window.L.latLngBounds(areas.map(function (a) { return [a.lat, a.lng]; }));
          if (areas.length === 1) map.setView([areas[0].lat, areas[0].lng], 12); else map.fitBounds(ab, { padding: [40, 40], maxZoom: 13 });
        } else {
          map.setView([32.0853, 34.7818], 11); // Tel Aviv
        }
        setTimeout(function () { map.invalidateSize(); }, 250);
      } else if (mapEl && !located.length) {
        mapEl.hidden = true;
      }
      if (located.length || unlocated.length) route();
    }
    if (locBtn) locBtn.addEventListener('click', function () {
      if (!navigator.geolocation) { toast('המכשיר לא תומך באיתור מיקום', true); return; }
      busy(locBtn, true);
      navigator.geolocation.getCurrentPosition(function (p) {
        start = { lat: p.coords.latitude, lng: p.coords.longitude };
        busy(locBtn, false); route();
      }, function () { busy(locBtn, false); toast('לא הצלחנו לקבל את המיקום. בדקו שהרשאת מיקום מופעלת.', true); }, { enableHighAccuracy: true, timeout: 10000 });
    });
    if (window.L) { boot(); return; }
    var css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    document.head.appendChild(css);
    var sc = document.createElement('script'); sc.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    sc.onload = boot; sc.onerror = boot;
    document.head.appendChild(sc);
  })();

  /* ---------- courier: pickup photo, then "picked up" ---------- */
  var pickFile = $('[data-pickup-file]'), pickId = null, pickBtn = null;
  $all('[data-pickup]').forEach(function (b) {
    b.addEventListener('click', function () {
      if (!pickFile) return;
      pickId = b.getAttribute('data-pickup'); pickBtn = b;
      pickFile.value = ''; pickFile.click();
    });
  });
  if (pickFile) pickFile.addEventListener('change', function () {
    if (!pickFile.files.length || !pickId) return;
    busy(pickBtn, true);
    toast('מעלה את התמונה...');
    uploadFiles(pickFile.files).then(function (urls) {
      if (!urls[0]) throw new Error('יש לבחור תמונה');
      return api('courier/deliveries/' + pickId, { status: 'picked_up', photo_resource: urls[0] });
    }).then(function (j) {
      toast(j.warning || 'האיסוף אושר והתמונה נשלחה ללקוח/ה', !!j.warning);
      setTimeout(function () { location.reload(); }, 900);
    }).catch(function (err) { toast(err.message, true); busy(pickBtn, false); });
  });
  $all('[data-problem]').forEach(function (b) {
    b.addEventListener('click', function () {
      var note = prompt('מה הבעיה? (למשל: הלקוח/ה לא עונה, כתובת שגויה)');
      if (note === null) return;
      busy(b, true);
      api('courier/deliveries/' + b.getAttribute('data-problem'), { status: 'failed', note: note }).then(function () {
        toast('עודכן. צוות Mercado Bloom קיבל הודעה.'); setTimeout(function () { location.reload(); }, 900);
      }).catch(function (err) { toast(err.message, true); busy(b, false); });
    });
  });

  /* ---------- creator: countdown to the promised ready time ---------- */
  function tick() {
    $all('[data-due]').forEach(function (el) {
      var left = Math.round((new Date(el.getAttribute('data-due')) - Date.now()) / 60000);
      var out = $('[data-due-left]', el); if (!out) return;
      el.classList.toggle('is-late', left < 0);
      out.textContent = left >= 0 ? '(בעוד ' + (left >= 60 ? Math.floor(left / 60) + ' ש\' ' : '') + (left % 60) + ' דק\')' : '(באיחור של ' + (-left) + ' דק\')';
    });
  }
  tick(); setInterval(tick, 30000);

  /* ---------- notifications: bell, polling, browser notifications ---------- */
  (function () {
    var box = $('[data-notes]');
    if (!box) return;
    var party = box.getAttribute('data-notes');
    var last = Number(box.getAttribute('data-last') || 0);
    var seed = box.hasAttribute('data-seed');
    var panel = $('.mbp-notes__panel', box), list = $('[data-notes-list]', box), count = $('[data-notes-count]', box);
    var toggle = $('[data-notes-toggle]', box), allow = $('[data-notes-allow]', box);
    var live = root.getAttribute('data-live');
    function setCount(n) { if (!count) return; count.textContent = n; count.hidden = !n; }
    function addItems(items) {
      if (!list || !items.length) return;
      var empty = list.querySelector('.mbp-muted'); if (empty && list.children.length === 1 && !empty.querySelector('b')) list.innerHTML = '';
      items.slice().reverse().forEach(function (n) {
        var li = document.createElement('li'); li.className = 'is-new';
        li.innerHTML = '<b>' + escHtml(n.title) + '</b>' + (n.body ? '<span>' + escHtml(n.body) + '</span>' : '');
        list.insertBefore(li, list.firstChild);
      });
    }
    function escHtml(t) { var d = document.createElement('div'); d.textContent = t == null ? '' : String(t); return d.innerHTML; }
    if (allow) {
      if (!('Notification' in window) || Notification.permission === 'granted') allow.hidden = true;
      allow.addEventListener('click', function () {
        if (!('Notification' in window)) return;
        Notification.requestPermission().then(function (p) { if (p === 'granted') { allow.hidden = true; toast('התראות בדפדפן הופעלו'); } });
      });
    }
    if (toggle) toggle.addEventListener('click', function () {
      var open = panel.hidden; panel.hidden = !open; toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open && count && !count.hidden) {
        fetch(prefix + '/api/notes/' + party + '/read', { method: 'POST', headers: { Accept: 'application/json' }, credentials: 'same-origin' }).catch(function () {});
        setCount(0);
      }
    });
    document.addEventListener('click', function (e) { if (panel && !panel.hidden && !box.contains(e.target)) { panel.hidden = true; toggle.setAttribute('aria-expanded', 'false'); } });
    function poll() {
      fetch(prefix + '/api/notes/' + party + '?after=' + last, { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
        .then(function (r) { return r.json(); }).then(function (j) {
          if (!j.ok) return;
          setCount(j.unread);
          var fresh = j.items || [];
          if (!fresh.length) { seed = false; return; }
          last = Math.max.apply(null, fresh.map(function (n) { return n.id; }).concat([last]));
          addItems(fresh);
          if (seed) { seed = false; return; } // first look on a page without the list: just fill it in
          var n = fresh[0];
          toast(n.title);
          try { if (navigator.vibrate) navigator.vibrate([120, 60, 120]); } catch (e) { /* not supported */ }
          try { if ('Notification' in window && Notification.permission === 'granted') new Notification('Mercado Bloom', { body: n.title + (n.body ? '\n' + n.body : ''), tag: 'mb-' + n.id }); } catch (e) { /* not supported */ }
          // Live pages (orders board, courier route) refresh to show the new state, unless the user is typing.
          if (live && !document.querySelector('input:focus, textarea:focus, select:focus')) setTimeout(function () { location.reload(); }, 2500);
        }).catch(function () { /* offline: try again next round */ });
    }
    poll();
    setInterval(function () { if (!document.hidden) poll(); }, 30000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) poll(); });
  })();

  /* ---------- filter for long city lists (Hebrew or English: "te" finds תל אביב יפו) ---------- */
  $all('[data-filter-for]').forEach(function (inp) {
    var box = document.getElementById(inp.getAttribute('data-filter-for'));
    if (!box) return;
    inp.addEventListener('input', function () {
      var q = inp.value.trim().toLowerCase();
      var firstHit = null;
      $all('label, option', box).forEach(function (l) {
        var he = l.textContent.trim().toLowerCase(), en = (l.getAttribute('data-en') || '').toLowerCase();
        var hit = !q || he.indexOf(q) !== -1 || en.split('|').some(function (x) { return x.indexOf(q) === 0 || x.indexOf(' ' + q) !== -1; });
        if (l.tagName === 'OPTION') { l.hidden = !hit; if (hit && !firstHit && q) firstHit = l; } else l.hidden = !hit;
      });
      if (firstHit && box.tagName === 'SELECT') box.value = firstHit.value; // a city select follows the search
    });
  });

  /* ---------- orders board: step bar follows the swipe, tap a step to jump, one-time swipe hint ---------- */
  (function () {
    var board = $('[data-board]');
    if (!board) return;
    var steps = $all('.mbp-steps__item');
    var bins = $all('[data-bin]', board);
    var key = 'mbp_board_step';
    function setOn(k) {
      steps.forEach(function (s) { s.classList.toggle('is-on', s.getAttribute('data-step') === k); });
      try { sessionStorage.setItem(key, k); } catch (e) { /* private mode */ }
    }
    function go(k, smooth) {
      var el = document.getElementById('mbp-bin-' + k);
      if (!el) return;
      var delta = el.getBoundingClientRect().right - board.getBoundingClientRect().right;
      board.scrollBy({ left: delta, behavior: smooth ? 'smooth' : 'auto' });
      setOn(k);
    }
    steps.forEach(function (s) {
      s.addEventListener('click', function () { go(s.getAttribute('data-step'), true); });
    });
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting && en.intersectionRatio > 0.6) setOn(en.target.getAttribute('data-bin')); });
      }, { root: board, threshold: [0.6] });
      bins.forEach(function (b) { io.observe(b); });
    }
    var start = board.getAttribute('data-start');
    try { start = sessionStorage.getItem(key) || start; } catch (e) { /* ignore */ }
    if (start && start !== (bins[0] && bins[0].getAttribute('data-bin'))) go(start, false);
    var seen = false;
    try { seen = localStorage.getItem('mbp_board_hint') === '1'; } catch (e) { seen = true; }
    if (!seen && board.scrollWidth > board.clientWidth + 20) {
      var dir = getComputedStyle(board).direction === 'rtl' ? -1 : 1;
      setTimeout(function () {
        board.scrollBy({ left: 70 * dir, behavior: 'smooth' });
        setTimeout(function () { board.scrollBy({ left: -70 * dir, behavior: 'smooth' }); }, 650);
      }, 700);
      try { localStorage.setItem('mbp_board_hint', '1'); } catch (e) { /* ignore */ }
    }
  })();
})();
