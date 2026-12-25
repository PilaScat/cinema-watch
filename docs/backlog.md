# Backlog

What is left to decide or to do in the next releases. A finished item is removed from here and goes in the
[CHANGELOG](../CHANGELOG.md).

## To do

| Item | What is needed |
|---|---|
| Same film still split in the search | Since v2026.11.2 the search and the pages of a cinema merge the versions of a film with a closed list of wordings (`src/movie-groups.ts`): on the catalogue of 12/11/2026, 786 titles became 609 films, and 567 since v2026.11.3, which joins the titles cut by the cinema, a bare `Infinity`, `&` and `e`, `Vos` or `Energia` without a dash in front, `O.V.` without a dash at the end, and a few more wordings (director in the hall, anniversary). Left apart on purpose, because merging them needs a guess: typos (`Avengers:Doomdsay`, `The Eco Chamber`, 5 films), added subtitles (`Carlo Acutis - Il Giovane Santo`, about 15 films), a title cut whose whole title is not in the catalogue (`La Maison Des Femmes - La Casa Delle Don`), a cut acronym or an abbreviation in the middle (`Operazione Z.U.C`, `Op. Z.U.C.C.A.`), wordings seen once (`+ Criticoni`, `Morning Glories`, `Pieraccioni Ospit`). |
| Foreign cinemas | Survey done on 16/11/2026: [foreign-circuits.md](foreign-circuits.md). Vue UK, Vue NL and CinemaxX DE run on the platform of The Space, with the same calls (programme and seat map read on Vue UK); the American circuits and Odeon, Pathé, Kinepolis and Multikino refuse a plain HTTP client. Put off by Filippo on 17/11/2026: too large for now. To start again, in this order: a registry of the circuits with no change of behaviour, then Vue NL and CinemaxX DE, then Vue UK. The places where a circuit is wired today and the choices to make then are in [Before any code](foreign-circuits.md#before-any-code). |
| Other circuits | Survey done on 16/11/2026: [italian-circuits.md](italian-circuits.md). Eplanet, Notorious, Cineplexx, Giometti (all 11, checked on 17/11), Movie Planet and Starplex sell through Webtic and are already in the list. The six Anteo and spazioCinema cinemas and the two Eplanet that were missing (Vasquez and Le Vigne) are in the list too, checked on 22/12. Left: Liveticket, which for cinemas gives programme and prices but not the taken seats: left in the backlog by Filippo on 17/11. |
| 18Tickets cinemas without a region | 3 out of 89 in the check of 15/12, down from 19 out of 83 on 12/11: Arena di Palazzo Ducale, Circuito A Quinto and Circuito Sul Mare, all in Genoa. To see whether their impressum lists them under another name. |
| Mutation of `watcher.ts` to measure | Run of 16/11 on the three files below 80%: `the-space.ts` 73.39%, `t18.ts` 76.30%, `watcher.ts` 78.75%. After the targeted tests of 16/11, measured per file with `stryker run --incremental --mutate <file>`: `the-space.ts` 83.49%, `t18.ts` 83.68%. `watcher.ts` was measured only on `failRound` (12 of 16 mutants killed); summed to the full run it gives about 80.1%, an estimate: a run on the whole file would confirm it (about four hours before the runs stopped drawing the pictures, shorter now). What survives is mostly log texts and equivalent mutants. |
| OpenSSF Scorecard score (7.8 on 23/12) | Thirteen checks out of eighteen are at 10. Maintained rises on its own from mid January 2027, when the repo is 90 days old: it is the only open alert in Security. CII-Best-Practices stays at 5, the passing badge, because silver is [left incomplete](MEMORY.md#tools). Code-Review and Branch-Protection stay low (see below), and Contributors is at 3. |

## Choices confirmed after the reviews

The reviews flagged them. They stay as they are and are written here so they do not come back as problems.

- "Seats freed" also fires when the seat map becomes readable for the first time with good seats: the first alert was text only, with the zone "not available".
- "Moved" also applies to a showing that disappeared in the previous round and is not yet cancelled, and to a change of time or hall on the same key.
- The state of a showing goes out at the start of the showing; the trend stays 30 days. The log rotates at 500 events and 500 rounds, so it is not cleaned per showing.
- The comparison with `UI_PASSWORD` uses `scrypt` with a per-process salt: no hash of it is stored. The password created on the page is stored as a salted `scrypt` hash.
- The seat maps per round stay configurable from 1 to 10 (default 3).
- The calls of Apprise do not pass through the guarded client of `http.ts`: the hosts are the ones whoever runs the app writes in the destinations, `http` and the local network included (a Gotify or an ntfy at home). The devices have a client of their own, limited to the servers of the browsers.
- Scorecard Code-Review (0) and Branch-Protection (3): since 19/10 `main` is entered only with a pull request and green CI, even for admins, and since 25/12 only from a branch that contains the latest `main`, but to raise them further the approvals of a reviewer other than the author are needed, which a single maintainer does not have. The two alerts in Security are closed as "won't fix" with this reason.
