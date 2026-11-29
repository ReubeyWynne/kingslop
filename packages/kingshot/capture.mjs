import { failure, packets } from './packets.mjs';
import { snapshotDecoder } from './snapshots.mjs';
import { tcpFlows } from './tcp.mjs';

const ERRORS = new Set(['cancelled', 'invalid', 'truncated']);
const MAX_ACCOUNTS = 256;

/** Reads only authenticated account snapshots from existing capture bytes. */
export async function readCapture(chunks, { signal, onProgress } = {}) {
  const warnings = new Set(), accounts = new Map();
  const warn = (code) => warnings.add(code);
  const accountFor = (uid) => {
    let account = accounts.get(uid);
    if (!account) {
      if (accounts.size >= MAX_ACCOUNTS) { warn('flowLimit'); return; }
      account = { id: String(accounts.size + 1), sections: {} };
      accounts.set(uid, account);
    }
    return account;
  };
  const flows = tcpFlows(() => snapshotDecoder(accountFor, warn), warn);
  try {
    for await (const packet of packets(chunks, signal, onProgress, warn)) flows.accept(packet);
    flows.finish();
    return { accounts: [...accounts.values()].filter((account) => Object.keys(account.sections).length), warnings: [...warnings] };
  } catch (error) {
    throw failure(ERRORS.has(error?.code) ? error.code : 'read');
  }
}
