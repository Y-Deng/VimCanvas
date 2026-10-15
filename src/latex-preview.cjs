'use strict';

const MAX_DOCUMENT = 2 * 1024 * 1024;
const MAX_FORMULA = 16384;
const HEADING_LEVELS = { part: 1, chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5, subparagraph: 6 };
const HEADING_COMMAND = /^\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)(\*)?(?![A-Za-z])/;
const escapeHtml = text => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function escaped(text, at) {
  let slashes = 0;
  while (at > 0 && text[--at] === '\\') slashes++;
  return slashes % 2 === 1;
}

function group(text, at, left = '{', right = '}') {
  while (/\s/.test(text[at] || '') && at < text.length) at++;
  if (text[at] !== left) return null;
  const start = ++at;
  let depth = 1;
  for (; at < text.length && at - start < MAX_FORMULA; at++) {
    if (text[at] !== left && text[at] !== right) continue;
    if (escaped(text, at)) continue;
    if (text[at] === left && ++depth > 32) return null;
    if (text[at] === right && --depth === 0) return { value: text.slice(start, at), end: at + 1 };
  }
  return null;
}

// Preserve line numbers. Comments and literal environments must never become
// preview candidates. An unmatched literal environment conservatively masks EOF.
function cleanLines(text) {
  let literal = null;
  return text.split('\n').map(line => {
    if (literal) {
      if (line.includes(`\\end{${literal}}`)) literal = null;
      return '';
    }
    let clean = line;
    for (let i = 0; i < line.length; i++) if (line[i] === '%' && !escaped(line, i)) { clean = line.slice(0, i); break; }
    const begin = clean.match(/\\begin\{(verbatim\*?|Verbatim|lstlisting|minted|comment)\}/);
    if (begin) {
      if (!clean.includes(`\\end{${begin[1]}}`)) literal = begin[1];
      return '';
    }
    // Inline verbatim and macro-definition bodies are not ordinary TeX text.
    if (/\\verb\*?(?![a-zA-Z])/.test(clean)) return '';
    return clean;
  });
}

function readMacros(preamble) {
  const macros = Object.create(null);
  const pattern = /\\(?:newcommand|renewcommand|providecommand)\*?/g;
  let match;
  while ((match = pattern.exec(preamble)) && Object.keys(macros).length < 128) {
    const name = group(preamble, pattern.lastIndex);
    if (!name || !/^\\[A-Za-z]+$/.test(name.value)) continue;
    let pos = name.end;
    const args = group(preamble, pos, '[', ']');
    if (args) {
      if (!/^[0-9]$/.test(args.value)) continue;
      pos = args.end;
    }
    const body = group(preamble, pos);
    if (!body || body.value.length > 2048) continue;
    macros[name.value] = body.value;
    pattern.lastIndex = body.end;
  }
  return macros;
}

function closing(text, needle, start) {
  const limit = Math.min(text.length, start + MAX_FORMULA);
  for (let i = start; i < limit; i++) {
    if (text.startsWith(needle, i) && !escaped(text, i)
        && (needle !== '$' || (text[i - 1] !== '$' && text[i + 1] !== '$'))) return i;
  }
  return -1;
}

function declarationEnd(text) {
  const command = /^\\(?:newcommand|renewcommand|providecommand)\*?\s*/.exec(text);
  let at = text.indexOf('{');
  if (command && text[command[0].length] === '{') {
    const name = group(text, command[0].length);
    if (!name) return null;
    at = name.end;
    // Skip optional argument count/default while masking a declaration;
    // default arguments still aren't interpreted as preview macros.
    for (let i = 0; i < 2; i++) {
      const option = group(text, at, '[', ']');
      if (option) at = option.end;
    }
  }
  return at < 0 ? null : group(text, at)?.end;
}

const TEXT_TAGS = { textbf: 'strong', textit: 'em', emph: 'em', texttt: 'code',
  textrm: 'span', textnormal: 'span', textsf: 'span', underline: 'u', mbox: 'span' };

