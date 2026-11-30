import { readCapture } from '../packages/kingshot/capture.mjs';
import { projectCapture } from './capture-proposals.mjs';

async function fingerprint(account) {
  // Deduplicate redacted observations, without materialising or retaining the capture file.
  // Island copies are not ledger facts. Keep the digest of existing account imports stable.
  const { island, ...facts } = account.sections;
  const bytes = new TextEncoder().encode(JSON.stringify(['kingshot-capture-v1', account.id, facts]));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

self.addEventListener('message', async ({ data: file }) => {
  try {
    let last = 0;
    const { accounts, warnings } = await readCapture(file.stream(), {
      onProgress(loaded) {
        const now = performance.now();
        if (now - last < 100 && loaded < file.size) return;
        last = now;
        self.postMessage({ type: 'progress', loaded });
      }
    });
    const projected = [];
    for (const account of accounts) {
      const { rows, gearSets } = projectCapture(account);
      const island = account.sections.island?.buildings.length ? account.sections.island : null;
      const hasLedgerFacts = rows.length || gearSets.length;
      if (!hasLedgerFacts && !island) continue;
      let at = null;
      for (const section of Object.values(account.sections)) if (section.at != null && (at == null || section.at > at)) at = section.at;
      projected.push({ id: account.id, name: account.name, kingdom: account.kingdom, at,
        hash: hasLedgerFacts ? await fingerprint(account) : null, rows, gearSets, island });
    }
    self.postMessage({ type: 'result', accounts: projected, warnings });
  } catch (error) {
    self.postMessage({ type: 'failed', code: error?.code });
  }
}, { once: true });
