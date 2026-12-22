import { defineConfig, mergeConfig } from "vitest/config";
import base from "./vitest.config.js";

export default mergeConfig(
  base,
  defineConfig({
    test: {
      exclude: ["tests/png.test.ts"],
      setupFiles: ["tests/support/one-pixel-picture.ts"],
    },
  }),
);
