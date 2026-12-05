import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

// Set the trial profile before core.mjs loads its environment-based model setting.
process.env.OPENAI_MODEL='gpt-6.2-astra';
process.env.CBI_PACKAGE='cbi-agent-v1/cbi-agent-v1';
process.env.CBI_DATA_DIR=resolve(process.env.CBI_DATA_DIR || fileURLToPath(new URL('../.cbi-local/',import.meta.url)),'design');
process.argv.push('--design');
await import('./cli.mjs');
