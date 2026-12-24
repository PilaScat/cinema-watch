# Notifications: destinations, alerts and limits

This document explains where cinema-watch sends its alerts and what they look like. Messages go through [Apprise](https://github.com/caronc/apprise), which is inside the image: Telegram, ntfy, Discord, Gotify, Pushover, email and [over a hundred other services](https://appriseit.com/services/), each with an address of its own. A phone or a computer can also receive them from the browser, without any service: see [This device](#this-device).

## Destinations

A destination is an Apprise address, `service://…`. Some examples:

| Service | Address |
|---|---|
| Telegram | `tgram://BOT_TOKEN/CHAT_ID` |
| ntfy | `ntfy://topic`, or `ntfys://host/topic` for a server of your own |
| Discord | `discord://WEBHOOK_ID/WEBHOOK_TOKEN` |
| Gotify | `gotifys://host/TOKEN` |
| Email | `mailtos://user:password@host?to=name@example.com` |

They are set in one of these places, and the first one that has something wins:

1. **Settings, Destinations**: Add destination takes a name and an address, both required, up to 20 destinations. Several addresses pasted together, one per line, get the same name with a number. A saved address is a credential and is never shown again: the list shows the name, which can be changed, the service and the last characters of the address, and Delete next to it removes it at the next Save.
2. **`APPRISE_URLS`**: the addresses separated by a space, a comma or a new line.
3. **`TELEGRAM_TOKEN` with `TELEGRAM_CHAT_ID`**: a single Telegram chat, as in the versions before Apprise. Both are needed.

Settings says when the destinations come from a variable: those have the name of their service, which cannot be changed there. When an address is saved, Apprise checks that it knows the service and that no piece is missing; that the service then accepts it is seen only with Send test, next to each saved destination, which writes the outcome on its row.

The name is what the log, the errors and the confirmation before sending a ticket use. Until one is chosen it is the service: `Telegram`, then `Telegram 2`. The same address used in several hunts has one name, the last one given to it, and a name goes away with its address. Names are not in the exported configuration.

An address must not make Apprise read a file: those with the parameters `template`, `keyfile`, `subfile`, `pgppub` or `pgpprv` are refused. This leaves out the few services that use `template` for something else (SendGrid, OneSignal, Notifyre, PushPlus and WhatsApp templates).

### This device

In Settings, Destinations, **Add this device** makes the browser that opens the page a destination, with a name. It needs HTTPS; on an iPhone, iOS 16.4 and the app added to the Home Screen. The browser asks for the permission, and the device then has its row with Send test and Delete like the others.

- It is a main destination, next to those of Settings or of the variables: it gets the rounds, the daily summary, the warnings about failed readings and Send status. It counts for the delivery like the others, and is enough on its own.
- It gets the text only, without seat maps. The title is the name of the hunt, and a tap opens the showing when the alert is about one, otherwise the hunt. Over about 4000 bytes the last lines are left out.
- The tickets are not sent to it: they travel as a picture with the entry code.
- It shows an alert without asking anything of the app, so it does not matter whether the device reaches it at that moment. A tap does need the app.
- The messages pass, encrypted, through the servers of the browser: Google for Chrome, Mozilla for Firefox, Apple for Safari, Microsoft for Edge. They are kept there for a day if the device is off. Only those hosts are called.
- **Subscription over**: the browser can replace or end the subscription at any time. The first alert that is refused starts the warning of [a destination that does not receive](#a-destination-that-does-not-receive), and opening any page of the app on that device renews it. If it was the only destination, the hunt waits and the alert goes out again if it is still true.
- Each address of the app is a site of its own for the browser: a device added from one address does not receive from another, and is added again there.

### Extra destinations of a hunt

Each hunt can have other destinations besides the main ones, with a name and Send test like them. They receive the alerts of that hunt only, not the daily summary nor the warnings about failed readings. They do not replace the main ones: without a main destination no alert goes out.

### Telegram: token and chat id

1. In Telegram open the chat with `@BotFather`, send `/newbot` and choose a name and a username that ends with `bot`. The answer has the token, in the format `123456789:AAH...`.
2. Private chat: open the bot and press Start. Group or channel: add the bot, then write a message.
3. Open `https://api.telegram.org/bot<TOKEN>/getUpdates` in the browser: `message.chat.id` is the chat id, negative for a group. For a public channel `@name` works too.
4. The address is `tgram://<TOKEN>/<chat id>`.

The bot only writes: it has no commands, and it can be shared with other programs.

## What an alert looks like

For each hunt, a round with news produces two parts, in this order:

1. **The text**: the news in sections (Seats freed, New showings, Last seats, Moved, Cancelled, Films appeared), each line with day, time, cinema, hall, format, seats, best seats and "from" price. Over 4096 characters, the limit of Telegram, it is shortened with "and N more". The links are at the end.
2. **The seat maps**: those of the best showings, up to the number set in Seat maps per round (from 1 to 10, default 3), as attachments; on Telegram, two or more arrive as an album. Showings with freed seats come first, then those with more free seats in the good zone, then those with the best score.

| Link | Where it goes |
|---|---|
| Buy | The purchase page of the circuit. One per seat map, up to 3; with more than one each has its time, and its day if the days differ |
| Open hall | The page of the showing in the web UI, with the good zone of the hunt. One per seat map, up to 3 |
| Open hunt | The page of the hunt, with Refresh now, Mute for 24 h and Bought |

On Telegram the links are words to tap, with one line for each showing; the other services get the addresses written in full, since many of them show plain text. Telegram drops the link of a host without dots, such as `http://localhost:8080` or `http://cinema-watch:8080`: there the address is written in full too.

The last two need the **public URL** of Settings, the address by which the web UI is reached. Links of the old form, `/performances/{LocalId}/{PerformanceId}`, still lead to the page of the showing.

Each type of alert (new showings, seats freed, last seats, cancelled, moved, films appeared, daily summary) is switched on or off per hunt in its form.

If the reading of a hunt has failed for at least 30 minutes in a row, an alert message arrives, at most one a day per hunt, to the main destinations. An error that goes away sooner, like an isolated 502 answer from UCI, stays only in the log and in the state of the hunt.

## When an alert counts as delivered

| What happened | Result |
|---|---|
| At least one main destination took the text | Delivered. The destinations that failed are in the log, and get nothing more for that round |
| No main destination took the text | Not delivered: the state of the hunt does not advance and the same events come back at the next round |
| Only a device took the text | Delivered, as with any main destination |
| The text arrived but the seat maps did not | Delivered: the reason is in the log and the alert is not sent again |

### A destination that does not receive

When the last text sent to a destination has failed, the home, the pages of the hunts and its row in the settings say since when and why, with a link to where it is changed. The warning goes away with the first text that arrives, Send test included. What was lost in the meantime is not sent again if another main destination took it.

For each destination the text goes first and the seat maps after it, in a second call, so that a service that refuses attachments still gets the alert.

## Language of the messages

Messages, log and errors are in the language chosen in Settings, Language of the messages: English or Italian. It does not depend on the language of the web UI, which follows the browser of whoever opens it. A new installation starts in English; one updated from a version without this setting stays in Italian. The change applies from the next message, without a restart. Before `config.json` is read (an error at start) the texts are in English.

## Daily summary

Once a day, at the time set in Settings (default 20:00, Europe/Rome time zone), the main destinations receive a message with one line per active hunt: the showings followed, how many have seats together in the good zone and the best one. A long text is split into several messages. If the app was stopped at the set time, the summary goes out at the first chance on the same day; it does not go out in the quiet hours. It is switched off in Settings, or per single hunt.

## Quiet hours

In Settings, Quiet from and Quiet to stop the scheduled rounds in the given span, even across midnight: no reading, no alert, no summary. Refresh now remains available. Empty means no quiet hours.

## Limits of a send

The app adds these parameters to an address that does not carry them already; to change one, write it in the address (`ntfy://topic?rto=60`).

| Parameter | Value | Meaning |
|---|---|---|
| `cto` | 10 s | Time to connect |
| `rto` | 30 s | Time to answer |
| `retry`, `wait` | 2, 10 s | New attempts after an error, and the wait before each |
| `overflow` | `split` | A text over the limit of the service goes in several messages |
| `album` | `yes` | Telegram only: several seat maps in one album |

`detect=no` is always added to a Telegram address, so that Apprise never reads the updates of the bot to guess a chat. Each call lasts 60 seconds at most, and 4 destinations are served at a time. If an answer is lost after sending, the new attempt can deliver the message twice (it is a choice, see [MEMORY.md](MEMORY.md)).

## What Apprise sees

Each call is a process of its own that gets the address through its environment, never in its arguments, and nothing else of the app: not `UI_PASSWORD`, not the other addresses. The seat maps are written in `/tmp` and deleted after the send. In the log every address, and every piece of it of at least 12 characters, is replaced by `***`.
