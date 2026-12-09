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
3. In the toolbar's function list choose **setup**, click **Run**, then **Review permissions** and choose your account.
   Google warns "Google hasn't verified this app" because you made it yourself: click **Advanced → Go to … (unsafe) → Allow**.
4. Click **Deploy → New deployment**. Click ⚙️ next to "Select type", choose **Web app**:
   **Execute as: Me** · **Who has access: Anyone** → **Deploy**. Copy the **Web app URL** (ends in `/exec`).
5. In Pages CMS → **Settings** → **Booking sheet link**, paste the URL and **Save**.
6. Test it: make a booking on kohride-kpg.com/book.html. A row appears in the **Bookings** tab and an email arrives.

**Using the sheet:** the **Status** column has a dropdown (New, Contacted, Confirmed, Picked up, Returned, Cancelled) with colours. Write your own notes in **Staff notes**. To get an Excel file: **File → Download → Microsoft Excel (.xlsx)**. Share the sheet with staff via the **Share** button.

**Notifications go to** the Google account that owns the script. To use another address, put it in `NOTIFY_EMAIL` at the top of the script, then **Deploy → Manage deployments → ✏️ → Version: New version → Deploy** (the link stays the same).

**Optional Telegram alert:** in Telegram, message **@BotFather** → `/newbot` → copy the token into `TELEGRAM_BOT_TOKEN`. Send your new bot any message, then open `https://api.telegram.org/bot<TOKEN>/getUpdates` and copy the number after `"chat":{"id":` into `TELEGRAM_CHAT_ID`. Deploy a new version as above.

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
| `setup/booking-sheet-script.gs` | The Google Sheet script (not part of the website) |

GitHub builds the site with Jekyll every time something changes. Check **Actions** for a green tick.
