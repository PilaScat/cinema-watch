import { describe, expect, it } from "vitest";
import { addressId, addressProblem, isTelegram, labelOf, schemeOf, secretsOf, splitAddresses, telegramAddress, withDefaults } from "../src/apprise-address.js";
import { fakeBotToken } from "./support/tokens.js";

const TOKEN = fakeBotToken(123456789, "a");

describe("splitAddresses", () => {
  it.each([
    ["one address", "ntfy://topic", ["ntfy://topic"]],
    ["spaces", "ntfy://a  json://b", ["ntfy://a", "json://b"]],
    ["commas", "ntfy://a,json://b", ["ntfy://a", "json://b"]],
    ["semicolons and spaces", "ntfy://a ; json://b;", ["ntfy://a", "json://b"]],
    ["one per line", "\nntfy://a\r\njson://b\n", ["ntfy://a", "json://b"]],
    ["a comma inside an address", "mailto://u:p@host?to=a@b.it,c@d.it json://b", ["mailto://u:p@host?to=a@b.it,c@d.it", "json://b"]],
    ["an address inside a parameter", "json://host/?next=http://other/x", ["json://host/?next=http://other/x"]],
    ["an address inside a parameter next to another address", "json://host/?next=http://other/x ntfy://a", ["json://host/?next=http://other/x", "ntfy://a"]],
    ["words before the first address", " ,hello ntfy://a", ["hello", "ntfy://a"]],
    ["no address", "hello", ["hello"]],
    ["nothing", " ,; ", []],
  ])("splits %s", (_name, text, expected) => {
    expect(splitAddresses(text)).toEqual(expected);
  });

  it("stays fast on a long run of separators", () => {
    const started = performance.now();
    splitAddresses(`ntfy://a${" ,;".repeat(50_000)}x`);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe("addressProblem", () => {
  it.each(["ntfy://topic", `tgram://${TOKEN}/4242`, "slack://A/B/C/#general", "mailto://u:p@host?to=a@b.it,c@d.it", "JSON://host/?templates=1", "json://host&template=1"])("accepts %s", (address) => {
    expect(addressProblem(address)).toBeNull();
  });

  it.each(["", "topic", "ntfy:/topic", "ntfy://", "ntfy://a b", "ntfy://a\nb", "ntfy://a\u0000b", "ntfy://a,json://b", "nt-fy://a", `${"a".repeat(33)}://b`])("refuses the shape of %j", (address) => {
    expect(addressProblem(address)).toBe("format");
  });

  it.each([
    "template=/etc/passwd",
    "keyfile=/etc/passwd",
    "subfile=/etc/passwd",
    "pgppub=/etc/passwd",
    "pgpprv=/etc/passwd",
    "TEMPLATE=/etc/passwd",
    "x=1&template=/etc/passwd",
    "x=1;template=/etc/passwd",
    "%74emplate=/etc/passwd",
    "template+=/etc/passwd",
    "%20template%20=/etc/passwd",
    "template%1f=/etc/passwd",
    "+template=/etc/passwd",
    "template",
  ])("refuses a parameter that reads a file: %s", (query) => {
    expect(addressProblem(`discord://id/token/?${query}`)).toBe("readsFile");
  });

  it("does not take the value of a parameter for its name", () => {
    expect(addressProblem("json://host/?x=template")).toBeNull();
  });

  it("reads a name that cannot be decoded as it is written", () => {
    expect(addressProblem("json://host/?%ZZ=1")).toBeNull();
  });
});

describe("withDefaults", () => {
  it("adds the parameters that are not written", () => {
    expect(withDefaults("ntfy://topic")).toBe("ntfy://topic?overflow=split&cto=10&rto=30&retry=2&wait=10");
  });

  it("keeps the ones that are written, whatever their case", () => {
    expect(withDefaults("ntfy://topic?RTO=5&overflow=truncate")).toBe("ntfy://topic?RTO=5&overflow=truncate&cto=10&retry=2&wait=10");
  });

  it("leaves an address with every parameter as it is", () => {
    const address = "ntfy://topic?overflow=split&cto=1&rto=1&retry=0&wait=1";
    expect(withDefaults(address)).toBe(address);
  });

  it("asks Telegram for an album and never lets it look for a chat", () => {
    expect(withDefaults(`tgram://${TOKEN}/4242`)).toBe(`tgram://${TOKEN}/4242?overflow=split&cto=10&rto=30&retry=2&wait=10&album=yes&detect=no`);
    expect(withDefaults(`TGRAM://${TOKEN}/?detect=yes&album=no`)).toBe(`TGRAM://${TOKEN}/?detect=yes&album=no&overflow=split&cto=10&rto=30&retry=2&wait=10&detect=no`);
  });
});

describe("schemes", () => {
  it("reads the scheme in lower case", () => {
    expect([schemeOf("NTFY://topic"), schemeOf("topic")]).toEqual(["ntfy", ""]);
  });

  it("tells Telegram from the other services", () => {
    expect([isTelegram(telegramAddress(TOKEN, "4242")), isTelegram("ntfy://tgram")]).toEqual([true, false]);
  });

  it("writes the address of a Telegram chat", () => {
    expect(telegramAddress(TOKEN, "-100123")).toBe(`tgram://${TOKEN}/-100123`);
  });
});

describe("labelOf", () => {
  it.each([
    ["the service and the last four characters", "ntfys://host/my-topic", "ntfys …opic"],
    ["Telegram by its name", "tgram://123456789:token/4242", "Telegram …4242"],
    ["no more than half of a short address", "ntfy://home", "ntfy …me"],
    ["one character of a very short one", "ntfy://a", "ntfy …a"],
    ["nothing of the parameters", "ntfy://my-topic?token=secret", "ntfy …opic"],
    ["the last piece before a final slash", "gotify://host/token/", "gotify …oken"],
  ])("shows %s", (_what, address, label) => {
    expect(labelOf(address)).toBe(label);
  });
});

describe("addressId", () => {
  it("is short, always the same, and different for another address", () => {
    expect(addressId("ntfy://a")).toMatch(/^[0-9a-f]{12}$/);
    expect(addressId("ntfy://a")).toBe(addressId("ntfy://a"));
    expect(addressId("ntfy://a")).not.toBe(addressId("ntfy://b"));
  });
});

describe("secretsOf", () => {
  it("lists the address and its pieces, the longest first, without the short ones", () => {
    const secrets = secretsOf("gotify://host.lan/SeCretToken/ab");
    expect(secrets).toEqual(expect.arrayContaining(["gotify://host.lan/SeCretToken/ab", "host.lan/SeCretToken/ab", "SeCretToken", "secrettoken", "host.lan"]));
    expect(secrets).not.toContain("ab");
    expect(secrets.map((secret) => secret.length)).toEqual(secrets.map((secret) => secret.length).sort((a, b) => b - a));
  });

  it("lists a bot token whole too, so that a minimum length does not leave its number out", () => {
    expect(secretsOf(telegramAddress(TOKEN, "4242"), 12)).toContain(TOKEN);
    expect(secretsOf(telegramAddress(TOKEN, "4242"), 12)).not.toContain("123456789");
  });

  it("lists a password both as written and decoded", () => {
    expect(secretsOf("ntfys://user:p%40ss%2Fword@host/topic")).toEqual(expect.arrayContaining(["p%40ss%2Fword", "p@ss/word", "user", "topic"]));
  });
});
