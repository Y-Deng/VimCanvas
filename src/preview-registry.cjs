'use strict';

// Trusted, bundled providers. This is a format API, not a remote-code loader.
class PreviewRegistry {
  constructor() { this.providers = new Map(); this.revision = 0; }

  register(provider, { enabled = true } = {}) {
    if (provider.apiVersion !== 1 || !/^[a-z][a-z0-9-]*$/.test(provider.id || '')
        || typeof provider.supports !== 'function' || typeof provider.parse !== 'function'
        || this.providers.has(provider.id)) throw new Error('Invalid or duplicate preview provider');
    this.providers.set(provider.id, { provider, enabled });
    this.revision++;
    return this;
  }

  list() { return [...this.providers.values()].map(({ provider, enabled }) => ({ id: provider.id, enabled })); }

  setEnabled(id, enabled) {
    const entry = this.providers.get(id);
    if (!entry) throw new Error(`Unknown preview provider: ${id}`);
    if (entry.enabled !== Boolean(enabled)) { entry.enabled = Boolean(enabled); this.revision++; }
  }

  resolve(document) {
    return [...this.providers.values()].find(entry => entry.enabled && entry.provider.supports(document))?.provider || null;
  }

  parse(document) {
    const provider = this.resolve(document);
    if (!provider) return { blocks: [], diagnostics: [] };
    const result = provider.parse(document);
    const blocks = Array.isArray(result) ? result : result.blocks;
    const lineCount = (document.text || '').split('\n').length;
    let end = -1;
    for (const block of blocks) {
      if (!Number.isInteger(block.start) || !Number.isInteger(block.end) || block.start <= end
          || block.end < block.start || block.end >= lineCount || typeof block.source !== 'string'
          || !/^[a-z][a-z0-9-]*$/.test(block.kind)
          || (block.extraRows != null && (!Number.isInteger(block.extraRows) || block.extraRows < 0 || block.extraRows > 11))) {
        throw new Error(`Invalid source range or layout from ${provider.id}`);
      }
      end = block.end;
    }
    return { blocks: blocks.map(block => ({ ...block, providerId: provider.id })), diagnostics: result.diagnostics || [] };
  }

  render(block) {
    const provider = this.providers.get(block.providerId)?.provider;
    return block.html ?? provider?.render?.(block) ?? '';
  }

  describeImage(block) {
    return this.providers.get(block.providerId)?.provider.describeImage?.(block) || '';
  }
}

module.exports = { PreviewRegistry };
