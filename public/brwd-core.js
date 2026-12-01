/* =====================================================================
   BRWD. CORE: database tables, demo data, and every action
   ---------------------------------------------------------------------
   This one file is the "brain" of BRWD. It is used in two places:
     - server.js  (Node + SQLite file  data/brwd.db)       <- the real app
     - index.html (SQLite in the browser, preview only)     <- live preview
   Because both use the same code, they behave exactly the same.

   Every action checks the signed-in person's role HERE, on the server,
   so nobody can skip a permission by editing the page in their browser.
   ===================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BRWDCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ===================================================================
  // 1. SETTINGS & PERMISSIONS
  // Where: every action below
  // Point rules, delivery fee, and the one table of who may do what.
  // ===================================================================
  const SETTINGS = { pts: 5, redeem: 50, deliveryFee: 50 };

  const RULES = {
    // customers
    'order.place': ['customer'],
    'order.cancelOwn': ['customer'],
    rewards: ['customer'],
    // staff: run the shop floor and keep records
    counter: ['staff'],
    'order.progress': ['staff'],
    'order.cancel': ['staff'],
    'stock.adjust': ['staff'],
    'po.record': ['staff'],
    'po.receive': ['staff'],
    'po.cancel': ['staff'],
    'request.create': ['staff'],
    'member.lookup': ['staff'],
    // admin: oversees staff, owns the catalog, accounts and records
    'record.reverse': ['admin'],
    'record.delete': ['admin'],
    'request.resolve': ['admin'],
    catalog: ['admin'],
    users: ['admin'],
    reset: ['admin'],
  };

  // order status steps: pickup, delivery, and walk-in (counter) orders
  const ORDER_FLOW = {
    pickup: { placed: 'preparing', preparing: 'ready', ready: 'completed' },
    delivery: { placed: 'preparing', preparing: 'out', out: 'completed' },
    counter: { preparing: 'ready', ready: 'completed' },
  };
  const ACTIVE = ['placed', 'preparing', 'ready', 'out'];

  // ===================================================================
  // 2. DATABASE TABLES
  // Where: created the first time the app starts (data/brwd.db)
  // Open brwd.db in "DB Browser for SQLite" to see these tables.
  // Every link between tables is a FOREIGN KEY (FK) to a PRIMARY KEY (PK).
  // ===================================================================
  const TABLES = [
    // people who can log in (customers, staff, admins)
    `CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      pass_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('customer','staff','admin')),
      points INTEGER NOT NULL DEFAULT 0,
      member_code TEXT UNIQUE,
      address TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      created_at INTEGER NOT NULL)`,
    // who is logged in on which browser
    `CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL, contact TEXT, phone TEXT, address TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')))`,
    // stock items, counted in packs (sack, carton, box...)
    `CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      category TEXT,
      unit TEXT NOT NULL,              -- base unit used by recipes: kg, L, pcs
      pack TEXT NOT NULL,              -- how it is bought/stored: sack, carton, box...
      pack_size REAL NOT NULL,         -- how many units are in one pack
      qty REAL NOT NULL DEFAULT 0,     -- on hand, in base units
      min_packs REAL NOT NULL DEFAULT 1,
      supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL)`,
    `CREATE TABLE IF NOT EXISTS drinks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL, category TEXT NOT NULL, description TEXT,
      price REAL NOT NULL, art TEXT, image TEXT,
      active INTEGER NOT NULL DEFAULT 1)`,
    // how much of each item one drink uses
    `CREATE TABLE IF NOT EXISTS recipe_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      drink_id INTEGER NOT NULL REFERENCES drinks(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES items(id),
      qty REAL NOT NULL)`,
    // customizations: a "swap" replaces an ingredient (oat milk for fresh milk),
    // an "extra" adds one (extra shot, whipped cream)
    `CREATE TABLE IF NOT EXISTS addons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('swap','extra')),
      price REAL NOT NULL DEFAULT 0,
      item_id INTEGER NOT NULL REFERENCES items(id),
      qty REAL NOT NULL DEFAULT 0,                       -- extras: amount added per drink
      replaces_item_id INTEGER REFERENCES items(id),     -- swaps: the ingredient it replaces
      active INTEGER NOT NULL DEFAULT 1)`,
    `CREATE TABLE IF NOT EXISTS vouchers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE, description TEXT,
      type TEXT NOT NULL CHECK (type IN ('amt','pct')),
      value REAL NOT NULL, min_spend REAL NOT NULL DEFAULT 0,
      first_only INTEGER NOT NULL DEFAULT 0)`,
    // free-drink codes a customer gets for 50 points
    `CREATE TABLE IF NOT EXISTS rewards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      no TEXT NOT NULL UNIQUE,
      source TEXT NOT NULL CHECK (source IN ('online','counter')),
      fulfil TEXT NOT NULL CHECK (fulfil IN ('pickup','delivery','counter')),
      customer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      voucher_id INTEGER REFERENCES vouchers(id) ON DELETE SET NULL,
      reward_id INTEGER UNIQUE REFERENCES rewards(id) ON DELETE SET NULL,
      name TEXT,
      subtotal REAL NOT NULL, discount REAL NOT NULL DEFAULT 0, delivery_fee REAL NOT NULL DEFAULT 0, total REAL NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('placed','preparing','ready','out','completed','cancelled')),
      pay TEXT,
      address TEXT DEFAULT '', phone TEXT DEFAULT '', note TEXT DEFAULT '',
      points INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL, created_by TEXT,
      completed_by TEXT, completed_at INTEGER,
      cancelled_by TEXT, cancelled_at INTEGER, cancel_reason TEXT,
      reversed INTEGER NOT NULL DEFAULT 0, reversed_by TEXT, reversed_at INTEGER, reverse_reason TEXT)`,
    `CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      drink_id INTEGER REFERENCES drinks(id) ON DELETE SET NULL,
      name TEXT NOT NULL, price REAL NOT NULL, qty INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS order_item_addons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_item_id INTEGER NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
      addon_id INTEGER REFERENCES addons(id) ON DELETE SET NULL,
      name TEXT NOT NULL, price REAL NOT NULL)`,
    // purchase orders to suppliers (not customer orders)
    `CREATE TABLE IF NOT EXISTS purchases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      no TEXT NOT NULL UNIQUE,
      supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
      order_date TEXT, expected TEXT,
      status TEXT NOT NULL CHECK (status IN ('pending','transit','received','cancelled')),
      pay TEXT, notes TEXT DEFAULT '',
      created_by TEXT, created_at INTEGER NOT NULL,
      received_by TEXT, received_at INTEGER,
      cancelled_by TEXT, cancelled_at INTEGER, cancel_reason TEXT,
      reversed INTEGER NOT NULL DEFAULT 0, reversed_by TEXT, reversed_at INTEGER, reverse_reason TEXT)`,
    `CREATE TABLE IF NOT EXISTS purchase_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES items(id),
      packs REAL NOT NULL, cost REAL NOT NULL)`,
    // every change to stock: orders, deliveries, and manual adds/removals
    `CREATE TABLE IF NOT EXISTS stock_moves (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL REFERENCES items(id),
      delta REAL NOT NULL,
      reason TEXT, note TEXT DEFAULT '',
      order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE,
      purchase_id INTEGER REFERENCES purchases(id) ON DELETE CASCADE,
      created_by TEXT, created_at INTEGER NOT NULL,
      reversed INTEGER NOT NULL DEFAULT 0, reversed_by TEXT, reversed_at INTEGER, reverse_reason TEXT)`,
    // staff -> admin: "please reverse this record" or "please add this item"
    `CREATE TABLE IF NOT EXISTS requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL CHECK (kind IN ('reversal','item')),
      order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE,
      stock_move_id INTEGER REFERENCES stock_moves(id) ON DELETE CASCADE,
      purchase_id INTEGER REFERENCES purchases(id) ON DELETE CASCADE,
      item_name TEXT, item_category TEXT, item_unit TEXT, item_pack TEXT, item_pack_size REAL, item_min_packs REAL,
      reason TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined')),
      staff_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL,
      admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      resolved_at INTEGER, note TEXT DEFAULT '')`,
    `CREATE TABLE IF NOT EXISTS activity_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at INTEGER NOT NULL,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      message TEXT NOT NULL)`,
  ];
  // dropped child-first so foreign keys never block a reset
  const DROP_ORDER = ['activity_log', 'requests', 'stock_moves', 'purchase_lines', 'purchases', 'order_item_addons', 'order_items', 'orders', 'rewards', 'vouchers', 'addons', 'recipe_lines', 'drinks', 'items', 'suppliers', 'sessions', 'users', 'carts', 'voucher_uses', 'meta'];

  // ===================================================================
  // 3. SMALL HELPERS
  // ===================================================================
  class Oops extends Error {} // a friendly error shown to the person
  const q3 = (n) => Math.round(Number(n) * 1000) / 1000;
  const peso = (n) => '₱' + Number(n || 0).toFixed(2);
  const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max || 200);
  const num = (v) => { const n = parseFloat(v); return isFinite(n) ? n : 0; };
  const LIVE_ORDER = "status <> 'cancelled' AND reversed = 0";

  // ===================================================================
  // 4. createCore(db, env): everything that reads or writes data
  //   db  = { exec(sql), all(sql, params), get(sql, params), run(sql, params) -> { id } }
  //   env = { hash(password, salt), now(), randomToken(), randomCode(n) }
  // ===================================================================
  function createCore(db, env) {
    const now = () => env.now();
    let REV = env.now(); // changes after every write, so pages know to refresh

    function ensure() {
      db.exec('PRAGMA foreign_keys = ON');
      // older BRWD. databases had different tables: start those fresh
      const old = db.get("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name IN ('carts','voucher_uses','meta')");
      const oldReq = db.get("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'requests' AND sql LIKE '%ref_kind%'");
      if (old || oldReq) { db.exec('PRAGMA foreign_keys = OFF'); DROP_ORDER.forEach((t) => db.exec('DROP TABLE IF EXISTS ' + t)); db.exec('PRAGMA foreign_keys = ON'); }
      TABLES.forEach((t) => db.exec(t));
      if (!db.get('SELECT 1 AS x FROM users LIMIT 1')) seed();
    }

    // ---- write helpers ----
    function tx(fn, readOnly) {
      if (readOnly) return fn();
      db.exec('BEGIN');
      try { const r = fn(); db.exec('COMMIT'); REV++; return r; }
      catch (e) { try { db.exec('ROLLBACK'); } catch (x) { /* already rolled back */ } throw e; }
    }
    function log(user, message) { db.run('INSERT INTO activity_log (at, user_id, message) VALUES (?, ?, ?)', [now(), user ? user.id : null, message]); }
    function nextNo(prefix, table) {
      const rows = db.all(`SELECT no FROM ${table} WHERE no LIKE ?`, [prefix + '-%']);
      const max = rows.reduce((m, r) => Math.max(m, parseInt(r.no.split('-')[1], 10) || 0), 0);
      return prefix + '-' + String(max + 1).padStart(4, '0');
    }
    function makePassword(pw) { const salt = env.randomToken().slice(0, 16); return { salt, hash: env.hash(pw, salt) }; }
    function memberCode() {
      for (;;) { const c = 'BRWD-' + env.randomCode(4) + '-' + env.randomCode(4); if (!db.get('SELECT 1 AS x FROM users WHERE member_code = ?', [c])) return c; }
    }

    // ---- drinks, add-ons and stock maths ----
    function recipe(drinkId) { return db.all('SELECT item_id, qty FROM recipe_lines WHERE drink_id = ?', [drinkId]); }
    function optionsFor(drinkId) { // add-ons that make sense for this drink
      const has = new Set(recipe(drinkId).map((l) => l.item_id));
      return db.all('SELECT * FROM addons WHERE active = 1 ORDER BY kind DESC, id').filter((a) => (a.kind === 'swap' ? has.has(a.replaces_item_id) && !has.has(a.item_id) : true)).map((a) => a.id);
    }
    // a cart line is { drink, qty, addons: [addon ids] }. Returns priced, checked lines.
    function cleanLines(lines) {
      const out = [];
      (Array.isArray(lines) ? lines : []).forEach((l) => {
        const d = db.get('SELECT id, name, price FROM drinks WHERE id = ? AND active = 1', [l && l.drink]);
        const qty = Math.min(20, Math.floor(num(l && l.qty)));
        if (!d || qty < 1) return;
        const ok = new Set(optionsFor(d.id)), seen = new Set(), adds = [];
        let swapped = false;
        (l.addons || []).forEach((id) => {
          const a = db.get('SELECT * FROM addons WHERE id = ? AND active = 1', [id]);
          if (!a || !ok.has(a.id) || seen.has(a.id)) return;
          if (a.kind === 'swap') { if (swapped) return; swapped = true; }
          seen.add(a.id); adds.push(a);
        });
        out.push({ drink: d.id, name: d.name, price: d.price, qty, addons: adds, unit: d.price + adds.reduce((s, a) => s + a.price, 0) });
      });
      return out;
    }
    function needFor(lines) { // -> { itemId: amount }
      const need = {};
      const add = (id, n) => { need[id] = q3((need[id] || 0) + n); };
      lines.forEach((l) => {
        const r = recipe(l.drink);
        const swaps = l.addons.filter((a) => a.kind === 'swap');
        r.forEach((x) => { const s = swaps.find((a) => a.replaces_item_id === x.item_id); add(s ? s.item_id : x.item_id, x.qty * l.qty); });
        l.addons.filter((a) => a.kind === 'extra').forEach((a) => add(a.item_id, a.qty * l.qty));
      });
      return need;
    }
    function shortOf(need) { // first ingredient that isn't enough, or null
      for (const id of Object.keys(need)) { const it = db.get('SELECT name, qty FROM items WHERE id = ?', [id]); if (!it || it.qty + 1e-9 < need[id]) return it ? it.name : 'an ingredient'; }
      return null;
    }
    function canMake(drinkId) {
      const lines = recipe(drinkId); if (!lines.length) return 99;
      return Math.max(0, Math.min(99, ...lines.map((l) => { const it = db.get('SELECT qty FROM items WHERE id = ?', [l.item_id]); return it ? Math.floor((it.qty + 1e-9) / l.qty) : 0; })));
    }
    // take stock out for an order: one stock_moves row per item, linked to the order
    function takeStock(orderId, orderNo, need, by) {
      Object.keys(need).forEach((id) => {
        db.run('UPDATE items SET qty = MAX(0, ROUND(qty - ?, 3)) WHERE id = ?', [need[id], id]);
        db.run('INSERT INTO stock_moves (item_id, delta, reason, note, order_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [id, -need[id], 'Used in order', orderNo, orderId, by, now()]);
      });
    }
    // put back every stock change linked to an order or purchase
    function undoMoves(col, id, by, why) {
      db.all(`SELECT * FROM stock_moves WHERE ${col} = ? AND reversed = 0`, [id]).forEach((m) => {
        db.run('UPDATE items SET qty = MAX(0, ROUND(qty - ?, 3)) WHERE id = ?', [m.delta, m.item_id]);
        db.run('UPDATE stock_moves SET reversed = 1, reversed_by = ?, reversed_at = ?, reverse_reason = ? WHERE id = ?', [by, now(), why, m.id]);
      });
    }
    function insertOrderItems(orderId, lines) {
      lines.forEach((l) => {
        const oi = db.run('INSERT INTO order_items (order_id, drink_id, name, price, qty) VALUES (?, ?, ?, ?, ?)', [orderId, l.drink, l.name, l.price, l.qty]).id;
        l.addons.forEach((a) => db.run('INSERT INTO order_item_addons (order_item_id, addon_id, name, price) VALUES (?, ?, ?, ?)', [oi, a.id, a.name, a.price]));
      });
    }

    // ---- who is signed in ----
    function userFor(token) {
      if (!token) return null;
      return db.get('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?', [token]) || null;
    }
    function need(user, perm) {
      if (!user || !(RULES[perm] || []).includes(user.role)) throw new Oops(user ? 'Your role (' + user.role + ") can't do that." : 'Please log in first.');
    }

    // ---- prices: the cart pop-up and checkout share this ----
    function rewardFree(code, userId) {
      const r = db.get('SELECT * FROM rewards WHERE code = ? AND user_id = ?', [code, userId]);
      if (!r) return null;
      return db.get(`SELECT 1 AS x FROM orders WHERE reward_id = ? AND ${LIVE_ORDER}`, [r.id]) ? null : r;
    }
    function quote(user, rawLines, voucher, reward) {
      const lines = cleanLines(rawLines);
      const sub = lines.reduce((a, l) => a + l.unit * l.qty, 0);
      const disc = []; let total = sub, msg = '', rw = null, v = null;
      voucher = str(voucher, 20).toUpperCase(); reward = str(reward, 20).toUpperCase();
      if (reward) {
        rw = rewardFree(reward, user.id);
        if (rw && lines.length) { const d = Math.max(...lines.map((l) => l.unit)); disc.push(['Free drink (' + reward + ')', d]); total -= d; }
        else if (!rw) { msg = 'That free-drink code is no longer available.'; reward = ''; }
      }
      if (voucher) {
        v = db.get('SELECT * FROM vouchers WHERE code = ?', [voucher]);
        if (!v) msg = 'That voucher code doesn’t exist.';
        else if (total < v.min_spend) msg = 'Spend ' + peso(v.min_spend) + ' or more to use ' + v.code + '.';
        else if (db.get(`SELECT 1 AS x FROM orders WHERE customer_id = ? AND voucher_id = ? AND ${LIVE_ORDER}`, [user.id, v.id])) msg = 'You’ve already used ' + v.code + '.';
        else if (v.first_only && db.get(`SELECT 1 AS x FROM orders WHERE customer_id = ? AND ${LIVE_ORDER}`, [user.id])) msg = v.code + ' is for your first order only.';
        else { const d = v.type === 'pct' ? Math.floor((total * v.value) / 100) : Math.min(v.value, total); disc.push(['Voucher ' + v.code, d]); total -= d; }
        if (msg && !disc.some((x) => x[0].startsWith('Voucher'))) { voucher = ''; v = null; }
      }
      return { lines, sub, disc, total: Math.max(0, total), msg, voucher, reward, voucherRow: v, rewardRow: rw };
    }
    const lineView = (l) => ({ drink: l.drink, name: l.name, qty: l.qty, unit: l.unit, addons: l.addons.map((a) => ({ id: a.id, name: a.name, price: a.price })) });

    // ---- reversing a record (admin, or approving a staff request) ----
    function getOrder(id) { const o = db.get('SELECT * FROM orders WHERE id = ?', [id]); if (!o) throw new Oops('That order no longer exists.'); return o; }
    function getPurchase(id) { const p = db.get('SELECT * FROM purchases WHERE id = ?', [id]); if (!p) throw new Oops('That purchase no longer exists.'); return p; }
    function flowOf(o) { return ORDER_FLOW[o.source === 'counter' ? 'counter' : o.fulfil] || ORDER_FLOW.pickup; }
    function moveLabel(m) { return (m.delta > 0 ? '+' : '') + q3(m.delta) + ' ' + (m.unit || '') + ' ' + (m.name || 'item'); }

    function reverseRecord(user, kind, id, reason) {
      const by = user.name, at = now();
      if (kind === 'order') {
        const o = getOrder(id); if (o.reversed) throw new Oops(o.no + ' is already reversed.');
        undoMoves('order_id', id, by, 'Order ' + o.no + ' reversed');
        if (o.points && o.customer_id) db.run('UPDATE users SET points = MAX(0, points - ?) WHERE id = ?', [o.points, o.customer_id]);
        db.run('UPDATE orders SET reversed = 1, reversed_by = ?, reversed_at = ?, reverse_reason = ? WHERE id = ?', [by, at, reason, id]);
        log(user, 'Reversed order ' + o.no + ' (' + reason + ')'); return o.no;
      }
      if (kind === 'purchase') {
        const p = getPurchase(id); if (p.reversed) throw new Oops(p.no + ' is already reversed.');
        undoMoves('purchase_id', id, by, 'Purchase ' + p.no + ' reversed');
        db.run('UPDATE purchases SET reversed = 1, reversed_by = ?, reversed_at = ?, reverse_reason = ? WHERE id = ?', [by, at, reason, id]);
        log(user, 'Reversed purchase ' + p.no + ' (' + reason + ')'); return p.no;
      }
      if (kind === 'move') {
        const m = db.get('SELECT m.*, i.name, i.unit FROM stock_moves m LEFT JOIN items i ON i.id = m.item_id WHERE m.id = ?', [id]);
        if (!m) throw new Oops('That stock change no longer exists.');
        if (m.reversed) throw new Oops('Already reversed.');
        if (m.order_id || m.purchase_id) throw new Oops('This change belongs to an order or purchase. Reverse that record instead.');
        db.run('UPDATE items SET qty = MAX(0, ROUND(qty - ?, 3)) WHERE id = ?', [m.delta, m.item_id]);
        db.run('UPDATE stock_moves SET reversed = 1, reversed_by = ?, reversed_at = ?, reverse_reason = ? WHERE id = ?', [by, at, reason, id]);
        log(user, 'Reversed stock change ' + moveLabel(m) + ' (' + reason + ')'); return moveLabel(m);
      }
      throw new Oops('Unknown record type.');
    }
    const REQ_COL = { order: 'order_id', purchase: 'purchase_id', move: 'stock_move_id' };
    function closeRequestsFor(kind, id, user, note) {
      db.run(`UPDATE requests SET status = 'approved', admin_id = ?, resolved_at = ?, note = ? WHERE kind = 'reversal' AND ${REQ_COL[kind]} = ? AND status = 'pending'`, [user.id, now(), note, id]);
    }

    // =================================================================
    // 5. ACTIONS (name -> function). Each starts with a permission check.
    // =================================================================
    const READ_ONLY = new Set(['quote', 'memberLookup']);
    const A = {
      // ---------- sign in / out ----------
      login(user, a) {
        const u = db.get('SELECT * FROM users WHERE username = ?', [str(a.username, 40).toLowerCase()]);
        if (!u || env.hash(String(a.password || ''), u.salt) !== u.pass_hash) throw new Oops('Wrong username or password.');
        const token = env.randomToken();
        db.run('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)', [token, u.id, now()]);
        log(u, 'Signed in');
        return { token, role: u.role, name: u.name };
      },
      signup(user, a) {
        const name = str(a.name, 40), username = str(a.username, 20).toLowerCase(), pw = String(a.password || '');
        if (name.length < 2) throw new Oops('Please enter your name.');
        if (!/^[a-z0-9._]{3,20}$/.test(username)) throw new Oops('Usernames are 3–20 characters: letters, numbers, dots or underscores.');
        if (pw.length < 6) throw new Oops('Choose a password with at least 6 characters.');
        if (db.get('SELECT 1 AS x FROM users WHERE username = ?', [username])) throw new Oops('That username is taken. Try another.');
        const p = makePassword(pw);
        const id = db.run('INSERT INTO users (name, username, pass_hash, salt, role, points, member_code, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)', [name, username, p.hash, p.salt, 'customer', memberCode(), now()]).id;
        const token = env.randomToken();
        db.run('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)', [token, id, now()]);
        log({ id }, 'Created a customer account');
        return { token, role: 'customer', name };
      },
      logout(user, a, token) {
        if (user) log(user, 'Signed out');
        if (token) db.run('DELETE FROM sessions WHERE token = ?', [token]);
        return { logout: true };
      },

      // ---------- customers (the cart itself lives in the browser) ----------
      quote(user, a) {
        need(user, 'order.place');
        const q = quote(user, a.lines, a.voucher, a.reward);
        return { lines: q.lines.map(lineView), sub: q.sub, disc: q.disc, total: q.total, msg: q.msg, voucher: q.voucher, reward: q.reward };
      },
      placeOrder(user, a) {
        need(user, 'order.place');
        const fulfil = a.fulfil === 'delivery' ? 'delivery' : 'pickup';
        const address = str(a.address, 200), phone = str(a.phone, 30), note = str(a.note, 120);
        const q = quote(user, a.lines, a.voucher, a.reward);
        if (!q.lines.length) throw new Oops('Your cart is empty.');
        if (q.msg) throw new Oops(q.msg);
        if (fulfil === 'delivery' && address.length < 8) throw new Oops('Please enter a full delivery address.');
        if (fulfil === 'delivery' && !/^[0-9+()\- ]{7,}$/.test(phone)) throw new Oops('Please enter a contact number for the rider.');
        const needs = needFor(q.lines), short = shortOf(needs);
        if (short) throw new Oops('Sorry, we just ran out of ' + short + '. Please adjust your order.');
        const fee = fulfil === 'delivery' ? SETTINGS.deliveryFee : 0, no = nextNo('W', 'orders');
        const id = db.run(`INSERT INTO orders (no, source, fulfil, customer_id, voucher_id, reward_id, name, subtotal, discount, delivery_fee, total, status, pay, address, phone, note, created_at, created_by)
          VALUES (?, 'online', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'placed', ?, ?, ?, ?, ?, 'Online')`,
          [no, fulfil, user.id, q.voucherRow ? q.voucherRow.id : null, q.rewardRow ? q.rewardRow.id : null, user.name, q.sub, q.sub - q.total, fee, q.total + fee, fulfil === 'delivery' ? 'Cash on delivery' : 'Pay at pickup', address, phone, note, now()]).id;
        insertOrderItems(id, q.lines);
        takeStock(id, no, needs, user.name);
        if (fulfil === 'delivery') db.run('UPDATE users SET address = ?, phone = ? WHERE id = ?', [address, phone, user.id]);
        log(user, 'Placed online order ' + no + ' (' + fulfil + ') · ' + peso(q.total + fee));
        return { no, total: q.total + fee, id };
      },
      cancelMyOrder(user, a) {
        need(user, 'order.cancelOwn');
        const o = getOrder(a.id);
        if (o.customer_id !== user.id) throw new Oops('That isn’t your order.');
        if (o.status !== 'placed' || o.reversed) throw new Oops('The café has already started on ' + o.no + '. Please ask at the counter.');
        undoMoves('order_id', o.id, user.name, 'Order ' + o.no + ' cancelled');
        db.run("UPDATE orders SET status = 'cancelled', cancelled_by = ?, cancelled_at = ?, cancel_reason = ? WHERE id = ?", [user.name + ' (customer)', now(), str(a.reason, 80) || 'Cancelled by customer', o.id]);
        log(user, 'Cancelled their order ' + o.no);
        return { no: o.no };
      },
      redeem(user) {
        need(user, 'rewards');
        if (user.points < SETTINGS.redeem) throw new Oops('You need ' + SETTINGS.redeem + ' points to redeem a free drink.');
        let code; do { code = 'FREE-' + env.randomCode(4); } while (db.get('SELECT 1 AS x FROM rewards WHERE code = ?', [code]));
        db.run('UPDATE users SET points = points - ? WHERE id = ?', [SETTINGS.redeem, user.id]);
        db.run('INSERT INTO rewards (code, user_id, created_at) VALUES (?, ?, ?)', [code, user.id, now()]);
        log(user, 'Redeemed ' + SETTINGS.redeem + ' points for ' + code);
        return { code };
      },

      // ---------- staff: counter + orders ----------
      memberLookup(user, a) {
        need(user, 'member.lookup');
        const code = str(a.code, 40).toUpperCase().replace(/^BRWD:MEMBER:/, '');
        const m = db.get("SELECT id, name, points, member_code FROM users WHERE member_code = ? AND role = 'customer'", [code]);
        if (!m) throw new Oops('No member found with code ' + (code || '(blank)') + '.');
        const active = db.all(`SELECT id, no, status, fulfil FROM orders WHERE customer_id = ? AND reversed = 0 AND status IN ('placed','preparing','ready','out') ORDER BY created_at`, [m.id]);
        return { id: m.id, name: m.name, points: m.points, code: m.member_code, active };
      },
      counterOrder(user, a) {
        need(user, 'counter');
        const lines = cleanLines(a.lines);
        if (!lines.length) throw new Oops('Add at least one drink.');
        const needs = needFor(lines), short = shortOf(needs);
        if (short) throw new Oops('Not enough ' + short + ' for this order.');
        let member = null;
        if (a.member) { member = db.get("SELECT id, name FROM users WHERE member_code = ? AND role = 'customer'", [str(a.member, 40).toUpperCase()]); if (!member) throw new Oops('That member code wasn’t found.'); }
        const total = lines.reduce((t, l) => t + l.unit * l.qty, 0), no = nextNo('C', 'orders');
        const name = member ? member.name : str(a.name, 40) || 'Walk-in';
        const id = db.run(`INSERT INTO orders (no, source, fulfil, customer_id, name, subtotal, discount, delivery_fee, total, status, pay, created_at, created_by)
          VALUES (?, 'counter', 'counter', ?, ?, ?, 0, 0, ?, 'preparing', ?, ?, ?)`, [no, member ? member.id : null, name, total, total, str(a.pay, 20) || 'Cash', now(), user.name]).id;
        insertOrderItems(id, lines);
        takeStock(id, no, needs, user.name);
        log(user, 'Rang up ' + no + ' for ' + name + ' · ' + peso(total));
        const ids = Object.keys(needs);
        const low = ids.length ? db.all('SELECT name, qty, pack_size, min_packs FROM items WHERE id IN (' + ids.map(() => '?').join(',') + ')', ids).filter((i) => i.qty <= i.min_packs * i.pack_size).map((i) => i.name) : [];
        return { no, total, low };
      },
      orderNext(user, a) {
        need(user, 'order.progress');
        const o = getOrder(a.id), next = flowOf(o)[o.status];
        if (o.reversed || !next) throw new Oops(o.no + ' can’t move any further.');
        db.run('UPDATE orders SET status = ? WHERE id = ?', [next, o.id]);
        let pts = 0;
        if (next === 'completed') {
          db.run('UPDATE orders SET completed_by = ?, completed_at = ? WHERE id = ?', [user.name, now(), o.id]);
          if (o.customer_id && !o.points) { pts = SETTINGS.pts; db.run('UPDATE users SET points = points + ? WHERE id = ?', [pts, o.customer_id]); db.run('UPDATE orders SET points = ? WHERE id = ?', [pts, o.id]); }
        }
        log(user, 'Marked ' + o.no + ' as ' + next);
        return { no: o.no, status: next, pts };
      },
      orderCancel(user, a) {
        need(user, 'order.cancel');
        const o = getOrder(a.id);
        if (o.reversed || !ACTIVE.includes(o.status)) throw new Oops(o.no + ' can’t be cancelled now.');
        undoMoves('order_id', o.id, user.name, 'Order ' + o.no + ' cancelled');
        db.run("UPDATE orders SET status = 'cancelled', cancelled_by = ?, cancelled_at = ?, cancel_reason = ? WHERE id = ?", [user.name, now(), str(a.reason, 80), o.id]);
        log(user, 'Cancelled order ' + o.no + (a.reason ? ' (' + str(a.reason, 80) + ')' : ''));
        return { no: o.no };
      },

      // ---------- staff: stock (counted in packs: sacks, cartons, boxes...) ----------
      stockAdjust(user, a) {
        need(user, 'stock.adjust');
        const it = db.get('SELECT * FROM items WHERE id = ?', [a.item]); if (!it) throw new Oops('That item no longer exists.');
        const dir = a.dir < 0 ? -1 : 1, amount = q3(Math.max(0, num(a.packs)) * it.pack_size + Math.max(0, num(a.loose)));
        if (!(amount > 0)) throw new Oops('Enter how many ' + it.pack + 's (or a loose amount).');
        if (dir < 0 && amount > it.qty + 1e-9) throw new Oops('Only ' + q3(it.qty) + ' ' + it.unit + ' of ' + it.name + ' on hand.');
        const reason = str(a.reason, 40) || 'Other';
        db.run('UPDATE items SET qty = MAX(0, ROUND(qty + ?, 3)) WHERE id = ?', [dir * amount, it.id]);
        db.run('INSERT INTO stock_moves (item_id, delta, reason, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', [it.id, dir * amount, reason, str(a.note, 120), user.name, now()]);
        log(user, (dir > 0 ? 'Added ' : 'Removed ') + q3(amount) + ' ' + it.unit + ' ' + it.name + ' (' + reason + ')');
        return { name: it.name, qty: q3(it.qty + dir * amount) };
      },

      // ---------- staff: supplier purchases ----------
      purchaseSave(user, a) {
        need(user, 'po.record');
        const lines = (a.lines || []).map((l) => ({ item: Number(l.item), packs: Math.max(0, num(l.packs)), cost: Math.max(0, num(l.cost)) })).filter((l) => l.packs > 0 && db.get('SELECT 1 AS x FROM items WHERE id = ?', [l.item]));
        if (!lines.length) throw new Oops('Add at least one item with a quantity.');
        if (!db.get('SELECT 1 AS x FROM suppliers WHERE id = ?', [a.supplier])) throw new Oops('Pick a supplier.');
        const no = str(a.no, 20) || nextNo('PO', 'purchases');
        if (db.get('SELECT 1 AS x FROM purchases WHERE no = ? AND id <> ?', [no, a.id || 0])) throw new Oops('That PO number is already used.');
        const status = ['pending', 'transit'].includes(a.status) ? a.status : 'pending';
        let id = Number(a.id) || 0;
        if (id) {
          const p = getPurchase(id); if (!['pending', 'transit'].includes(p.status) || p.reversed) throw new Oops('Only pending or in-transit purchases can be edited.');
          db.run('UPDATE purchases SET no = ?, supplier_id = ?, order_date = ?, expected = ?, status = ?, pay = ?, notes = ? WHERE id = ?', [no, a.supplier, str(a.date, 10), str(a.exp, 10), status, str(a.pay, 30), str(a.notes, 200), id]);
          db.run('DELETE FROM purchase_lines WHERE purchase_id = ?', [id]);
          log(user, 'Edited purchase ' + no);
        } else {
          id = db.run('INSERT INTO purchases (no, supplier_id, order_date, expected, status, pay, notes, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [no, a.supplier, str(a.date, 10), str(a.exp, 10), status, str(a.pay, 30), str(a.notes, 200), user.name, now()]).id;
          log(user, 'Recorded purchase ' + no);
        }
        lines.forEach((l) => db.run('INSERT INTO purchase_lines (purchase_id, item_id, packs, cost) VALUES (?, ?, ?, ?)', [id, l.item, l.packs, l.cost]));
        if (a.status === 'received') A.purchaseReceive(user, { id });
        return { no, id };
      },
      purchaseTransit(user, a) {
        need(user, 'po.receive');
        const p = getPurchase(a.id); if (p.status !== 'pending' || p.reversed) throw new Oops('Only pending purchases can be marked in transit.');
        db.run("UPDATE purchases SET status = 'transit' WHERE id = ?", [p.id]); log(user, 'Marked ' + p.no + ' in transit');
        return {};
      },
      purchaseReceive(user, a) {
        need(user, 'po.receive');
        const p = getPurchase(a.id); if (!['pending', 'transit'].includes(p.status) || p.reversed) throw new Oops(p.no + ' can’t be received.');
        db.all('SELECT l.*, i.pack_size FROM purchase_lines l JOIN items i ON i.id = l.item_id WHERE l.purchase_id = ?', [p.id]).forEach((l) => {
          const amt = q3(l.packs * l.pack_size);
          db.run('UPDATE items SET qty = ROUND(qty + ?, 3) WHERE id = ?', [amt, l.item_id]);
          db.run('INSERT INTO stock_moves (item_id, delta, reason, note, purchase_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [l.item_id, amt, 'Delivery received', p.no, p.id, user.name, now()]);
        });
        db.run("UPDATE purchases SET status = 'received', received_by = ?, received_at = ? WHERE id = ?", [user.name, now(), p.id]);
        log(user, 'Received purchase ' + p.no + ' (stock added)');
        return { no: p.no };
      },
      purchaseCancel(user, a) {
        need(user, 'po.cancel');
        const p = getPurchase(a.id); if (!['pending', 'transit'].includes(p.status) || p.reversed) throw new Oops(p.no + ' can’t be cancelled.');
        db.run("UPDATE purchases SET status = 'cancelled', cancelled_by = ?, cancelled_at = ?, cancel_reason = ? WHERE id = ?", [user.name, now(), str(a.reason, 80), p.id]);
        log(user, 'Cancelled purchase ' + p.no + (a.reason ? ' (' + str(a.reason, 80) + ')' : ''));
        return {};
      },

      // ---------- staff -> admin requests ----------
      requestCreate(user, a) {
        need(user, 'request.create');
        const reason = str(a.reason, 160);
        if (a.kind === 'reversal') {
          const kind = a.refKind, id = Number(a.refId), col = REQ_COL[kind];
          if (!col) throw new Oops('Unknown record type.');
          let label;
          if (kind === 'order') { const o = getOrder(id); if (o.reversed) throw new Oops('Already reversed.'); label = o.no; }
          if (kind === 'purchase') { const p = getPurchase(id); if (p.reversed) throw new Oops('Already reversed.'); label = p.no; }
          if (kind === 'move') {
            const m = db.get('SELECT m.*, i.name, i.unit FROM stock_moves m LEFT JOIN items i ON i.id = m.item_id WHERE m.id = ? AND m.reversed = 0', [id]);
            if (!m) throw new Oops('That stock change can’t be reversed.');
            if (m.order_id || m.purchase_id) throw new Oops('This change belongs to an order or purchase. Ask about that record instead.');
            label = moveLabel(m);
          }
          if (!reason) throw new Oops('Tell the admin why it should be reversed.');
          if (db.get(`SELECT 1 AS x FROM requests WHERE kind = 'reversal' AND ${col} = ? AND status = 'pending'`, [id])) throw new Oops('There’s already a request waiting for ' + label + '.');
          db.run(`INSERT INTO requests (kind, ${col}, reason, staff_id, created_at) VALUES ('reversal', ?, ?, ?, ?)`, [id, reason, user.id, now()]);
          log(user, 'Asked admin to reverse ' + label);
          return { label };
        }
        if (a.kind === 'item') {
          const d = { name: str(a.name, 40), category: str(a.category, 30), unit: str(a.unit, 10) || 'pcs', pack: str(a.pack, 20) || 'pack', size: Math.max(0.001, num(a.size) || 1), min: Math.max(0, num(a.min) || 1) };
          if (d.name.length < 2) throw new Oops('Give the new item a name.');
          if (db.get('SELECT 1 AS x FROM items WHERE name = ? COLLATE NOCASE', [d.name])) throw new Oops(d.name + ' is already in the inventory.');
          db.run(`INSERT INTO requests (kind, item_name, item_category, item_unit, item_pack, item_pack_size, item_min_packs, reason, staff_id, created_at) VALUES ('item', ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [d.name, d.category, d.unit, d.pack, d.size, d.min, reason, user.id, now()]);
          log(user, 'Asked admin to add new item ' + d.name);
          return { label: d.name };
        }
        throw new Oops('Unknown request.');
      },

      // ---------- admin ----------
      requestResolve(user, a) {
        need(user, 'request.resolve');
        const r = db.get('SELECT r.*, u.name AS staff FROM requests r LEFT JOIN users u ON u.id = r.staff_id WHERE r.id = ?', [a.id]);
        if (!r || r.status !== 'pending') throw new Oops('That request was already handled.');
        const note = str(a.note, 160), staff = r.staff || 'staff';
        if (a.approve) {
          if (r.kind === 'reversal') {
            const kind = r.order_id ? 'order' : r.purchase_id ? 'purchase' : 'move';
            reverseRecord(user, kind, r.order_id || r.purchase_id || r.stock_move_id, 'Requested by ' + staff + ': ' + r.reason);
          }
          if (r.kind === 'item') {
            if (db.get('SELECT 1 AS x FROM items WHERE name = ? COLLATE NOCASE', [r.item_name])) throw new Oops(r.item_name + ' already exists.');
            db.run('INSERT INTO items (name, category, unit, pack, pack_size, qty, min_packs, supplier_id) VALUES (?, ?, ?, ?, ?, 0, ?, NULL)', [r.item_name, r.item_category, r.item_unit, r.item_pack, r.item_pack_size, r.item_min_packs]);
            log(user, 'Added item ' + r.item_name + ' (requested by ' + staff + ')');
          }
        } else if (!note) throw new Oops('Add a short note so ' + staff + ' knows why.');
        db.run('UPDATE requests SET status = ?, admin_id = ?, resolved_at = ?, note = ? WHERE id = ?', [a.approve ? 'approved' : 'declined', user.id, now(), note, r.id]);
        if (!a.approve) log(user, 'Declined ' + staff + '’s request');
        return {};
      },
      reverseRecord(user, a) {
        need(user, 'record.reverse');
        const reason = str(a.reason, 120); if (!reason) throw new Oops('Please add a short reason.');
        const label = reverseRecord(user, a.kind, Number(a.id), reason);
        closeRequestsFor(a.kind, Number(a.id), user, 'Reversed directly by admin');
        return { label };
      },
      deleteRecord(user, a) {
        need(user, 'record.delete');
        const id = Number(a.id);
        if (a.kind === 'order') { const o = getOrder(id); if (!o.reversed && o.status !== 'cancelled') throw new Oops('Only reversed or cancelled orders can be deleted.'); db.run('DELETE FROM orders WHERE id = ?', [id]); log(user, 'Permanently deleted order ' + o.no); }
        else if (a.kind === 'purchase') { const p = getPurchase(id); if (!p.reversed && p.status !== 'cancelled') throw new Oops('Only reversed or cancelled purchases can be deleted.'); db.run('DELETE FROM purchases WHERE id = ?', [id]); log(user, 'Permanently deleted purchase ' + p.no); }
        else if (a.kind === 'move') { const m = db.get('SELECT reversed, order_id, purchase_id FROM stock_moves WHERE id = ?', [id]); if (!m || !m.reversed || m.order_id || m.purchase_id) throw new Oops('Only reversed manual stock changes can be deleted.'); db.run('DELETE FROM stock_moves WHERE id = ?', [id]); log(user, 'Permanently deleted a reversed stock change'); }
        else throw new Oops('Unknown record type.');
        return {};
      },
      drinkSave(user, a) {
        need(user, 'catalog');
        const name = str(a.name, 40), price = num(a.price), cat = ['Hot', 'Iced', 'Blended', 'Non-coffee'].includes(a.cat) ? a.cat : 'Hot';
        if (!name) throw new Oops('Give the drink a name.');
        if (!(price > 0)) throw new Oops('Set a price above zero.');
        const lines = (a.lines || []).map((l) => ({ item: Number(l.item), qty: num(l.qty) })).filter((l) => l.qty > 0 && db.get('SELECT 1 AS x FROM items WHERE id = ?', [l.item]));
        if (!lines.length) throw new Oops('Add at least one ingredient so stock can be tracked.');
        const image = typeof a.image === 'string' && /^data:image\/(jpeg|png|webp|gif);base64,/.test(a.image) && a.image.length < 1200000 ? a.image : '';
        if (a.image && !image) throw new Oops('That photo is too large or not a supported picture. Choose a JPG or PNG under 1 MB.');
        const vals = [name, cat, str(a.desc, 90), price, str(a.art, 20) || 'latte', image, a.active ? 1 : 0];
        let id = Number(a.id) || 0;
        if (id) db.run('UPDATE drinks SET name = ?, category = ?, description = ?, price = ?, art = ?, image = ?, active = ? WHERE id = ?', [...vals, id]);
        else id = db.run('INSERT INTO drinks (name, category, description, price, art, image, active) VALUES (?, ?, ?, ?, ?, ?, ?)', vals).id;
        db.run('DELETE FROM recipe_lines WHERE drink_id = ?', [id]);
        lines.forEach((l) => db.run('INSERT INTO recipe_lines (drink_id, item_id, qty) VALUES (?, ?, ?)', [id, l.item, l.qty]));
        log(user, (a.id ? 'Edited drink ' : 'Added drink ') + name);
        return { id };
      },
      drinkToggle(user, a) {
        need(user, 'catalog');
        const d = db.get('SELECT * FROM drinks WHERE id = ?', [a.id]); if (!d) throw new Oops('Drink not found.');
        db.run('UPDATE drinks SET active = ? WHERE id = ?', [d.active ? 0 : 1, d.id]);
        log(user, (d.active ? 'Hid ' : 'Showed ') + d.name + (d.active ? ' from' : ' on') + ' the menu');
        return {};
      },
      drinkDelete(user, a) {
        need(user, 'catalog');
        const d = db.get('SELECT name FROM drinks WHERE id = ?', [a.id]); if (!d) throw new Oops('Drink not found.');
        db.run('DELETE FROM drinks WHERE id = ?', [a.id]); log(user, 'Deleted drink ' + d.name);
        return {};
      },
      addonSave(user, a) {
        need(user, 'catalog');
        const name = str(a.name, 40), kind = a.kind === 'swap' ? 'swap' : 'extra', item = Number(a.item), repl = Number(a.replaces) || null;
        if (name.length < 2) throw new Oops('Give the option a name.');
        if (!db.get('SELECT 1 AS x FROM items WHERE id = ?', [item])) throw new Oops('Pick the inventory item it uses.');
        if (kind === 'swap' && (!repl || repl === item)) throw new Oops('Pick the ingredient it replaces (a different item).');
        if (kind === 'extra' && !(num(a.qty) > 0)) throw new Oops('Enter how much one extra uses.');
        const vals = [name, kind, Math.max(0, num(a.price)), item, kind === 'extra' ? num(a.qty) : 0, kind === 'swap' ? repl : null, a.active === false || a.active === '0' ? 0 : 1];
        if (a.id) db.run('UPDATE addons SET name = ?, kind = ?, price = ?, item_id = ?, qty = ?, replaces_item_id = ?, active = ? WHERE id = ?', [...vals, a.id]);
        else db.run('INSERT INTO addons (name, kind, price, item_id, qty, replaces_item_id, active) VALUES (?, ?, ?, ?, ?, ?, ?)', vals);
        log(user, (a.id ? 'Edited option ' : 'Added option ') + name);
        return {};
      },
      addonDelete(user, a) {
        need(user, 'catalog');
        const x = db.get('SELECT name FROM addons WHERE id = ?', [a.id]); if (!x) throw new Oops('Option not found.');
        db.run('DELETE FROM addons WHERE id = ?', [a.id]); log(user, 'Deleted option ' + x.name);
        return {};
      },
      itemSave(user, a) {
        need(user, 'catalog');
        const name = str(a.name, 40); if (name.length < 2) throw new Oops('Give the item a name.');
        if (db.get('SELECT 1 AS x FROM items WHERE name = ? COLLATE NOCASE AND id <> ?', [name, a.id || 0])) throw new Oops('An item with that name already exists.');
        const size = num(a.size); if (!(size > 0)) throw new Oops('Pack size must be above zero (e.g. 5 for a 5 kg sack).');
        const vals = [name, str(a.cat, 30), str(a.unit, 10) || 'pcs', str(a.pack, 20) || 'pack', size, Math.max(0, num(a.min)), a.sup ? Number(a.sup) : null];
        if (a.id) db.run('UPDATE items SET name = ?, category = ?, unit = ?, pack = ?, pack_size = ?, min_packs = ?, supplier_id = ? WHERE id = ?', [...vals, a.id]);
        else db.run('INSERT INTO items (name, category, unit, pack, pack_size, min_packs, supplier_id, qty) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [...vals, q3(Math.max(0, num(a.openPacks)) * size)]);
        log(user, (a.id ? 'Edited item ' : 'Added item ') + name);
        return {};
      },
      itemDelete(user, a) {
        need(user, 'catalog');
        const it = db.get('SELECT name FROM items WHERE id = ?', [a.id]); if (!it) throw new Oops('Item not found.');
        const used = db.all('SELECT DISTINCT d.name FROM recipe_lines r JOIN drinks d ON d.id = r.drink_id WHERE r.item_id = ?', [a.id]);
        if (used.length) throw new Oops(it.name + ' is used in ' + used.map((u) => u.name).join(', ') + '. Remove it from those recipes first.');
        if (db.get('SELECT 1 AS x FROM addons WHERE item_id = ? OR replaces_item_id = ?', [a.id, a.id])) throw new Oops(it.name + ' is used by a drink option. Change or delete that option first.');
        if (db.get('SELECT 1 AS x FROM stock_moves WHERE item_id = ? UNION SELECT 1 FROM purchase_lines WHERE item_id = ?', [a.id, a.id])) throw new Oops(it.name + ' has stock history, so it can’t be deleted.');
        db.run('DELETE FROM items WHERE id = ?', [a.id]); log(user, 'Deleted item ' + it.name);
        return {};
      },
      supplierSave(user, a) {
        need(user, 'catalog');
        const name = str(a.name, 60); if (!name) throw new Oops('Give the supplier a name.');
        const vals = [name, str(a.contact, 40), str(a.phone, 30), str(a.addr, 120), a.status === 'inactive' ? 'inactive' : 'active'];
        if (a.id) db.run('UPDATE suppliers SET name = ?, contact = ?, phone = ?, address = ?, status = ? WHERE id = ?', [...vals, a.id]);
        else db.run('INSERT INTO suppliers (name, contact, phone, address, status) VALUES (?, ?, ?, ?, ?)', vals);
        log(user, (a.id ? 'Edited supplier ' : 'Added supplier ') + name);
        return {};
      },
      supplierDelete(user, a) {
        need(user, 'catalog');
        const s = db.get('SELECT name FROM suppliers WHERE id = ?', [a.id]); if (!s) throw new Oops('Supplier not found.');
        db.run('DELETE FROM suppliers WHERE id = ?', [a.id]);
        log(user, 'Deleted supplier ' + s.name);
        return {};
      },
      voucherSave(user, a) {
        need(user, 'catalog');
        const code = str(a.code, 16).toUpperCase().replace(/\s+/g, '');
        if (!/^[A-Z0-9]{3,16}$/.test(code)) throw new Oops('Codes are 3–16 letters or numbers.');
        if (db.get('SELECT 1 AS x FROM vouchers WHERE code = ? AND id <> ?', [code, a.id || 0])) throw new Oops('That code already exists.');
        const type = a.type === 'pct' ? 'pct' : 'amt', val = num(a.val);
        if (!(val > 0) || (type === 'pct' && val > 100)) throw new Oops('Enter a discount above zero (and at most 100%).');
        const vals = [code, str(a.desc, 80), type, val, Math.max(0, num(a.min)), a.first ? 1 : 0];
        if (a.id) db.run('UPDATE vouchers SET code = ?, description = ?, type = ?, value = ?, min_spend = ?, first_only = ? WHERE id = ?', [...vals, a.id]);
        else db.run('INSERT INTO vouchers (code, description, type, value, min_spend, first_only) VALUES (?, ?, ?, ?, ?, ?)', vals);
        log(user, (a.id ? 'Edited voucher ' : 'Added voucher ') + code);
        return {};
      },
      voucherDelete(user, a) {
        need(user, 'catalog');
        const v = db.get('SELECT code FROM vouchers WHERE id = ?', [a.id]); if (!v) throw new Oops('Voucher not found.');
        db.run('DELETE FROM vouchers WHERE id = ?', [a.id]); log(user, 'Deleted voucher ' + v.code);
        return {};
      },
      userSave(user, a) {
        need(user, 'users');
        const name = str(a.name, 40), username = str(a.user, 20).toLowerCase(), pw = String(a.pass || '');
        const self = Number(a.id) === user.id, role = self ? 'admin' : ['customer', 'staff', 'admin'].includes(a.role) ? a.role : 'staff';
        if (name.length < 2) throw new Oops('Enter a display name.');
        if (!/^[a-z0-9._]{3,20}$/.test(username)) throw new Oops('Usernames are 3–20 characters: letters, numbers, dots or underscores.');
        if (db.get('SELECT 1 AS x FROM users WHERE username = ? AND id <> ?', [username, a.id || 0])) throw new Oops('That username is taken.');
        if ((!a.id || pw) && pw.length < 6) throw new Oops('Passwords need at least 6 characters.');
        if (a.id) {
          db.run('UPDATE users SET name = ?, username = ?, role = ? WHERE id = ?', [name, username, role, a.id]);
          if (pw) { const p = makePassword(pw); db.run('UPDATE users SET pass_hash = ?, salt = ? WHERE id = ?', [p.hash, p.salt, a.id]); }
          if (role === 'customer') db.run('UPDATE users SET member_code = COALESCE(member_code, ?) WHERE id = ?', [memberCode(), a.id]);
        } else {
          const p = makePassword(pw);
          db.run('INSERT INTO users (name, username, pass_hash, salt, role, points, member_code, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)', [name, username, p.hash, p.salt, role, role === 'customer' ? memberCode() : null, now()]);
        }
        log(user, (a.id ? 'Edited account @' : 'Added ' + role + ' account @') + username);
        return {};
      },
      userDelete(user, a) {
        need(user, 'users');
        if (Number(a.id) === user.id) throw new Oops('You can’t delete your own account.');
        const u = db.get('SELECT username FROM users WHERE id = ?', [a.id]); if (!u) throw new Oops('Account not found.');
        db.run('DELETE FROM users WHERE id = ?', [a.id]); log(user, 'Deleted account @' + u.username);
        return {};
      },
      resetDemo(user) {
        need(user, 'reset');
        const me = user.username;
        db.exec('PRAGMA foreign_keys = OFF');
        DROP_ORDER.forEach((t) => db.exec('DROP TABLE IF EXISTS ' + t));
        db.exec('PRAGMA foreign_keys = ON');
        TABLES.forEach((t) => db.exec(t));
        seed();
        const u = db.get('SELECT * FROM users WHERE username = ?', [me]);
        if (!u) return { logout: true };
        const token = env.randomToken();
        db.run('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)', [token, u.id, now()]);
        return { token };
      },
    };

    // =================================================================
    // 6. SNAPSHOT: the data each role is allowed to see
    // Where: sent to the page after every action and every few seconds
    // =================================================================
    function snapshot(token) {
      syncRev();
      const u = userFor(token), role = u ? u.role : null, S = { rev: REV, settings: SETTINGS, me: null };
      const items = () => db.all('SELECT * FROM items ORDER BY name').map((i) => ({ id: i.id, name: i.name, cat: i.category, unit: i.unit, pack: i.pack, size: i.pack_size, qty: i.qty, min: i.min_packs, sup: i.supplier_id }));
      const orderRows = (where, params) => db.all(`SELECT o.*, v.code AS vcode, r.code AS rcode FROM orders o LEFT JOIN vouchers v ON v.id = o.voucher_id LEFT JOIN rewards r ON r.id = o.reward_id ${where} ORDER BY o.created_at DESC`, params || []).map((o) => ({
        id: o.id, no: o.no, src: o.source, fulfil: o.fulfil, cust: o.customer_id, name: o.name, subtotal: o.subtotal, discount: o.discount, fee: o.delivery_fee, total: o.total,
        voucher: o.vcode || '', reward: o.rcode || '', status: o.status, pay: o.pay, address: o.address, phone: o.phone, note: o.note, pts: o.points, t: o.created_at, by: o.created_by,
        doneBy: o.completed_by, cancelledBy: o.cancelled_by, cancelledAt: o.cancelled_at, cancelReason: o.cancel_reason, reversed: !!o.reversed, reversedBy: o.reversed_by, reversedAt: o.reversed_at, reverseReason: o.reverse_reason,
        items: db.all('SELECT id, drink_id AS drink, name, price, qty FROM order_items WHERE order_id = ?', [o.id]).map((i) => ({ drink: i.drink, name: i.name, price: i.price, qty: i.qty, addons: db.all('SELECT name, price FROM order_item_addons WHERE order_item_id = ?', [i.id]) })),
      }));
      // menu + options: everyone sees them; staff/admin also see the recipes
      S.addons = db.all('SELECT * FROM addons ' + (role === 'admin' ? '' : 'WHERE active = 1') + ' ORDER BY kind DESC, id').map((a) => ({ id: a.id, name: a.name, kind: a.kind, price: a.price, item: a.item_id, qty: a.qty, replaces: a.replaces_item_id, active: !!a.active }));
      S.menu = db.all('SELECT * FROM drinks ORDER BY id').filter((d) => d.active || role === 'admin' || role === 'staff').map((d) => {
        const m = { id: d.id, name: d.name, cat: d.category, desc: d.description, price: d.price, art: d.art, img: d.image || '', active: !!d.active, max: canMake(d.id), options: optionsFor(d.id) };
        if (role === 'staff' || role === 'admin') m.lines = recipe(d.id).map((l) => ({ item: l.item_id, qty: l.qty }));
        return m;
      });
      S.vouchers = db.all('SELECT * FROM vouchers ORDER BY id').map((v) => ({ id: v.id, code: v.code, desc: v.description, type: v.type, val: v.value, min: v.min_spend, first: !!v.first_only }));
      if (!u) return S;
      S.me = { id: u.id, name: u.name, user: u.username, role: u.role, points: u.points, member: u.member_code, address: u.address, phone: u.phone };

      if (role === 'customer') {
        S.me.usedVouchers = db.all(`SELECT DISTINCT v.code FROM orders o JOIN vouchers v ON v.id = o.voucher_id WHERE o.customer_id = ? AND o.${LIVE_ORDER.replace(' AND ', ' AND o.')}`, [u.id]).map((r) => r.code);
        S.orders = orderRows('WHERE o.customer_id = ? AND o.reversed = 0', [u.id]);
        S.rewards = db.all('SELECT * FROM rewards WHERE user_id = ? ORDER BY created_at DESC', [u.id]).map((r) => ({ code: r.code, t: r.created_at, used: !rewardFree(r.code, u.id) }));
        return S;
      }
      // staff + admin
      const admin = role === 'admin';
      S.admins = db.all("SELECT name FROM users WHERE role = 'admin' ORDER BY name").map((r) => r.name);
      S.items = items();
      S.suppliers = db.all('SELECT * FROM suppliers ORDER BY name').map((s) => ({ id: s.id, name: s.name, contact: s.contact, phone: s.phone, addr: s.address, status: s.status }));
      S.orders = orderRows(admin ? '' : 'WHERE o.reversed = 0');
      S.purchases = db.all('SELECT * FROM purchases ' + (admin ? '' : 'WHERE reversed = 0') + ' ORDER BY created_at DESC').map((p) => ({
        id: p.id, no: p.no, sup: p.supplier_id, date: p.order_date, exp: p.expected, status: p.status, pay: p.pay, notes: p.notes, by: p.created_by, t: p.created_at,
        receivedBy: p.received_by, cancelledBy: p.cancelled_by, cancelledAt: p.cancelled_at, cancelReason: p.cancel_reason, reversed: !!p.reversed, reversedBy: p.reversed_by, reversedAt: p.reversed_at, reverseReason: p.reverse_reason,
        lines: db.all('SELECT item_id AS item, packs, cost FROM purchase_lines WHERE purchase_id = ?', [p.id]),
      }));
      S.moves = db.all('SELECT * FROM stock_moves WHERE order_id IS NULL ' + (admin ? '' : 'AND reversed = 0') + ' ORDER BY created_at DESC LIMIT 300').map((m) => ({ id: m.id, item: m.item_id, delta: m.delta, reason: m.reason, note: m.note, po: m.purchase_id, by: m.created_by, t: m.created_at, reversed: !!m.reversed, reversedBy: m.reversed_by, reversedAt: m.reversed_at, reverseReason: m.reverse_reason }));
      S.requests = db.all(`SELECT r.*, s.name AS staff, a.name AS adm, o.no AS ono, p.no AS pno, m.delta, i.name AS iname, i.unit AS iunit
          FROM requests r LEFT JOIN users s ON s.id = r.staff_id LEFT JOIN users a ON a.id = r.admin_id LEFT JOIN orders o ON o.id = r.order_id LEFT JOIN purchases p ON p.id = r.purchase_id
          LEFT JOIN stock_moves m ON m.id = r.stock_move_id LEFT JOIN items i ON i.id = m.item_id ${admin ? '' : 'WHERE r.staff_id = ?'} ORDER BY r.created_at DESC`, admin ? [] : [u.id]).map((r) => {
        const refKind = r.order_id ? 'order' : r.purchase_id ? 'purchase' : r.stock_move_id ? 'move' : null;
        const refNo = r.kind === 'item' ? r.item_name : refKind === 'order' ? r.ono : refKind === 'purchase' ? r.pno : moveLabel({ delta: r.delta, unit: r.iunit, name: r.iname });
        return { id: r.id, kind: r.kind, refKind, refId: r.order_id || r.purchase_id || r.stock_move_id, refNo, reason: r.reason, data: { pack: r.item_pack, size: r.item_pack_size, unit: r.item_unit }, status: r.status, by: r.staff || '(deleted account)', t: r.created_at, resolvedBy: r.adm, resolvedAt: r.resolved_at, note: r.note };
      });
      if (admin) {
        S.users = db.all('SELECT id, name, username, role, points, member_code, created_at FROM users ORDER BY role, name').map((x) => ({ id: x.id, name: x.name, user: x.username, role: x.role, points: x.points, member: x.member_code, t: x.created_at }));
        S.log = db.all('SELECT l.at AS t, u.name AS u, u.role AS r, l.message AS m FROM activity_log l LEFT JOIN users u ON u.id = l.user_id ORDER BY l.id DESC LIMIT 300').map((l) => ({ ...l, u: l.u || '(deleted account)' }));
      }
      return S;
    }

    // run one action safely (in a transaction) and report a friendly error
    function act(token, name, args) {
      const fn = A[name];
      if (!fn) return { ok: false, error: 'Unknown action.' };
      try {
        const user = userFor(token);
        const data = tx(() => fn(user, args || {}, token), READ_ONLY.has(name));
        return { ok: true, data };
      } catch (e) {
        if (e instanceof Oops) return { ok: false, error: e.message };
        return { ok: false, error: 'Something went wrong: ' + (e && e.message ? e.message : e) };
      }
    }
    // another copy of BRWD. may share this database file (two windows running at once).
    // SQLite's data_version changes when *another* connection commits, so pages refresh then too.
    let DV = null;
    function syncRev() {
      try {
        const v = db.get('PRAGMA data_version').data_version;
        if (DV !== null && v !== DV) REV++;
        DV = v;
      } catch (e) { /* not supported: ignore */ }
    }
    const rev = () => { syncRev(); return REV; };

    // =================================================================
    // 7. DEMO DATA: added the very first time (or after "Reset demo data")
    // Accounts: jericho/dmn123 (admin), junelle/stff123 (staff),
    //           andrea/cstmr123 and miguel/cstmr123 (customers)
    // =================================================================
    function seed() {
      const t = now(), H = 3600e3, M = 60e3, DAY = 24 * H;
      const ins = (sql, p) => db.run(sql, p).id;
      const addUser = (name, username, pw, role, points, offsetDays) => { const p = makePassword(pw); return ins('INSERT INTO users (name, username, pass_hash, salt, role, points, member_code, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [name, username, p.hash, p.salt, role, points, role === 'customer' ? memberCode() : null, t - offsetDays * DAY]); };
      const jericho = addUser('Jericho', 'jericho', 'dmn123', 'admin', 0, 90);
      const junelle = addUser('Junelle', 'junelle', 'stff123', 'staff', 0, 60);
      const andrea = addUser('Andrea', 'andrea', 'cstmr123', 'customer', 35, 20);
      const miguel = addUser('Miguel', 'miguel', 'cstmr123', 'customer', 10, 6);

      const sup = [['BrewSource Trading Co.', 'Jericho Vil', '0917-482-6310', '142 Mango St., Cebu City', 'active'], ['Highland Bean Supply', 'Nathan Sy', '0926-731-8452', '58 Mountain View Rd., Cebu City', 'inactive'], ['Cebu Coffee Imports', 'Daniel Ceasar', '0908-594-2176', '231 Harbor Ave., Mandaue City', 'active'], ['Golden Roast Distributors', 'Mika Santos', '0935-826-4190', '76 Sunrise Blvd., Lapu-Lapu City', 'active'], ['Happy Farms Dairy', 'Ana Reyes', '0916-347-9258', '19 Banilad Commercial Rd., Cebu City', 'active']]
        .map((s) => ins('INSERT INTO suppliers (name, contact, phone, address, status) VALUES (?, ?, ?, ?, ?)', s));
      // name, category, unit, pack, pack size, on hand (units), alert below (packs), supplier
      const items = {};
      [['Espresso Beans', 'Coffee', 'kg', 'sack', 5, 12, 1, 0], ['Fresh Milk', 'Dairy', 'L', 'carton', 1, 9, 3, 4], ['Oat Milk', 'Dairy', 'L', 'carton', 1, 3, 2, 4], ['Condensed Milk', 'Dairy', 'L', 'can', 0.39, 2.34, 3, 4],
        ['Caramel Sauce', 'Syrup', 'L', 'bottle', 1, 1.8, 1, 3], ['Chocolate Sauce', 'Syrup', 'L', 'bottle', 1, 0.9, 1, 3], ['Vanilla Syrup', 'Syrup', 'L', 'bottle', 0.75, 0, 1, 3], ['Matcha Powder', 'Tea', 'kg', 'bag', 0.5, 0.8, 1, 2],
        ['Whipped Cream', 'Dairy', 'L', 'container', 1, 1.2, 1, 4], ['Ice', 'Supplies', 'kg', 'sack', 10, 25, 1, 2], ['Cups (12 oz)', 'Supplies', 'pcs', 'box', 50, 160, 1, 0], ['Cups (16 oz)', 'Supplies', 'pcs', 'box', 50, 40, 1, 0]]
        .forEach((i) => { items[i[0]] = ins('INSERT INTO items (name, category, unit, pack, pack_size, qty, min_packs, supplier_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [i[0], i[1], i[2], i[3], i[4], i[5], i[6], sup[i[7]]]); });
      const drinks = {};
      [['Café Latte', 'Hot', 'Double shot over silky steamed milk.', 130, 'latte', [['Espresso Beans', 0.018], ['Fresh Milk', 0.22], ['Cups (12 oz)', 1]]],
        ['Cappuccino', 'Hot', 'Espresso, milk and thick foam, dusted with cocoa.', 125, 'cappuccino', [['Espresso Beans', 0.018], ['Fresh Milk', 0.15], ['Cups (12 oz)', 1]]],
        ['Espresso', 'Hot', 'A short, bold shot with golden crema.', 90, 'espresso', [['Espresso Beans', 0.018], ['Cups (12 oz)', 1]]],
        ['Hot Mocha', 'Hot', 'Espresso, chocolate and milk under whipped cream.', 150, 'mocha', [['Espresso Beans', 0.018], ['Fresh Milk', 0.2], ['Chocolate Sauce', 0.03], ['Whipped Cream', 0.03], ['Cups (12 oz)', 1]]],
        ['Spanish Latte', 'Iced', 'Sweet, creamy and iced. A BRWD. favourite.', 145, 'iced', [['Espresso Beans', 0.018], ['Fresh Milk', 0.2], ['Condensed Milk', 0.04], ['Ice', 0.15], ['Cups (16 oz)', 1]]],
        ['Iced Caramel Macchiato', 'Iced', 'Milk, espresso on top and a caramel drizzle.', 155, 'macchiato', [['Espresso Beans', 0.018], ['Fresh Milk', 0.2], ['Caramel Sauce', 0.03], ['Ice', 0.15], ['Cups (16 oz)', 1]]],
        ['Cold Brew', 'Iced', 'Steeped for 18 hours. Smooth, low acid, no milk.', 120, 'coldbrew', [['Espresso Beans', 0.03], ['Ice', 0.15], ['Cups (16 oz)', 1]]],
        ['Vanilla Sweet Cream Cold Brew', 'Iced', 'Cold brew under a float of house vanilla cream.', 160, 'sweetcream', [['Espresso Beans', 0.03], ['Vanilla Syrup', 0.03], ['Fresh Milk', 0.05], ['Ice', 0.15], ['Cups (16 oz)', 1]]],
        ['Mocha Frappe', 'Blended', 'Coffee, chocolate and ice, blended and topped with cream.', 165, 'frappe', [['Espresso Beans', 0.02], ['Fresh Milk', 0.15], ['Chocolate Sauce', 0.04], ['Whipped Cream', 0.03], ['Ice', 0.2], ['Cups (16 oz)', 1]]],
        ['Iced Matcha Latte', 'Non-coffee', 'Ceremonial-grade matcha over cold milk.', 150, 'matcha', [['Matcha Powder', 0.006], ['Fresh Milk', 0.22], ['Ice', 0.15], ['Cups (16 oz)', 1]]]]
        .forEach((d) => { const id = ins('INSERT INTO drinks (name, category, description, price, art, active) VALUES (?, ?, ?, ?, ?, 1)', d.slice(0, 5)); drinks[d[0]] = id; d[5].forEach((l) => db.run('INSERT INTO recipe_lines (drink_id, item_id, qty) VALUES (?, ?, ?)', [id, items[l[0]], l[1]])); });

      // drink options: name, kind, price, uses item, amount (extras), replaces item (swaps)
      const addons = {};
      [['Oat milk', 'swap', 20, 'Oat Milk', 0, 'Fresh Milk'], ['Extra espresso shot', 'extra', 30, 'Espresso Beans', 0.018, null], ['Whipped cream', 'extra', 15, 'Whipped Cream', 0.03, null], ['Caramel drizzle', 'extra', 15, 'Caramel Sauce', 0.02, null]]
        .forEach((a) => { addons[a[0]] = ins('INSERT INTO addons (name, kind, price, item_id, qty, replaces_item_id, active) VALUES (?, ?, ?, ?, ?, ?, 1)', [a[0], a[1], a[2], items[a[3]], a[4], a[5] ? items[a[5]] : null]); });

      [['WELCOME20', '₱20 off your first order', 'amt', 20, 0, 1], ['SAVE15', '₱15 off orders of ₱100 or more', 'amt', 15, 100, 0], ['BRWD10', '10% off orders of ₱250 or more', 'pct', 10, 250, 0]]
        .forEach((v) => db.run('INSERT INTO vouchers (code, description, type, value, min_spend, first_only) VALUES (?, ?, ?, ?, ?, ?)', v));
      const welcome = db.get("SELECT id FROM vouchers WHERE code = 'WELCOME20'").id;

      // past orders, with the stock each one used (as stock_moves linked to the order)
      const order = (no, src, fulfil, cust, name, list, status, ago, by, e) => {
        e = e || {};
        const lines = list.map((x) => { const d = db.get('SELECT id, price FROM drinks WHERE id = ?', [drinks[x[0]]]); const adds = (x[2] || []).map((n) => db.get('SELECT * FROM addons WHERE id = ?', [addons[n]])); return { drink: d.id, name: x[0], price: d.price, qty: x[1], addons: adds, unit: d.price + adds.reduce((s, a) => s + a.price, 0) }; });
        const sub = lines.reduce((a, l) => a + l.unit * l.qty, 0), fee = fulfil === 'delivery' ? SETTINGS.deliveryFee : 0, disc = e.disc || 0, at = t - ago;
        const id = ins(`INSERT INTO orders (no, source, fulfil, customer_id, voucher_id, name, subtotal, discount, delivery_fee, total, status, pay, address, phone, points, created_at, created_by, completed_by, completed_at, cancelled_by, cancel_reason, cancelled_at, reversed, reversed_by, reversed_at, reverse_reason)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, NULL)`,
          [no, src, fulfil, cust, e.voucher || null, name, sub, disc, fee, sub - disc + fee, status, src === 'counter' ? 'Cash' : fulfil === 'delivery' ? 'Cash on delivery' : 'Pay at pickup', e.address || '', e.phone || '', e.points || 0, at, by,
            status === 'completed' ? 'Junelle' : null, status === 'completed' ? at + 6 * M : null, e.cancelledBy || null, e.cancelReason || null, e.cancelledBy ? at + 5 * M : null]);
        insertOrderItems(id, lines);
        // record the stock it used (stock on hand above already accounts for it)
        const need = needFor(lines);
        Object.keys(need).forEach((iid) => db.run('INSERT INTO stock_moves (item_id, delta, reason, note, order_id, created_by, created_at, reversed, reversed_by, reversed_at, reverse_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [iid, -need[iid], 'Used in order', no, id, by, at, e.cancelledBy ? 1 : 0, e.cancelledBy || null, e.cancelledBy ? at + 5 * M : null, e.cancelledBy ? 'Order ' + no + ' cancelled' : null]));
        return id;
      };
      order('W-0001', 'online', 'pickup', andrea, 'Andrea', [['Iced Caramel Macchiato', 1, ['Oat milk']], ['Café Latte', 1]], 'completed', 26 * H, 'Online', { points: 5 });
      order('W-0002', 'online', 'pickup', miguel, 'Miguel', [['Spanish Latte', 1]], 'completed', 5 * DAY, 'Online', { points: 5, voucher: welcome, disc: 20 });
      order('C-0001', 'counter', 'counter', null, 'Maria', [['Spanish Latte', 2]], 'completed', 95 * M, 'Junelle');
      order('C-0002', 'counter', 'counter', null, 'Walk-in', [['Cold Brew', 1], ['Espresso', 1]], 'completed', 70 * M, 'Junelle');
      order('C-0003', 'counter', 'counter', null, 'Walk-in', [['Cold Brew', 1], ['Espresso', 1]], 'cancelled', 50 * M, 'Junelle', { cancelledBy: 'Junelle', cancelReason: 'Customer left before paying' });
      order('C-0004', 'counter', 'counter', null, 'Paolo', [['Cappuccino', 1, ['Extra espresso shot']]], 'completed', 26 * M, 'Junelle');
      const dup = order('C-0005', 'counter', 'counter', null, 'Paolo', [['Cappuccino', 1, ['Extra espresso shot']]], 'completed', 25 * M, 'Junelle');
      order('W-0003', 'online', 'delivery', andrea, 'Andrea', [['Mocha Frappe', 1, ['Whipped cream']]], 'preparing', 9 * M, 'Online', { address: 'Unit 4B, 21 Gorordo Ave., Lahug, Cebu City', phone: '0917-555-0142' });
      order('W-0004', 'online', 'pickup', miguel, 'Miguel', [['Iced Matcha Latte', 1, ['Oat milk']]], 'placed', 3 * M, 'Online');

      const d = (n) => new Date(t + n * DAY).toISOString().slice(0, 10);
      const po = (no, s, date, exp, status, lines, e) => {
        e = e || {};
        const id = ins('INSERT INTO purchases (no, supplier_id, order_date, expected, status, pay, notes, created_by, created_at, received_by, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [no, sup[s], date, exp, status, e.pay || 'Bank Transfer', e.notes || '', 'Junelle', e.at || t, e.receivedBy || null, e.receivedAt || null]);
        lines.forEach((l) => db.run('INSERT INTO purchase_lines (purchase_id, item_id, packs, cost) VALUES (?, ?, ?, ?)', [id, items[l[0]], l[1], l[2]]));
        return id;
      };
      const po1 = po('PO-0001', 0, d(-5), d(-3), 'received', [['Espresso Beans', 1, 2600]], { at: t - 5 * DAY, receivedBy: 'Junelle', receivedAt: t - 3 * DAY });
      po('PO-0002', 4, d(-1), d(1), 'transit', [['Fresh Milk', 20, 95], ['Whipped Cream', 4, 210]], { pay: 'Cash on Delivery', at: t - DAY });
      po('PO-0003', 3, d(0), d(3), 'pending', [['Vanilla Syrup', 4, 285], ['Chocolate Sauce', 2, 350]], { notes: 'Vanilla is out. Please rush.', at: t - 2 * H });

      const move = (item, delta, reason, note, ago, poId) => ins('INSERT INTO stock_moves (item_id, delta, reason, note, purchase_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [items[item], delta, reason, note, poId || null, 'Junelle', t - ago]);
      move('Espresso Beans', 5, 'Delivery received', 'PO-0001', 3 * DAY, po1);
      move('Ice', 5, 'Count correction', '', 5 * H);
      move('Fresh Milk', -0.5, 'Waste / spoiled', 'Left out overnight', 2 * H);

      db.run("INSERT INTO requests (kind, order_id, reason, staff_id, created_at) VALUES ('reversal', ?, ?, ?, ?)", [dup, 'Rang up Paolo’s cappuccino twice by mistake', junelle, t - 20 * M]);
      db.run("INSERT INTO requests (kind, item_name, item_category, item_unit, item_pack, item_pack_size, item_min_packs, reason, staff_id, created_at) VALUES ('item', 'Hazelnut Syrup', 'Syrup', 'L', 'bottle', 0.75, 1, ?, ?, ?)", ['Customers keep asking for hazelnut lattes', junelle, t - 3 * H]);

      [[50 * M, junelle, 'Cancelled order C-0003 (Customer left before paying)'], [20 * M, junelle, 'Asked admin to reverse C-0005'], [2 * H, junelle, 'Removed 0.5 L Fresh Milk (Waste / spoiled)'], [DAY, jericho, 'Added option Oat milk']]
        .forEach((l) => db.run('INSERT INTO activity_log (at, user_id, message) VALUES (?, ?, ?)', [t - l[0], l[1], l[2]]));
    }

    return { ensure, snapshot, act, rev, RULES, SETTINGS };
  }

  return { createCore, RULES, SETTINGS, ORDER_FLOW };
});
