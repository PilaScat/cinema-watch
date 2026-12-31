# Changelog

Versions follow the `vYYYY.MM.N` format. Each section is written before its tag. Sections up to v2026.10.15 are in Italian, as they were released; the later ones are in English.

## v2026.12.9

- **UCI cinemas are read again.** On 31/12/2026 UCI opened a new site and closed the address the app read: since 00:36 every round ended with "UCI: answer 404". The programme now comes from the address that is still open, with the same showings as the new site.
- **A Google Wallet pass expires when its showing ends**, at the time the ticket moves under Archived in the app. Google moves it to the expired passes within 24 hours; before, it took three to four days from the start. A pass already saved gets the expiry by pressing Add to Google Wallet again.
- **`minimatch` 11.0.25** (development only: ESLint and Stryker use it): the versions before it can be slowed down by a crafted pattern.

## v2026.12.8

- **Node.js 24.24.0** in the image, with the security fixes of 24.22.3 and 24.24.0.
- hono 5.0.4.

## v2026.12.7

- **An alert on a device shows one icon.** Android already puts the icon of cinema-watch, or of the browser, next to the text: the second one, on the right, is gone. To get the change, open the app once on each device that receives alerts.
- **A Google Wallet pass can be saved by more than one person**, such as who bought the ticket and who uses it. How to open the passes to people who are not test accounts is in [docs/tickets.md](docs/tickets.md#passes-for-other-people).

## v2026.12.6

- **Alerts on a device no longer wait for the connection to the app.** The browser loaded their icons from cinema-watch before showing them, so a phone that did not reach it, for example asleep behind a VPN, could show them over a minute late. The icons are now kept on the device. **To get the change, open the app once on each device that receives alerts.**

## v2026.12.5

### Before updating

- **The app now asks to create a password.** The first person who opens it after the update does it; the rounds and the alerts go on meanwhile. Whoever already uses `UI_PASSWORD` changes nothing. With another sign-in in front of the app, such as a proxy, there will be two.
- **If others can reach the app, set `UI_PASSWORD` before updating**: whoever opens it first creates the password, and then sees the saved credentials.
- **`/api/status` without signing in no longer lists the hunts.** The totals, which the Homepage widget reads, remain.
- **To go back to v2026.12.4**, set `UI_PASSWORD` first: that version does not read the password created on the page, and without the variable the app is open. `config.json` does not change.

### New

- **Password from the site**: it is created on the first page and changed in Settings, Access. When it is lost, `docker exec cinema-watch node dist/reset-password.js` gives a new one.
- **Passkeys**, over HTTPS: they are added in Settings, Access, and take the place of the password when signing in.
- **After signing in, the page that was asked opens**: the link of an alert no longer ends on the home.
- **Destinations with a name**, chosen when adding one and changed in Settings: the log, the errors and the confirmation of the tickets use it. Those already saved start with the name of their service.
- **Alerts on the phone or the computer, from the browser**, without Telegram or other services: Add this device in Settings, Destinations. It needs HTTPS and, on an iPhone, the app on the Home Screen. The text arrives, a tap opens the showing. How it works is in [docs/notifications.md](docs/notifications.md#this-device).
- **A warning when a destination does not receive**, on the home, in the hunts and in Settings: since when, why and where to change it. It goes away with the first message that arrives.

### Changes

- **Changing the password or deleting a passkey signs the other devices out.**
- **The export with credentials is always available**, now that the app has a password.
- **Send test is next to each destination** and writes the outcome on its row. The button that tried all of them together is gone.
- **Styles and scripts are new right after an update**, without reloading by hand.
- **The home and the page of a hunt update by themselves** after each round.

### Fixes

- **A link written on purpose can no longer make Back lead to another site.**

## v2026.12.4

The web UI is reorganised, above all for the phone. `config.json` does not change, and the links already sent keep working.

### New

- **Add to the calendar**, on the page of a showing and on every ticket: Google Calendar with the event filled in, or an .ics file. A ticket carries row and seat, never the entry code. How it works is in [docs/calendar.md](docs/calendar.md).
- **Pause a hunt and resume it** from its page. It takes the place of the Active box in the form.
- **The name of a hunt is optional**: left empty, it is written from the film and the cinema.
- **One search for films, cinemas and towns**, in Cinemas. It takes the place of the Search page.

### Changes

- **Four menu entries** instead of six: Hunts, Cinemas, Tickets, Settings, in a bar at the bottom on the phone. The log opens from Hunts and from each hunt; theme and language are in Settings.
- **A hunt has two pages**: its state, with the showings by day and the actions, and the form, which shows only the fields of the choice made and has Save always in sight.
- **Cinemas in compact rows**, with the regions closed. The star works without reloading the page, and is on the page of the cinema too.
- **Names of the cinemas no longer all in capitals**, in the messages too: `CINEMA TEATRO BELLINI MONTAGNANA` is Cinema Teatro Bellini Montagnana.
- **A showing opens its page, and Preview opens the seat map in the list**, in a hunt and in a cinema alike. Today's showings already started are together under Already started.
- **On the phone the seat map scrolls sideways**, with seats large enough to touch.
- **The log keeps the last 500 events and the last 500 rounds apart.** Before, the rounds pushed the events out in about two days. The page shows the events, 50 at a time, by day; the rounds are under the kind Round.
- **Tickets come before the upload**, with the main actions in sight and the others under More.
- **Settings in five groups with an index**, and Save always in sight. A destination has its own Delete, applied at the next Save.
- **Yellow means a good seat, and nothing else.** Red is for the main action; links, filters and selections are neutral, and have more contrast.

### Fixes

- **The legend of the seat map**, in the messages too: long texts no longer overlap, and Free no longer has the colour of a price.
- **Enter in a field of Settings saves.** With a Google Wallet key saved, it used to prepare its deletion, and a second Enter deleted it.
- **Saving a hunt, a zone or the settings no longer undoes a change made meanwhile**, such as a pause.
- **On the days the clocks change**, the start of a ticket and the length of a showing of The Space in that night were one hour off.

## v2026.12.3

### Before updating

- **The Telegram bot is replaced by Apprise.** The token and the chats already saved become destinations on their own at the first start, and the alerts keep arriving in the same chats. The bot only writes now: the buttons Refresh now, Mute for 24 h and Bought and the command `/refresh` are gone. All three are on the page of the hunt, where Open hunt leads.
- **`config.json` moves to version 6.** It migrates on its own and the old file stays next to it as `config.json.bak-v5`. v2026.12.2 and older refuse a version 6 file, and start without the saved tickets: copy the data folder before updating. How to go back is in [docs/operations.md](docs/operations.md#going-back-to-the-previous-version).
- **A token in Settings with the chat in `TELEGRAM_CHAT_ID`, or the opposite, no longer works**: the two are read together from the same place. In that case add `tgram://TOKEN/CHAT` in Settings.
- **`/api/status`**: `telegramConfigured` is now `notificationsConfigured`.

### New

- **Favourite cinemas**: the star on a cinema puts it at the top of the list, under Favourites, and has its programme read every morning.
- **Alerts on over a hundred services**: Telegram, ntfy, Discord, Gotify, Pushover, email and the others of [Apprise](https://github.com/caronc/apprise), even several at once, in Settings or with the variable `APPRISE_URLS`. Every hunt can add its own. How to write an address is in [docs/notifications.md](docs/notifications.md).
- **Send test says what went wrong**, destination by destination.
- **Links instead of buttons**: Buy, Open hall and Open hunt are written at the end of the message, so they work on every service. On Telegram they are words to tap, on the others the address is written in full.
- **Length of the film** in the showings of a film and on the page of a showing. For The Space and UCI also the total with the ads: The Space publishes the end time, UCI says in the description of the film how many minutes after the start it begins. The other circuits do not give it.
- **Today's showings already started stay in the list of a film**, dimmed and marked Started. The circuits take them away, so the app keeps them: every morning it reads once the favourite cinemas, those of the active hunts and those opened in the last 30 days. The seat map opens only as long as the circuit still lists the showing.
- **Filters by format and language** in a cinema and in the showings of a film, with only the values on the programme. They stay when the day changes, in Show all and in Back.
- **A ticket moves under Archived as soon as its showing ends**: after the length of the film and 35 minutes of ads, or three hours after the start when the length is not known. It is still deleted after a week.
- **Reduced prices** on the page of a showing, for UCI and the Webtic cinemas that publish them (Under 12, Over 65, myUCI…).
- **The lowest full price of each showing** in the list of a film, for every circuit that gives it.

### Changes

- The text of an alert arrives before the seat maps, which no longer have a caption: a service that refuses pictures still gets the alert.
- An alert is delivered when one of the main destinations takes it; the ones that failed are in the log.
- Export with credentials and Export without credentials take the place of Export with token and without. Without `UI_PASSWORD` the credentials, the Google Wallet key included, are always left out.

### Fixes

- **The preview of the seat map shows the price also when the hall has only one**, as most Webtic cinemas do (Notorious Rovigo among them). It was hidden.
- **The showings of a film at an 18Tickets cinema open at once.** The page waited for every seat map, one request each 10 seconds: more than a minute with 12 showings. The seat map is now read when it is opened.
- **On the phone a showing takes two lines**: the name of the hall no longer wraps in a narrow column.

### Security

- **`@hono/node-server` 2.1.13**: among its fixes, a malformed `Host` header can no longer change the path of a request.
- **Vite 8.4.4 and `semver` 7.8.6** (development only): the advisory on the Vite development server and the one on the parsing of long version ranges.

### Project

- The image carries Python 3.14 and Apprise 2.4.0, pinned with their hashes: it goes from 165 to 221 MB. Dependabot follows them too.
- **`hono` 5.0.3.** The signature of the session cookie now covers its name too: with `UI_PASSWORD` set, everyone signed in has to sign in again once after the update.
- The image starts from Alpine 3.25. Development tools updated.
- Mutation tests no longer draw the pictures of the halls, and cover `src/webtic.ts` too.

## v2026.12.2

### New

- **Prices of the Webtic cinemas** (Notorious, Cinelandia, Movie Planet and the others): the "from" price of a showing and, when a hall has more than one price, the colours of the tiers on the seat map.

### Fixes

- **The seat maps of the UCI cinemas are back.** Since 12/12/2026 the service the app read them from, UCI's Webtic proxy, answers only to who is signed in on the UCI site. The app now reads seats, occupancy and prices straight from Webtic, as it already did for the other Webtic cinemas; the saved seat maps and the zones of the hunts stay as they are. The UCI halls now have up to four price tiers (Classic, Classic plus, Classic premium, VIP), each with its colour on the seat map.
- **18Tickets seat maps are no longer read at every round** when a seat hidden on the map comes as taken. This happened at Andromeda Roma, where a hidden seat was held back; every extra read counts against the request limit of 18Tickets. Now the map is read again once, and that seat is remembered as off the map.

### Security

- **`minimatch` 11.0.10 and `cross-spawn` 7.1.2** (development only: ESLint and Stryker use them). The `minimatch` versions before 11.0.10 have three advisories, one of them a long pattern that slows the match down; the `cross-spawn` ones before 7.1.1 can run a different command on Windows.
- **The session cookie no longer carries an HMAC of the bare password**, but of a key derived from it with scrypt at startup. With `UI_PASSWORD` set, everyone signed in has to sign in again once after the update.
- **Alpine packages updated in the image**: busybox 1.37.0-r32 and OpenSSL 3.5.10, which fix seven HIGH advisories the `alpine:3.24` base image still carries. The image now runs `apk upgrade` when it is built.

### Project

- Dependencies updated: `hono` 4.13.19 and `@hono/node-server` 2.1.8, the development tools and the GitHub Actions. The image scan of the release uses Trivy 0.77.0, the workflow check zizmor 1.33.1.
- Targeted tests on Webtic after the mutation run of 13/12: `webtic.ts` from 90.09% to 94.59%, `webtic-direct.ts` from 85.67% to 94.63%.

## v2026.12.1

Not released: the image scan stopped on the Alpine advisories above, so no image and no Release were published. Everything is in v2026.12.2.

## v2026.11.3

### Fixes

- **More versions of a film go together in the search.** A title cut by the cinema (`George Michael: The Fa`, `Hunger Games: L'Alba Sulla Miet. Imax`) joins its whole title when the catalogue has only one it can be the start of; `Infinity` alone at the end, `&` and `e`, "Regista In Sala", "Al Cinema Con Te", the anniversary editions, "Vers. Originale" and `O.V.` at the end no longer make a separate film, nor do `Vos`, `Energia` or `Talk Imax` in front of a title the catalogue already has. On the catalogue of 12/11/2026 the 786 titles go from 609 films to 567. Typos and added subtitles stay apart.

- **Two Eplanet cinemas were missing**: Vasquez in Siracusa and Le Vigne in Agrigento sell through Webtic but no title of its list points to them, and their name was not among the ones taken as a cinema. They enter at the next weekly check of the Webtic cinemas.

### Project

- Targeted tests on The Space and 18Tickets after the mutation run of 16/11: `the-space.ts` from 73.39% to 83.49%, `t18.ts` from 76.30% to 83.68%.

## v2026.11.2

### New

- **One film, all its versions.** The versions a cinema writes in the title (language, format, hall, age rating, guests, running time, year) are merged into one film: one result in the search with all its cinemas, one card on the page of a cinema, and one page of the film in a cinema with the showings of every version, each with its name. Different films are never merged: sequels, parts, remakes with another year. The hunts do not change.
- **The programme of a single cinema is reread when its page opens**, and with the Refresh now button on the page, at most once every 30 seconds for each cinema. Before, it stayed as read for 10 minutes. The page shows the time of the last reread, and says so when a reread fails and it keeps the programme it has.

### Fixes

- **The Anteo and spazioCinema cinemas** (Milan, Monza, Treviglio, Cremona and others) are among the 18Tickets cinemas: their site was not in the list the weekly check starts from.
- **18Tickets cinemas with no address on their home page** take it from the impressum page of the same site, so they get a city and a region and appear among the near cinemas of their region.
- **Buttons of a ticket in order.** The Google Wallet ones on one row, the ones of the image on the next, Delete apart on the right.

### Project

- Surveys of the circuits outside Italy ([docs/foreign-circuits.md](docs/foreign-circuits.md)) and of the Italian ticketing platforms not covered ([docs/italian-circuits.md](docs/italian-circuits.md)).
- Tests for a round that breaks after the alert went out and for the hosts 18Tickets tries again in the weekly check.

### Security

- **`minimatch` pinned to 11.0.1** (development only: ESLint and Stryker use it): the versions before it can be slowed down by a crafted pattern.

## v2026.11.1

### Breaking changes

- **The bot command is `/refresh`.** `/aggiorna` no longer answers.
- **`config.json` moves to version 5** (language of the messages, Google Wallet credentials). It migrates on its own at the first start, but v2026.10.15 and older refuse a version 5 file: copy the data folder before updating. How to go back is in [docs/operations.md](docs/operations.md#going-back-to-the-previous-version).
- **Without `UI_PASSWORD` the app answers only on an IP address, a local name (`localhost`, a name without dots, `.local`, `.lan`, `.internal`, `.home.arpa`) or the host of the public URL in Settings.** Any other host gets a 403. With a password nothing changes.

### New

- **Tickets.** Upload the PDF of a UCI order and get a card for each ticket, with the entry code as a QR code: to download, share, send to Telegram or save in Google Wallet. The fields read from the PDF can be corrected, and a ticket can be typed by hand. Tickets are deleted on their own 7 days after the showing. Google Wallet needs an Issuer account and a service account key, set in Settings: see [docs/tickets.md](docs/tickets.md).
- **English and Italian.** The web UI follows the language of the browser, with a selector in the footer. Telegram messages, the log and the errors follow a new setting, Language of the messages: an existing install stays in Italian, a new one starts in English. The documents are now in English, with the Italian README in `README.it.md`.
- **Seat types and prices on the seat map.** Where the circuit gives a price per sector (UCI, The Space) the free seats take a colour per price tier, with name and price in the legend, also in the photo sent to Telegram.
- **Seat map preview from the lists.** The count of seats in the good zone, on the page of a film and among the showings of a hunt, opens the seat map under the row.
- **Show all.** A film with more than 12 showings in a day has a link to list them all.
- **Trend with the day.** Axis, tooltip and table show day and time, with a line at each midnight.
- **Sign out**, with a session that really expires after 30 days and ends when the password changes.

### Fixes

- An alert is no longer sent twice, and the rounds no longer stop, after a failed write to disk.
- A state file that gets discarded is kept as a copy beside it.
- A hunt with fixed dates is read for 120 days at most; quiet hours with the same start and end count as off.
- Row and number of a seat no longer come from its id: The Space and 18Tickets seats are written correctly in the best seats.
- A seat map that cannot be drawn is refused before the alert instead of failing inside it.
- Limits on what a cinema host can send or ask to wait, and on the wait Telegram can ask for.
- The Space: a pause after a refused guest token. 18Tickets: a cap on the weekly check and on pages with broken markup.
- One manual send to Telegram every 30 seconds; an empty `PORT` falls back to 8790.
- Container: the data folder is given to `PUID:PGID` without following links; a warning when `PUID` is 0 and when there is no `UI_PASSWORD`.

### Security

- Login: the lockout counts on the address added by the proxy, not on the one the client writes; `/api/status` no longer lists the names of the hunts to who is not signed in.
- hono 4.13.16 and @hono/node-server 2.1.6.

### Project

- The pages share their pieces as components, with one look for tiles, lists, links and file fields.
- `latest` moves only to the newest release tag.
- Development dependencies and GitHub Actions updated (Stryker 10.1.1, Tailwind 4.3.4, eslint 10.14, codeql-action 4.39.1, login-action 4.7.0).
- New runtime dependency: `qrcode-generator` (MIT), for the QR code on the ticket cards.

## v2026.10.15

### Correzioni

- **Meno avvisi "lettura non riuscita" per guasti brevi.** Il messaggio arriva solo se la lettura di una caccia non riesce da almeno 30 minuti di fila, sempre al massimo uno al giorno per caccia; un giro senza errori azzera il conto. Prima partiva al primo giro con errori: il 27/10 un solo 502 di UCI ha mandato un avviso per ogni caccia.
- **Un nuovo tentativo prima della pausa.** Dopo una risposta 502, 503 o 504 (senza `Retry-After`) o un errore di rete, l'app aspetta 2 secondi e riprova una volta; solo se fallisce ancora mette il sito in pausa come prima. Un errore isolato non fa più fallire tutti i giorni della programmazione e le cacce che girano subito dopo.

Basta aggiornare il container, dati e configurazione non cambiano.

### Sicurezza

- **fast-uri 3.1.9**: corregge quattro avvisi di gravità moderata e bassa (GHSA-w74x-v6f9-j3xg, GHSA-xhq7-xmqj-769h, GHSA-wjr9-j795-jxcr, GHSA-333x-w4r6-6crp). È una dipendenza solo di sviluppo (Stryker) e non era nell'immagine.

### Progetto

- Dipendenze di sviluppo: eslint 10.13.0, typescript-eslint 8.72.0, lucide-static 1.60.0.

## v2026.10.14

### Sicurezza

- **Node 24.22.1** nell'immagine, al posto della 24.22.0. Corregge le vulnerabilità del [bollettino Node.js di ottobre 2026](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases): fra le alte, la verifica del nome host TLS aggirabile e la scrittura fuori limite nel decoder Brotli, entrambe sulla strada delle richieste HTTPS verso i cinema e Telegram. Aggiornata anche la base `alpine:3.24`. Basta aggiornare il container, dati e configurazione non cambiano.

### Progetto

- Il template Unraid sta in [PilaScat/unraid-templates](https://github.com/PilaScat/unraid-templates), il repo registrato in Community Applications, ed è in inglese. `deploy.sh` lo scarica da lì se sul server manca.
- README: badge "Unraid Community Apps", sezione "Su Unraid" nell'Avvio rapido e `docker-compose.yml` scaricato con `wget`.

## v2026.10.13

### Modifiche incompatibili

Il container ora parte come root, dà la cartella dei dati a `PUID:PGID` (predefiniti 99:100) e fa girare l'app con quell'utente, come le immagini standard di Unraid. Per questo **non parte più con `--cap-drop=ALL` senza `--user`**, cioè con le opzioni consigliate fino alla v2026.10.12 dal template Unraid, dal `docker run` e dal `docker-compose.yml` del README. In quel caso si ferma subito e scrive nel log come correggere. Le strade sono due, e ne basta una:

- **Togliere `--cap-drop=ALL`** e impostare `PUID` e `PGID`. È quello che fanno il template e il Compose nuovi.
  - Unraid: scheda Docker, cinema-watch, Edit. In Extra Parameters cancellare `--cap-drop=ALL`. Con "Add another Path, Port, Variable, Label or Device" aggiungere due Variable, Key `PUID` valore `99` e Key `PGID` valore `100`. Poi Apply.
  - `docker run`: togliere `--cap-drop=ALL` e aggiungere `-e PUID=99 -e PGID=100`, con l'utente che oggi è proprietario della cartella dei dati.
  - Compose: togliere `cap_drop` e aggiungere `PUID` e `PGID` in `environment`.
- **Tenere `--cap-drop=ALL` e aggiungere `--user 99:100`** (in Compose `user: "99:100"`), con lo stesso utente che è già proprietario della cartella dei dati. L'app gira come prima e l'entrypoint non tocca la cartella.

Chi non usa `--cap-drop=ALL` non deve fare niente. Dati e configurazione non cambiano.

### Novità

- **`PUID` e `PGID`**: nessun `chown` a mano prima del primo avvio. Una cartella dei dati creata da Docker o da Unraid (di root) passa da sola a `PUID:PGID`, e lo stesso succede se si cambia utente. Dopo il passaggio l'app gira senza nessuna capability. Template e Compose li hanno fra le variabili.
- **Percorso standard su Unraid**: il template propone `/mnt/user/appdata/cinema-watch`. Su Unraid 7.3.2 il FUSE applica `chown` e `chmod`, quindi `config.json` resta a `600`.

### Progetto

- README con i badge di versione, CI, licenza, ultimo commit, dimensione dell'immagine e piattaforme; immagini scure in una riga e anteprima social dal modello del repo.
- La descrizione dell'immagine su GHCR è quella del repo (tutti i circuiti, non solo UCI).
- Lo smoke del container gira anche nel CI, su `ubuntu-24.04`, e prova `PUID`/`PGID`, una cartella di root, `--user` con `--cap-drop=ALL` e gli errori di avvio.
- Gli adapter dei circuiti (Webtic, The Space, 18Tickets) sono entrati nel mutation test.

## v2026.10.12

### Novità

- **Indietro torna da dove sei venuto**: dallo spettacolo aperto da una caccia si torna alla caccia, sugli spettacoli; dal registro al registro con i suoi filtri; dal film aperto da Cerca alla ricerca; da una caccia nuova aperta da uno spettacolo o da un film a quella pagina. Il pulsante Apri sala di Telegram porta la caccia, quindi anche lì Indietro torna alla caccia e la pianta usa la sua zona buona.
- **Dalle e Alle uguali vuol dire tutto il giorno**, sia nell'orario generale sia in quello di un giorno: con 00:00 e 00:00 il sabato non segue più solo gli spettacoli di mezzanotte.

### Progetto

- README con una testata nuova: icona, nome, una frase e i badge di stelle, download dell'immagine e sponsor; tolta la descrizione inglese. Il repo ha il pulsante Sponsor (`.github/FUNDING.yml`).

## v2026.10.11

### Novità

- **Orario diverso per giorno**: nel form della caccia, sotto i giorni della settimana, ogni giorno può avere un suo Dalle e Alle che in quel giorno vale al posto di quelli generali. Per esempio feriali dalle 19 e sabato e domenica dalle 15. Le cacce esistenti non cambiano.

### Interno

- `config.json` passa alla versione 4 (`dayTimes` nelle cacce), con la migrazione automatica.

## v2026.10.10

### Novità

- **Cinema 18Tickets**: i cinema che vendono con 18Tickets (Circuito Cinema a Roma, Genova e Torino, Andromeda, Pop Up Cinema, Cinema Barberini e altri) entrano nella pagina Cinema, nella ricerca e nelle cacce, con pianta e posti presi. Il pulsante Acquista apre la proiezione sul sito 18Tickets del cinema.
- L'elenco parte dai domini noti e dalle pagine dei gruppi, con un controllo settimanale. Un cinema che manca si aggiunge nelle Impostazioni, sezione Cinema 18Tickets, e compare dopo il controllo che parte subito.

### Interno

- `config.json` passa alla versione 3 (`settings.t18Hosts`), con la migrazione automatica.
- Le pagine di 18Tickets si leggono con almeno 10 secondi fra due pagine dello stesso gestore, che altrimenti risponde 429.

## v2026.10.9

### Novità

- **The Space Cinema**: i 35 cinema del circuito entrano nella pagina Cinema, con regione e distanza, nella ricerca e nelle cacce. Programmazione, pianta e posti presi vengono dalle API del sito di The Space, e il pulsante Acquista apre lo spettacolo su thespacecinema.it. L'elenco dei cinema si aggiorna una volta a settimana.

### Interno

- Ogni circuito ha un adapter in `src/circuits/`; chiavi di spettacolo e di sala portano il circuito (`space-…`), e la pagina di uno spettacolo è `/showings/<chiave>`. I link già inviati su Telegram (`/performances/…`) portano alla pagina nuova; stato e storico passano da soli alla versione 2.

## v2026.10.8

### Progetto

- La descrizione del progetto parla dei cinema italiani, con la copertura di oggi: UCI Cinemas e i cinema che vendono con Webtic.
- I testi della web UI non nominano più un circuito solo: la pagina Cinema dice "I cinema" e l'etichetta di ogni scheda ne indica il circuito; l'avviso della ricerca parla di "catalogo dei film".
- Badge OpenSSF Best Practices, livello passing (progetto 15670). Le risposte stanno in `docs/best-practices.md` e `scripts/best-practices-fill.mjs` compila il modulo.

## v2026.10.7

### Progetto

- Ogni Release allega la provenienza firmata dell'immagine, `cinema-watch-<tag>.intoto.jsonl`.
- `LICENSE` contiene il solo testo MIT; le note delle parti di terzi passano in `NOTICE`, copiato anche nell'immagine.
- README con la sezione "Cosa fa", un riassunto in inglese, screenshot nuovi e la sezione Contribuire; nuovo `CONTRIBUTING.md`.

## v2026.10.6

### Novità

- **Annullo da Telegram**: dopo Silenzia 24 h il bot manda "silenziata fino alle HH:MM" con il pulsante Riattiva, e dopo Acquistato "caccia archiviata" con il pulsante Ripristina. Valgono solo dalla chat principale. Se le date fisse della caccia sono finite, Ripristina non la riattiva e rimanda alla pagina della caccia.

## v2026.10.5

### Novità

- **Cinema Webtic**: oltre a UCI, l'app segue i cinema che vendono con Webtic, fra cui Notorious, Cinelandia, Movie Planet, Starplex e molti indipendenti. Compaiono nella pagina Cinema con l'etichetta Webtic, per regione o per distanza da casa, e si scelgono nel form della caccia come quelli UCI.
- Le cacce sui cinema Webtic funzionano come quelle UCI: nuovi spettacoli, posti liberati, ultimi posti, annullati e spostati, con la pianta della sala su Telegram. "Acquista" apre lo spettacolo su Webtic dopo il login.
- La pagina Cerca trova anche i film proiettati solo nei cinema Webtic, e "Cinema con …" elenca i cinema dei due circuiti. I film dei cinema Webtic seguiti da una caccia si aggiornano a ogni giro.
- Il formato Infinity Vision vale anche per Webtic, dove l'edizione sta nel titolo.
- L'elenco dei cinema Webtic si aggiorna una volta a settimana in background. Al primo avvio la pagina Cinema avvisa che il controllo è in corso e mostra i cinema man mano che li trova.

## v2026.10.4

### Novità

- **Distanza da casa**: nelle Impostazioni, sezione Casa e distanza, si imposta la posizione di
  casa (incollando "lat, lon" da Google Maps, oppure con "Usa la mia posizione" quando l'app è
  aperta in HTTPS) e un raggio massimo facoltativo.
- Con la casa impostata, la pagina Cinema e i cinema di un film nella pagina Cerca sono ordinati
  dal più vicino con i km accanto; quelli oltre il raggio si vedono con "Mostra anche i lontani".
  Nel form della caccia i cinema vicini stanno in un gruppo "Vicino a casa" in cima.
- La configurazione passa alla versione 2: le configurazioni salvate ed esportate prima si
  aggiornano da sole.

## v2026.10.3

### Novità

- **Cerca senza il titolo esatto**: la pagina Cerca usa il catalogo UCI e trova i film anche da
  una parte del titolo ("avenger", "dun parte") o con un piccolo errore di battitura
  ("avangers"). Mostra i risultati con locandina, formati e date; cliccando un film si vedono i
  cinema che lo proiettano. Se il catalogo non risponde, si cerca il titolo esatto come prima.
- **Formato Infinity Vision** nelle cacce: segue tutte le sale Infinity Vision (XL, 2D, iSense,
  ScreenX) e non quelle normali. Il formato XL continua a prendere anche l'XL Infinity Vision.

## v2026.10.2

### Correzioni

- I form della web UI aperta da `http://IP:porta` rispondevano "Forbidden": con
  `Referrer-Policy: no-referrer` il browser mandava `Origin: null` e il controllo CSRF li
  rifiutava. Ora la policy è `same-origin`: il referrer resta nascosto ai siti esterni.
- Il messaggio d'errore giornaliero su Telegram rispetta Silenzia 24 h.
- Senza token il riepilogo delle 20:00 non si ritenta più ogni 30 secondi riempiendo il log.
- `Cross-Origin-Opener-Policy` solo quando la pagina arriva in HTTPS: da `http://IP` il browser
  lo ignorava e lo segnalava in console.

### Novità

- **Ripristina** per le cacce archiviate, fra le Archiviate e nella pagina della caccia. Se le
  date fisse sono finite, chiede prima le date nuove.

### Sicurezza

- Anche le chiamate a Telegram passano dalla guardia di uscita: solo HTTPS verso gli host
  consentiti, nessun redirect seguito.
- Il rilascio scansiona con Trivy l'immagine pubblicata di ogni piattaforma, arm64 compresa.
- Dependabot aspetta 7 giorni prima di proporre una versione nuova (gli aggiornamenti di
  sicurezza restano immediati) e non propone le major di TypeScript e di Node.
- `SECURITY.md` con il link diretto alla segnalazione privata e la divulgazione coordinata.

### Interno

- `watcher.ts` diviso: regole, registro, piante e manutenzione in moduli di funzioni pure, con
  test diretti dei casi limite.
- `hunts.tsx` diviso in form, schede di stato e pagina della zona.
- Regex e chiavi comuni in `keys.ts`; `huntById` e `telegramConfigured` nel watcher.

## v2026.10.1

Primo rilascio.

### Cacce

- Più cacce attive insieme, ognuna su uno o più cinema UCI, qualunque formato di sala, date fisse
  o prossimi N giorni, con filtri facoltativi per orario, giorni della settimana e lingua.
- Film scelto dal menu della programmazione, per slug quando non è ancora in programmazione, o per
  parole del titolo con conferma di ogni film trovato.
- Zona buona relativa (file e centro in percentuale) o ritoccata per sala cliccando sulla pianta,
  con il numero di posti vicini richiesti. Se la pianta di una sala cambia, la zona ritoccata va
  riconfermata.
- Intervallo predefinito e per caccia, fascia silenziosa, ritardo casuale, cache condivisa fra le
  cacce.

### Avvisi su Telegram

- Nuovi spettacoli, posti liberati (con pausa di 30 minuti), ultimi posti (con soglia e isteresi),
  spettacoli annullati o spostati, film comparsi, riepilogo giornaliero.
- Le piante dei migliori spettacoli in un album, poi un riepilogo con Acquista, Apri sala,
  Aggiorna ora, Silenzia 24 h e Acquistato. Migliori posti liberi e prezzo da in ogni messaggio.
- Comando `/aggiorna`, chat aggiuntive per caccia, code con i limiti di Telegram.
- "Invia prova" verifica che Telegram accetti l'URL pubblico come pulsante; se no, i link vanno
  nel testo.
- Token e chat dalle Impostazioni o dalle variabili d'ambiente.

### Web UI

- Cacce, cinema, ricerca di un film, programmazione, pagina dello spettacolo con la pianta dal
  vivo e l'andamento dei posti, registro, impostazioni con esporta e importa.
- Tema chiaro, scuro o automatico; installabile come PWA dietro HTTPS; password facoltativa.
- `/api/status` per il widget di Homepage e `/health` per il controllo del container.

### Container e sicurezza

- Immagine `ghcr.io/pilascat/cinema-watch` per amd64 e arm64, utente 99:100, compatibile con
  `--read-only` e `--cap-drop=ALL`, con SBOM, provenance e attestazione.
- CSP con nonce, CSRF, blocco dopo 5 tentativi di accesso, token mai nella pagina, nei log o
  nell'esportazione senza token.
