'use strict';
// Zero-dependency YAML subset parser for dw config files and Markdown frontmatter.
// Supports JSON fast-path, comments, scalars, flow arrays/maps, block sequences,
// nested indentation mappings, and sequences of mappings. Node built-ins only.

const QUOTE_BOUNDARY = /[\s,\[{:-]/;

function setProp(obj, key, val) {
  if (key === '__proto__') {
    Object.defineProperty(obj, key, { value: val, enumerable: true, writable: true, configurable: true });
  } else {
    obj[key] = val;
  }
}

function isQuoteStart(str, i) {
  return i === 0 || QUOTE_BOUNDARY.test(str[i - 1]);
}

function stripComment(line) {
  let inS = false;
  let inD = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inS) {
      if (ch === "'") { if (line[i + 1] === "'") i++; else inS = false; }
    } else if (inD) {
      if (ch === '\\') i++; else if (ch === '"') inD = false;
    } else if (ch === "'" && isQuoteStart(line, i)) {
      inS = true;
    } else if (ch === '"' && isQuoteStart(line, i)) {
      inD = true;
    } else if (ch === '#' && (i === 0 || line[i - 1] === ' ' || line[i - 1] === '\t')) {
      return line.slice(0, i);
    }
  }
  return line;
}

function findColon(text, inFlow = false) {
  let inS = false;
  let inD = false;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inS) {
      if (ch === "'") { if (text[i + 1] === "'") i++; else inS = false; }
    } else if (inD) {
      if (ch === '\\') i++; else if (ch === '"') inD = false;
    } else if (ch === "'" && isQuoteStart(text, i)) {
      inS = true;
    } else if (ch === '"' && isQuoteStart(text, i)) {
      inD = true;
    } else if (ch === '[' || ch === '{') {
      depth++;
    } else if (ch === ']' || ch === '}') {
      depth = Math.max(0, depth - 1);
    } else if (ch === ':' && depth === 0 && (inFlow || i + 1 === text.length || text[i + 1] === ' ')) {
      return i;
    }
  }
  return -1;
}

function splitFlow(inner, lineNo) {
  const parts = [];
  let start = 0;
  let inS = false;
  let inD = false;
  let depth = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (inS) {
      if (ch === "'") { if (inner[i + 1] === "'") i++; else inS = false; }
    } else if (inD) {
      if (ch === '\\') i++; else if (ch === '"') inD = false;
    } else if (ch === "'" && isQuoteStart(inner, i)) {
      inS = true;
    } else if (ch === '"' && isQuoteStart(inner, i)) {
      inD = true;
    } else if (ch === '[' || ch === '{') {
      depth++;
    } else if (ch === ']' || ch === '}') {
      if (--depth < 0) throw new Error(`YAML syntax error on line ${lineNo}: unexpected '${ch}'`);
    } else if (ch === ',' && depth === 0) {
      parts.push(inner.slice(start, i));
      start = i + 1;
    }
  }
  if (inS || inD || depth !== 0) {
    throw new Error(`YAML syntax error on line ${lineNo}: unterminated flow collection`);
  }
  const tail = inner.slice(start);
  if (tail.trim() !== '') parts.push(tail);
  return parts;
}

function parseDoubleQuoted(s, lineNo) {
  let out = '';
  let closed = false;
  for (let i = 1; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\') {
      const next = s[++i];
      if (next === undefined) throw new Error(`YAML syntax error on line ${lineNo}: unterminated escape`);
      out += next === 'n' ? '\n' : next === 'r' ? '\r' : next === 't' ? '\t' : (next === '"' || next === '\\') ? next : '\\' + next;
    } else if (ch === '"') {
      if (i !== s.length - 1) throw new Error(`YAML syntax error on line ${lineNo}: trailing characters after string`);
      closed = true;
    } else {
      out += ch;
    }
  }
  if (!closed) throw new Error(`YAML syntax error on line ${lineNo}: unterminated double-quoted string`);
  return out;
}

function parseSingleQuoted(s, lineNo) {
  if (s.length < 2 || !s.endsWith("'")) {
    throw new Error(`YAML syntax error on line ${lineNo}: unterminated single-quoted string`);
  }
  let out = '';
  for (let i = 1; i < s.length - 1; i++) {
    if (s[i] === "'") {
      if (s[i + 1] === "'") { out += "'"; i++; }
      else throw new Error(`YAML syntax error on line ${lineNo}: unexpected single quote`);
    } else {
      out += s[i];
    }
  }
  return out;
}

function unquoteKey(rawKey, lineNo) {
  const k = rawKey.trim();
  if (!k) throw new Error(`YAML syntax error on line ${lineNo}: empty mapping key`);
  if (k[0] === '"') return parseDoubleQuoted(k, lineNo);
  if (k[0] === "'") return parseSingleQuoted(k, lineNo);
  return k;
}

function parseScalar(raw, lineNo) {
  const s = raw.trim();
  if (s === '' || s === 'null' || s === '~') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s[0] === '"') return parseDoubleQuoted(s, lineNo);
  if (s[0] === "'") return parseSingleQuoted(s, lineNo);
  if (s[0] === '[') {
    if (!s.endsWith(']')) throw new Error(`YAML syntax error on line ${lineNo}: unterminated array`);
    const inner = s.slice(1, -1).trim();
    return inner ? splitFlow(inner, lineNo).map((item) => parseScalar(item, lineNo)) : [];
  }
  if (s[0] === '{') {
    if (!s.endsWith('}')) throw new Error(`YAML syntax error on line ${lineNo}: unterminated map`);
    const inner = s.slice(1, -1).trim();
    const obj = {};
    if (!inner) return obj;
    for (const entry of splitFlow(inner, lineNo)) {
      const idx = findColon(entry, true);
      if (idx === -1) throw new Error(`YAML syntax error on line ${lineNo}: expected 'key: value' in flow map`);
      setProp(obj, unquoteKey(entry.slice(0, idx), lineNo), parseScalar(entry.slice(idx + 1), lineNo));
    }
    return obj;
  }
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)) return Number(s);
  return s;
}

