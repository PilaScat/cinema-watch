# Tickets: from the PDF of the order to a card and to Google Wallet

How the Tickets page works, what it keeps, and how to set up Google Wallet.

## What it does

1. On the Tickets page, under the saved tickets, upload the PDF of the order (up to 10 MB). The app reads it and shows the fields of each ticket: film, day, time, cinema, hall, row, seat, ticket, price, order and entry code.
2. Correct what is wrong and save. Add by hand opens the same fields empty, for a ticket whose PDF the app does not read.
3. Each saved ticket has a card with the entry code as a QR code, with Add to Google Wallet, Share and Add to the calendar ([calendar.md](calendar.md)) in sight. More holds the rest: Download image, Copy and Share the Wallet link, Send, Delete. Where the browser cannot share files, Download image takes the place of Share.

The PDF is read and not kept. The app reads the ticket@home PDF of UCI; the PDFs of the other circuits can be added when there is an example, and until then their tickets are typed by hand.

## What is read

The text of the PDF is read with `node:zlib` alone (`src/tickets/pdf-text.ts`): no PDF library, no JavaScript from the file is run, and images are skipped. A file over 10 MB, with more than 2000 streams or with more than 8 MB of text is refused; a stream that inflates to more than 2 MB is skipped. A PDF that cannot be read never touches the rounds of the hunts.

In a UCI order each page is a ticket. The entry code is the `Sigillo Fiscale`: the QR code printed on the ticket carries exactly that text (checked on a real order on 12/11/2026), so the card draws a QR code with the same content.

## What is kept, and for how long

