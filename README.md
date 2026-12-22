# KohRide — website for kohride-kpg.com

Scooter and car rentals on Koh Phangan, by Unlimited Services Co.

**You don't need to touch these files to change the website.** Edit everything in **Pages CMS**, and see bookings in your **Google Sheet**.

---

## Editing the website: Pages CMS

1. Go to **https://app.pagescms.org** and click **Sign in with GitHub**.
2. Allow Pages CMS to see the `kohride` repository.
3. Open **kohride**. The menu on the left has:

| Menu | What you can change |
|---|---|
| **Settings** | WhatsApp number, office location, circle-tag price, booking sheet link |
| **Vehicles** | Add, remove or reorder vehicles. Photos, names, prices, texts in 5 languages |
| **Home gallery** | The moving photos on the Home page. Upload, remove, reorder |
| **Reviews** | Customer reviews with stars. The section appears once there is one |
| **Q&A** | Questions and answers in 5 languages |
| **Page texts** | Every other word on the site, page by page, in 5 languages |

4. Make your change and click **Save**. The live site updates about 1–2 minutes later.

**Writing tips**
- Put `*stars*` around words to make them **pink** (e.g. `Our *vehicles*`).
- Press **Enter** for a new line.
- In answers and intros: `{whatsapp}` shows your WhatsApp number as a link, `{map}` shows the Google Maps link, and `{nmax.day}`, `{nmax.week}`, `{nmax.month}` (or `{toyota.day}` …) show that vehicle's **current price**, so prices update everywhere by themselves.
- If you leave a translation empty, visitors see the English text.
- **Reviews must be real.** Copy customers' own words from Google, Facebook or messages.

---

## Booking requests: Google Sheet + email

Each request from the booking card is saved as a new row in a Google Sheet, and you get an email. Customers can still send it on WhatsApp too.

**One-time setup (about 10 minutes):**

1. Open **https://sheets.new** to create a Google Sheet. Name it **KohRide Bookings**.
2. Menu **Extensions → Apps Script**. Delete everything in the editor. Paste the whole file `setup/booking-sheet-script.gs` from this repository. Click **Save** (💾).
3. Go back to the Google Sheet and reload it. A **KohRide** menu appears at the top: choose **KohRide → Set up**, then choose your account.
   Google warns "Google hasn't verified this app" because you made it yourself: click **Advanced → Go to … (unsafe) → Allow**.
   If nothing happens after that, choose **KohRide → Set up** once more. It creates all the tabs, then asks for the first admin's name and a 6-digit PIN for the staff portal.
4. Click **Deploy → New deployment**. Click ⚙️ next to "Select type", choose **Web app**:
   **Execute as: Me** · **Who has access: Anyone** → **Deploy**. Copy the **Web app URL** (ends in `/exec`).
5. In Pages CMS → **Settings** → **Booking sheet link**, paste the URL and **Save**.
6. Test it: make a booking on kohride-kpg.com/book.html. A row appears in the **Bookings** tab and an email arrives.

**Using the sheet:** the **Status** column has a dropdown (New, Contacted, Confirmed, Picked up, Returned, Cancelled) with colours. To get an Excel file: **File → Download → Microsoft Excel (.xlsx)**. Only share the sheet with admins: anyone who can edit it can get around the staff portal's PINs and activity log. Staff use the **staff portal** instead (below).

**Notifications go to** the Google account that owns the script. To use another address, put it in `NOTIFY_EMAIL` at the top of the script, then **Deploy → Manage deployments → ✏️ → Version: New version → Deploy** (the link stays the same).

**Optional Telegram alert:** in Telegram, message **@BotFather** → `/newbot` → copy the token into `TELEGRAM_BOT_TOKEN`. Send your new bot any message, then open `https://api.telegram.org/bot<TOKEN>/getUpdates` and copy the number after `"chat":{"id":` into `TELEGRAM_CHAT_ID`. Deploy a new version as above.

---

## Staff portal: kohride-kpg.com/staff/

A private page where staff run the daily business on their phones. It uses the same Google Sheet. It isn't linked from the website, so share the address with your staff yourself.

**First time, or after the script has changed (about 3 minutes):**

