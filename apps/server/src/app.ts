import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { registerMessages } from "./messages";

export function buildApp(options: FastifyServerOptions = {}): FastifyInstance {
  const app = Fastify(options);
  registerMessages(app);

  app.get("/health", async () => ({ status: "ok" }));

  return app;
}