- Tickets are in `tickets.json` in the data folder, readable only by the user of the app (like `config.json`). It holds the entry codes: whoever reads it can enter with those tickets.
- When its showing ends, a ticket moves under Archived at the bottom of the page. The end is the start, plus the length of the film, plus 35 minutes for the ads; without the length, three hours after the start (Filippo's choice of 22/12/2026, `src/show-length.ts`).
- The length is looked up at the next round after the ticket is saved, in the programme of its cinema: the cinema is found by its name and the film by its title. If it is not there, it is looked up again every 6 hours until the showing ends (`src/tickets/duration.ts`).
- A ticket is deleted on its own 7 days after its showing (Filippo's choice of 12/11/2026); Delete removes it at once.
- `tickets.json` is at version 2 since v2026.12.3, which added the length. Version 1 is read and rewritten; an app older than v2026.12.3 does not read version 2 and starts from no tickets, so before going back a copy of the file is needed.
- The Tickets page has no switch of its own: whoever signs in to the app sees the cards and the entry codes, and can send the cards.
- The card image is never cached by the browser (`Cache-Control: private, no-store`).

## Sharing a card

- **Download image**: a PNG of 900 by 440 pixels.
- **Share**: the share sheet of the phone, where the browser supports sharing files; elsewhere Download image is in its place.
- **Send**: the card goes to every main destination, after a confirmation that names the services, because the card carries the entry code. The text that comes before it is in the language of the messages. The button is there only with a destination.

There is no public link to a card.

## Google Wallet

The button appears when the credentials are set in Settings, Google Wallet section.

### Setting it up

1. Create an Issuer account in the [Google Pay and Wallet Console](https://pay.google.com/business/console) and copy its Issuer ID.
2. Follow [Google's prerequisites](https://developers.google.com/wallet/tickets/events/web/prerequisites), "Service account key (REST API)": enable the Google Wallet API in a Google Cloud project and create a service account with a JSON key.
3. In the Google Pay and Wallet Console give that service account access to the Issuer account, as the same guide says. A service account that is deleted and created again has to be added again, even with the same email: until then Google answers 403, "Permission denied".
4. In Settings enter the Issuer ID and paste the whole JSON file of the key. The app keeps the email and the private key, shows only the email, and never writes the key in a page.

### Passes for other people

A new Issuer account is in demo mode: only the people with a role in the console and the test accounts added there can save a pass. For anyone else Google has to grant [publishing access](https://developers.google.com/wallet/tickets/events/test-and-go-live/request-publishing-access):

1. Add at least one ticket to Google Wallet, so that a class exists.
2. In the Google Pay and Wallet Console complete the Business Profile, with a payments profile, and wait until its status is [Approved](https://support.google.com/console/answer/10877772). An individual is accepted.
3. Under Google Wallet API, press Request publishing access. Google reviews the account by hand, without saying what it looks at, and answers by email within 3 business days; on 30/12/2026 it took less than a day.

If the button does nothing, the network is probably blocking `googletagmanager.com` and `google-analytics.com`: the console waits for them before it opens the window. Open that page from a network that does not block them.

If Google refuses, the people who often receive a ticket can be added as test accounts, and `[TEST ONLY]` stays on the pass.

The same pass can be saved by more people, on more devices. With publishing access the link works for whoever has it, and it carries the entry code: it is to be sent only to who uses the ticket.

### What the pass looks like

- The name at the top is Cinema Watch, with the icon of the app as logo (Google fetches it from the repository on GitHub).
- The title is the film, with the cinema under it; hall, row and seat are below, then the entry code as a QR code.
- The poster of the film is the image of the pass, and Google takes the colour of the pass from it. The poster comes from the catalogue, when the title of the ticket is the title of a film there; otherwise the pass has no image and is dark.
- A hall named at the end of the title is dropped when the hall already says it: "Dune - Parte Tre sala IMAX" in "SALA 1 IMAX" becomes "Dune - Parte Tre". The title can be corrected before saving.
- The pass expires when the ticket moves under Archived in the app (Filippo's choice of 30/12/2026): Google moves it to [Expired passes](https://developers.google.com/wallet/tickets/events/use-cases/expired-passes) within 24 hours of that time. A pass saved with v2026.12.8 or earlier has no expiry of its own, and Google moves it 72 to 96 hours after the start; Add to Google Wallet, or Copy the Wallet link, gives it the new one. The app cannot delete a pass from a phone.
- `[TEST ONLY]` before the name is added by Google while the Issuer account is in demo mode.

Tried with a real Issuer account in demo mode on 12/11/2026: the pass was saved from the link, and updated in place at the next click.

### What happens at the click

1. The app signs a request with the key and asks Google for an access token (`oauth2.googleapis.com`).
2. It creates the event class and the ticket on Google's servers (`walletobjects.googleapis.com`), or updates them if they are already there.
3. It answers with a redirect to `https://pay.google.com/gp/v/save/<token>`, where the token names the ticket only.

The whole ticket does not travel in the link, because it would not fit: with the event and the ticket inside, the token of a real order was 2080 characters long, over the 1800 Google gives as safe. The link is made at each click and opened in a new tab. Copy the Wallet link and Share the Wallet link give the same link to pass on: it works for whoever opens it, so whoever receives it can save the ticket. Where the browser cannot write to the clipboard (a page opened over plain http from another device) the link appears in a field to copy by hand.

Nothing is sent to Google before the click. At the click Google receives film, day and time, cinema and address, hall, row, seat, ticket type, price, order number, entry code and the address of the poster.

### When it fails

| Message | Cause |
|---|---|
| The private key is not valid | The key saved is not a private key the app can sign with: paste the JSON file again |
| Google refused the service account | Wrong key, or a service account that was deleted or disabled |
| Google refused the ticket | The service account has no access to the Issuer account, the Issuer ID is wrong, or the Google Wallet API is not enabled |
| Google did not answer | No network towards Google within 15 seconds |

The status Google answered with is in the container log (event `wallet`).

### The key

The private key is handled like the address of a destination: it stays out of Export without credentials; an import that does not carry it keeps the current one, and the log never writes it. If the key leaks, delete it in Google Cloud and create a new one; Delete the Google Wallet credentials in Settings removes it from the app at once.
