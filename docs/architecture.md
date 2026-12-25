# Architecture

How the parts of cinema-watch fit together. Why they are like this is in [MEMORY.md](MEMORY.md); threats and protections are in [security-design.md](security-design.md).

It is one Node.js process that reads the sites of the cinemas, compares what it finds with what it knew, sends the alerts and serves the pages. There is no database: what it knows is in a folder of files. The only other program is Apprise, in Python, started for each message.

```mermaid
flowchart LR
  tick["Tick<br>every 30 seconds"] --> watcher["Engine<br>one job at a time"]
  browser["Browser"] --> web["Web pages<br>Hono"]
  web --> watcher
  watcher --> circuits["Circuits"]
  circuits --> uci[("UCI")]
  circuits --> webtic[("Webtic")]
  circuits --> space[("The Space")]
  circuits --> t18[("18Tickets")]
  watcher --> compare["Comparison<br>with the last round"]
  compare --> files[("Files in /data")]
  compare --> message["Message and seat maps"]
  message --> apprise["Apprise"]
  message --> push["Push servers<br>of the browsers"]
```

## Parts

| Where in `src/` | What it does |
|---|---|
| `server.ts` | Start and stop: creates the engine and the pages, wakes the engine every 30 seconds, closes on `SIGTERM`. With `--dry-run` it does one round and writes the messages to a folder instead of sending them |
| `watcher.ts`, `watcher-rules.ts` | The engine: which hunts are due, the rounds, the actions asked from the pages, the daily summary, the periodic checks. It holds configuration and state in memory and saves them |
| `circuits/` | One adapter per circuit, chosen from the name of the cinema: UCI and Webtic (`legacy.ts`), The Space (`the-space.ts`), 18Tickets (`t18.ts`). All give programme, seats and link to buy in the same shape |
| `uci.ts`, `webtic.ts`, `webtic-direct.ts` | The clients of UCI and Webtic behind their adapters |
| `http.ts` | The requests to the outside: allowed hosts, one at a time per host, limits, wait after an error |
| `runner.ts` | Reads one hunt: programme of its cinemas, filters, seats of each showing |
| `round.ts` | Compares the reading with the state and says what happened: new showing, freed seats, last seats, cancelled, moved |
| `seats.ts`, `hall-svg.ts`, `png.ts` | Which seats are good, and the drawing of the hall |
| `notify.ts`, `destinations.ts`, `apprise.ts`, `devices.ts`, `web-push.ts` | Text of the alerts and their sending |
| `config.ts`, `state.ts`, `store.ts`, `history.ts`, `events.ts` | Files in the data folder: schemas, versions, atomic writes |
| `tickets/`, `calendar.ts` | Tickets read from a PDF, their card, Google Wallet, calendar |
| `access/` | Password and passkeys |
| `i18n/` | Visible texts, in English and Italian |
| `web/` | Routes, pages, style, scripts of the browser and service worker |

## A round

1. Every 30 seconds the engine reads `config.json` again, archives the hunts whose dates are over and removes the old data. In the quiet hours it stops here.
2. A hunt is due when its interval has passed; a random part is added, so the requests do not go out at fixed times.
3. For each cinema of the hunt, its circuit gives the programme of the days. The showings that pass the filters are read again one by one for the seats.
4. What cannot be read is an error of that day or of that showing: it does not make a showing disappear. A hunt that keeps failing for 30 minutes sends a warning.
5. The comparison gives the events. A showing is cancelled only after two rounds without it.
6. The message goes to each destination on its own. If at least one main destination took it, the state moves on; otherwise it stays as it was, and the next round finds the same events.
7. State, trend of the free seats and log are saved.

The rounds, Refresh now and the changes to hunts and settings go through one queue, so two jobs never write the same state.

In the background, outside the queue, the engine checks once a week which cinemas exist on Webtic, The Space and 18Tickets, and once a day reads today's programme of the favourite cinemas and of those in the active hunts.

## Pages

The pages are made on the server with the JSX of Hono. The scripts in `src/web/public/` add what a form cannot do: passkeys, alerts on the device, seats chosen with a click, preview of a showing in the list, updating of an open page.

`src/web/app.tsx` sets the order that every request follows: security headers, language, limit on the size, check of the origin, session, then the routes. Which paths answer without signing in is written there, in two lists.

## Data

Everything is in the data folder, `/data` in the container. The files and what each one holds are in [operations.md](operations.md#backup). A file is written whole to a temporary one and then renamed; the log and the trend of the seats get new lines at the end. `config.json`, `state.json` and `tickets.json` have a version: a newer app converts them, an older one refuses a newer `config.json`.

## Outside the process

The hosts, what they are for and which file calls them are in [api.md](api.md#hosts-the-app-calls-out-to). The posters are loaded by the browser, not by the app.
