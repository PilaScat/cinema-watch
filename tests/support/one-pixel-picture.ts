import { vi } from "vitest";

const ONE_PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

vi.mock(import("../../src/png.js"), async (original) => ({
  ...(await original()),
  svgToPng: () => ONE_PIXEL,
}));
