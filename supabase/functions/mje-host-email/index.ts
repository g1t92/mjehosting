import { createHandler } from "./handler.ts";
// Pin the existing mje-test-email administrator ID and inbox without publishing either.
Deno.serve(
  createHandler(
    "5a0464c1d31875c6d73b6caff1b5931cbdedb3437b2747bb19d6bc4ddfd1750e",
    (name) => Deno.env.get(name),
  ),
);
