'use strict';
const { PreviewRegistry } = require('./preview-registry.cjs');
const { collectInlineBlocks } = require('./inline-blocks.cjs');
const { createLatexProvider } = require('./latex-preview.cjs');

// Add/remove a register() call to install/uninstall a bundled format provider.
// Neither provider owns Neovim input, cursor reveal, IPC, or grid coordinates.
function createPreviewRegistry({ marked, katex }) {
  return new PreviewRegistry()
    .register({
      apiVersion: 1, id: 'markdown',
      supports: doc => doc.filetype === 'markdown' || /\.(md|markdown|mdx)$/i.test(doc.filePath || ''),
      parse: doc => collectInlineBlocks(doc.text || '', marked.lexer(doc.text || ''))
        .map(block => ({ ...block, extraRows: block.kind === 'image' ? 11 : 0 })),
      render: block => marked.parse(block.source),
      describeImage: block => marked.parser([block.token]),
    })
    .register(createLatexProvider(katex));
}

module.exports = { createPreviewRegistry };
