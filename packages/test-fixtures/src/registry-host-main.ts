// The fixture MCP registry as its own process (manual runs and screenshots): prints READY <base>.
import { startRegistryHost } from './registry-host.js';

const host = await startRegistryHost();
console.log(`READY ${host.base}`);
