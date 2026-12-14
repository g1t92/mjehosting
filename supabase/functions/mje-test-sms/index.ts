import { createSmsHandler } from "./handler.ts";
Deno.serve(createSmsHandler((name) => Deno.env.get(name)));
