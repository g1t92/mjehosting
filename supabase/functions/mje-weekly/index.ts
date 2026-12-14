import { createWeeklyHandler } from "./handler.ts";
Deno.serve(createWeeklyHandler((name) => Deno.env.get(name)));