1. Open the Google Sheet → **Extensions → Apps Script**. If you filled in `NOTIFY_EMAIL` or the Telegram lines at the top, copy them somewhere first.
2. Replace everything with the new `setup/booking-sheet-script.gs`, put your own lines back, and click **Save**.
3. Reload the Google Sheet and choose **KohRide → Set up**. Allow any new permissions. It only adds what is missing and never deletes your bookings. Always do this **before** step 4, or bookings could stop arriving until you do.
4. In Apps Script: **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**. The link stays the same.
5. The portal needs the **Booking sheet link** in Pages CMS → Settings, the same one the booking form uses.

**Signing in:** open **kohride-kpg.com/staff/**, type your name once, then your 6-digit PIN. You are signed out after 6 hours without use, and after 12 hours in any case. After 5 wrong PINs, that person has to wait 15 minutes.

**The Today screen** shows overdue returns (in red), today's pickups and returns, new web requests, and how many vehicles are available, rented or in maintenance. Tap **Refresh** for the latest; it also refreshes when you pick the phone up again.
- A booking is a **new web request** until someone taps **Confirm booking** on it.
- **Pickups** are bookings for today, plus confirmed ones from earlier days that were never picked up.
- The vehicle counts come from **Fleet**.

**Bookings** opens on a **calendar**: one row per villa (plus **No villa**), with the days across. Each rental is a bar with the guest's name, the plate (or model) and the number of days. Swipe sideways to see more days, use ‹ › to jump a week, and tap a bar to open the booking. Colours: pink new, green confirmed, blue out, grey returned.
- **List** shows the same bookings as a list, with **Ongoing** (not returned yet) and **Done** (returned or cancelled), and a search box for name, phone, villa or plate.
- The list and calendar hold everything still open plus the last 30 days. **Search older bookings too** looks further back.
- **Admins** set the villas (the calendar's rows) and the cash deposit amounts under **Admin → Villas and deposit**. They are kept in the Sheet's **Villas** and **Settings** tabs, not on the website.

**New booking** (walk-ins, phone, WhatsApp) asks for the name, phone, villa, vehicle, pickup and return dates, the **daily rate**, the **deposit** (cash, passport or none) and **Paid already?**
- Dates only, no times. A vehicle returned in the morning can go out again the same day.
- The daily rate starts at the website's day price; type the price you agreed. The form shows days × rate = total.
- **Which one** (the plate) is needed for a scooter. For a car you can leave it and choose it at check-out.
- **Paid already? Yes** records the whole rental as paid in cash.
- **Website bookings** arrive as **New**. Open one and tap **Confirm booking**: the same form, with the return date, villa, rate, deposit and paid.
- **Edit details** changes a booking. **Cancel booking** is at the bottom of that screen; tap it twice.
- A vehicle can't be booked twice for the same days. If two people change the same thing at once, the second one is told and sees the new details first.
- Every change is written to the **Log** tab with the person's name.

**Fleet:** every vehicle with its plate, status and km, and when it is next booked or due back. Tap one for its calendar: white days are free, half-coloured days have a pickup or return, coloured days are booked.
- **Admins** add vehicles with **Add vehicle** and change them with **Edit vehicle**. Start by adding your whole fleet.
- The models come from Pages CMS → Vehicles. Add a new model there first.
- Sold or broken for good? Set it to **Out of service** instead of deleting its row, so old rentals keep their history.
- **Maintenance** vehicles can still be booked for later dates.

**Check-out (handing over a vehicle):** open a confirmed booking and tap **Check out**. Choose the plate if it isn't chosen yet, then record the km, fuel, the return date and up to 6 photos. The deposit comes from the booking; a cash deposit uses the amount set by an admin (if none is set, type it). The booking becomes **Picked up** and the vehicle **Rented**.
- **Passports:** only note that we hold it. Never write the passport number anywhere, notes included.
- A km number that looks wrong (lower than last time, or more than 5,000 higher) has to be confirmed with a second tap.
- If the phone loses signal or the page reloads, what you filled in is still there. Photos that are already uploaded stay uploaded.
- It is due back on the return date at the time of day it went out. Customer wants to keep it longer? Open the booking and tap **Change return date**.

**Check-in (getting it back):** open the booking and tap **Check in**. Record the km, fuel, any new damage with photos, whether the vehicle is ready to rent or needs maintenance, and whether the deposit was given back. The booking becomes **Returned**.
- **Price:** days × the daily rate on the booking. (Old bookings without a daily rate use the cheapest mix of the website's day, week and month prices.)
- **Late:** the first 2 hours are free. After that, each day (or part of one) costs an extra day.
- **Early:** the agreed days are still charged.
- Staff can change the number of days, but have to write why. The same goes for extra charges. Both are in the **Log** tab.

**Paying:** every confirmed booking shows the rental total and what is still to pay. When the customer pays, tap the big **Paid** button. It records the amount in cash.
- If they paid at the start and then keep the vehicle longer or bring it back late, the extra days show as still to pay, with the **Paid** button again.
- **Cash deposits are recorded by themselves** at check-out, and again at check-in if you give them back.
- **Keeping part of a deposit** of 2,000 for 800 of damage: at check-in, add 800 as an extra charge and answer **Yes** to "deposit given back". Then tap **Paid** for the 800. The drawer ends up right: 1,200 went out.

**Closing the shift:** at the bottom of **Today**, tap **Today's cash**. It shows cash in, cash out and the difference, which is how much the cash drawer should have changed. Transfers and card payments are listed separately. Staff can see today and yesterday, admins any day. Cash that isn't part of a booking, such as buying petrol, isn't counted.

**Maintenance:** open a vehicle under **Fleet** and tap **Add maintenance**: oil change, tyres, repair or other, with the date, km, cost and notes. Its history is listed below.
- **Reminders:** fill in when the next one is due, at a km reading, a date or both. The **+3,000 km** buttons fill it in for you. A week or 300 km before, the vehicle shows up under **Service due** on Today and in red in Fleet.
- Each type has its own reminder. A new oil change replaces the old oil-change reminder.
- A vehicle set to **Maintenance** (for example at check-in) asks "Ready to rent again?" when you add a repair. **Yes** makes it Available, so staff don't need an admin for this.
- Something done weeks ago can still be added with its own date.

**Photos** are saved in a private folder, **KohRide rental photos**, in the Google Drive of the account that owns the script. File names start with the Booking ID. A photo someone removes before finishing a check-out or check-in stays in that folder; you can delete it there.
Google asks for access to your whole Drive, because scripts like this can't ask for just one folder. The script only uses that folder. If you'd rather keep it apart, use a separate Google account for KohRide.

**Thai or English:** tap **ไทย** or **EN** at the top. Each phone remembers its choice; a phone set to Thai starts in Thai. The activity log and the Sheet stay in English. The Thai texts are in `_data/staff_text.yml`: please have a Thai speaker read them and correct anything that sounds odd.

**Put it on your phone's home screen:** iPhone (Safari): **Share → Add to Home Screen**. Android (Chrome): **⋮ → Add to Home screen**.

**Admin screen** (admins only, top right): add people, change their role, give them a new PIN, or switch them off. A new PIN or switching someone off signs them out on every phone straight away.
- **New person:** choose a PIN for them, tell them in person, and ask them to change it under **Change my PIN** at the bottom of Today. Then only they know it.
- **Someone left or lost their phone?** Switch them off. Don't delete their row, so the log keeps their name.
- Nobody can take away their own admin rights or switch themselves off, so there is always at least one admin.
- **Activity log:** everything people did, newest first, with who and when. Pick one person, or show sign-ins too.

**Locked out of the portal yourself?** In the Google Sheet choose **KohRide → Add an admin or reset a PIN** and type your name and a new PIN. (Anyone named there becomes an admin.)

PINs are never stored, only a scrambled version that can't be turned back. Don't edit the **PIN salt** and **PIN hash** columns.

---

## For changes to the design (code)

| File | What it is |
|---|---|
| `index.html`, `vehicles.html`, `book.html`, `qa.html` | Page templates. GitHub fills them with the content from `_data` |
| `_layouts/page.html` | Header and footer shared by all pages |
| `_includes/` | Small template helpers |
| `_data/` | **All the content.** These are the files Pages CMS edits |
| `styles.css`, `script.js` | Design and behaviour |
| `i18n.js` | Translations, built automatically from `_data`. Don't edit |
| `.pages.yml` | The Pages CMS forms |
| `CNAME` | Keeps the address kohride-kpg.com |
| `setup/booking-sheet-script.gs` | The Google Sheet script for bookings and the staff portal (not part of the website) |
| `setup/test/` | Automatic checks for that script: `node --test setup/test/` |
| `staff/` | The staff portal. Its words are in `_data/staff_text.yml` |

GitHub builds the site with Jekyll every time something changes. Check **Actions** for a green tick.
