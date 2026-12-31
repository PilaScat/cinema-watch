# Project memory: decisions and gotchas

What you cannot tell from reading the code. The APIs are described in [api.md](api.md).

## UCI and Webtic data

- **Key of a showing**: `{LocalId}-{PerformanceId}`. The Webtic PerformanceId is unique only
  within a cinema (LocalId), so on its own it is not enough as a key. The key of a hall is
  `{LocalId}-{ScreenId}`. Outside the UCI and Webtic clients the app uses only these keys, as
  strings: the circuits to come will have keys with a prefix (for example `space-…`), so they
  do not clash with the LocalIds. The UCI and Webtic keys stayed the same in the change of
  19/10/2026: state, history, hunt zones and saved seat maps did not change.
- **Circuits**: runner and watcher go through `src/circuits/` (one adapter per circuit, chosen by the
  slug of the cinema). For an old key without a cinema, such as that of a link in an old message, the
  circuit is derived from the state of the hunts or from the list of Webtic cinemas.
- **Cinema day**: `performances[].day` is the programme day. The 00:01 showing of the 16th has `day`
  15. Dates and days of the week use `day`; the "From/To" filters use the real time. The time of a
  day (`dayTimes`, key = day of the week of `day`) entirely replaces the general From and To: its
  empty To means no limit, not "the general one" (Filippo's choice of 20/10/2026). From and To
  equal (for example 00:00 and 00:00) mean the whole day, both general and per day (`timeInRange`).
- **Limits of a hunt** (review of 11/11/2026): a fixed-date window is read for 120 days at most from today (or from its start), even if the last date is further away: UCI is asked one day at a time, and a hunt "until 2099" held up everything else for hours. Filippo chose the number. The limit is in the reading (`resolveWindow`), not in the schema, so a configuration that already exceeds it still loads. For the same reason quiet hours with From equal to To mean "off" (before, they stopped the app forever) without becoming an error, and an empty list of languages means "all". The schema holds only the maximums of 100 cinemas and 20 extra chats per hunt.
- **Price tiers** (`priceTiers`, since 11/11/2026): Webtic gives a price per sector (`getPurchaseTicketsInfo`, `Tickets.Sectors`), The Space one per area (`areaCategories`); 18Tickets none. Since December 2026 the UCI halls have up to four sectors, `SA` Classic, `MA` Classic plus, `PT` Classic premium and `HA` VIP (`UN` is for wheelchairs and has no price), and a showing lists only the sectors of its hall (checked on the 10 halls of Verona on 12/12/2026). The price of a tier is the full one (`PriceType` 1), rounded to the cent because Webtic sends `14.899999999999999`; free tickets (0 €) are dropped. The name of a sector is in its prices (`Prices[].SectorName`): the `SectorName` of the sector is its code. Without a name a sector is `VIP` if the tickets say so, otherwise only the price remains. `PurchaseConfig.Enabled` false on a sector does not mean it is not for sale: in Verona it is false for `SA` and `MA`, whose seats are sold. The areas of The Space are named with the colours of their site ("Blu", "Rosso"), which on our seat map would be painted as something else: those names are dropped. With at least two sellable tiers the seat map colours the free seats by tier (the cheapest stays green) and puts them in the legend, in the PNG of the alerts too; with only one it stays as it was. The three extra colours are chosen with the validator of the `dataviz` skill against the other colours of the seat map, in light and dark; beyond the fourth tier the last one is reused.
- **Reduced prices** (`priceReductions`, since 22/12/2026): only on the page of a showing, for UCI and Webtic. A reduced price is every price above zero and under the full one of its sector: `PriceType` 2 is not enough, because some cinemas (Notorious Curno) sell the child ticket with `PriceType` 1. UCI lists up to 15 prices per sector, some of another tariff: when the full price is `Top Intero WEB`, only the prices that also say `Top` and `WEB` count, unless there are none. The words of the sale (`Top`, `WEB`, `CLAS`, `PLUS`, `VIP`) are cut from the name. The same reduction in several sectors gives its lowest price, with "from". Of 28 Webtic cinemas read on 22/12, 13 publish reduced prices.
- **Where a price shows**: the list of showings gives the lowest full price, with "from" only if the hall has more than one; the preview and the page of the showing list the tiers, or the single price. Until v2026.12.2 the preview hid a single price, so the Webtic cinemas, which mostly have one tier, seemed to have none.
- **Length of the film** (`durationMinutes`): every circuit gives it, 18Tickets only when it is in the title. The total with the ads comes from `endsAt`, which two circuits give. The Space publishes the end of the showing: 35 minutes after the film in most cases, 20 to 45 in the others; that the difference is the ads is a deduction. UCI writes in the description of the film how many minutes after the start it begins: all the 28 films read on 22/12/2026 had it, 25 minutes for 23 of them and 15 for 5. When the showings of a day differ, the page gives the shortest and the longest.
- **Taken seats**: the occupancy lists only the taken seats. `ACQUISTO` is sold, `BLOCCATO` is in
  someone's basket and frees up in a few minutes: it counts as taken, otherwise the alerts for
  freed seats oscillate.
- **Sellable seats**: `SeatType` among the sellable ones (default `STANDARD`) and a sector other than
  `UN`, which is the one for disabled people. The `HA` sector (VIP in the XL and 2D halls of Verona) is sellable.
  `RISERVATO` is not sold.
- **Seat map that cannot be drawn**: a Webtic seat map with no seats, or with `Row` or `Column` outside 0-1000, is a format error and does not reach the drawing; before, it produced an SVG with height `-Infinity` or a PNG that failed inside the sending of the alert.
- **Axis of the hall**: the lowest `Row` is the row closest to the screen (row A = `Row` 2 in all
  the halls seen). Two seats are together if they have the same `Row` and consecutive `Column`s.
- **Row and number are not in the id**: the id of a seat is `H/9` only in UCI and Webtic; in The Space it is
  `A22` and in 18Tickets `fila_colonna`. Whoever has to show or choose a seat uses `rowLabel` and
  `number`: the seat groups carry their `numbers`, and the seat map writes `data-row` and
  `data-number` on every seat for the choice of the zone. Before, "Best seats" gave only the row in the
  The Space and 18Tickets cinemas, and a click on the seat map wrote a wrong zone. From the review
  of 11/11/2026.
- **Seat numbers**: they do not always follow the position. At Campi Bisenzio row A starts from
  `A/20` on the lowest column. Centrality is computed on the columns; the manual touch-up of the
  zone uses the numbers, because those are what you read in the hall.
- **Formats**: the names in the programme (`XL - INFINITY VISION`, `2D - INFINITY VISION`) and those
  of the cinemas (`XL`, `2D`) are aligned with `normalizeFormat`. The part after the hyphen is
  an **edition** (`formatEdition`, today only `INFINITY VISION`): a format of the hunt
  matches the group (`XL`), the full name or the edition. So "XL" also takes the XL
  Infinity Vision, and "INFINITY VISION" takes all the Infinity Vision halls but not the normal XL.
- **Distance**: the coordinates of the cinemas come from `/theatres` of UCI (`latitude`/`longitude`,
  strings); 0 or missing values mean "no coordinates" and go to the end of the order. The
  browser position (`navigator.geolocation`) exists only in a secure context, so the
  "Use my position" button appears only over HTTPS.
- **UCI login**: Cloudflare and captcha. The app does not log in and does not buy: it reads only public data.

## Films merged in the search

- **Closed list, no distance between titles** (`src/movie-groups.ts`): a film key is the title without a final parenthesis (unless it holds a number or a word like part, vol, live, remake), without a final ` - wording` segment, without a bare format at the end (`3d`, `4k`, `Atmos`, `Sala Imax`, `V.M.14`) and without a leading `Premiere -`, `Atmos -`, `Energia -`. Language and event words (`It`, `Talk`, `Evento`) count only in parentheses or after a dash: `Stop It` and `Pillow Talk` are films. A bare year is never removed (`Blade Runner 2049`); a year in parentheses splits the group when there are two different ones. `&` counts as `e`; `O.V.` at the end goes also without a dash. `Vos`, `Energia` and `Talk Imax` at the start without a dash are removed only when the rest is a title of the catalogue (of that cinema, on its page): `Energia Doomsday` joins `Doomsday`, `Energia The Hunger Games: Sunrise` stays.
- **A title cut by the cinema joins its whole title** only when the catalogue has it: the cut key (at least 3 words and 12 letters) must stop in the middle of a word, every longer title that starts with it must be the same film (each the start of the next), and what is missing must hold no number and no word like part or vol. It stops at the first whole title: `L'Alba Sulla M` joins `L'Alba Sulla Mietitura`, not `Mietitura - E`. A cut `Infinity` (`Infi`) is removed only when the rest is a title of the catalogue. `Alien` and `Aliens` stay apart. On the page of a cinema the whole title must be in that cinema.
- **The group has the slug of one of its versions** (the one equal to the plain title, else the shortest), so every old link works: `/theatres?movie=` takes the slug of any version. Nothing is saved: the groups are computed from the catalogue at each search.
- **Also on the pages of a cinema**: the page of a cinema has one card per film and `/theatres/<slug>/movies/<film>` shows the showings of every version in that cinema, with the name of the version on each row when there is more than one; there the groups are computed on the films of that cinema only. The link to a showing carries the slug of its own version, which UCI needs for the Buy link.
- **Checked on the real catalogue**: `tests/fixtures/catalog/` holds the 786 titles of 12/11/2026 (UCI, Webtic, 18Tickets, The Space) and the 77 merged groups (567 films), each checked by hand. A new rule must leave that list right and add its pair to `tests/movie-groups.test.ts`.
- **UCI is asked for the cinemas of a film only for its own films**: a group can have 30 versions and each would be a request.

## Webtic cinemas

- **The address of the UCI backend** (since 31/12/2026): until then it had the prefix `myuci---`, a tag of Google Cloud Run that points to one release of the service. UCI removed it with the new site, and every call answered 404; the address without the prefix is the service itself, with the same answers. On that day 128 showings out of 128 in Verona, over three days, were the same as in the new site (`/api/quick-booking/programming`), and the purchase links still opened.
- **One path for Webtic seats**: the UCI `LocalId`s are Webtic `LocalId`s, and the UCI cinemas read showing, prices, seat map and occupancy from `secure.webtic.it` like the other Webtic cinemas; only their programme comes from the UCI backend. Until 11/12/2026 they went through UCI's own Webtic proxy (`uci-website-webtic-proxy-…run.app/Api2`), which since 12/12/2026 answers 401 to every call: the UCI site now asks for a login, also as a guest, on `login.ucicinemas.it`, behind a Cloudflare JavaScript challenge, and the app does not log in. The other cinemas have slug `webtic-<LocalId>`. In the round they are sorted by slug, in the showing page by `LocalId`.
- **Same data as the proxy**: the direct seat map matched the proxy's seat by seat (Verona, hall 2, on 17/10/2026, and on 12/12/2026 against the last map saved from the proxy), so row axis, sellable seats, `BLOCCATO` and the hall keys did not change, and the seat maps already saved in `screens/` stay valid. `Day` too is the cinema day: the 00:10 showing of the 16th is in day 15.
- **Which venues are cinemas**: Webtic does not say. The list of titles per venue of `getLocalsTitles` stopped in 2024 (4 Notorious out of 9 are missing), and among the 1171 venues there are theatres, discos and water parks. The candidates are the venues with non-theatrical titles in that list plus those with a cinema-like name, minus UCI and TEST: about 400. Once a week the watcher asks for the programme of each, in the background and one request at a time, and keeps those with films. It takes 20-30 minutes, because closed venues answer after 12 seconds. The result is in `/data/webtic-venues.json`; if the check fails or finds nothing the previous list stays and it retries after an hour. Filippo's choice of 17/10/2026.
- **The check has its own HTTP client**: queue and backoff separate from those of the hunts, so a slow venue does not stop the rounds and an error of a hunt does not truncate the check. Timeout of 30 seconds (closed venues answer at 12) and no backoff: a venue that times out is skipped, a network error or a 5xx stops the check, which would otherwise save a truncated list for a week. `close()` interrupts it and saves nothing.
- **Search and Webtic films**: in the search the films of a Webtic cinema come from the weekly check, and are updated (in memory only) every time the round of a hunt reads the programme of that cinema. A film released during the week in a cinema that no hunt follows therefore appears only at the next check. Filippo's choice of 17/10/2026: a daily re-read of all the cinemas is not needed, because the hunts already read the real programme at every round.
- **Webtic titles**: a film has one title per version ("(Lingua Orig) Avengers: Doomsday", "Avengers: Doomsday Infinity Vision", "Dune - Parte Tre Anteprima"). The slug is derived from the title without the tags in brackets, without "Anteprima" and without the edition, so it matches the UCI one and a hunt by slug holds for both circuits. "Infinity Vision" becomes the format `2D - INFINITY VISION`. The language comes from the `LANGUAGE` property (`EN` becomes `ENG` as in UCI; without the property it is `ITA`).
- **Coordinates**: 179 candidate venues out of 409 have coordinates at 0, including 5 Notorious, and sit at the end of the order by distance (Filippo's choice of 17/10/2026). The region is derived from the province abbreviation (`src/regions.ts`).

## The Space cinemas

- **Keys**: cinema `space-<cinemaId>`, showing `space-<cinemaId>-<sessionId>`, hall `space-<cinemaId>-<slug of the hall name>` (for example `space-1028-sala-7`). The prefix avoids the clash with the Webtic `LocalId`s, which have similar numbers.
- **Guest token**: it must be requested from `/auth/token` and sent back with **all** the cookies of the response. The token is valid only on the server that issued it, and `__cflb` is the Cloudflare cookie that keeps requests on that server: without it, the programme sometimes answers 401 and the seats always do (verified on 20/10/2026). It is renewed after 11 hours or at the first 401; two simultaneous requests wait for the same renewal.
- **Row axis**: `seatRows` arrives in the order of the hall, row A first and screen at the top, as on the site (verified by eye on 19/10/2026). `rowIndex` is not needed: row A has 15 in one hall and 10 in another. The row is the position in the list plus one, the column the position in the row plus one.
- **Seat states**: 0 free; 1, 9 and 11 sold; 4, 8 and 10 in someone's basket, which counts as taken like Webtic's `BLOCCATO`; 3 wheelchair and 7 companion go in the `UN` sector and are not sellable; 12 is not a seat and is skipped; the others are `RISERVATO`. The "from" price is the minimum of the areas that have `STANDARD` seats.
- **Cinema day**: the showings after midnight (`isMidnightSession`) are already in the group of the day before, as in UCI.
- **Time of the showing**: the seat map does not carry it. The circuit takes it from the programme read by the round or, if the showing is not known, re-reads the programme of the cinema; a showing that is no longer there gives "Seat map not available".
- **Region**: from the province abbreviation at the end of `<address>`; 6 cinemas out of 35 have only the postal code, and then the region comes from the first two digits of the postal code, which indicate the province of the county town (`regionOfPostalCode`).
- **List of cinemas**: a weekly check reads the 35 cinemas and their pages and saves `/data/space-venues.json`; if it fails the previous list stays and it retries after an hour. One programme request per cinema per round gives all the days.
- **Cloudflare**: from the home server the requests go through (test from the container on 19/10/2026).

## 18Tickets cinemas

- **Keys**: cinema `t18-<labels of the domain joined by ->` (for example `t18-nuovoolimpia-ccroma`), screening `<slug of the cinema>-<uuid>`, hall `<slug of the cinema>-<uuid of the hall>`. The domain of a cinema is derived from the saved list or from Settings, not from the slug, because a label can contain a hyphen.
- **Request limit**: 18Tickets answers 429 after about 6 HTML pages in 30 seconds from the same operator (`ccroma`, `ccgenova`…: the label before `18tickets.it`), for about a minute, without `Retry-After`. The JSON `/seats` calls do not count: 150 in a row go through. Measured on 20/10/2026; one page every 10 seconds per operator got 10 out of 10 through, and is half the limit. After a 429 the operator waits a minute. A cinema costs one page per round (the home); the film page stays in cache for 24 hours and the seat map for 7 days in `screens/`.
- **List of cinemas**: the 65 domains of the census of 19/10/2026 in `src/circuits/t18-hosts.ts`, plus those in Settings (Other 18Tickets cinemas) and those found in the group pages. A domain is a group if its home has more venues or at least two links to cinemas under it, or if it redirects to `/select_cinema`. The check is weekly, and restarts at once if a never-checked domain appears in Settings; a domain that answers 429, 5xx, times out or has a network error is retried once at the end of the queue, and a cinema that does not answer even then keeps the data from the time before. Saved in `/data/t18-venues.json`, without coordinates: at the end of the order by distance (Filippo's choice of 19/10/2026). On 20/10/2026 the check found 82 cinemas out of 92 domains in 7 minutes; 20 without a region, almost all arenas and Lab80 venues without a programme, whose home has no address.
- **Anomalous pages**: a numeric entity outside Unicode (`&#x110000;`) stays as written, instead of making the whole cinema page fail; the title and venue regexes have a character limit, because without a limit a 400 KB page of unclosed tags stopped the process for 5 seconds (measured on 11/11/2026).
- **Cinema day**: the screenings are under the heading of the day of the home, which is the cinema day; the real time comes from `data-time` (milliseconds), converted to Europe/Rome.
- **Format and language**: the format comes from the label or the title (3D, IMAX, 4DX; INFINITY VISION is an edition of 2D). The language is `VO` if the label says INGLESE or LINGUA ORIGINALE, if the title carries "V.O." or "V.O.S.", or if "Lingua:" is not Italian; the label counts more than the field, which sometimes says "Italiano" even for the English version. The duration "(1H50')" is removed from the title and becomes `durationMinutes`.
- **Seat map and seats**: the seat map id `g_<fila>_<colonna>` matches `{x: colonna, y: fila}` of the taken seats (105 out of 105 in the test hall). Rows grow from the screen (row A = 2). `userhide` seats do not exist for sale (outside the `total`), but one can still come in a held list: on 12/12/2026 a hidden seat of Andromeda Sala 2 was in `preemption`. A taken seat missing from the stored seat map makes the circuit read the map again; the ones missing from the fresh map too are remembered per hall until a restart, otherwise the map would be read at every round. Visible `special` seats are `RISERVATO`. `bought` is sold; `locked`, `reserved`, `quarantined`, `preemption` and `mine` count as taken. No price: `priceFrom` stays empty.
- **Hall of a screening**: the home does not say; it comes from `data-theater` in the film page, read only when the seat map is needed.
- **Address from `/impressum`**: when the home page of a cinema has no map link, the weekly check reads `/impressum` of the same host (one more page, only for those cinemas) and takes the address of the entry with the same name as the cinema. The first block of that page is the company that runs the cinemas, not a cinema: it is skipped because it has no name before the address.

## Alerts

- **An alert is not lost**: if no main destination takes it, or there is none, the state of the hunt
  does not advance and the same events come up again at the next round. One main destination is enough
  (Filippo's choice of 22/12/2026): with "all of them" a wrong address would repeat the alert to the
  others at every round.
- **Names of the destinations** (`src/destinations.ts`, since v2026.12.5): they are in `destinations.json`
  and not in `config.json`, whose version would have had to change, making the return to an older app
  impossible. The price is that an exported configuration does not carry them. The key is `addressId`, so
  an address changed by one character is a new destination. Names are always computed on all the known
  addresses (main and extra, also from variables), or the same one would be `Telegram` on one page and
  `Telegram 2` on another; when a change would shift a name nobody chose, that name is saved as it was seen.
- **A destination that does not receive** is in `notReceiving` of `state.json`, with the first failure and
  the last reason, already without secrets. Only the text counts, not the seat maps. A failure in writing it
  goes to the log and stops there: raised, it would make a delivered alert start again.
- **Alerts on the device** (`src/web-push.ts`, `src/devices.ts`, since v2026.12.5): Web Push written with the
  `crypto` of Node, as in Stocknock, without a library: a message is one ECDH, two HKDF and one AES-GCM, and
  the test checks it against the example of RFC 8291.
  - Devices and key are in `destinations.json`, and everything that writes it goes through one queue: two
    savings at the same time lost the key, and with it every subscription.
  - A device is a main destination everywhere (`hasDestination`, `deliveryOf`): with a phone alone the alert
    would otherwise start again at every round.
  - The tickets stay out: the push has text only, and the card carries the entry code.
  - The worker carries its own icons: `build-css.mjs` writes them in `sw.js` as `data:`. A browser shows an
    alert only after its icons have loaded or failed, and Chromium waits for them up to 90 seconds, so a
    phone that did not reach the app showed it late. A device takes the new worker when a page is opened on it.
  - The icon of an alert is blank on purpose (`blank-192.png`): Android already puts on the left the icon of the
    app, or of the browser, and ours on the right was a second one. Without `icon`, Chromium draws there a
    circle with the first letter of the address. Tried with Stocknock on a Galaxy S25 Ultra on 24/12/2026.
  - `isLost` in `notReceiving` separates a subscription that is over (404 or 410), which the page renews by
    itself, from a service that does not answer. The page takes the warning away only after a renewal.
  - Adding a device with the name of one that is lost takes its place: on an iPhone the app removed and
    added again to the Home Screen has a new storage, and nothing else says it is the same phone.
- **Accepted risk of a duplicate**: Apprise tries again twice after an error. If the
  response was lost after sending, the message arrives twice. It is rare and less serious than a
  lost alert.
- **Apprise, inside the image** (Filippo's choice of 22/12/2026, instead of the Telegram bot): the
  2.4.0 of PyPI, pinned with its hashes in `requirements.txt`, because the package of Alpine 3.25 is the
  2.2.0. One process per destination, so that each has its own result and gets only its own address.
  The bot went away with it, and with it the buttons that changed a hunt from the chat: Apprise only
  sends.
- **Text first, seat maps after, in two calls**: in a single call a service that refuses an attachment
  loses the text too (ntfy without attachments, a size limit). For the same reason the seat maps have no
  caption. A failure of the seat maps alone does not send the alert again.
- **How Apprise treats the text** (measured on 2.4.0): it is sent as HTML and Apprise converts it for the
  services that take only plain text. Outside Telegram a line break of an HTML text is dropped, so
  `src/apprise.ts` writes `<br>`. For Telegram every line break counts twice against the 4096
  characters before the split: `telegramLength` in `src/notify.ts` counts the same way, or a text just
  under the limit would arrive in two messages.
- **Links** (`src/notify.ts`): a message has two texts. The one for Telegram uses `<a href>`, since a list
  of seven addresses hid the news (Filippo, 22/12/2026); the plain text conversion of Apprise drops the
  address of an `<a>`, so the other services get it in full. Measured on the Bot API on 22/12/2026:
  Telegram keeps the link of an IP, of `.local` and of a domain, and drops `localhost` and names without dots.
- **Addresses that read a file are refused** (`addressProblem`): `template`, `keyfile`, `subfile`,
  `pgppub` and `pgpprv` would let whoever reaches the port send `/data/config.json` to a service of
  their choice. Apprise also splits the parameters on `;` and ignores `+` and spaces in their names, so
  the names are cleaned before the comparison. In the services where `template` is an id (SendGrid,
  OneSignal…) the address is refused too: accepted.
- **Cancelled**: only for a future showing absent for 2 rounds from a day read with at least
  one showing. If the last showing of a day disappears, the day returns empty and the
  cancellation is not seen: it is the price for not mistaking an empty UCI response for a
  mass cancellation.
- **New days in silence**: in a hunt already started, the showings of a day checked for
  the first time ("next N days" window that advances, cinema added) are recorded without
  alerting. A day counts as checked as soon as UCI answers, **even if it is empty**: so the
  showings that come out on a day already in the window alert. It is the case the app exists for.
- **Alert for a failed read after 30 minutes**: a single UCI 502 puts the host on pause
  (30 s backoff) and, since the programme is requested one day at a time on the same queue,
  makes all the following days fail ("paused after repeated errors") and also the hunts that run
  right after: on 27/10/2026 two hunts alerted for an isolated 502. For this reason the HTTP client
  retries once after 2 s on 502, 503 and 504 (without `Retry-After`) and on network errors, before
  the pause; and the alert goes out only if the hunt has had errors for at least 30 minutes in a row
  (`errorSince` in the state, reset by a round without errors), always at most one a day.
  The weekly check of the Webtic cinemas does not retry: at the first error it stops as before.
  Filippo's choice of 27/10/2026.
- **After sending, the state advances anyway**: if the alert went out and then the write of the trend
  or of the log fails (disk full, permissions), the hunt keeps the new state and the round is reported
  with the error; before, it went back to the old state and resent the same alert at every round. For the
  same reason a storage or cleanup error is logged and the rounds start anyway,
  the periodic re-read does not recreate a vanished `config.json` (the configuration in memory stays: the
  default file is created only at startup), and at shutdown the round stops between one hunt and the next.
  From the review of 11/11/2026.
- **Waits with a cap** (review of 11/11/2026): a `Retry-After` from UCI, Webtic or The Space does not put the host on pause beyond the 30 minutes of the backoff (before, a huge value stopped it until restart). A call to Apprise ends after 70 seconds at most.
- **One operation at a time**: rounds, Refresh now, Mute for 24 h, Bought and confirmation of films go
  through a single mutex in the watcher; the scheduler lives in `watcher.ts` and not in a module of its own.

## Performance

- **Film page over 12 showings**: "Show all" lists them, but the seats are read only for the first 12, because every showing is a seat map request queued one at a time; the others have "Preview", which reads it on click (`GET /showings/<chiave>/preview`). At an 18Tickets cinema every showing has it: with one page every 10 seconds per operator, the list waited 70 seconds and more for its seat maps (measured on 22/12/2026 at Cinema Barberini, 12 showings).
- **Filters by format and language**: `format` and `lang` in the address of the page of a cinema and of a film in a cinema. The choices are the values on the programme read, and a value that is not there is ignored. They reuse the match of the hunts (`hasFormat`, `hasLanguage` in `src/uci.ts`), so an edition such as Infinity Vision counts as a format. They ask for no extra request.
- **Today's showings already started** (`src/day-programme.ts`): no circuit keeps them for long. Measured on 22/12/2026: UCI takes a showing away 21-41 minutes after its start, Webtic 21-27, The Space from 27 to over 37, 18Tickets about 5 (one showing), and none does it before the start. At 20:10, over 9 cinemas, 153 of the 157 showings started that day were gone, and the seat map of the ones gone answered on no circuit. So the app keeps today's programme in `day-programme.json`: every read of a programme updates it, and at the first round after the quiet hours each cinema not read yet is read once, among the favourites (`settings.favouriteTheatres`), those of the active hunts and those opened in the last 30 days (`OPENED_DAYS`, Filippo's choice). A cinema that does not answer is tried again after 10 minutes (`DAY_RETRY_MS`): on 23/12/2026 at 03:24 Webtic failed for every cinema. A showing that disappears stays only if its time has passed; before that it is a cancelled one. One cancelled between the last read and its start therefore shows as started: known and accepted. The joined programme is only what the pages get (`services.programming`); the rounds see the plain answer of the circuit, or Cancelled and Moved would be wrong. `daysInOneRead` says that a circuit gives every day in one answer, so a round takes today too without another request.
- **Programme of a cinema**: the page of a cinema rereads it on opening and with Refresh now, at most once every 30 seconds for each cinema (`MANUAL_REFRESH_MS`); the other pages keep it for 10 minutes. The page waits for the reread (Filippo's choice, 12/11/2026): the request goes in the same per-host queue as the hunts, so it waits behind a round in progress. `fresh` also reaches the circuit, because 18Tickets keeps the home page of a cinema for one minute underneath. A failed reread leaves the programme already read, and the page says so with the time of that read.
- **resvg on Windows is slow with text**: the Verona seat map is drawn in about 800 ms on
  Windows and in about 50 ms on Linux Alpine (measured on 16/10/2026). The cost is in the layout
  of the texts, not in the pixels or in loading the fonts. The 500 ms test holds only on Linux; on
  Windows it is skipped. For the same reason the Vitest limit is 15 s: with all the files in
  parallel the tests that draw seat maps on Windows exceed the default 5 s.
- **Width of the seat maps**: the ones of the alerts are drawn at 1280 px (`PICTURE_WIDTH`), the side
  that Telegram keeps for photos.

## Browser and security

- **Tickets** (since 12/11/2026, details in [tickets.md](tickets.md)): the text of the UCI PDF is read with `node:zlib` alone, with limits on size, streams and inflated text, so no PDF library entered the dependencies; the only new one is `qrcode-generator` (MIT, no dependencies), to draw the QR code on the card. The QR code on a UCI ticket carries the `Sigillo Fiscale` and nothing else: checked on a real order by decoding the three QR codes, so the app never decodes an image. The Google Wallet pass is created with the REST API at the click and the link carries only its id: the whole pass in the link was 2080 characters, over the 1800 Google gives as safe. The link to Google is a `GET` opened in a new tab, not a form: the CSP has `form-action 'self'`, which in Chromium also stops the redirect that follows a form. Filippo's choices of 12/11/2026: tickets deleted 7 days after the showing, no switch for the page (the password is the one of the whole app), upload limit 10 MB on `POST /tickets/read` only. The real order and its entry codes never enter the repository: the tests build a PDF with made-up values (`tests/support/ticket-pdf.ts`) and `tests/web-tickets.test.ts` fails if a real code or another order number appears.
- **Style of the pages** (since 12/11/2026): what repeats lives in `src/web/components.tsx` and the pages use it, they do not write the classes again: `TextLink` and `textLinkClass` for underlined links, `Rows` for lists with a line between rows, `tileClass` and `linkTileClass` for bordered tiles, `displayClass` and `SectionTitle` for titles in the display font, `Stat` for a number with its label, `Chips` for a row of labels, `Segments` for a choice among a few, `Pill` for a checkbox or a radio, `Disclosure` for a closed section that shows its value, `MoreMenu` for the actions used less, `SaveBar` for the Save that stays in sight. Colours (since 23/12/2026): red (`primary`) only on the main action of a page, yellow (`gold`) only for good seats; links, filters and selections are neutral. Radii: `rounded-xl` for containers, `rounded-lg` for controls and inner boxes, `rounded-md` for small pieces, `rounded-full` for labels. The seat map on a page is the compact one, without the title the page already has; the Telegram photo keeps it. `tests/web-style.test.ts` fails if a page writes one of those classes by hand.
- **Pages of a hunt** (since 23/12/2026): `/hunts/<id>` shows the state and has no fields, `/hunts/<id>/edit` is the form; before, one page held both, 532 fields and 8 screens on a phone. Whether a hunt is on is not in the form any more: Pause and Resume do it, so saving never turns a paused hunt back on. Resume ends the mute too, because it is one word for both. The form shows only the fields of the chosen way (film, dates) with CSS `:has()`, and keeps the others in the page so that switching back loses nothing. A closed section always says its value. The cinemas are chosen from favourites, the 5 nearest, the ones within the radius and the regions; the box that filters them (`src/web/public/theatre-picker.js`) matches the start of the words of name and town.
- **One search for cinemas and films** (since 23/12/2026): the Cinemas page has one box and `/search` answers `301` to it. A single film found with no cinema opens at once on its cinemas. With a search or a chosen film the page is passed as `from`, so Back from a cinema returns to it.
- **Names of the cinemas** (`src/theatre-names.ts`, since 23/12/2026): Webtic writes 276 names out of 317 all in capitals, 18Tickets 2 out of 89. `readableName` rewrites only those, with prepositions in lowercase and a closed list of acronyms (`ACRONYMS`), Roman numerals and words that start with a digit kept as written; a name already mixed is left alone. It also runs when the saved lists are loaded, so it does not wait for the weekly check. The slug, and with it the hunts, does not depend on the name. Articles keep the capital, or `LA SPEZIA` would become `la Spezia`. All 278 were reread one by one.
- **Rounds and events counted apart in the log** (since 23/12/2026): a round every 5 minutes for each hunt filled the 500 lines of `events.jsonl` in about two days and pushed the events out. The file is the same, with 500 lines for each group (`src/events.ts`). A failed round (`error`) counts among the rounds, so a long fault does not delete the events, but the page shows it with them.
- **Settings** (since 23/12/2026): five groups in one form, because Save covers them all; theme, language, export and import act at once, so they are outside the form, after the Save bar. The save reads the current config when it runs (`saveConfig` with a function), so a hunt paused meanwhile stays paused.
- **Seat map on the pages** (since 23/12/2026): `HallPair` draws it without title and legend (`compact`), and the legend is HTML, so on a phone the map scrolls sideways with seats of 32 px and the legend stays in place; the preview in a list shrinks to fit instead, because it is a glance. In the picture of an alert the columns of the legend are as wide as the longest text. With more than one price "Free" shows every colour a free seat can have.
- **Name of a hunt**: optional. Left empty it is written once, when saving, from the film and the cinema (`src/web/parts/hunt-name.ts`), and from then on it is a name like any other: it does not follow later changes.
- **Language of the web UI** (since 12/11/2026): English and Italian, texts in `src/i18n/` (`en.ts` is the source). The language is the browser's, or the one chosen in Settings, Appearance, saved in the `language` cookie (one year, `SameSite=Strict`, `Secure` only if the page arrived over https, otherwise on `http://IP` it would not be saved). Hono's `languageDetector` is used with `order: ["cookie", "header"]` and `caches: false`: its defaults also read `?lng=` from the address and write an always-`Secure` cookie. The language of the request lives in an `AsyncLocalStorage` (`src/web/i18n.ts`) and not in a parameter passed to every component: the pages read `copy` and the formats from there. Outside a request English applies, so a text read at startup would stay English for everyone: for this reason outside a function `localized(...)` is used, and `tests/i18n.test.ts` checks it. The time stays Rome's and the currency the euro in both languages. The config schema produces keys (`integerFrom|1|10`), translated by `issueLines` where the error is shown. Messages, log and errors follow instead `settings.language` (Settings, Language of the messages; config v5): whoever receives them has no browser, and a "Send to Telegram now" pressed from an English browser must stay in the language of the chat. The watcher applies it at every read or write of the config (`setMessageLocale`), and it is one per process. The migration from v4 sets `it`, so the messages of those who update do not change; a new config starts from `en`. Before the config is read English applies. The bot command is `/refresh` in both languages; `/aggiorna` no longer answers (Filippo's choice of 11/11/2026).
- **The container starts as root and drops to `PUID:PGID`** (since v2026.10.13), like the standard Unraid images (linuxserver, binhex). With a fixed `USER 99:100`, the data folder created by Docker belongs to root and the app cannot write to it, and whoever installs from Community Apps runs no script beforehand. After `su-exec` node has no capabilities, so the app stays locked down as before. `--cap-drop=ALL` became optional, together with `--user`, because without SETUID and SETGID the entrypoint cannot change user: in that case it stops with a message explaining what to do. Filippo's choice of 21/10/2026.

- **Access** (since v2026.12.5, use in [operations.md](operations.md#access)): the password is mandatory and is created by the first person who opens the app, with no code to copy from the log. Filippo's choices of 24/12/2026: before, an empty `UI_PASSWORD` meant no password at all. `access.json` holds the `scrypt` fingerprint of the password, the passkeys and a random `generation`.
  - **`/setup` opens only while the file does not exist.** A file that is there but gives no usable password (cut, empty, `null`, passkeys only) closes the access instead of opening it again, and the log gives the command of recovery.
  - **Every change goes through one queue** that rereads, checks and writes: of two passwords created together the first wins, and a passkey deleted during a sign-in with it does not come back.
  - **The session is tied to what was read while checking**, not to what is on disk when the cookie is written: signing in with the old password while it is being changed gives a session that is already closed. The cookie carries the expiry and a signed fingerprint of password and `generation`, which changes with the password and with a deleted passkey. Adding a passkey does not change it.
  - **`SameSite=Lax`**, not `Strict`: with `Strict` a link opened from an alert arrived without the session. The `POST` stay protected by Hono's `csrf()`.
  - **The attempt is counted before the check**, so many passwords sent together do not all get through. The count belongs to an address and to the current password: after a recovery the new one works at once.
  - **The challenges of the passkeys are not kept in memory**: the cookie carries them signed, with purpose and expiry. A list in memory with a limit let anyone who reached the port push out the challenge of who was signing in. Only the ones already used are remembered, until they expire.
  - **`Secure` follows the `Origin` of the form** when there is one: with the public URL on https and the same name opened over http, a cookie marked `Secure` was thrown away and the sign-in went round in circles.
  - **Before the password exists** the app answers only if the name in the address is an IP, `localhost`, a name without dots, `.local`, `.lan`, `.internal`, `.home.arpa` or the host of the public URL; the others get 403. It guards against DNS rebinding: a site opened from a home browser that gets itself resolved to the IP of the app would create the password in its place. Afterwards the check is not needed, because the cookie does not go to another name.
  - `reset-password.js` rewrites the file and rereads it after a second, up to five times, because the app may be writing the old one at that moment. `docker exec` enters as root, so the script first takes `PUID` and `PGID`, with the defaults of the entrypoint: the owner of `/data` is not enough, because on NFS the `chown` can fail.
  - With `TRUST_PROXY` the IP is the last value of `X-Forwarded-For`, the one the proxy adds; the first is written by the client.
  - `/api/status` without access gives the totals and an empty `hunts` list.
- **The home and the page of a hunt reload by themselves** (since v2026.12.5), 45 seconds after the next round of the active hunts they show: a round starts at the first tick after its time, up to 30 seconds later, and has to end. Never before a minute, at the end of the quiet hours when the round falls inside them, and never without active hunts (`nextRoundAt` in `src/watcher-rules.ts`, `reloadDelay` in `src/web/parts/reload.ts`).
  - The delay is computed by the server, the browser only waits: with a menu, a seat map, a confirmation or the list of the archived hunts open, a field in use or the tab hidden, it reloads when they are over. A tap on a link stops it for a minute: a showing takes seconds to open, and the reload would cancel it.
  - It compares the clock every second instead of using one long timer, which stops while the phone sleeps.
  - It asks for `/health` first: during an update of the container the page would become the error of the browser, which does not come back by itself.
  - The address is cleaned of `saved` and `sent` before reloading, or «Hunt saved.» would appear again.
- **Styles and scripts** (since v2026.12.5) have the fingerprint of their content in the address: before they stayed in the browser for an hour, and after an update the pages used the old ones. The fingerprints are computed at start from the files of the image.

- **Entrypoint and file ownership**: the `chown` also runs when the data folder already belongs to `PUID:PGID` but inside there is a file of someone else's (a backup restored as root left `config.json` not writable), and it uses `-h`, so a link inside `/data` does not change the owner of a file outside. `PUID=0` starts but warns in the log.

- **Back**: a page opened from another receives `from` (path and query of the one that opened it) and its Back returns there; without `from` the fixed parent stays (cinema, cinema card, home), and a showing with a valid `hunt` goes back to `/hunts/<id>#showings`. `from` is valid only if it is a local path (`localPath` in `src/web/parts/navigation.ts`: starts with `/`, no `//`, `\` or control characters, at most 1000 characters), so no link takes you out. Filippo's request of 20/10/2026.

- **`Referrer-Policy: same-origin`, not `no-referrer`**: with `no-referrer` Chrome and Edge send
  `Origin: null` on every POST. On `http://IP` (insecure context) they do not even send
  `Sec-Fetch-Site`, so Hono's CSRF rejects all the forms with "Forbidden". On HTTPS and on
  localhost `Sec-Fetch-Site` arrives and the problem is not seen: for this reason the e2e must also be run
  on the LAN IP (`node scripts/e2e-ui.mjs http://<IP>:<porta>`). Found on 16/10/2026 at the first
  installation.
- **e2e and Webtic cinemas**: the hunt on Notorious Merlata (`webtic-5779`) of the e2e serves the list
  of Webtic cinemas. On a new data folder it arrives only at the end of the first check, about half an hour;
  before that the "cinema nel form" check fails with "elenco dei cinema non pronto".

## Tools

- **README badges from third-party services**: the image pulls come from ipitio/backage (it indexes
  those who star its repo; if after a day it is missing, `PilaScat` is added to its
  `owners.txt` with a PR), the size from ghcr-badge.egpl.dev. The Platforms badge is a fixed
  one: it must be realigned if those of `release.yml` change.
- **Versions that Dependabot does not see**: Trivy (`version:` in `release.yml`), actionlint and zizmor (images inside a `run:` of `ci.yml`) are pinned by hand and no automatic update proposes them. They are checked at every release. From the review of 11/11/2026.
- **`latest` follows the highest tag**: `release.yml` moves `latest` only if the published tag is the highest among the `v*` of the repo (`sort -V`), so an old tag pushed for recovery does not take back those who follow `latest`.
- **Node security releases do not arrive at once from Dependabot**: the `node` and
  `alpine` images are pinned by digest and the Docker update has a `cooldown` of 7 days, so the new
  digest is proposed a week later. With a Node.js bulletin the digests of the `Dockerfile` are updated
  by hand (`docker buildx imagetools inspect node:24-alpine`) and the image's
  `NODE_VERSION` is checked. Done on 22/10/2026 for 24.22.1. It was not done for the security
  releases 24.22.3 (10/11/2026) and 24.24.0 (7/12/2026): both arrived with the Dependabot digest
  merged on 30/12/2026.
- **`apk upgrade` in the final stage**: the official `alpine` image is rebuilt days after Alpine publishes a fixed package, and in between the pinned digest carries the old one. On 12/12/2026 Trivy stopped the release of v2026.12.1 on seven HIGH advisories (busybox, OpenSSL) already fixed in the Alpine repositories while `alpine:3.24` had no new digest. The tags `v*` cannot be moved or deleted, so v2026.12.1 stays a tag without a Release and the content went out as v2026.12.2. The image still starts from the pinned digest; `apk upgrade` takes only the fixes of the same Alpine branch.
- **Silver badge left incomplete** (Filippo's choice of 25/12/2026): the documents it asks for are there, but two of its mandatory criteria stay Unmet. `access_continuity` wants someone else able to publish a release, and there is one maintainer; `crypto_credential_agility` wants the credentials apart from the settings, and the addresses of the destinations and the key of Google Wallet are in `config.json`. How the answers are kept is in [best-practices.md](best-practices.md).
- **Vitest stays at 4**: with Vitest 5 Stryker 10 does not activate the mutants (all "survived",
  verified on 16/10/2026). Dependabot ignores Vitest 5 until Stryker supports it.
- **Stryker outside Nextcloud**: inside `D:\Nextcloud` the `.stryker-tmp` folder gives `EPERM` on
  locked files, so it is run on a clone outside the synced folder.
- **Mutation runs do not draw the pictures**: `vitest.mutation.config.ts` replaces `svgToPng` with a one-pixel PNG. On Windows resvg takes about 2.3 ms for each text of a hall, 630 ms for a picture with 270 of them (11 ms in the container on Linux): it was 83% of the time of the watcher tests, and with four Stryker processes they got more than twice as slow, so mutants ran out of time before reaching the test that kills them (#85). `npm test` still draws them.
- **File name of `gh attestation download`**: on Linux it is `sha256:<hex>.jsonl`, on Windows
  `sha256-<hex>.jsonl`. `release.yml` picks it up with `sha256?<hex>.jsonl`. Trying it only on Windows
  made the Release job of v2026.10.7 fail (19/10/2026), completed by hand afterwards.
