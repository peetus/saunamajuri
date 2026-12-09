import { defineConfig } from "vitest/config";

// UTC, as on Lambda and in CI. On a machine set to Helsinki time, code that
// forgot its timeZone option would still pass every test.
process.env.TZ = "UTC";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
  },
});
