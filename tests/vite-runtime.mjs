import { createServer } from "vite";

export async function createRuntime() {
  const server = await createServer({
    configFile: "vite.config.ts",
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  });
  return {
    server,
    load: (modulePath) => server.ssrLoadModule(modulePath),
    close: () => server.close(),
  };
}
