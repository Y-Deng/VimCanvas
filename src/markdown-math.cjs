'use strict';

// The pinned extension has a block tokenizer but no start hint. Without a hint,
// Marked consumes a paragraph and the immediately following $$ block together.
// Delegate recognition to the original tokenizer: incomplete math stays source,
// and no blank lines or other document bytes are inserted to force parsing.
function withBlockMathStart(extension) {
  return { ...extension, extensions: extension.extensions.map(rule => rule.name !== 'blockKatex' ? rule : {
    ...rule,
    start(source) {
      // Marked passes source.slice(1) to start hints. Only match after a real
      // newline, never the second $ of a truncated opening $$ delimiter.
      const candidates = /\n\${1,2}\n/g;
      for (const match of source.matchAll(candidates)) {
        const index = match.index + 1;
        if (rule.tokenizer.call(this, source.slice(index), [])) return index;
      }
    },
  }) };
}

module.exports = { withBlockMathStart };
