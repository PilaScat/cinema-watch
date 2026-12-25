# Security design

What can be expected from the security of cinema-watch, against whom, and why. To report a vulnerability see [SECURITY.md](../SECURITY.md).

## What to expect

- Without signing in, a visitor sees only the version, how many hunts and showings there are, whether the alerts have a destination, the icons and the styles.
- Of the password created on the page only a fingerprint is kept.
- The addresses of the destinations and the key of Google Wallet are never shown whole in the pages after they are saved, and are removed from the log. Only Export with credentials gives them back.
- The app does not sign in to the sites of the cinemas, does not hold seats and does not pay.
- It calls only [the hosts listed in api.md](api.md#hosts-the-app-calls-out-to) and the destinations that whoever runs it has written.
- An image can be [verified](../SECURITY.md#verifying-an-image) up to the workflow and the commit that built it.

## What not to expect

- **A safe first start on an open network.** The first visitor creates the password, unless `UI_PASSWORD` is set: it is the [known limit](../SECURITY.md#what-is-in-scope).
- **HTTPS from the app.** It answers in HTTP. Without a [reverse proxy](operations.md#deploy-with-docker) in front, password and session cross the network in clear text.
- **Encryption of the data folder.** Addresses of the destinations, key of Google Wallet and entry codes of the tickets are written in clear text, in files that only the user of the app can read. A backup of the folder holds them too.
- **Users with different powers.** Whoever signs in can do everything, included adding a destination that points to a host of the home network.
- **Secrecy from the services of the destinations.** Telegram or Discord read the alerts, and a ticket sent there carries its entry code. Whoever has the Google Wallet link of a ticket has the ticket.

## Threat model

What there is to protect: the tickets with their entry codes, the credentials of the destinations and of Google Wallet, the access to the app, and the good relation with the sites that are read.

| Who | What they could try | What stops them |
|---|---|---|
| Someone who reaches the port | Guess the password, open a page without a session | scrypt, 15 minutes of wait after five attempts, counted before the check, one check of the session in front of every page |
| A site open in the same browser | Send a form, put the app in a frame, pass itself off as the app before there is a password | Check of the origin, `SameSite` cookies, `frame-ancestors 'none'`; until the password exists the app answers only to IPs, local names and its public address |
| The site of a circuit, or who answers in its place | Endless answers, unexpected formats, code in a title, a redirect elsewhere | HTTPS, 10 MB at most, time limits, schemas, escaped output, redirects not followed |
| A PDF or a configuration to import | Fill the memory, write what a form would refuse | Limits on size, number and length of the parts of the PDF; the same schemas as the forms |
| An address of a destination | Make Apprise read a file of the container | The parameters that open files are refused |
| A package or an Action that turns hostile | Get into the image | Few packages, versions and hashes locked, Actions pinned to a commit, seven days of wait before an update, npm audit, Trivy |

Whoever controls the machine, Docker or the data folder is out of the model.

## Trust boundaries

| Boundary | What crosses it | Check |
|---|---|---|
| Browser → app | Forms, JSON, files, cookies | Size, origin, session (`src/web/app.tsx`), then the schemas (`src/config.ts`, `src/tickets/model.ts`, `src/web/routes/devices.ts`) |
| Reverse proxy → app | Address of the visitor | Believed only with `TRUST_PROXY=1` (`src/web/app.tsx`) |
| Circuits → app | Programmes, prices, seat maps | Host, size and time (`src/http.ts`, `src/circuits/t18.ts`), format (`src/uci.ts`, `src/webtic-direct.ts`, `src/circuits/`) |
| App → push servers | Address given by the browser | Only the hosts of Google, Mozilla, Apple and Microsoft, over HTTPS and on the usual port (`src/web-push.ts`) |
| App → Apprise | Address and text | A process for each destination, without a shell, which gets only its own address; 70 seconds at most (`src/apprise.ts`) |
| App → log | Errors and data | Known secrets and anything shaped like a Telegram token are removed (`src/log.ts`) |
| Container → host | Data folder | User 99:100 or the one chosen, no capability, works on a read-only file system (`docker-entrypoint.sh`) |

## Design principles

Those of Saltzer and Schroeder.

| Principle | How it is applied |
|---|---|
| Economy of mechanism | One process and a folder of files; six npm packages and Apprise at run time |
| Fail-safe defaults | A new route is behind the sign-in unless it is added to a list; a host out of the list is refused; an `access.json` that cannot be read closes the app instead of opening it |
| Complete mediation | One check of the session for every request that is not in the public list; one client for UCI, Webtic, The Space and GitHub |
| Open design | Code and documents are public; only the keys are secret |
| Separation of privilege | A passkey asks for the device and for its unlock |
| Least privilege | No root and no capability after the start; each job of the workflows has only the permissions it uses |
| Least common mechanism | Apprise runs apart, with an environment of its own, only for the time of a message |
| Psychological acceptability | Passkeys in place of the password; the errors say what to do |

## Common weaknesses

| Weakness | How it is countered |
|---|---|
| Cross-site scripting (CWE-79) | The JSX of Hono escapes the text, and so do the drawings of halls, charts and cards; scripts run only from the app or with the nonce of the page |
| Cross-site request forgery (CWE-352) | Check of the origin, `SameSite` cookies |
| Command injection (CWE-78) | One command, fixed, without a shell; the message goes through the input and the address through a variable |
| Path traversal (CWE-22) | Names of the assets checked against a pattern; the data folder refuses `..` and absolute paths |
| Server-side request forgery (CWE-918) | Closed lists of hosts. The destinations are the exception, and a [known limit](../SECURITY.md#what-is-in-scope) |
| Broken authentication (CWE-287, CWE-307) | scrypt with a salt, comparison in constant time, wait after five attempts, passkeys checked by SimpleWebAuthn with a signed challenge, valid once and for five minutes |
| Weak session handling (CWE-384, CWE-613) | Signed cookie, `HttpOnly`, `Secure` over HTTPS, 30 days at most; a new password or a deleted passkey closes the other sessions |
| Secrets in the log (CWE-532) | Removed before the line is written |
| Exhaustion of resources (CWE-400, CWE-409) | Limits on size, time, queue, days read, cinemas per hunt and expansion of a PDF |
| Vulnerable components (CWE-1395) | Dependabot every week, npm audit on every pull request, Trivy on the image before a release |

There is no SQL and no database.

## How it is verified

On every pull request: about 1700 tests with at least 90% coverage (80% for the pages), types in strict mode, ESLint, npm audit, zizmor on the workflows, CodeQL with the `security-extended` queries, and a test of the running container. `tests/web-access.test.ts` asks for every page and every action without a session, and sends one from another site; `tests/http.test.ts`, `tests/web-push.test.ts`, `tests/apprise-address.test.ts` and `tests/log.test.ts` cover the other boundaries. No one outside the project has reviewed it.
