<p align="center"><img src="assets/logo.svg" alt="" width="96"></p>

<h1 align="center">Cinema Watch</h1>

<p align="center">Cacce ai biglietti dei cinema italiani, con avvisi sul servizio che si preferisce e la pianta della sala.</p>

<p align="center"><a href="README.md">English</a></p>

<p align="center">
  <a href="https://github.com/PilaScat/cinema-watch/releases/latest"><img src="https://img.shields.io/github/v/release/PilaScat/cinema-watch" alt="Versione"></a>
  <a href="https://github.com/PilaScat/cinema-watch/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/PilaScat/cinema-watch/ci.yml" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/PilaScat/cinema-watch" alt="Licenza"></a>
  <a href="https://github.com/PilaScat/cinema-watch/commits/main"><img src="https://img.shields.io/github/last-commit/PilaScat/cinema-watch" alt="Ultimo commit"></a>
  <br>
  <a href="https://github.com/PilaScat/cinema-watch/pkgs/container/cinema-watch"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fipitio.github.io%2Fbackage%2FPilaScat%2Fcinema-watch%2Fcinema-watch.json&amp;query=%24.downloads&amp;label=ghcr%20pulls" alt="Download dell'immagine"></a>
  <a href="https://github.com/PilaScat/cinema-watch/pkgs/container/cinema-watch"><img src="https://ghcr-badge.egpl.dev/pilascat/cinema-watch/size" alt="Dimensione dell'immagine"></a>
  <a href="https://github.com/PilaScat/cinema-watch/pkgs/container/cinema-watch"><img src="https://img.shields.io/badge/docker-amd64%20%7C%20arm64-2496ED?logo=docker&amp;logoColor=white" alt="Piattaforme"></a>
  <a href="https://ca.unraid.net/apps/cinema-watch-135myu911wky8l"><img src="https://img.shields.io/badge/Unraid-Community%20Apps-F15A2C?logo=unraid&amp;logoColor=white" alt="Unraid Community Apps"></a>
  <br>
  <a href="https://scorecard.dev/viewer/?uri=github.com/PilaScat/cinema-watch"><img src="https://api.scorecard.dev/projects/github.com/PilaScat/cinema-watch/badge" alt="OpenSSF Scorecard"></a>
  <a href="https://www.bestpractices.dev/projects/15670"><img src="https://www.bestpractices.dev/projects/15670/badge" alt="OpenSSF Best Practices"></a>
  <a href="https://github.com/sponsors/PilaScat"><img src="https://img.shields.io/badge/sponsor-GitHub-ea4aaa?logo=githubsponsors" alt="Sponsor"></a>
  <a href="https://github.com/PilaScat/cinema-watch/stargazers"><img src="https://img.shields.io/github/stars/PilaScat/cinema-watch?style=social" alt="Stelle su GitHub"></a>
</p>

## Cosa fa

