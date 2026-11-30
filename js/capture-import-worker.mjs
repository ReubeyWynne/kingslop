import { readCapture } from '../packages/kingshot/capture.mjs';
import { projectCapture } from './capture-proposals.mjs';

async function fingerprint(id, facts) {
  const bytes = new TextEncoder().encode(JSON.stringify(['kingshot-capture-v1', id, facts]));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function fingerprints(account, rows, gearSets) {
  const { island, ...facts } = account.sections;
  const buffs = {}, islandRows = rows.filter(row => row.kind === 'islandBuffs');
  const otherFacts = gearSets.length || rows.length > islandRows.length;
  if (!islandRows.length) return { hash: otherFacts ? await fingerprint(account.id, facts) : null };
  for (const { id, value } of islandRows) buffs[id] = value;
  // Hash derived stats, never the layout. Keep old receipts valid for non-Island fields.
  const [hash, legacyHash] = await Promise.all([
    fingerprint(account.id, { ...facts, islandBuffs: { at: islandRows[0].at, buffs } }),
    otherFacts ? fingerprint(account.id, facts) : null,
  ]);
  return { hash, legacyHash };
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
        ...await fingerprints(account, rows, gearSets), rows, gearSets, island });
    }
    self.postMessage({ type: 'result', accounts: projected, warnings });
  } catch (error) {
    self.postMessage({ type: 'failed', code: error?.code });
  }
}, { once: true });
