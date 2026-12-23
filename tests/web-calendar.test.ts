import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { TicketDraft } from "../src/tickets/model.js";
import { createHarness, type Harness } from "./support/harness.js";
import { createWebApp } from "./support/web.js";

let harness: Harness;

beforeEach(async () => {
  harness = await createHarness();
});

afterEach(async () => {
  await harness.dispose();
});

const SHOWING = "/showings/5116-575978";
const QUERY = "movie=dune-parte-tre&theatre=uci-cinemas-verona";
const CODE = "00112233AABBCCDD";
const draft: TicketDraft = { title: "Dune: Parte Tre", day: "2026-12-21", time: "20:20", theatre: "UCI Cinemas Verona", address: "Via Prova, 1", room: "SALA 1 IMAX", sector: "PLATEA", row: "H", seat: "9", kind: "Intero", total: 14.9, order: "PROVA", code: CODE };

function googleLinks(html: string): URL[] {
  return [...html.matchAll(/href="(https:\/\/calendar\.google\.com\/[^"]+)"/g)].map((match) => new URL((match[1] ?? "").replaceAll("&amp;", "&")));
}

const unfolded = (file: string) => file.replaceAll("\r\n ", "");

describe("calendar of a showing", () => {
  it("offers Google Calendar and the file, with film, cinema, hall and end", async () => {
    const { instance } = await createWebApp(harness);

    const html = await (await instance.request(`${SHOWING}?${QUERY}`)).text();
    const [google] = googleLinks(html);
    const response = await instance.request(`${SHOWING}/calendar.ics?${QUERY}`);
    const file = unfolded(await response.text());

    expect(html).toContain("Aggiungi al calendario");
    expect(html).toContain(`href="${SHOWING}/calendar.ics?movie=dune-parte-tre&amp;theatre=uci-cinemas-verona"`);
    expect(google?.searchParams.get("text")).toBe("Dune: Parte Tre");
    expect(google?.searchParams.get("dates")).toMatch(/^20261215T203000\/2026121[56]T\d{4}00$/);
    expect(google?.searchParams.get("location")).toMatch(/^UCI Cinemas Verona, /);
    expect(google?.searchParams.get("details")).toContain("IMAX");
    expect(google?.searchParams.get("details")).not.toContain("http");
    expect(response.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe('inline; filename="showing-5116-575978.ics"');
    expect(file).toContain("UID:showing-5116-575978@cinema-watch\r\n");
    expect(file).toContain("DTSTART:20261215T193000Z\r\n");
    expect(file).toContain("SUMMARY:Dune: Parte Tre\r\n");
  });

  it("links the seat map only with a public URL, and knows the cinema from the hunt", async () => {
    const { instance, watcher, huntId } = await createWebApp(harness, { mutate: (config) => (config.settings.publicUrl = "https://cinema.example/") });
    await watcher.tick();

    const [google] = googleLinks(await (await instance.request(`${SHOWING}?hunt=${huntId}`)).text());

    expect(google?.searchParams.get("details")).toContain(`\nhttps://cinema.example${SHOWING}?hunt=${huntId}`);
    expect(google?.searchParams.get("location")).toMatch(/^UCI Cinemas Verona, /);
  });

  it("is not offered once the showing has started", async () => {
    const { instance } = await createWebApp(harness);
    harness.set(Date.parse("2026-12-15T19:30:00Z"));

    const html = await (await instance.request(`${SHOWING}?${QUERY}`)).text();

    expect(html).toContain("Dune");
    expect(html).not.toContain("Aggiungi al calendario");
  });

  it("answers not found for a malformed address and 502 when the hall cannot be read", async () => {
    const { instance } = await createWebApp(harness);

    expect((await instance.request("/showings/nope/calendar.ics")).status).toBe(404);
    expect((await instance.request(`${SHOWING}/calendar.ics?theatre=Bad_Slug`)).status).toBe(404);
    expect((await instance.request("/showings/5116-1/calendar.ics")).status).toBe(502);
  });
});

describe("calendar of a ticket", () => {
  it("carries the seat and the address, never the entry code, and stops when the ticket is archived", async () => {
    const { instance, watcher } = await createWebApp(harness);
    const [ticket] = await watcher.tickets.add([draft]);
    const path = `/tickets/${ticket?.id}/calendar.ics`;

    const html = await (await instance.request("/tickets")).text();
    const [google] = googleLinks(html);
    const response = await instance.request(path);
    const file = unfolded(await response.text());
    harness.set(Date.parse("2026-12-22T09:00:00Z"));
    const archived = await (await instance.request("/tickets")).text();

    expect(html).toContain(`href="${path}"`);
    expect(google?.searchParams.get("dates")).toBe("20261221T202000/20261221T232000");
    expect(google?.searchParams.get("location")).toBe("UCI Cinemas Verona, Via Prova, 1");
    expect(google?.searchParams.get("details")).toBe("SALA 1 IMAX · Fila H · Posto 9");
    expect(file).toContain(`UID:ticket-${ticket?.id}@cinema-watch\r\n`);
    expect(file).toContain("DESCRIPTION:SALA 1 IMAX · Fila H · Posto 9\r\n");
    expect(file).not.toContain(CODE);
    expect(html).not.toContain(CODE);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(archived).toContain("Archiviati (1)");
    expect(archived).not.toContain("Aggiungi al calendario");
    expect((await instance.request("/tickets/zzzzzzzzzzzz/calendar.ics")).status).toBe(404);
  });

  it("leaves out row, seat and cinema when the ticket has none", async () => {
    const { instance, watcher } = await createWebApp(harness);
    await watcher.tickets.add([{ ...draft, theatre: "", address: "", room: "", row: "", seat: "" }]);

    const [google] = googleLinks(await (await instance.request("/tickets")).text());

    expect(google?.searchParams.get("location")).toBe("");
    expect(google?.searchParams.get("details")).toBe("");
  });

  it("stays behind the password", async () => {
    const { instance } = await createWebApp(harness, { env: { UI_PASSWORD: "segreta" } });

    expect((await instance.request(`${SHOWING}/calendar.ics`)).headers.get("location")).toMatch(/^\/login/);
    expect((await instance.request("/tickets/aaaaaaaaaaaa/calendar.ics")).headers.get("location")).toMatch(/^\/login/);
  });
});
