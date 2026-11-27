/** For standalone scripts / the worker: load .env if present (existing env vars win). */
try {
  process.loadEnvFile?.('.env');
} catch {
  /* no .env file */
}
