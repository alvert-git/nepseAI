import { env } from '../config/env';
import { checkBackups } from '../services/backupAi';

/** Checks the backup AI keys in .env without printing them: npm run check:ai */
async function main() {
  console.log(`Gemini: ${env.defaultGeminiApiKey ? 'key found (not tested here)' : 'no key in .env'}`);
  for (const line of await checkBackups()) console.log(line);
}

main();
