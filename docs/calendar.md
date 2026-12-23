# Add to the calendar

What the calendar event of a showing holds and how it is made.

The page of a showing not started yet, and every ticket not archived, has Add to the calendar with two entries:

- **Google Calendar** opens Google's page with the event filled in, to confirm there. No credential and no request from the app: the data travel in the link, so Google receives them at the tap. Each confirmation makes a new event.
- **.ics file** is `GET /showings/<key>/calendar.ics` or `GET /tickets/<id>/calendar.ics`, for any other calendar.

| Field | Showing | Ticket |
|---|---|---|
| Title | film | film |
| Place | cinema and town | cinema and address |
| Details | hall, format, language, link to the seat map when the public URL is set | hall, row and seat |
| Start | start of the showing | day and time of the ticket |
| End | the published one (UCI, The Space), otherwise as for a ticket | length plus 35 minutes of ads, three hours without the length |

- **The entry code is never in the event**, nor the order number.
- The times are Rome's whatever the time zone of the phone: the link names `Europe/Rome`, the file is in UTC. `romeInstant` (`src/dates.ts`) turns a day and a time in Rome into an instant, on the days the clocks change too.
- A showing of The Space that runs across the change of the clocks, one or two nights a year, can end an hour off: its published end is a time on the clock and the length is taken as the difference.
- An event does not follow the showing: if the cinema moves it, the event stays as it was. The alert of the hunt says so.
- The file is written by hand (`src/calendar.ts`): one event is ten lines of text, with escaping and folding at 75 bytes, and does not need a library.
