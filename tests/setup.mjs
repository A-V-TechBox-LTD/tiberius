// Lets Node run the app's own files as they are: "@/x" is src/x, and an address without an ending is a .ts file or a
// folder's index.ts
import { existsSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const src = fileURLToPath(new URL("../src/", import.meta.url));
registerHooks({
  resolve(specifier, context, next) {
    const base = specifier.startsWith("@/") ? src + specifier.slice(2)
      : /^\.\.?\//.test(specifier) && context.parentURL?.startsWith("file:") && !context.parentURL.includes("/node_modules/") ? fileURLToPath(new URL(specifier, context.parentURL)) : null;
    const file = base && [base, `${base}.ts`, `${base}/index.ts`].find(f => existsSync(f) && statSync(f).isFile());
    if (file) return next(pathToFileURL(file).href, context);
    try { return next(specifier, context); }
    catch (err) {   // "next/server": Next.js adds the ending itself
      if (err.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith("next/")) return next(`${specifier}.js`, context);
      throw err;
    }
  },
});