// A bounded text scanner, not macro expansion. Unknown commands invalidate the
// entire paragraph instead of silently dropping content. Only these generated
// tags are allowed; all document text (including citation keys) stays escaped.
function inlineSegments(raw, _requireMath = false, depth = 0) {
  if (raw.length > MAX_FORMULA || depth > 16) return null;
  const segments = [];
  const append = text => {
    if (segments.at(-1)?.text != null) segments.at(-1).text += text;
    else segments.push({ text });
  };
  for (let at = 0; at < raw.length;) {
    const char = raw[at];
    const open = char === '$' ? '$' : raw.startsWith('\\(', at) ? '\\(' : null;
    if (open) {
      if (raw.startsWith('$$', at)) return null;
      const end = closing(raw, open === '$' ? '$' : '\\)', at + open.length);
      if (end < 0) return null;
      segments.push({ math: raw.slice(at + open.length, end) });
      at = end + (open === '$' ? 1 : 2); continue;
    }
    if (char === '{') {
      const argument = group(raw, at);
      if (!argument) return null;
      const style = /^\\(it|bf|rm|tt|em)\b\s*/.exec(argument.value);
      const children = inlineSegments(style ? argument.value.slice(style[0].length) : argument.value, false, depth + 1);
      if (!children) return null;
      segments.push({ tag: style ? ({ it: 'em', em: 'em', bf: 'strong', tt: 'code', rm: 'span' })[style[1]] : 'span', children });
      at = argument.end; continue;
    }
    if (char === '}' || char === '^' || char === '_') return null;
    if (char !== '\\') { append(char === '~' ? '\u00a0' : char); at++; continue; }
    const command = /^\\([A-Za-z]+|[^A-Za-z])/.exec(raw.slice(at));
    if (!command) return null;
    const name = command[1]; at += command[0].length;
    if (/^[%&#${}_]$/.test(name) || name === ' ') { append(name); continue; }
    if (name === ',' || name === ';' || name === ':') { append('\u2009'); continue; }
    if (name === '!') continue;
    if (name === 'LaTeX' || name === 'TeX' || name === 'ldots' || name === 'dots') {
      append(name === 'ldots' || name === 'dots' ? '…' : name); continue;
    }
    let notes = [];
    if (/^(cite|citep|citet)$/.test(name)) {
      if (raw[at] === '*') at++;
      for (let n = 0; n < 2; n++) {
        const option = group(raw, at, '[', ']');
        if (!option) break;
        const note = inlineSegments(option.value, false, depth + 1);
        if (!note) return null;
        notes.push(...note, { text: ' ' }); at = option.end;
      }
    }
    const argument = group(raw, at);
    if (!argument) return null;
    if (Object.hasOwn(TEXT_TAGS, name)) {
      const children = inlineSegments(argument.value, false, depth + 1);
      if (!children) return null;
      segments.push({ tag: TEXT_TAGS[name], children });
    } else if (/^(cite|citep|citet|ref|eqref|pageref)$/.test(name)) {
      if (/[\\{}]/.test(argument.value)) return null;
      // Fragment preview cannot know bibliography order or TeX counters.
      // Show explicit keys, not fabricated numbers, with a visible tooltip.
      segments.push({ tag: 'span', reference: true, children: [...notes,
        { text: `${name === 'eqref' ? '(' : '['}${argument.value}${name === 'eqref' ? ')' : ']'}` }] });
    } else if (name !== 'label') return null;
    at = argument.end;
  }
  return segments;
}

function mathFragment(formula) {
  let result = '';
  for (let at = 0; at < formula.length;) {
    const command = formula[at] === '\\' && /^\\(?:[A-Za-z]+|[^A-Za-z])/.exec(formula.slice(at));
    if (!command) { result += formula[at++]; continue; }
    at += command[0].length;
    if (command[0] === '\\label') {
      const argument = group(formula, at);
      if (!argument) throw new Error('label 参数未闭合');
      at = argument.end;
    } else result += command[0];
  }
  return result;
}

function paragraphBoundary(line) {
  return !line.trim() || HEADING_COMMAND.test(line.trim())
    || /^\s*\\(?:begin|end|includegraphics|label|newcommand|renewcommand|providecommand|def|gdef|edef|xdef)\b/.test(line)
    || /^\s*(?:\$\$|\\\[)/.test(line);
}

function headingArgument(text, command) {
  let at = command[0].length;
  const shortTitle = group(text, at, '[', ']');
  if (shortTitle) at = shortTitle.end;
  return group(text, at);
}

function onlyLabels(tail) {
  while (tail.trim()) {
    tail = tail.trimStart();
    const label = /^\\label(?![A-Za-z])/.exec(tail);
    const argument = label && group(tail, label[0].length);
    if (!argument) return false;
    tail = tail.slice(argument.end);
  }
  return true;
}

// Deliberately a tolerant preview-subset scanner, not a full TeX interpreter.
// Candidates cover complete source lines; unsupported surroundings stay native.
function parseLatex(text) {
  const diagnostics = [];
  if (text.length > MAX_DOCUMENT) return { blocks: [], macros: {}, diagnostics: [{ line: 0, message: '文档超过 2 MiB，已保留源码并停用 LaTeX 预览' }] };
  const source = text.split('\n');
  const lines = cleanLines(text);
  const begin = lines.findIndex(line => /^\s*\\begin\{document\}\s*$/.test(line));
  const start = begin < 0 ? 0 : begin + 1;
  const preamble = lines.slice(0, begin < 0 ? 0 : begin).join('\n');
  const macros = readMacros(preamble);
  const blocks = [];
  for (let line = start; line < lines.length; line++) {
    const raw = lines[line];
    const trim = raw.trim();
    if (/^\\end\{document\}/.test(trim)) break;
    if (!trim) continue;
    // Declarations are not body content, even when spread over multiple lines.
    if (/^\\(?:newcommand|renewcommand|providecommand|def|gdef|edef|xdef)\b/.test(trim)) {
      let declaration = trim;
      while (declarationEnd(declaration) == null && line + 1 < lines.length && declaration.length < MAX_FORMULA)
        declaration += '\n' + lines[++line];
      continue;
    }
    const heading = HEADING_COMMAND.exec(trim);
    if (heading) {
      let text = trim, end = line;
      let title = headingArgument(text, heading);
      // Continue a wrapped argument, but never swallow a new independent block.
      while (!title && end + 1 < lines.length && text.length < MAX_FORMULA && end - line < 64) {
        const next = lines[end + 1].trim();
        if (!next || HEADING_COMMAND.test(next) || /^\\(?:begin|end|includegraphics)\b/.test(next)) break;
        text += '\n' + lines[++end];
        title = headingArgument(text, heading);
      }
      const segments = title && inlineSegments(title.value.replace(/\s*\n\s*/g, ' '), false);
      if (title && segments && text.length <= MAX_FORMULA && onlyLabels(text.slice(title.end))) {
        blocks.push({ kind: 'latex-heading', headingLevel: HEADING_LEVELS[heading[1]],
          start: line, end, source: source.slice(line, end + 1).join('\n'), segments, display: false,
          extraRows: segments.some(segment => segment.math != null) ? 2 : 1 });
      } else diagnostics.push({ line, message: '标题未闭合或含不支持的命令，保留源码' });
      line = end;
      continue;
    }
    const image = /^\\includegraphics\*?\s*/.exec(trim);
    if (image) {
      let at = image[0].length;
      const options = group(trim, at, '[', ']');
      if (options) at = options.end;
      const path = group(trim, at);
      if (path && !trim.slice(path.end).trim() && !/[\\{}#\r\n]/.test(path.value) && path.value.length <= 4096) {
        blocks.push({ kind: 'image', start: line, end: line, source: source[line], extraRows: 11,
          images: [{ href: path.value.trim(), alt: '', title: path.value.trim() }] });
      }
      continue;
    }
    const environment = /^\\begin\{(equation\*?|align\*?|gather\*?)\}/.exec(trim);
    const opener = trim.startsWith('$$') ? '$$' : trim.startsWith('\\[') ? '\\[' : null;
    if (environment || opener) {
      const open = environment ? environment[0] : opener;
      const close = environment ? `\\end{${environment[1]}}` : opener === '$$' ? '$$' : '\\]';
      let combined = trim;
      let end = line;
      let at = closing(combined, close, open.length);
      while (at < 0 && end + 1 < lines.length && combined.length < MAX_FORMULA) {
        // Never swallow the next independent display or the document boundary.
        const next = lines[end + 1].trim();
        if (/^\\(?:begin\{(?:document|equation\*?|align\*?|gather\*?)\}|end\{document\}|\[)/.test(next)
            || (opener !== '$$' && next.startsWith('$$'))) break;
        combined += '\n' + lines[++end];
        at = closing(combined, close, open.length);
      }
      if (at < 0 || combined.length > MAX_FORMULA || combined.slice(at + close.length).trim()) {
        diagnostics.push({ line, message: '公式未闭合或边界不支持，保留源码' });
        line = end;
        continue;
      }
      let formula = combined.slice(open.length, at);
      // No document-level numbering or references are invented in fragment mode.
      if (environment?.[1].startsWith('align')) formula = `\\begin{aligned}${formula}\\end{aligned}`;
      if (environment?.[1].startsWith('gather')) formula = `\\begin{gathered}${formula}\\end{gathered}`;
      blocks.push({ kind: 'latex-math', start: line, end, source: source.slice(line, end + 1).join('\n'),
        display: true, segments: [{ math: formula }], extraRows: Math.max(2, Math.min(6, 5 - (end - line))) });
      line = end;
      continue;
    }
    // Physical source line breaks are spaces in a TeX paragraph, not separate
    // preview blocks. Preserve the full source range for editing and undo.
    if (paragraphBoundary(raw)) continue;
    let end = line;
    while (end + 1 < lines.length && !paragraphBoundary(lines[end + 1])) end++;
    const paragraph = lines.slice(line, end + 1).join(' ').trim();
    const segments = inlineSegments(paragraph);
    if (segments) {
      blocks.push({ kind: 'latex-inline', start: line, end, source: source.slice(line, end + 1).join('\n'), segments, display: false, extraRows: 2 });
    }
    line = end;
  }
  return { blocks, macros, diagnostics };
}

function createLatexProvider(katex) {
  const htmlCache = new Map();
  let cacheBytes = 0;
  return {
    apiVersion: 1, id: 'latex',
    supports: doc => ['tex', 'plaintex', 'latex'].includes(doc.filetype) || /\.(tex|ltx|latex)$/i.test(doc.filePath || ''),
    parse(doc) {
      const parsed = parseLatex(doc.text || '');
      const renderKey = JSON.stringify(parsed.macros);
      const blocks = [];
      for (const block of parsed.blocks) {
        if (block.kind === 'image') { blocks.push(block); continue; }
        try {
          const key = JSON.stringify([block.kind, block.headingLevel, block.display, renderKey, block.segments]);
          let html = htmlCache.get(key);
          if (html === undefined) {
            const renderSegments = segments => segments.map(segment => segment.tag
              ? `<${segment.tag}${segment.reference ? ' class="latex-reference" title="引用键名；预览不生成文献或交叉引用编号"' : ''}>${renderSegments(segment.children)}</${segment.tag}>`
              : segment.math == null ? escapeHtml(segment.text) : katex.renderToString(mathFragment(segment.math), {
            displayMode: block.display, throwOnError: true, trust: false, strict: 'error',
            maxExpand: 1000, maxSize: 20, macros: { '\\mbox': '\\text{#1}', ...parsed.macros }, globalGroup: false,
            })).join('');
            html = renderSegments(block.segments);
            if (block.kind === 'latex-heading') html = `<h${block.headingLevel}>${html}</h${block.headingLevel}>`;
            // Keep edits elsewhere from recompiling every unchanged formula.
            if (html.length + key.length < 1024 * 1024) {
              htmlCache.set(key, html);
              cacheBytes += 2 * (html.length + key.length);
              while (htmlCache.size > 256 || cacheBytes > 4 * 1024 * 1024) {
                const oldest = htmlCache.keys().next().value;
                cacheBytes -= 2 * (oldest.length + htmlCache.get(oldest).length);
                htmlCache.delete(oldest);
              }
            }
          }
          blocks.push({ ...block, html, renderKey });
        } catch (error) {
          parsed.diagnostics.push({ line: block.start, message: `${block.kind === 'latex-heading' ? '标题' : '公式'}保留源码：${error.message}` });
        }
      }
      return { blocks, diagnostics: parsed.diagnostics };
    },
  };
}

module.exports = { parseLatex, createLatexProvider };
