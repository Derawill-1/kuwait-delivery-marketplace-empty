# RABTA — remaining work and phone-test checklist (2026-12-03)

Build under test: GitHub Actions run 47195602553, commit 66b1786 (web checks + Rider, Vendor, Admin release APKs all passed).
APKs are signed with the default Expo debug key: fine for testing, NOT for store release.

## Remaining work (documented, not yet done)
1. Maps: complete the pickup-address and customer-destination map experiences in the Vendor app; review Rider map behaviour on device.
2. Order references: `create_delivery_batch` still returns RBT numbers only; payment / refund / payout messages and exports still use RBT only.
3. Web Vendor portal: add a search box that matches RBT and vendor references (native Vendor already has it).
4. Concurrency: test simultaneous order creation (numbering uses a row lock + atomic counter; single-session tests passed, parallel load untested).
5. Root `package-lock.json` is out of sync with `package.json` (`npm ci` fails); regenerate separately.
6. Physical-device verification of everything below.

## Phone test checklist
Install the three APKs (allow "install unknown apps"). Use test accounts only.

### All apps
- [ ] Icon is the route-R on the correct colour (Rider green, Vendor indigo, Admin navy); launch animation plays, then login.
- [ ] Switch English/Arabic: layout flips right-to-left, text aligned, no mixed/cut-off labels.
- [ ] Dark mode: text readable on every screen; buttons and chips visible.
- [ ] Sign in/out; wrong password shows a clear message.

### Vendor
- [ ] Save pickup address (map pin) in Account.
- [ ] New order: Customer -> Schedule -> Review; review shows pickup map.
- [ ] Single order: confirmation shows vendor ref (e.g. PP-00001) + RBT ref.
- [ ] Bulk order (2-7): confirmation lists RBT batch + child vendor refs.
- [ ] Orders: filters All/Pending/On the way/Delivered/Cancelled; search by either reference.
- [ ] Wallet, API (under Account), notifications bell.
- [ ] Second order gets the next number (PP-00002); a different vendor starts at its own 00001.

### Rider
- [ ] Unapproved rider can browse jobs but Accept is disabled with a note.
- [ ] Job card shows vendor, refs, single/bulk, earnings, distance, ETA, schedule, map.
- [ ] Accept -> Current tab; blue IN PROGRESS card on Jobs and History.
- [ ] Pickup: customer details hidden until every pickup is decided; skip/decline works.
- [ ] Delivery: one customer at a time, "n of N", call/WhatsApp/navigation, Drop Off needs GPS within range.
- [ ] Address change request, return request, report issue, Customer Care.
- [ ] Only one active task at a time; killing and reopening the app resumes the task.
- [ ] History shows both refs; Earnings lists entries with refs; Help opens from Account.

### Admin / Owner
- [ ] Only owner-level account can sign in; ordinary staff are refused.
- [ ] Operations list shows both refs and Bulk tag; search by RBT or vendor ref.
- [ ] Customer Care cases show the order reference; approve/reject address change works and is audited.