- **Cacce**: un film (anche non ancora in programmazione, cercato per titolo), uno o più cinema, i formati di sala (IMAX, XL, Infinity Vision…) e le date, con filtri facoltativi per orario (anche diverso per ogni giorno della settimana), giorni della settimana e lingua.
- **Avvisi su Telegram, ntfy, Discord, email e [oltre cento altri servizi](docs/notifications.md)**, con [Apprise](https://github.com/caronc/apprise): nuovi spettacoli, posti liberati, ultimi posti, spettacoli annullati o spostati, con la pianta della sala e i migliori posti liberi. Un telefono o un computer può anche [riceverli dal browser](docs/notifications.md#this-device), dietro HTTPS.
- **Zona buona**: le file e i posti che vanno bene, relativi alla sala o fissati cliccando sulla pianta, con il numero di posti vicini richiesto.
- **Link nel messaggio**: Acquista, Apri sala e Apri caccia. Aggiorna ora, Silenzia 24 h e Acquistato sono nella web UI.
- **Cinema**: UCI Cinemas, i 35 The Space Cinema, circa 300 cinema che vendono con Webtic (Notorious, Cinelandia, Movie Planet e molti indipendenti) e i cinema 18Tickets, ordinabili per distanza da casa; un cinema 18Tickets che manca si aggiunge nelle Impostazioni.
- **Biglietti**: dal PDF dell'ordine, una card col codice d'ingresso per ogni biglietto, da salvare in Google Wallet, scaricare, condividere o inviare alle destinazioni degli avvisi ([come](docs/tickets.md)).
- **Calendario**: uno spettacolo o un biglietto va in Google Calendar o in un file .ics ([come](docs/calendar.md)).
- **Web UI**: cacce, programmazione con durata, prezzi, filtri per formato e lingua, spettacoli di oggi già iniziati e cinema preferiti, pagina dello spettacolo con la pianta dal vivo e l'andamento dei posti, una sola ricerca per film, anche con un errore di battitura, cinema e città; si installa come app dietro HTTPS.

<p align="center">
  <img src="docs/img/pianta.png" width="32%" alt="La pianta della sala come arriva con un avviso">
  <img src="docs/img/home.png" width="32%" alt="Le cacce">
  <img src="docs/img/cinema.png" width="32%" alt="I cinema dal più vicino a casa">
</p>

<p align="center">La pianta di un avviso, le cacce e i cinema per distanza da una casa d'esempio a Milano.</p>

## Stack

- Node 24 e TypeScript
- Hono, con JSX lato server
- Tailwind v4, compilato in fase di build
- resvg per i PNG delle piante
- Apprise 2.4 per inviare gli avvisi, col suo Python dentro l'immagine
- zod per validare configurazione e risposte delle API
- dati in file JSON e JSONL, nessun database
- immagine `ghcr.io/pilascat/cinema-watch` per amd64 e arm64, circa 221 MB, utente 99:100, compatibile con `--read-only`; a riposo il processo usa circa 50 MiB di memoria propria (misurati su Unraid il 18/10/2026; `docker stats` mostra di più perché conta anche la cache dei file)

## Avvio rapido

### Su Unraid

1. Aprire la scheda **Apps**, cercare `cinema-watch` e premere **Install**.
2. Il template propone già la cartella dei dati `/mnt/user/appdata/cinema-watch` e `PUID` 99 / `PGID` 100: basta premere **Apply**.

I dettagli (percorso, proprietario, rete) sono in [docs/operations.md](docs/operations.md#deploy-on-unraid).

### Con Docker

```sh
docker run -d --name cinema-watch \
  -p 8790:8790 \
  -v /percorso/dati:/data \
  -e PUID=1000 -e PGID=1000 \
  --read-only --tmpfs /tmp \
  --security-opt=no-new-privileges \
  --restart unless-stopped \
  ghcr.io/pilascat/cinema-watch:latest
```

`PUID` e `PGID` sono l'utente e il gruppo a cui va la cartella dei dati (`id` li mostra; su Unraid 99 e 100). All'avvio il container dà loro la cartella e fa girare l'app con quell'utente, quindi non serve nessun `chown` a mano.

### Con Docker Compose

Il file [docker-compose.yml](docker-compose.yml) è un esempio con le stesse opzioni, con i dati in `./data`:

```sh
mkdir cinema-watch && cd cinema-watch
wget https://raw.githubusercontent.com/PilaScat/cinema-watch/main/docker-compose.yml
docker compose up -d
```

Se `id` non dà 1000, prima dell'avvio vanno cambiati `PUID` e `PGID` nel file.

### Primi passi

1. Aprire `http://IP:8790` e creare la password: lo fa la prima persona che apre l'app. Se la porta è raggiungibile da altri, impostare `UI_PASSWORD` prima del primo avvio.
2. In Impostazioni, sezione Destinazioni, aggiungere un nome e l'indirizzo del servizio che riceve gli avvisi, per esempio `ntfy://argomento` o `tgram://TOKEN/CHAT` ([come si scrive](docs/notifications.md)), salvare e premere Invia prova. In HTTPS basta Aggiungi questo dispositivo.
3. Premere Aggiungi caccia e compilare film, cinema, formati e date.
4. Facoltativo: in Impostazioni, sezione Casa e distanza, impostare la posizione di casa ("lat, lon" da Google Maps, oppure "Usa la mia posizione" aprendo l'app in HTTPS) e un raggio massimo. Cinema, ricerca e scelta dei cinema nelle cacce si ordinano allora per distanza.

### Sviluppo in locale

```sh
npm ci
npm run build
DATA_DIR=./data node dist/server.js
```

I quattro controlli da far passare prima di consegnare:

```sh
npm test
npx tsc --noEmit
npm run lint
npm run build
```

Altri comandi:

- `node dist/server.js --dry-run` esegue un giro contro le API vere. Messaggi e piante finiscono in `DATA_DIR/dry-run` e non viene inviato nulla.
- `sh scripts/smoke.sh` prova il container: immagine, avvio in sola lettura, `PUID`/`PGID`, route, permessi, arresto, giro a secco. Il dettaglio è in [docs/operations.md](docs/operations.md#smoke-test).

## Rilascio e deploy

Un rilascio è un tag annotato `vAAAA.MM.N`, che fa partire `release.yml`: verifica, scansione, immagini amd64 e arm64, attestazione e Release su GitHub. Su Unraid si installa con il template [cinema-watch.xml](https://github.com/PilaScat/unraid-templates/blob/main/cinema-watch/cinema-watch.xml) del repo [unraid-templates](https://github.com/PilaScat/unraid-templates). Tutti i passaggi sono in [docs/operations.md](docs/operations.md).

## Variabili d'ambiente

| Variabile | Predefinito | Significato |
|---|---|---|
| `PUID` | `99` | Utente a cui va la cartella dei dati e con cui gira l'app. |
| `PGID` | `100` | Gruppo a cui va la cartella dei dati e con cui gira l'app. |
| `PORT` | `8790` | Porta della web UI. |
| `DATA_DIR` | `/data` | Cartella di configurazione, stato, piante, andamento e registro. |
| `UI_PASSWORD` | vuota | Password della web UI, che prende il posto di quella creata nella prima pagina e non si cambia dalle Impostazioni. Vuota: la crea la prima persona che apre l'app. Va impostata prima del primo avvio se la porta è raggiungibile fuori dalla rete di casa. |
| `TRUST_PROXY` | vuota | Con `1` l'app prende l'IP del client dall'ultimo valore di `X-Forwarded-For`, quello aggiunto dal proxy, per il blocco dei tentativi di accesso. Serve dietro un reverse proxy. |
| `APPRISE_URLS` | vuota | Destinazioni degli avvisi, separate da uno spazio o da una virgola. Vale solo se nelle Impostazioni non ce ne sono. |
| `TELEGRAM_TOKEN`, `TELEGRAM_CHAT_ID` | vuote | Token del bot e chat di una sola destinazione Telegram. Valgono solo insieme, se non ce ne sono né nelle Impostazioni né in `APPRISE_URLS`. |

Le Impostazioni mostrano quando le destinazioni arrivano dall'ambiente.

## Limiti

- Funziona con UCI Cinemas, The Space Cinema e i cinema che vendono i biglietti con Webtic o 18Tickets; altri circuiti no.
- I cinema 18Tickets non hanno coordinate e vanno in fondo all'ordine per distanza.
- L'elenco dei cinema Webtic si aggiorna con un controllo settimanale: al primo avvio si completa in circa mezz'ora.
- Le API usate sono pubbliche ma non ufficiali e possono cambiare senza preavviso.
- I posti si leggono senza login.
- L'acquisto resta a mano: il login UCI ha Cloudflare e captcha, Webtic, The Space e 18Tickets chiedono l'account, e l'app non li tocca.

## Documentazione

I documenti sono in inglese.

| File | Argomento |
|---|---|
| [docs/MEMORY.md](docs/MEMORY.md) | Decisioni e trappole del progetto. |
| [docs/architecture.md](docs/architecture.md) | Le parti dell'app, un giro, le pagine e i dati. |
| [docs/security-design.md](docs/security-design.md) | Cosa aspettarsi dalla sicurezza, minacce e protezioni. |
| [docs/roadmap.md](docs/roadmap.md) | Cosa farà e cosa non farà il progetto fino alla fine del 2027. |
| [docs/api.md](docs/api.md) | API di UCI e Webtic usate, API esposte dall'app. |
| [docs/notifications.md](docs/notifications.md) | Destinazioni, avvisi, link e limiti di invio. |
| [docs/tickets.md](docs/tickets.md) | Biglietti dal PDF dell'ordine, card e Google Wallet. |
| [docs/calendar.md](docs/calendar.md) | Spettacoli e biglietti in Google Calendar o in un file .ics. |
| [docs/homepage.md](docs/homepage.md) | Widget per gethomepage. |
| [docs/operations.md](docs/operations.md) | Deploy, aggiornamenti, backup, rilascio e smoke test. |
| [docs/UI-COPY.md](docs/UI-COPY.md) | Regole per i testi visibili. |
| [docs/foreign-circuits.md](docs/foreign-circuits.md) | Ricognizione dei circuiti fuori dall'Italia: cosa si legge senza login. |
| [docs/italian-circuits.md](docs/italian-circuits.md) | Ricognizione delle piattaforme di biglietteria italiane non coperte. |
| [docs/backlog.md](docs/backlog.md) | Cosa resta da decidere o da fare nei prossimi rilasci. |
| [docs/best-practices.md](docs/best-practices.md) | Come si tengono le risposte per il badge OpenSSF Best Practices. |
| [CHANGELOG.md](CHANGELOG.md) | Note di ogni versione. |
| [SECURITY.md](SECURITY.md) | Come segnalare una vulnerabilità. |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Come segnalare un problema e proporre una modifica. |
| [GOVERNANCE.md](GOVERNANCE.md) | Chi decide, e cosa succede se il maintainer si ferma. |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) | Come comportarsi con gli altri e come segnalare chi non lo fa. |

## Contribuire

Bug e proposte si aprono come issue; le vulnerabilità si segnalano in privato come spiega [SECURITY.md](SECURITY.md). Come preparare una pull request e quali controlli deve passare è in [CONTRIBUTING.md](CONTRIBUTING.md).

## Licenza e crediti

Licenza MIT, vedi [LICENSE](LICENSE); le note delle parti di terzi sono in [NOTICE](NOTICE). Autore: Filippo Scatigna (PilaScat).

- [KiraPC/italian-cinema-mcp](https://github.com/KiraPC/italian-cinema-mcp) (MIT): da qui viene l'API della programmazione UCI.
- Font Bebas Neue e Barlow (OFL).
- [Apprise](https://github.com/caronc/apprise) (BSD 2-Clause): invia gli avvisi.
- Icone Lucide (ISC).

Non affiliato a UCI Cinemas, a Webtic né ai cinema elencati.