const isSeqLine = (text) => text === '-' || text.startsWith('- ');

function parseBlock(lines, state) {
  const line = lines[state.i];
  return isSeqLine(line.text) ? parseSeq(lines, state, line.indent) : parseMapInto({}, lines, state, line.indent);
}

function parseEntryValue(valStr, parentIndent, lines, state, lineNo) {
  if (valStr !== '') return parseScalar(valStr, lineNo);
  if (
    state.i < lines.length &&
    (lines[state.i].indent > parentIndent || (lines[state.i].indent === parentIndent && isSeqLine(lines[state.i].text)))
  ) {
    return parseBlock(lines, state);
  }
  return null;
}

function parseSeq(lines, state, seqIndent) {
  const arr = [];
  while (state.i < lines.length) {
    const line = lines[state.i];
    if (line.indent < seqIndent) break;
    if (line.indent > seqIndent) throw new Error(`YAML indentation error on line ${line.lineNo}`);
    if (!isSeqLine(line.text)) break;
    state.i++;
    const afterDash = line.text.slice(1).trim();
    if (afterDash === '') {
      arr.push(state.i < lines.length && lines[state.i].indent > seqIndent ? parseBlock(lines, state) : null);
      continue;
    }
    const colonIdx = findColon(afterDash);
    if (colonIdx !== -1 && afterDash[0] !== '{' && afterDash[0] !== '[') {
      const item = {};
      const key = unquoteKey(afterDash.slice(0, colonIdx), line.lineNo);
      const valStr = afterDash.slice(colonIdx + 1).trim();
      const entryIndent = line.indent + 1 + (line.text.slice(1).length - line.text.slice(1).trimStart().length);
      setProp(item, key, parseEntryValue(valStr, entryIndent, lines, state, line.lineNo));
      if (state.i < lines.length && lines[state.i].indent > seqIndent) {
        if (lines[state.i].indent !== entryIndent) {
          throw new Error(`YAML indentation error on line ${lines[state.i].lineNo}`);
        }
        parseMapInto(item, lines, state, entryIndent);
      }
      arr.push(item);
    } else {
      arr.push(parseScalar(afterDash, line.lineNo));
    }
  }
  return arr;
}

function parseMapInto(obj, lines, state, mapIndent) {
  while (state.i < lines.length) {
    const line = lines[state.i];
    if (line.indent < mapIndent) break;
    if (line.indent > mapIndent) throw new Error(`YAML indentation error on line ${line.lineNo}`);
    if (isSeqLine(line.text)) throw new Error(`YAML syntax error on line ${line.lineNo}: unexpected sequence item`);
    const colonIdx = findColon(line.text);
    if (colonIdx === -1) throw new Error(`YAML syntax error on line ${line.lineNo}: expected 'key: value'`);
    const key = unquoteKey(line.text.slice(0, colonIdx), line.lineNo);
    const valStr = line.text.slice(colonIdx + 1).trim();
    state.i++;
    setProp(obj, key, parseEntryValue(valStr, mapIndent, lines, state, line.lineNo));
  }
  return obj;
}

function parseYaml(text) {
  if (typeof text !== 'string') throw new TypeError('YAML input must be a string');
  const normalized = text.replace(/\r\n?/g, '\n');
  const trimmed = normalized.trim();
  if (!trimmed) return null;
  if (trimmed[0] === '{' || trimmed[0] === '[') {
    try {
      return JSON.parse(trimmed);
    } catch (jsonErr) {
      if (!trimmed.includes('\n')) return parseScalar(stripComment(trimmed).trim(), 1);
      throw jsonErr;
    }
  }
  const lines = [];
  const rawLines = normalized.split('\n');
  for (let idx = 0; idx < rawLines.length; idx++) {
    const raw = rawLines[idx];
    const lineNo = idx + 1;
    if (raw.trim() !== '' && /^[ \t]*\t/.test(raw)) {
      throw new Error(`YAML indentation error on line ${lineNo}: tabs are not allowed`);
    }
    const stripped = stripComment(raw);
    const textPart = stripped.trim();
    if (!textPart) continue;
    lines.push({ indent: stripped.length - stripped.trimStart().length, text: textPart, lineNo });
  }
  if (!lines.length) return null;
  if (lines.length === 1 && !isSeqLine(lines[0].text) && findColon(lines[0].text) === -1) {
    return parseScalar(lines[0].text, lines[0].lineNo);
  }
  const state = { i: 0 };
  const result = parseBlock(lines, state);
  if (state.i < lines.length) {
    throw new Error(`YAML indentation error on line ${lines[state.i].lineNo}: unexpected trailing content`);
  }
  return result;
}

function parseYamlSafe(text) {
  try {
    return { value: parseYaml(text), error: null };
  } catch (error) {
    return { value: null, error };
  }
}

function parseFrontmatter(markdownText) {
  if (typeof markdownText !== 'string') throw new TypeError('Markdown input must be a string');
  const normalized = markdownText.replace(/\r\n?/g, '\n');
  const emptyMatch = normalized.match(/^---\n---(?:\n|$)/);
  if (emptyMatch) return { frontmatter: {}, body: normalized.slice(emptyMatch[0].length) };
  const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match) return { frontmatter: null, body: markdownText };
  const parsed = parseYaml(match[1]);
  return { frontmatter: parsed === null ? {} : parsed, body: normalized.slice(match[0].length) };
}

module.exports = { parseYaml, parseYamlSafe, parseFrontmatter };
