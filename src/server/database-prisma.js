// server.js (tsx) and the Next.js bundle (webpack) both use the .ts file.
// This file only exists because webpack resolves .js before .ts.
export * from "./database-prisma.ts";
export { default } from "./database-prisma.ts";
