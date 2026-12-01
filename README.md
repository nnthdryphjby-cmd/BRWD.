# BRWD. Coffee House

Online ordering and cafe inventory system. Node.js + SQLite. No other installs.

## Start it (one-time setup)

1. Install **Node.js LTS** (version 22.13 or newer) from <https://nodejs.org>.
   Check with `node -v` in a terminal.
2. Open a terminal **in this folder** (in VS Code: *Terminal → New Terminal*).
3. Run:

   ```
   npm start
   ```

4. Open **http://localhost:3000** in your browser.

Press `Ctrl + C` in the terminal to stop the server. Next time, just run `npm start` again.
Your data is kept in between.

## Open it on a phone (the QR code)

BRWD. works on phones. The QR code on the login screen and on the admin **Overview** page
opens the site on any phone that is **on the same Wi-Fi as the computer running it**.

1. Run `npm start`. The terminal prints the phone address, e.g. `On your phone: http://192.168.1.42:3000`.
2. The first time, Windows asks whether to allow Node.js on your network. Tick **Private networks**
   and click **Allow**.
3. Scan the QR code (or type that address) on a phone connected to the same Wi-Fi.

If the phone can't open it:
- Check that the phone isn't on mobile data or a guest Wi-Fi.
- In Windows, set the Wi-Fi network to **Private** (Settings → Network & internet → Wi-Fi → your network).
- If the terminal lists more than one address, try the others.

If you put BRWD. on a real web host, start it with `PUBLIC_URL` set to the site's address so the QR
code points there instead, e.g. `set PUBLIC_URL=https://brwd.example.com && npm start` (Windows).

## Demo accounts

| Role     | Username  | Password   |
|----------|-----------|------------|
| Admin    | `jericho` | `dmn123`   |
| Staff    | `junelle` | `stff123`  |
| Customer | `andrea`  | `cstmr123` |
| Customer | `miguel`  | `cstmr123` |

Or press **Continue as guest** to browse.

## The database

Everything is saved in **`data/brwd.db`**, a normal SQLite file that's created the first time you run `npm start`.

- **Look inside it:** open it with the free [DB Browser for SQLite](https://sqlitebrowser.org).
  17 tables: `users`, `sessions`, `rewards`, `activity_log`, `vouchers`, `orders`, `order_items`,
  `order_item_addons`, `drinks`, `recipe_lines`, `addons`, `items`, `suppliers`, `purchases`,
  `purchase_lines`, `stock_moves`, `requests`. The ERD (`BRWD-ERD.pdf`) shows every column and link.
- **The cart is not in the database.** It lives in the browser tab until the order is placed. When a
  customer signs out with an unfinished order they choose *Continue ordering* or *Cancel order*.
- **Start over with fresh demo data:** stop the server, run `npm run reset`, then `npm start`.
  (Admins can also press **Records → Reset demo data**.)
- **Back it up:** copy `data/brwd.db` somewhere safe.

Passwords are stored hashed (scrypt), never as plain text. Every action is checked on the server,
so a role can't do more than it's allowed, even by editing the page in the browser.

## Who can do what

| | Guest | Customer | Staff | Admin |
|---|:-:|:-:|:-:|:-:|
| Browse the menu | ✓ | ✓ | | |
| Order (pickup or delivery), customize drinks (oat milk, extra shot…), vouchers, points, member QR | | ✓ | | |
| Cancel own order before the café starts it | | ✓ | | |
| Counter: ring up walk-ins, scan member QR | | | ✓ | |
| Move orders along, cancel orders | | | ✓ | |
| Add/remove stock (in sacks, cartons, boxes…) | | | ✓ | |
| Record and receive supplier purchases | | | ✓ | |
| **Request** a reversal or a new item from the admin | | | ✓ | |
| Approve/decline staff requests | | | | ✓ |
| Reverse records, delete them permanently | | | | ✓ |
| Menu & recipes, drink options, items, suppliers, vouchers, accounts | | | | ✓ |
| Overview, records, activity log | | | | ✓ |

**Staff ↔ admin:** staff run the shop floor and keep the records. Anything they can't do
themselves (reversing a record, adding a new inventory item) goes to the admin as a **request**.
The admin approves or declines it with a note, and staff see the answer on **My requests**.

## Folders

```
brwd/
├─ server.js          the server: opens data/brwd.db, serves the site, answers /api requests
├─ package.json       "npm start" and "npm run reset"
├─ data/brwd.db       the database (created on first run)
└─ public/            the website
   ├─ index.html      everything you see and click (16 labelled sections)
   ├─ styles.css      styling, light + dark themes (16 labelled sections)
   ├─ brwd-core.js    database tables, demo data, every action + permission check
   └─ vendor/         QR code generator, and SQLite for the browser (preview mode only)
```

## Preview mode

If `index.html` is opened **without** the server (double-clicked, or in the online preview),
BRWD. still works. It runs the same code with SQLite inside the browser and shows
"Preview mode" in the corner. That data stays in that one browser, so use `npm start` for the real thing.

## Troubleshooting

- **"BRWD. needs Node.js 22.13 or newer"**: install the LTS version from nodejs.org, then reopen the terminal.
- **"address already in use"**: something is already using port 3000. Stop it, or run on another port:
  `set PORT=3001 && npm start` (Windows) / `PORT=3001 npm start` (Mac).
- **QR scanning says it isn't supported**: scanning a member card with the camera works in Chrome on
  Android, Mac and ChromeOS when the page is opened as `localhost`. Otherwise, type the code printed
  under the customer's QR instead.
- **"address already in use :::3000"** (older copies): BRWD. is already running in another terminal or
  Code Runner window. Stop it first (Ctrl + C in that terminal, or in VS Code: *Stop Code Run*,
  Ctrl + Alt + M). This version moves to port 3001 by itself and tells you, instead of crashing.
- **You still see old wording such as "Void"**: you are running an older copy. Replace the whole
  folder with this one. Old databases are rebuilt automatically on the next start.

Libraries included: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT) and
[sql.js](https://github.com/sql-js/sql.js) (MIT).
