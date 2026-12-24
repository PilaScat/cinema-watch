import { createECDH } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { setMessageLocale } from "../src/i18n/messages.js";
import { createPushKey, encrypt, MAX_PAYLOAD, payloadOf, publicKeyOf, pushServiceOf, sendPush, subscriptionSchema } from "../src/web-push.js";
import { FakePush, PUSH_HOST } from "./support/fake-push.js";

const RFC_8291 = {
  text: "When I grow up, I want to be a watermelon",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  sender: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  body: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

describe("push message", () => {
  it("is encrypted as in the example of RFC 8291", () => {
    const { text, auth, p256dh, sender, body } = RFC_8291;
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(sender, "base64url");

    expect(encrypt(text, { p256dh, auth }, { ecdh, salt: Buffer.from(body, "base64url").subarray(0, 16) }).toString("base64url")).toBe(body);
  });

  it("loses the last lines when it is too long, and says so", () => {
    const lines = Array.from({ length: 400 }, (_, line) => `${line} è disponibile`);
    const payload = payloadOf({ title: "T", body: lines.join("\n"), path: "/" });
    const { body } = JSON.parse(payload) as { body: string };

    expect(Buffer.byteLength(payload)).toBeLessThanOrEqual(MAX_PAYLOAD);
    expect(body.startsWith("0 è disponibile\n1 è disponibile\n")).toBe(true);
    expect(body.endsWith("\n…")).toBe(true);
    expect(encrypt(payload, new FakePush().subscription().keys).length).toBeLessThanOrEqual(4_096);
  });

  it("goes only to the push services of the browsers, over HTTPS", () => {
    const known = [
      "https://fcm.googleapis.com/fcm/send/x",
      "https://jmt17.google.com/x",
      "https://updates.push.services.mozilla.com/wpush/v2/x",
      "https://web.push.apple.com/x",
      "https://wns2-am3p.notify.windows.com/w/?token=x",
    ];
    const strange = [
      "http://fcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
      "https://me@fcm.googleapis.com/x",
      "https://fcm.googleapis.com.example.test/x",
      "https://192.168.1.1/x",
      "https://notify.windows.com.example.test/x",
      "https://xnotify.windows.com/x",
      "nonsense",
    ];

    expect(known.map(pushServiceOf)).toEqual(["Google", "Google", "Mozilla", "Apple", "Microsoft"]);
    expect(strange.map(pushServiceOf)).toEqual(strange.map(() => null));
  });

  it("refuses a subscription with keys of the wrong length or of a strange service", () => {
    const { endpoint, keys } = new FakePush().subscription();
    const wrong = [{}, { endpoint: "https://192.168.1.1/x", keys }, { endpoint, keys: { ...keys, auth: "c2hvcnQ" } }, { endpoint, keys: { ...keys, p256dh: "é" } }, { endpoint: `${endpoint}${"x".repeat(2_000)}`, keys }];

    expect(subscriptionSchema.safeParse({ endpoint, keys, expirationTime: null }).data).toEqual({ endpoint, keys });
    expect(wrong.map((subscription) => subscriptionSchema.safeParse(subscription).success)).toEqual(wrong.map(() => false));
  });
});

describe("sendPush", () => {
  const now = Date.parse("2026-12-01T10:00:00Z");
  const note = { title: "Dune", body: "New showings", path: "/hunts/a" };
  const key = createPushKey();
  let phone: FakePush;
  const send = () => sendPush(phone.subscription(), note, { key, now, fetch: phone.fetch });

  beforeEach(() => {
    setMessageLocale("en");
    phone = new FakePush();
  });

  it("signs the message, keeps it for a day and follows no redirect", async () => {
    const outcome = await send();
    const [received] = phone.received;

    expect(outcome).toEqual({ error: null, isLost: false });
    expect(received?.message).toEqual(note);
    expect(received?.claims).toEqual({ aud: `https://${PUSH_HOST}`, exp: now / 1000 + 12 * 60 * 60, sub: "https://github.com/PilaScat/cinema-watch" });
    expect(received?.key).toBe(publicKeyOf(key));
    expect(Object.fromEntries(received?.headers ?? [])).toMatchObject({ "content-encoding": "aes128gcm", ttl: "86400", urgency: "high" });
    expect(received?.redirect).toBe("error");
  });

  it("knows a subscription that is over from a refusal", async () => {
    const answers: unknown[] = [];
    for (const status of [404, 410, 403, 503]) {
      phone.refusal = { status, text: status === 503 ? "later  please" : "" };
      answers.push(await send());
    }

    expect(answers).toEqual([
      { error: "subscription over, it renews by opening the app on that device", isLost: true },
      { error: "subscription over, it renews by opening the app on that device", isLost: true },
      { error: "answer 403", isLost: false },
      { error: "answer 503: later please", isLost: false },
    ]);
  });

  it("keeps the address and the keys of the device out of the reason", async () => {
    const { endpoint, keys } = phone.subscription();
    phone.refusal = { status: 400, text: `${endpoint} phone-token ${keys.auth}` };

    expect((await send()).error).toBe("answer 400: *** *** ***");
  });

  it("tells a timeout from a network that is down", async () => {
    phone.failure = new DOMException("late", "TimeoutError");
    const late = await send();
    phone.failure = new TypeError("fetch failed");
    const down = await send();

    expect([late, down]).toEqual([
      { error: "No answer in time", isLost: false },
      { error: "network unreachable", isLost: false },
    ]);
  });
});
