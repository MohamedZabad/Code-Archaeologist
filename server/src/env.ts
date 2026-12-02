import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Loads server/.env (next to src/ and dist/) before anything else reads process.env.
// Values already set in the real environment, for example on Render, win over the file.
const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.env');
try {
  process.loadEnvFile(file);
  console.log(`Loaded settings from ${file}`);
} catch {
  console.log(`No .env file at ${file}; using the process environment only`);
}
