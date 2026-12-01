# Professor's feedback on the BPMN and ERD (27 Nov)

The recording mixes Bisaya, Tagalog and English, and some of it is side conversation. These notes
cover only the parts about the project. Lines marked *(unclear)* are our best reading of the audio.

## BPMN

| # | What she said | Time | What we changed |
|---|---|---|---|
| 1 | Rename it to **"Account registration to access menu"** and move ordering into a **new BPMN that starts at "Open menu"**. | 0:00 | BPMN 1 ends when the menu opens. BPMN 2 "Online ordering" starts at **Open menu**. |
| 2 | "Deduct ingredients and create order" → **"Enough stock? Yes → Update stock and create order."** | 0:28 | BPMN 2 now says exactly that. |
| 3 | Not everything needs to be there: "see order number" is enough, so drop the staff part. **"You have four now."** | 0:43 | The staff "order appears in queue" step is gone from ordering. There are now **4 BPMNs**. |
| 4 | "Open order queue, move order to next status… automatic, the system… that's good." | 1:16 | Kept. A text annotation shows the two status paths (pickup and delivery). |
| 5 | "You jump straight here. **Don't jump.** Check if redeemable. If so, deduct points." | 1:39 | Added the gateway **"Has 50 points or more?"** before "Create FREE code and deduct 50 points". |
| 6 | "Inventory purchasing and **void** approval"? Don't keep the word. | 2:15 | Renamed to **"Inventory purchasing and record reversal"**. The word "void" is gone from the website, the code and both diagrams. |
| 7 | Fix "Mistake found? Yes…" and "decline with a note for staff". | 2:46 | Proper Yes/No labels (no more overlapping "MES"). Both admin answers end with staff seeing the answer in **My requests**. |
| 8 | "Reverse stock **and points**? What's with the points?" Redeeming doesn't need admin approval. "Reverse record and reverse stock. Remove the points." | 4:05–5:14 | The task is now **"Reverse the record and put the stock back"**. Redeeming never goes through the admin. |
| 9 | Exiting with items in the cart: **cancel or continue ordering**. If they cancel, the cart is removed. Show it in the BPMN. | 6:34–7:34 | BPMN 2 has **"Check out or leave?"** → "Ask: cancel order or continue ordering?" → **Continue ordering** goes back to the menu, **Cancel** removes the cart and signs out. The website does the same. |
| 10 | The QR is only for opening the website: **"Scan QR to open BRWD. website."** | 15:21–15:55 | BPMN 1 starts with "Scan QR code or open the BRWD. website". The site shows a **Scan to open BRWD.** QR on the login screen and on the admin Overview, so it can be printed for the counter. |

## ERD

| # | What she said | Time | What we changed |
|---|---|---|---|
| 11 | "Where are those lines straight?" | 5:26 | Every line is horizontal or vertical, with no diagonals and no crossings. |
| 12 | "Requests? What do you mean by requests?" (kind, ref kind, reason, status…) | 5:51, 13:00 | `requests` now has real foreign keys: `order_id`, `stock_move_id`, `purchase_id` (what to reverse), `staff_id` (who asked), `admin_id` (who answered). A new-item request uses the `item_*` columns. The vague `ref_kind / ref_id` pair is gone. |
| 13 | Carts: the cart goes away when the customer leaves. Remove the **staff side / customer side / system** labels. | 6:55–7:34 | The **`carts` table is removed**. The cart lives in the browser until the order is placed. The side labels are removed and every table looks the same. |
| 14 | "What's the difference between **rewards and vouchers**? Is it connected to any users?" | 8:14–9:46 | **Rewards** are free-drink codes a customer earns (`users` 1 → many `rewards`). Each one can be used by at most one order (`orders.reward_id`, unique). **Vouchers** are shop-wide promo codes (`orders.voucher_id`). "One use per account" is checked through that customer's orders, so `voucher_uses` is no longer needed. |
| 15 | Fix the lines: order items and drinks. "Why do you have items and order items but they're not connected?" | 10:05–10:27 | `order_items.drink_id → drinks`. `items` are stock ingredients, a different thing: they reach drinks through `recipe_lines` and customizations through `addons`. |
| 16 | "Fix your PK and FK." | 10:37 | Every FK in the ERD is a real foreign key in the database (checked by script: 26 of 26). |
| 17 | "I ordered an iced latte and want it with **oat milk** instead. Do you have that?" It should connect to recipe lines/items and to orders; check who holds the FK. | 11:05–12:42 | **New `addons` table**: a *swap* (Oat milk replaces Fresh Milk) or an *extra* (extra shot, whipped cream), with FKs to `items`. **New `order_item_addons`** links each ordered drink to its add-ons. The website has a "customize your drink" step for customers and at the counter, add-ons are priced and taken from stock, and the admin manages them under Menu → Drink options. |
| 18 | Purchases, stock moves: "your **suppliers should be connected to stock items**" and purchase lines should connect to items. | 14:28–15:02 | `suppliers → items`, `suppliers → purchases`, `purchase_lines → items`, `stock_moves → items / orders / purchases`. |
| 19 | "Do not use 1-to-1 / 1 and N. **Use the proper symbol.**" | 16:05 | Crow's foot notation with a legend: exactly one, zero or one, one or many, zero or many. |

## Our assumptions

- **"Reverse"** replaces "void" everywhere ("Ask admin to reverse", Records → Reversed).
- Reversing an **order** on the website still takes back the 5 points that order earned, so a
  mistaken order can't leave free points behind. Reversing a purchase or a stock change has nothing to do with points, which is why the BPMN no longer mentions them.
- The **member QR** (for collecting points at the counter) is kept next to the new "scan to open
  BRWD." QR.
