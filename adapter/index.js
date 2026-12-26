// adapter/src/index.ts
import { readdir as readdir3, readFile as readFile8, rm as rm3 } from "node:fs/promises";
import path12 from "node:path";

// adapter/src/build/entries.ts
import { readFile as readFile4, rm as rm2 } from "node:fs/promises";
import path6 from "node:path";

// adapter/src/utils/fs.ts
import { access, readdir } from "node:fs/promises";
import path from "node:path";
async function mapFiles(files, work) {
  const results = [];
  const limit = 16;
  for (let i = 0;i < files.length; i += limit) {
    const batch = await Promise.allSettled(files.slice(i, i + limit).map(work));
    for (const item of batch) {
      if (item.status === "rejected")
        throw item.reason;
      results.push(item.value);
    }
  }
  return results;
}
function directoryReader() {
  const pending = new Map;
  return async (root, skip) => {
    const tree = new Map;
    let level = [""];
    while (level.length) {
      const children = await mapFiles(level, async (folder) => {
        const dir = path.join(root, folder);
        let read = pending.get(dir);
        if (!read) {
          read = readdir(dir, { withFileTypes: true }).catch(() => []);
          pending.set(dir, read);
        }
        const entries = await read;
        tree.set(folder, entries);
        return entries.filter((entry) => entry.isDirectory() && !skip?.has(entry.name)).map((entry) => path.posix.join(folder, entry.name));
      });
      level = children.flat();
    }
    const ordered = new Map;
    function visit(folder) {
      const entries = tree.get(folder);
      ordered.set(folder, entries);
      for (const entry of entries) {
        if (entry.isDirectory() && !skip?.has(entry.name))
          visit(path.posix.join(folder, entry.name));
      }
    }
    visit("");
    return ordered;
  };
}
async function exists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

// adapter/src/utils/html.ts
var TEXT_ELEMENTS = [
  "script",
  "style",
  "textarea",
  "title",
  "xmp",
  "iframe",
  "noembed",
  "noframes"
];
function* findElements(html) {
  const tags = /<!--[\s\S]*?(?:-->|$)|<\/?([a-z][\w:-]*)(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
  let inert = 0;
  for (let tag;tag = tags.exec(html); ) {
    if (!tag[1])
      continue;
    const name = tag[1].toLowerCase();
    const closing = tag[0].startsWith("</");
    if (name === "template" || name === "noscript")
      inert = Math.max(0, inert + (closing ? -1 : 1));
    if (closing)
      continue;
    const element = { name, start: tag.index, end: tags.lastIndex, inert: inert > 0 };
    if (TEXT_ELEMENTS.includes(name)) {
      const endTag = new RegExp(`</${name}\\s*>`, "gi");
      endTag.lastIndex = tags.lastIndex;
      const end = endTag.exec(html);
      if (!end)
        return;
      element.content = { start: tags.lastIndex, end: end.index };
      element.close = tags.lastIndex = endTag.lastIndex;
    }
    yield element;
    if (name === "plaintext")
      return;
  }
}
function* findAttributes(html, { start, end, name }) {
  const attributes = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/dg;
  attributes.lastIndex = start + 1 + name.length;
  for (let match;(match = attributes.exec(html)) && match.index < end - 1; ) {
    const [from, to] = match.indices?.slice(2).find(Boolean) ?? [match.index, match.index];
    yield { name: match[1].toLowerCase(), value: html.slice(from, to), start: from, end: to };
  }
}
function* findScripts(html) {
  for (const element of findElements(html)) {
    if (element.name !== "script" || element.inert)
      continue;
    const attributes = new Map;
    for (const { name, value } of findAttributes(html, element)) {
      if (!attributes.has(name))
        attributes.set(name, value);
    }
    const type = (attributes.get("type") ?? "").trim().toLowerCase();
    if (attributes.has("src"))
      continue;
    if (!["", "module", "text/javascript", "application/javascript"].includes(type))
      continue;
    yield { start: element.start, end: element.close, content: element.content };
  }
}
function quotedEnd(source, start) {
  const quote = source[start];
  for (let i = start + 1;i < source.length; ) {
    if (source[i] === "\\")
      i += 2;
    else if (source[i] === quote)
      return i + 1;
    else if (quote === "`" && source.startsWith("${", i)) {
      const expression = scanTokens(source, i + 2, true);
      if (expression.end < 0)
        return -1;
      i = expression.end;
    } else
      i++;
  }
  return -1;
}
function scanTokens(source, start = 0, stopAtBrace = false) {
  const result = [];
  let braceDepth = 0;
  for (let i = start;i < source.length; ) {
    const start2 = i;
    const c = source[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (source.startsWith("//", i)) {
      const end = source.indexOf(`
`, i + 2);
      i = end < 0 ? source.length : end;
      continue;
    }
    if (source.startsWith("/*", i)) {
      const end = source.indexOf("*/", i + 2);
      if (end < 0)
        return { tokens: [], end: -1 };
      i = end + 2;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      i = quotedEnd(source, i);
      if (i < 0)
        return { tokens: [], end: -1 };
      result.push({ text: "<quoted>", start: start2, end: i });
      continue;
    }
    const previous = result.at(-1)?.text;
    if (c === "/" && (!previous || /^[([{,:;=!?&|+*%~<>-]$/.test(previous) || ["return", "throw", "case"].includes(previous))) {
      let inClass = false;
      for (i++;i < source.length; i++) {
        if (source[i] === "\\")
          i++;
        else if (source[i] === "[")
          inClass = true;
        else if (source[i] === "]")
          inClass = false;
        else if (source[i] === "/" && !inClass)
          break;
        else if (source[i] === `
`)
          return { tokens: [], end: -1 };
      }
      if (i >= source.length)
        return { tokens: [], end: -1 };
      i++;
      while (/[a-z]/i.test(source[i] ?? "") && i < source.length)
        i++;
      result.push({ text: "<regexp>", start: start2, end: i });
      continue;
    }
    if (/[\w$]/.test(c)) {
      while (i < source.length && /[\w$]/.test(source[i]))
        i++;
    } else
      i++;
    if (c === "{")
      braceDepth++;
    if (c === "}") {
      if (stopAtBrace && braceDepth === 0)
        return { tokens: result, end: i };
      braceDepth--;
    }
    result.push({ text: source.slice(start2, i), start: start2, end: i });
  }
  return { tokens: result, end: stopAtBrace ? -1 : source.length };
}
function closeGroup(ts, start) {
  const pairs = new Map([
    ["[", "]"],
    ["{", "}"],
    ["(", ")"]
  ]);
  if (!pairs.has(ts[start]?.text))
    return -1;
  const stack = [];
  for (let i = start;i < ts.length; i++) {
    const text = ts[i].text;
    if (pairs.has(text))
      stack.push(pairs.get(text));
    else if (["]", "}", ")"].includes(text)) {
      if (stack.pop() !== text)
        return -1;
      if (stack.length === 0)
        return i;
    }
  }
  return -1;
}
function partsOf(tokens, open, close) {
  const parts = [];
  let start = open + 1;
  for (let i = start;i <= close; i++) {
    if (i === close || tokens[i].text === ",") {
      if (i > start)
        parts.push([start, i]);
      start = i + 1;
    } else if (["[", "(", "{"].includes(tokens[i].text)) {
      i = closeGroup(tokens, i);
    }
  }
  return parts;
}
function findBoot(html) {
  const found = [];
  for (const script of findScripts(html)) {
    const offset = script.content.start;
    const { tokens } = scanTokens(html.slice(offset, script.content.end));
    const rangeOf = ([from, to]) => ({
      start: offset + tokens[from].start,
      end: offset + tokens[to - 1].end
    });
    for (let i = 2;i < tokens.length; i++) {
      if (tokens[i].text !== "start" || tokens[i - 1].text !== ".")
        continue;
      const callEnd = closeGroup(tokens, i + 1);
      if (tokens[i + 1]?.text !== "(" || callEnd < 0)
        continue;
      const argument = partsOf(tokens, i + 1, callEnd).at(-1);
      if (!argument)
        continue;
      let page = null;
      let skip = [];
      if (tokens[argument[0]].text === "{") {
        const fields = new Map;
        for (const [from, to] of partsOf(tokens, argument[0], argument[1] - 1)) {
          fields.set(tokens[from].text, tokens[from + 1]?.text === ":" ? [from + 2, to] : [from, to]);
        }
        const ids = fields.get("node_ids");
        let data = fields.get("data");
        if (!ids || !data)
          continue;
        if (tokens[data[0]].text === "data") {
          const declared = tokens.findIndex(({ text }, at) => text === "data" && /^(?:const|let|var)$/.test(tokens[at - 1]?.text) && tokens[at + 1]?.text === "=");
          const end = declared < 0 ? -1 : closeGroup(tokens, declared + 2);
          if (end < 0)
            continue;
          data = [declared + 2, end + 1];
        }
        if (tokens[data[0]].text !== "[" || closeGroup(tokens, data[0]) !== data[1] - 1)
          continue;
        const [form, error] = ["form", "error"].map((name) => fields.get(name));
        page = {
          nodeIds: partsOf(tokens, ids[0], ids[1] - 1).map(([from, to]) => to - from === 1 ? Number(tokens[from].text) : NaN),
          data: partsOf(tokens, data[0], data[1] - 1).map(rangeOf),
          form: form ? rangeOf(form) : null,
          error: error ? rangeOf(error) : null
        };
        skip = [rangeOf(data), ...page.form ? [page.form] : []];
      } else if (!["kit", "app"].includes(tokens[i - 2].text)) {
        continue;
      }
      const boot = { script: script.content, strings: [], locations: [], page };
      for (const [at, { text }] of tokens.entries()) {
        if (text !== "<quoted>" && text !== "location")
          continue;
        const { start, end } = rangeOf([at, at + 1]);
        if (skip.some((range) => start >= range.start && end <= range.end))
          continue;
        if (text === "<quoted>") {
          const after = (tokens[at - 2]?.text ?? "") + (tokens[at - 1]?.text ?? "");
          const value = html.slice(start + 1, end - 1);
          boot.strings.push({ start: start + 1, end: end - 1, value, after });
        } else if (tokens[at - 4]?.text === "URL" && tokens[at - 2].text === "<quoted>") {
          boot.locations.push({ start, end });
        }
      }
      found.push(boot);
    }
  }
  const pages = found.filter(({ page }) => page);
  const candidates = pages.length ? pages : found;
  return candidates.length === 1 ? candidates[0] : null;
}
var NEWLINE = /^(?:\r\n|\n|\r)/;
var joinPhp = (code, page) => `<?php
${code}
?>${NEWLINE.exec(page)?.[0] ?? ""}${page}`;
function toPhp(html, edits = []) {
  let php = "";
  let at = 0;
  const print = (text) => {
    const printed = text.replace(/<\?(\r\n|\n|\r|)/g, (_, line) => "<?= '<?' ?>" + line + line);
    php += (php.endsWith("?>") ? NEWLINE.exec(text)?.[0] ?? "" : "") + printed;
  };
  for (const edit of [...edits].sort((a, b) => a.start - b.start || a.end - b.end)) {
    print(html.slice(at, edit.start));
    php += edit.code;
    at = edit.end;
  }
  print(html.slice(at));
  return php;
}

// adapter/src/utils/routing.ts
import { readFile } from "node:fs/promises";
import path2 from "node:path";
async function readRouteFiles(root, read = directoryReader()) {
  const files = new Map;
  for (const [folder, entries] of await read(root)) {
    files.set(folder, entries.filter((entry) => !entry.isDirectory()).map((entry) => entry.name));
  }
  return files;
}
var folderOf = (routeId) => routeId.replace(/^\/|\/$/g, "");
var addressParts = (routeId) => routeId.split("/").filter((part) => part && !/^\([^)]+\)$/.test(part));
var hasMatcher = (routeId) => /\[[^\]]*=/.test(routeId);
function foldersUp(routeId) {
  const parts = folderOf(routeId).split("/").filter(Boolean);
  return [...parts.keys(), parts.length].reverse().map((end) => parts.slice(0, end).join("/"));
}

class RouteIndex {
  groups = {};
  depth = 0;
  add(id, value) {
    let prefix = "";
    let depth = 0;
    for (const part of addressParts(id)) {
      if (part.includes("[") || /[%?#]/.test(part))
        break;
      prefix += "/" + part.normalize();
      depth++;
    }
    this.depth = Math.max(this.depth, depth);
    (this.groups[prefix] ??= []).push(value);
  }
  *candidates(address) {
    let prefix = "";
    yield* this.groups[prefix] ?? [];
    for (const part of address.split("/", this.depth + 1).slice(1)) {
      if (!part)
        break;
      prefix += "/" + part;
      yield* this.groups[prefix] ?? [];
    }
  }
}
function routeMatcher(routes) {
  const index = new RouteIndex;
  routes.forEach(({ id }, i) => index.add(id, i));
  return (address) => {
    const bare = address.replace(/\/$/, "");
    const matches = [];
    for (const i of index.candidates(bare)) {
      const { pattern } = routes[i];
      if (pattern.test(bare || "/") || pattern.test(bare + "/"))
        matches.push(i);
    }
    return matches.sort((a, b) => a - b).map((i) => routes[i]);
  };
}
function routeHasPage(route, files) {
  if (route.page && route.api)
    return route.page.methods.length > 0;
  return (files.get(folderOf(route.id)) ?? []).some((file) => /^\+page(?:@[^.]*)?\./.test(file));
}
var ENCODED = { "%": "%25", "/": "%2[Ff]", "?": "%3[Ff]", "#": "%23" };
var escapeText = (text) => text.normalize().split(/([%/?#])/).map((part, i) => i % 2 ? ENCODED[part] : part.replace(/[.*+^${}()|[\]\\~]/g, "\\$&")).join("");
function compilePhpRouteMatcher(routeId) {
  const names = [];
  const nameOf = (text) => text.split("=")[0];
  const segments = addressParts(routeId).map((segment) => {
    const rest = /^\[\.\.\.([^\]]+)\]$/.exec(segment);
    if (rest) {
      names.push("..." + nameOf(rest[1]));
      return "(?:/([\\s\\S]*))?";
    }
    const optional = /^\[\[([^\]]+)\]\]$/.exec(segment);
    if (optional) {
      names.push(nameOf(optional[1]));
      return "(?:/([^/]+))?";
    }
    const pieces = segment.split(/\[(.+?)\](?!\])/).map((piece, i) => {
      if (i % 2 === 0)
        return escapeText(piece);
      const code = /^[xu]\+(.+)$/.exec(piece);
      if (code) {
        const points = code[1].split("-").map((point) => parseInt(point, 16));
        return escapeText(String.fromCodePoint(...points));
      }
      const [, optional2, dots = "", name] = /^(\[)?(\.\.\.)?([\w-]+)/.exec(piece);
      names.push(dots + name);
      return dots ? "([\\s\\S]*?)" : optional2 ? "([^/]*)?" : "([^/]+?)";
    });
    return "/" + pieces.join("");
  });
  const source = segments.length ? `^${segments.join("")}/?$` : "^/$";
  return { source, phpRegex: `~${source}~D`, names };
}
var NO_PART = { type: "static", content: "", matched: false };
function routeParts(id) {
  return addressParts(id.replace(/\[\[[^\]]+\]\](?!(?:\/\([^/]+\))*$)/g, "")).map((segment) => segment.split(/(\[\[.+?\]\]|\[.+?\])/).map((content, i) => {
    if (i % 2 === 0)
      return { ...NO_PART, content };
    const type = content[1] === "[" ? "optional" : content[1] === "." ? "rest" : "required";
    return { type, content, matched: content.includes("=") };
  }));
}
var routeOrder = (id) => ({ id, segments: routeParts(id) });
function compareRoutes({ id: idA, segments: segmentsA }, { id: idB, segments: segmentsB }) {
  for (let i = 0;i < Math.max(segmentsA.length, segmentsB.length); i++) {
    const segmentA = segmentsA[i] ?? [NO_PART];
    const segmentB = segmentsB[i] ?? [NO_PART];
    for (let j = 0;j < Math.max(segmentA.length, segmentB.length); j++) {
      const a = segmentA[j];
      const b = segmentB[j];
      if (j % 2 === 0) {
        if (a.content === b.content)
          continue;
        if (a === NO_PART)
          return -1;
        if (b === NO_PART)
          return 1;
        if (a.content.startsWith(b.content))
          return -1;
        if (b.content.startsWith(a.content))
          return 1;
        return a.content < b.content ? -1 : 1;
      }
      if (!a)
        return -1;
      if (!b)
        return 1;
      const nextA = segmentA[j + 1].content || segmentsA[i + 1]?.[0].content;
      const nextB = segmentB[j + 1].content || segmentsB[i + 1]?.[0].content;
      if (a.type === "rest" && b.type === "rest") {
        if (nextA && nextB)
          continue;
        if (nextA)
          return -1;
        if (nextB)
          return 1;
      }
      if (a.type === "rest")
        return nextA && !nextB ? -1 : 1;
      if (b.type === "rest")
        return nextB && !nextA ? 1 : -1;
      if (a.matched !== b.matched)
        return a.matched ? -1 : 1;
      if (a.type !== b.type)
        return a.type === "required" ? -1 : 1;
    }
  }
  return idA === idB ? 0 : idA < idB ? 1 : -1;
}
function layoutPositions(files, routeId) {
  const positions = [];
  const resetOf = (names, kind) => names.map((name) => name.match(`^\\+${kind}@(.*)\\.\\w+$`)?.[1]).find((name) => name != null);
  const folders = foldersUp(routeId);
  let reset;
  for (const folder of folders) {
    const names = (files.get(folder) ?? []).filter((name) => !/\.php$|\.d\.ts$|\.(?:test|spec|stories)\./.test(name));
    if (folder === folders[0])
      reset = resetOf(names, "page");
    if (reset !== undefined && folder.split("/").at(-1) !== reset)
      continue;
    const layout = !folder || names.some((name) => /^\+layout[@.]/.test(name));
    if (layout || names.some((name) => /^\+error\./.test(name))) {
      positions.unshift({ folder, empty: !layout });
    }
    reset = layout ? resetOf(names, "layout") : undefined;
  }
  return positions;
}
async function readTrailingSlash(root, files, routeId) {
  const layouts = layoutPositions(files, routeId).filter(({ empty }) => !empty);
  const candidates = [
    { folder: folderOf(routeId), kind: "page" },
    ...layouts.reverse().map(({ folder }) => ({ folder, kind: "layout" }))
  ];
  for (const { folder, kind } of candidates) {
    for (const suffix of ["", ".server"]) {
      for (const extension of [".js", ".ts"]) {
        const name = `+${kind}${suffix}${extension}`;
        if (!files.get(folder)?.includes(name))
          continue;
        const source = await readFile(path2.join(root, folder, name), "utf8");
        const option = /export\s+const\s+trailingSlash\b[^='"`]*=\s*['"`](never|always|ignore)['"`]/;
        const value = option.exec(source)?.[1];
        if (value)
          return value;
      }
    }
  }
  return "never";
}

// adapter/src/build/pages.ts
import { createHash as createHash2 } from "node:crypto";
import { readFile as readFile3, rm } from "node:fs/promises";
import path5 from "node:path";

// adapter/src/utils/paths.ts
function toPhpIdentifier(s) {
  const t = s.replace(/[^A-Za-z0-9_]/g, "_");
  return /^\d/.test(t) ? `_${t}` : t;
}
function fnPrefixForServerFile(serverRelPosix) {
  const base = serverRelPosix.replace(/^\//, "").replace(/\.php$/i, "").replace(/\//g, "_").replace(/\+/g, "").replace(/\./g, "_");
  return `sk_${toPhpIdentifier(base)}`;
}
function phpValue(value) {
  if (typeof value === "string")
    return `'${value.replace(/[\\']/g, "\\$&")}'`;
  if (typeof value === "number" || typeof value === "boolean")
    return String(value);
  if (Array.isArray(value))
    return `[${value.map(phpValue).join(", ")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value).map(([key, item]) => `${phpValue(key)} => ${phpValue(item)}`);
    return `[${entries.join(", ")}]`;
  }
  return "null";
}

// adapter/src/build/markup.ts
import { createHash } from "node:crypto";
var BASE_PATH = "<?= SK_BASE_PATH ?>";
var LINKS = ["href", "src", "action", "formaction", "poster", "xlink:href"];
function moveToRuntimeBase(html, boot, base, appDir) {
  const edits = [];
  const isInside = (address) => base !== "" && address === base || address.startsWith(base + "/") && !address.startsWith(base + "//");
  const move = (address, start) => {
    if (isInside(address))
      edits.push({ start, end: start + base.length, code: BASE_PATH });
  };
  const moveIn = (text, offset, addresses) => {
    for (const match of text.matchAll(addresses))
      move(match[1], offset + match.indices[1][0]);
  };
  const stylesheet = /url\(\s*["']?([^)"'\s]+)/dg;
  for (const element of findElements(html)) {
    for (const { name, value, start } of findAttributes(html, element)) {
      if (LINKS.includes(name))
        move(value, start);
      else if (/srcset$/.test(name))
        moveIn(value, start, /(?:^|,)\s*([^\s,]\S*)/dg);
      else if (name === "style")
        moveIn(value, start, stylesheet);
    }
    if (element.name === "style") {
      const { start, end } = element.content;
      moveIn(html.slice(start, end), start, stylesheet);
    }
  }
  for (const { value, start, after } of boot?.strings ?? []) {
    if (after === "base:" || after === "assets:") {
      if (value === base)
        edits.push({ start, end: start + base.length, code: BASE_PATH });
    } else if (value.startsWith(`${base}/${appDir}/`) || value === `${base}/service-worker.js`) {
      move(value, start);
    }
  }
  return edits;
}
function anchorRelativeAddresses(html, boot, folder) {
  let head = null;
  for (const element of findElements(html)) {
    if (element.name === "base")
      return [];
    if (element.name === "head")
      head ??= element.end;
  }
  if (head === null)
    return [];
  const name = encodeURIComponent(folder.split("/").at(-1));
  return [
    { start: head, end: head, code: `<?= sk_base_element(${phpValue(name)}) ?>` },
    ...(boot?.locations ?? []).map((range) => ({ ...range, code: "document.baseURI" }))
  ];
}
var deferredIn = (source) => [...source.matchAll(/\.defer\((\d+)\)/g)].map(([, id]) => id);
function reach(ids, below) {
  const reached = new Set(ids);
  for (const id of reached)
    for (const next of below.get(id) ?? [])
      reached.add(next);
  return reached;
}
function findUnusedChunks(html, kept) {
  const chunks = [...findScripts(html)].flatMap(({ start, end, content }) => {
    const source = html.slice(content.start, content.end);
    const id = /^\s*__sveltekit_\w+\.resolve\((?:\{\s*id:\s*)?(\d+)/.exec(source)?.[1];
    return id ? [{ id, start, end: html[end] === `
` ? end + 1 : end, source }] : [];
  });
  const used = reach(kept.flatMap(({ start, end }) => deferredIn(html.slice(start, end))), new Map(chunks.map(({ id, source }) => [id, deferredIn(source)])));
  return chunks.filter(({ id }) => !used.has(id)).map(({ start, end }) => ({ start, end, code: "" }));
}
function keepUsedChunks(nodes, lines) {
  const deferred = (list) => (Array.isArray(list) ? list : []).flatMap((value) => Array.isArray(value) && value[0] === "Promise" ? [String(list[value[1]])] : []);
  const chunks = lines.filter((line) => line.trim()).map((line) => ({
    line,
    chunk: JSON.parse(line)
  }));
  const used = reach(nodes.flatMap((node) => deferred(node?.data)), new Map(chunks.map(({ chunk }) => [String(chunk.id), deferred(chunk.data ?? chunk.error)])));
  return chunks.filter(({ chunk }) => used.has(String(chunk.id))).map(({ line }) => line + `
`).join("");
}
var hashOf = (script) => "sha256-" + createHash("sha256").update(script).digest("base64");
var hasScriptHash = (html, boot) => boot !== null && html.includes(hashOf(html.slice(boot.script.start, boot.script.end)));
function printPage(html, boot, edits) {
  const isInScript = ({ start: start2, end: end2 }) => start2 >= boot.script.start && end2 <= boot.script.end;
  if (!hasScriptHash(html, boot) || !edits.some(isInScript))
    return { setup: "", php: toPhp(html, edits) };
  const { start, end } = boot.script;
  const script = toPhp(html.slice(start, end), edits.filter(isInScript).map((edit) => ({ ...edit, start: edit.start - start, end: edit.end - start })));
  const isFixed = !script.includes("<?");
  const hash = hashOf(html.slice(start, end));
  const others = edits.filter((edit) => !isInScript(edit));
  for (let at = -1;(at = html.indexOf(hash, at + 1)) >= 0; ) {
    const code = isFixed ? hashOf(script) : "<?= sk_script_hash($skScript) ?>";
    others.push({ start: at, end: at + hash.length, code });
  }
  others.push({ start, end, code: isFixed ? script : "<?= $skScript ?>" });
  return {
    setup: isFixed ? "" : `${joinPhp("ob_start();", script).slice(6)}<?php
$skScript = ob_get_clean();`,
    php: toPhp(html, others)
  };
}

// adapter/src/build/server-files.ts
import { readFile as readFile2 } from "node:fs/promises";
import path3 from "node:path";

// adapter/src/utils/php-handlers.ts
var HTTP_METHODS = ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS", "HEAD"];
var END = String.raw`(?![\s\S])`;
var [SINGLE, DOUBLE, BACKTICK] = [`'`, `"`, "`"].map((quote) => String.raw`${quote}[^${quote}\\]*(?:\\[\s\S][^${quote}\\]*)*${quote}`);
var EXPRESSION = String.raw`(?:\{(?=\$)|(?<=\$)\{)(?:[^"'{}]|${SINGLE}|${DOUBLE})*\}`;
var PHP_TEXT_RE = new RegExp([
  String.raw`(?:(?<![\s\S])|\?>)[\s\S]*?(?:<\?(?:[pP][hH][pP]\b|=|(?=\s))|${END})`,
  String.raw`(?:\/\/|#(?!\[)).*?(?=\?>|[\r\n]|${END})`,
  String.raw`\/\*[\s\S]*?(?:\*\/|${END})`,
  SINGLE,
  String.raw`"[^"\\{]*(?:(?:\\[\s\S]|${EXPRESSION}|\{)[^"\\{]*)*"`,
  BACKTICK,
  String.raw`<<<[ \t]*(["']?)(\w+)\1\r?\n(?:[\s\S]*?\n)?[ \t]*\2\b`
].join("|"), "g");
var PHP_TOKEN_RE = /\??->|::|[$\\]*[A-Za-z_\x80-\uffff][\w\\\x80-\uffff]*|[{}();]/g;
function phpFunctions(source) {
  const code = source.replace(PHP_TEXT_RE, (text) => " ".repeat(text.length));
  const tokens = [...code.matchAll(PHP_TOKEN_RE)];
  const found = [];
  const classes = [];
  let classHead = null;
  let depth = 0;
  let parens = 0;
  tokens.forEach((token, i) => {
    const text = token[0];
    const before = tokens[i - 1]?.[0].toLowerCase() ?? "";
    const next = tokens[i + 1];
    if (text === "{") {
      if (classHead === parens) {
        classes.push(depth);
        classHead = null;
      }
      depth++;
    } else if (text === "}") {
      depth--;
      if (classes.at(-1) === depth)
        classes.pop();
    } else if (text === "(")
      parens++;
    else if (text === ")")
      parens--;
    else if (text === ";")
      classHead = null;
    if (!/^\\?\w+$/.test(text) || ["->", "?->", "::"].includes(before))
      return;
    if (/^(?:class|interface|trait)$/i.test(text) && before !== "function")
      classHead = parens;
    if (/^enum$/i.test(text) && /^\w/.test(next?.[0] ?? ""))
      classHead = parens;
    const called = next?.[0] === "(" && !code.slice(token.index + text.length, next.index).trim();
    const declared = before === "function";
    const body = classes.at(-1);
    const method = body !== undefined && depth === body + 1;
    if (!called || before === "new" || declared && method)
      return;
    const slash = text.startsWith("\\") ? 1 : 0;
    found.push({
      name: text.slice(slash),
      at: token.index + slash,
      declared,
      outermost: depth === 0
    });
  });
  return found;
}
var withoutComments = (source) => source.replace(PHP_TEXT_RE, (text) => /^(?:\/[/*]|#)/.test(text) ? " " : text);
var DECLARATION = /(?:#\[[^;]*?\]\s*)*(?:(?:abstract|final|readonly)\s+)*(?:function\s+&?\s*\w+\s*\(|(?:class|interface|trait|enum)\s+\w|(?:namespace|use|const)\s|declare\s*\()[^;]*;/gi;
function runsWhenLoaded(source) {
  let code = source.replace(PHP_TEXT_RE, " ");
  if (/\bnamespace\b[^;{]*\{/i.test(code))
    return true;
  for (let before = "";before !== code; ) {
    before = code;
    code = code.replace(/\{[^{}]*\}/g, ";");
  }
  return /\w/.test(code.replace(DECLARATION, " "));
}
function roleOf(name, kind, prefix) {
  const own = name.startsWith(prefix + "_") ? name.slice(prefix.length + 1) : null;
  if (kind === "endpoint") {
    const method = own ?? /^sk_\w+_server_([A-Z]+)$/.exec(name)?.[1] ?? name;
    return HTTP_METHODS.includes(method) ? method : null;
  }
  const role = own ?? new RegExp(`^sk_\\w+_${kind}_server_(load|action_\\w+)$`).exec(name)?.[1] ?? name;
  return /^(?:load|action_\w+)$/.test(role) ? role : null;
}
function looksLikeUnsupportedHandler(name, kind) {
  if (kind === "endpoint") {
    const method = /^sk_\w+_server_([a-z]+)$/i.exec(name)?.[1] ?? name;
    return HTTP_METHODS.includes(method.toUpperCase());
  }
  return /^action(?:$|[A-Z])/.test(name) || /_(page|layout)_server_(load|action)(_|$)/.test(name);
}
function readPhpHandlers(source, rel, kind, prefix) {
  const handlers = { actions: {}, methods: {} };
  const renames = new Map;
  const errors = [];
  const functions = phpFunctions(source);
  const code = source.replace(PHP_TEXT_RE, " ");
  const namespace = /(?:^|[;\s])namespace\s+([\w\\]+)\s*[;{]/i.exec(code)?.[1];
  for (const { name, declared } of functions) {
    if (!declared)
      continue;
    const role = roleOf(name, kind, prefix);
    if (!role) {
      if (looksLikeUnsupportedHandler(name, kind)) {
        errors.push(`Unsupported PHP handler export "${name}" in ${rel}`);
      }
      continue;
    }
    const target = `${prefix}_${role}`;
    const existing = [...renames].find(([, renamed2]) => renamed2 === target)?.[0];
    if (existing && existing !== name) {
      errors.push(`Duplicate PHP handler export for "${target}" in ${rel}: ${existing}, ${name}`);
    }
    renames.set(name, target);
    const callable = namespace ? `${namespace}\\${target}` : target;
    if (role === "load")
      handlers.load = callable;
    else if (kind === "endpoint")
      handlers.methods[role] = callable;
    else
      handlers.actions[role.slice("action_".length)] = callable;
  }
  const runs = runsWhenLoaded(source);
  if (renames.size === 0 && (kind === "endpoint" || !runs)) {
    errors.push(`No callable PHP handler exports found in ${rel}`);
  }
  if (errors.length > 0)
    throw new Error(errors.join(`
`));
  let renamed = "";
  let end = 0;
  for (const { name, at } of functions) {
    renamed += source.slice(end, at) + (renames.get(name) ?? name);
    end = at + name.length;
  }
  const names = functions.map(({ name }) => name);
  const declares = names.filter((_, i) => functions[i].declared);
  const helpers = functions.filter(({ name, declared, outermost }) => declared && outermost && !renames.has(name)).map(({ name }) => namespace ? `${namespace}\\${name}` : name);
  return {
    source: renamed + source.slice(end),
    handlers,
    runs,
    helpers: [...new Set(helpers)],
    declares,
    calls: names.filter((name) => !declares.includes(name))
  };
}

// adapter/src/build/uses.ts
var EVENT_KEYS = {
  url: "url",
  query: "url",
  server: "url",
  params: "params",
  route: "route",
  routeid: "route",
  parent: "parent",
  parentdata: "parent",
  request: null,
  cookies: null,
  locals: null,
  fetch: null,
  setHeaders: null,
  getClientAddress: null,
  depends: null,
  isDataRequest: null,
  method: null
};
var HIDDEN_USE = new RegExp([
  String.raw`\$(?:_GET|_REQUEST|_SERVER|GLOBALS)\b`,
  String.raw`\$[{$]`,
  String.raw`\b(?:REQUEST_URI|QUERY_STRING|PATH_INFO|PHP_SELF|(?:include|require)(?:_once)?)\b`,
  String.raw`\b(?:eval|extract|compact|func_get_args?|get_defined_vars|filter_input(?:_array)?|sk_request_\w+)\s*\(`
].join("|"), "i");
var EVERYTHING = { url: 1, parent: 1 };
function findUses(source, load) {
  const code = withoutComments(source);
  if (HIDDEN_USE.test(code))
    return EVERYTHING;
  const name = load.split("\\").at(-1);
  const declaration = new RegExp(`function\\s+&?\\s*${name}\\s*\\(([^)]*)\\)`, "i").exec(code);
  if (!declaration)
    return EVERYTHING;
  const event = /\$(\w+)/.exec(declaration[1])?.[1];
  if (!event)
    return {};
  const uses = {};
  const rest = code.replace(declaration[0], "");
  for (const { index, 0: variable } of rest.matchAll(new RegExp(`\\$${event}\\b`, "g"))) {
    const after = rest.slice(index + variable.length);
    const access2 = /^\s*(?:\[\s*(['"])(\w+)\1\s*\]|->\s*(\w+))\s*(->\s*\w+)?/.exec(after);
    const key = access2?.[2] ?? access2?.[3] ?? "";
    if (!Object.hasOwn(EVENT_KEYS, key))
      return EVERYTHING;
    const isAddress = key === "request" && !/^->\s*(?!url)\w/.test(access2[4] ?? "");
    const use = isAddress ? "url" : EVENT_KEYS[key];
    if (use)
      uses[use] = 1;
  }
  return uses;
}

// adapter/src/build/server-files.ts
var PHP_FILE = /^\+(?:(page|layout)(@?)\.server(@?)|server)\.php$/;
var JS_FILE = /^\+(?:(page|layout)\.server|server)\.[jt]s$/;
var isDevProxy = (source) => source.includes("getPhpData") && source.includes("php-dev");
function copyName(folder, kind, taken) {
  const parts = [...folder.split("/").filter(Boolean), `_${kind === "endpoint" ? "server" : kind}`];
  for (let i = 1;; i++) {
    const name = parts.join("__") + (i > 1 ? `_${i}` : "") + ".php";
    if (taken.has(name.toLowerCase()))
      continue;
    taken.add(name.toLowerCase());
    return name;
  }
}
async function readServerFiles(root, files, mode) {
  const found = {
    php: new Map,
    js: new Map,
    replaced: [],
    conflicts: [],
    warnings: []
  };
  const read = (rel) => readFile2(path3.join(root, rel), "utf8");
  const all = [...files].flatMap(([folder, names]) => names.map((name) => ({ folder, name, rel: path3.posix.join("/", folder, name) })));
  const scripts = all.filter(({ name }) => JS_FILE.test(name));
  const proxies = await mapFiles(scripts, async ({ rel }) => isDevProxy(await read(rel)));
  for (const [i, { folder, name, rel }] of scripts.entries()) {
    if (!proxies[i])
      found.js.set(`${folder}:${JS_FILE.exec(name)[1] ?? "endpoint"}`, rel);
  }
  const forPages = [];
  const taken = new Set;
  const selected = new Map;
  for (const { folder, name, rel } of all) {
    if (!/^\+.*\.php$/.test(name))
      continue;
    const match = PHP_FILE.exec(name);
    if (!match) {
      found.warnings.push(`${rel} is not used. PHP route files are named +page.server.php, +layout.server.php or +server.php.`);
      continue;
    }
    const kind = match[1] ?? "endpoint";
    const key = `${folder}:${kind}`;
    const js = found.js.get(key);
    if (js) {
      found.replaced.push({ php: rel, js });
      if (mode === "js-ssr")
        continue;
      found.js.delete(key);
    }
    if (mode === "js-ssr" && kind !== "endpoint") {
      forPages.push(rel);
      continue;
    }
    const other = selected.get(key);
    if (other) {
      found.conflicts.push(`Multiple PHP modules for ${key}: ${other.rel}, ${rel}`);
      continue;
    }
    selected.set(key, {
      rel,
      folder,
      kind,
      resets: Boolean(match[2] || match[3]),
      copy: copyName(folder, kind, taken)
    });
  }
  if (forPages.length) {
    found.warnings.push(`In js-ssr mode JavaScript loads the data of pages and answers their forms. Of the PHP files, only +server.php runs, and not these:
- ${forPages.join(`
- `)}`);
  }
  const declarations = new Set;
  const modules = await mapFiles([...selected], async ([key, file]) => {
    const { rel, kind } = file;
    const prefix = fnPrefixForServerFile(rel.replace(/\.server@\.php$/, "@.server.php"));
    const { declares, calls, source, handlers, runs, helpers } = readPhpHandlers(await read(rel), rel, kind, prefix);
    for (const name of declares)
      declarations.add(name);
    return { key, file: { ...file, source, handlers, runs, helpers }, calls };
  });
  for (const { key, file, calls } of modules) {
    const { load } = file.handlers;
    const uses = !load ? {} : calls.some((name) => declarations.has(name)) ? { url: 1, parent: 1 } : findUses(file.source, load);
    found.php.set(key, { ...file, uses });
  }
  return found;
}
var hasJsTwin = ({ folder, kind }, files) => files.get(folder).some((name) => {
  const match = JS_FILE.exec(name);
  return match !== null && (match[1] ?? "endpoint") === kind;
});
function phpFilesOf(php, routeId) {
  const chain = [];
  const folders = foldersUp(routeId);
  for (const folder of folders) {
    const page = folder === folders[0] ? php.get(`${folder}:page`) : undefined;
    const layout = php.get(`${folder}:layout`);
    for (const file of [page, layout])
      if (file)
        chain.unshift(file);
    if (page?.resets || layout?.resets)
      break;
  }
  return chain;
}

// adapter/src/build/site.ts
import { mkdir, writeFile } from "node:fs/promises";
import path4 from "node:path";
var depthOf = (folder) => folder.split("/").filter(Boolean).length;
var phpRequire = (folder, file, once = true) => `require${once ? "_once" : ""} __DIR__ . ${phpValue("/" + "../".repeat(depthOf(folder)) + file)};`;
async function writeOutput(site, file, text) {
  const target = path4.join(site.out, file);
  await mkdir(path4.dirname(target), { recursive: true });
  await writeFile(target, text, "utf8");
}
var isMoved = (site) => site.base !== site.builtBase;

// adapter/src/build/pages.ts
var warnedLayouts = new WeakMap;
function planPage(site, id) {
  const files = phpFilesOf(site.php, id);
  if (!files.length)
    return { files, loads: [], comesFirst: false, positions: [] };
  const declared = new Map;
  for (const { rel, helpers } of files) {
    for (const name of helpers) {
      const other = declared.get(name.toLowerCase());
      if (other) {
        site.problem(`${other} and ${rel} both declare the function ${name}(). They run together for ${id}, where PHP would stop with an error. Give one of them another name.`);
      }
      declared.set(name.toLowerCase(), rel);
    }
  }
  const positions = layoutPositions(site.files, id);
  const params = compilePhpRouteMatcher(id).names.map((name) => name.replace(/^\.{3}/, ""));
  const loads = files.flatMap(({ kind, folder, rel, handlers, uses }) => {
    if (!handlers.load)
      return [];
    const own = kind === "page" ? positions.length : positions.findIndex((position) => position.folder === folder && !position.empty);
    if (own < 0) {
      const warned = warnedLayouts.get(site.files) ?? new Set;
      warnedLayouts.set(site.files, warned);
      if (!warned.has(rel)) {
        site.warn(`${rel} runs, but the browser does not receive its data: SvelteKit has no layout in that folder. That is fine for a guard. For data, add a +layout.svelte or +layout.server.js next to it, or read it in PHP through parentdata.`);
      }
      warned.add(rel);
    }
    const next = positions.findIndex((position) => !position.empty && position.folder.length > folder.length);
    return [
      {
        position: own >= 0 ? own : next >= 0 ? next : positions.length,
        hasNode: own >= 0,
        name: handlers.load,
        uses: { ...uses, ...uses.params && { params } }
      }
    ];
  });
  const comesFirst = loads.length > 0 || files.some(({ runs }) => runs);
  return { files, loads, comesFirst, positions };
}
var dataFile = (site, folder) => path5.join(site.out, folder, "__data.json");
var hasServerScript = (site, id) => foldersUp(id).some((folder) => (site.files.get(folder) ?? []).some((name) => (folder === folderOf(id) ? /^\+(?:page|layout)\.server\.[jt]s$/ : /^\+layout\.server\.[jt]s$/).test(name)));
function clientAsks(site, id, { comesFirst }, hasOwnLoad) {
  if (!comesFirst)
    return false;
  const asks = hasOwnLoad || site.clientAsksForPhp;
  if (!asks)
    site.unannounced.add(id);
  return asks;
}
function openPage(site, folder, id, { files, loads }, { slash = false, client = false, streams = true, isShell = false, isData = false } = {}) {
  for (const file of files)
    site.used.add(file);
  if (client)
    site.needsShell = true;
  const { phpRegex, names } = compilePhpRouteMatcher(id);
  const definition = {
    id,
    base: site.base,
    depth: depthOf(folder),
    slash,
    regex: phpRegex,
    params: names,
    loads: loads.map(({ position, hasNode, name, uses }) => [
      position,
      hasNode && !isShell,
      name,
      uses
    ]),
    actions: files.find(({ kind }) => kind === "page")?.handlers.actions ?? {},
    client,
    streams
  };
  return [
    phpRequire(folder, "_runtime/page.php"),
    `$skPage = sk_page(${phpValue(definition)}${isData ? ", true" : ""});`,
    ...loadFiles(folder, files, "sk_stop_page($skPage, $skError);")
  ].join(`
`);
}
var loadFiles = (folder, files, stop) => [
  "try {",
  ...files.map(({ copy }) => "\t" + phpRequire(folder, `_protected/${copy}`)),
  "} catch (Throwable $skError) {",
  "\t" + stop,
  "}"
];
async function writeEntry(site, folder, route, php) {
  const { endpoint } = route;
  await writeOutput(site, path5.join(folder, endpoint ? "_page.php" : "index.php"), php);
  if (endpoint)
    await writeEndpoint(site, folder, endpoint, true);
  site.entries.add(folder);
}
async function writeEndpoint(site, folder, file, hasPage = false) {
  site.used.add(file);
  const id = "/" + file.folder;
  const { phpRegex, names } = compilePhpRouteMatcher(id);
  const definition = {
    id,
    base: site.base,
    depth: depthOf(folder),
    regex: phpRegex,
    params: names,
    handlers: file.handlers.methods,
    page: hasPage
  };
  const lines = [
    "<?php",
    phpRequire(folder, "_runtime/endpoint.php"),
    `$skEndpoint = sk_endpoint(${phpValue(definition)});`,
    ...hasPage ? ["if ($skEndpoint === null) {", "\trequire __DIR__ . '/_page.php';", "\treturn;", "}"] : [],
    ...loadFiles(folder, [file], "sk_stop_endpoint($skError);"),
    "sk_endpoint_response($skEndpoint);",
    ""
  ];
  await writeOutput(site, path5.join(folder, "index.php"), lines.join(`
`));
  site.entries.add(folder);
}
async function writeData(site, folder, id, page) {
  if (!page.comesFirst)
    return;
  const file = dataFile(site, folder);
  const text = await readFile3(file, "utf8").catch(() => null);
  const count = page.positions.length + 1;
  const [first, ...lines] = text?.split(`
`) ?? [];
  const rendered = first ? JSON.parse(first).nodes : undefined;
  const data = { nodes: rendered ?? Array(count).fill(null), lines };
  if (data.nodes.length !== count) {
    site.problem(`SvelteKit wrote ${data.nodes.length} parts of data for /${folder}, but its route has ${count}. The data of its PHP files cannot be matched to them.`);
  }
  const nodes = [...data.nodes];
  for (const { position, hasNode } of page.loads)
    if (hasNode)
      nodes[position] = null;
  const chunks = keepUsedChunks(nodes, data.lines);
  const answer = [nodes.map((node) => JSON.stringify(node)), ...chunks ? [chunks] : []];
  const open = openPage(site, folder, id, page, { isData: true });
  const php = `<?php
${open}
sk_data_response($skPage, ${answer.map(phpValue).join(", ")});
`;
  await writeOutput(site, path5.join(folder, "__data.php"), php);
  await rm(file, { force: true });
  site.hasData = true;
}
function fillPage(site, html, boot, folder, page) {
  const { loads, positions } = page;
  if (!boot) {
    const hasClient = [...findScripts(html)].some(({ content }) => html.slice(content.start, content.end).includes("__sveltekit_"));
    if (hasClient) {
      site.problem(`The script that starts SvelteKit in /${folder} was not recognized, so the page cannot get the data of its PHP files.`);
    } else if (loads.length) {
      site.warn(`/${folder} has no client-side JavaScript (csr = false). Its PHP files run, for example to protect the page, but the page does not show their data.`);
    }
    return [];
  }
  if (!boot.page)
    return [];
  const { data, form, error } = boot.page;
  const edits = [];
  const filled = loads.filter(({ hasNode }) => hasNode);
  const indexOf = (position) => position - positions.slice(0, position).filter(({ empty }) => empty).length;
  if (filled.length && data.length !== indexOf(positions.length) + 1) {
    site.problem(`SvelteKit rendered /${folder} with ${data.length} parts, but its route has ${indexOf(positions.length) + 1}. The data of its PHP files cannot be matched to them.`);
  } else if (filled.length) {
    const { start } = boot.script;
    edits.push({ start, end: start, code: "<?= $skDocument->script ?>" });
    for (const { position } of filled) {
      edits.push({ ...data[indexOf(position)], code: `<?= $skDocument->node(${position}) ?>` });
    }
    const replaced = filled.map(({ position }) => indexOf(position));
    edits.push(...findUnusedChunks(html, data.filter((_, i) => !replaced.includes(i))));
    const end = html.toLowerCase().lastIndexOf("</body>");
    const at = end < 0 ? html.length : end;
    edits.push({ start: at, end: at, code: "<?php $skDocument->finish() ?>" });
  }
  if (form)
    edits.push({ ...form, code: "<?= $skDocument->form ?>" });
  if (error)
    edits.push({ start: error.end, end: error.end, code: "<?= $skDocument->status ?>" });
  return edits;
}
async function writeRenderedPage(site, { folder, file, slash }, route) {
  const source = path5.join(site.out, file);
  const html = await readFile3(source, "utf8");
  await rm(source);
  const boot = findBoot(html);
  const page = planPage(site, route.id);
  const edits = [];
  if (site.relative && !slash && folder)
    edits.push(...anchorRelativeAddresses(html, boot, folder));
  if (page.files.length) {
    edits.push(...fillPage(site, html, boot, folder, page));
    const { setup: setup2, php: php2 } = printPage(html, boot, edits);
    const asks = clientAsks(site, route.id, page, await exists(dataFile(site, folder)));
    const open = openPage(site, folder, route.id, page, {
      slash,
      client: boot !== null && asks,
      streams: !hasScriptHash(html, boot)
    });
    const lines2 = [open, "$skDocument = sk_document($skPage);", ...setup2 ? [setup2] : []];
    await writeEntry(site, folder, route, joinPhp(lines2.join(`
`), php2));
    await writeData(site, folder, route.id, page);
    return;
  }
  const { setup, php } = printPage(html, boot, edits);
  const hash = createHash2("sha256").update(setup + php).digest("base64url").slice(0, 16);
  const lines = [
    phpRequire(folder, "_runtime/static.php"),
    `sk_static_page('${hash}'${slash ? ", true" : ""});`,
    ...setup ? [setup] : []
  ];
  await writeEntry(site, folder, route, joinPhp(lines.join(`
`), php));
}
async function writeShellPage(site, folder, route, { slash = false } = {}) {
  const page = planPage(site, route.id);
  const lines = [];
  if (site.mode === "js-ssr") {
    lines.push(phpRequire(folder, "_runtime/proxy.php"), `sk_proxy(${phpValue(site.base)});`);
  } else {
    site.needsShell = true;
    if (page.files.length) {
      const client = clientAsks(site, route.id, page, hasServerScript(site, route.id));
      const options = { slash, client, isShell: true };
      lines.push(openPage(site, folder, route.id, page, options), "sk_document($skPage);");
      await writeData(site, folder, route.id, page);
    } else {
      lines.push(phpRequire(folder, "_runtime/static.php"), `sk_static_page(null${slash ? ", true" : ""});`);
    }
    lines.push(phpRequire(folder, "_runtime/shell.php", false));
  }
  await writeEntry(site, folder, route, `<?php
${lines.join(`
`)}
`);
}
function convertShell(site, html) {
  const boot = findBoot(html);
  const edits = isMoved(site) ? moveToRuntimeBase(html, boot, site.builtBase, site.appDir) : [];
  const { setup, php } = printPage(html, boot, edits);
  return setup ? joinPhp(setup, php) : php;
}
async function writeRedirect(site, folder, { status, location }) {
  const moves = isMoved(site) && (location + "/").startsWith(site.builtBase + "/") && !location.startsWith("//");
  const lines = moves ? [
    phpRequire(folder, "_runtime/compat.php"),
    `sk_mount(${phpValue(site.base)}, ${depthOf(folder)});`,
    `header('Location: ' . SK_BASE_PATH . ${phpValue(location.slice(site.builtBase.length))}, true, ${status});`
  ] : [`header(${phpValue("Location: " + location)}, true, ${status});`];
  await writeOutput(site, path5.join(folder, "index.php"), `<?php
${lines.join(`
`)}
`);
  for (const file of [`${folder}.html`, path5.join(folder, "index.html")]) {
    await rm(path5.join(site.out, file), { force: true });
  }
  site.entries.add(folder);
}
function folderOfAddress(site, address) {
  const isInside = address === site.builtBase || address.startsWith(site.builtBase + "/");
  return folderOf(isInside ? address.slice(site.builtBase.length) : address);
}

// adapter/src/build/entries.ts
var folderOfRoute = (id) => addressParts(id).join("/");
var list = (items) => [...items].map((item) => `- ${item}`).join(`
`);
function findEndpoints(site) {
  const all = [...site.php.values()].filter(({ kind }) => kind === "endpoint");
  const idOf = ({ folder }) => "/" + folder;
  const unreachable = new Set(all.filter((file) => hasMatcher(idOf(file))));
  if (unreachable.size) {
    site.problem(`Parameter matchers are JavaScript and cannot run in PHP, so these endpoints would never answer: ${[...unreachable].map(idOf).join(", ")}. Use a plain [parameter] and check its value in PHP.`);
  }
  const endpoints = new Map;
  for (const file of all) {
    if (unreachable.has(file))
      continue;
    const folder = folderOfRoute(idOf(file));
    const other = endpoints.get(folder);
    if (other)
      site.problem(`${other.rel} and ${file.rel} have the same address, /${folder}.`);
    else
      endpoints.set(folder, file);
  }
  return endpoints;
}
async function writeFolders(folders, independent, write) {
  if (independent && folders.size > 1) {
    const names = new Set([...folders.keys()].map((name) => path6.normalize(name).normalize().toUpperCase().replace(/[ .]+(?=[/\\]|$)/g, "")));
    if (names.size === folders.size) {
      await mapFiles([...folders], ([folder, value]) => write(folder, value));
      return;
    }
  }
  for (const [folder, value] of folders)
    await write(folder, value);
}
async function readLeaves(builder) {
  const leaves = new Map;
  const file = path6.join(builder.getServerDirectory?.() ?? "", "manifest-full.js");
  const manifest = await readFile4(file, "utf8").catch(() => "");
  const nodes = [...manifest.matchAll(/nodes\/(\d+)\.js/g)].map(([, node]) => Number(node));
  let id = "";
  for (const match of manifest.matchAll(/\bid: ("(?:[^"\\]|\\.)*")|\bleaf: (\d+)/g)) {
    if (match[1])
      id = JSON.parse(match[1]);
    else
      leaves.set(nodes[Number(match[2])], id);
  }
  return leaves;
}
async function writeEntries(site, builder, js, hasFallback) {
  const { mode, files, php, entries } = site;
  const endpoints = findEndpoints(site);
  const matchingRoutes = routeMatcher(builder.routes);
  const describe = (folder, id) => ({
    id,
    endpoint: endpoints.get(folder) ?? endpoints.get(folderOfRoute(id))
  });
  const remove = (file) => rm2(path6.join(site.out, file), { force: true });
  let leaves;
  async function routeOfPage(folder, file) {
    const routes = matchingRoutes("/" + folder);
    if (routes.length < 2 || !hasMatcher(routes[0].id))
      return routes[0];
    leaves ??= readLeaves(builder);
    const idsByLeaf = await leaves;
    const boot = findBoot(await readFile4(path6.join(site.out, file), "utf8"));
    const id = idsByLeaf.get(boot?.page?.nodeIds.at(-1) ?? -1);
    const route = routes.find((route2) => route2.id === id);
    const ids = routes.map((route2) => route2.id);
    const candidates = ids.slice(0, ids.findIndex((id2) => !hasMatcher(id2)) + 1 || undefined);
    if (!route && candidates.some((id2) => phpFilesOf(php, id2).length)) {
      site.problem(`Several routes match /${folder}, and without rendering on the server and in the browser the page does not tell which one it belongs to: ${candidates.join(", ")}. It could run the wrong PHP files.`);
    }
    return route ?? routes[0];
  }
  const answered = new Set([...builder.prerendered.assets?.keys() ?? []].map((address) => folderOfAddress(site, address)));
  const pages = new Map;
  for (const [address, { file }] of builder.prerendered.pages) {
    const folder = folderOfAddress(site, address);
    const page = { file, slash: folder === "" || address.endsWith("/") };
    const other = pages.get(folder);
    if (other)
      await remove(page.slash ? page.file : other.file);
    if (!other || !page.slash)
      pages.set(folder, page);
  }
  await writeFolders(pages, php.size === 0, async (folder, page) => {
    const route = await routeOfPage(folder, page.file);
    if (route && !routeHasPage(route, files)) {
      answered.add(folder);
      return;
    }
    await writeRenderedPage(site, { folder, ...page }, describe(folder, route?.id ?? "/" + folder));
  });
  async function writeDynamicPage(folder, route) {
    const slash = folder === "" || await readTrailingSlash(site.routesRoot, files, route.id) === "always";
    await writeShellPage(site, folder, describe(folder, route.id), { slash });
  }
  for (const [address, redirect] of builder.prerendered.redirects ?? []) {
    const folder = folderOfAddress(site, address);
    if (entries.has(folder))
      continue;
    const route = matchingRoutes("/" + folder)[0];
    const isPage = route && routeHasPage(route, files);
    const { endpoint } = describe(folder, route?.id ?? "/" + folder);
    const isOutdated = isPage ? phpFilesOf(php, route.id).some((file) => hasJsTwin(file, files)) : endpoint !== undefined;
    if (!isOutdated) {
      await writeRedirect(site, folder, redirect);
      continue;
    }
    for (const file of [`${folder}.html`, `${folder}/index.html`, `${folder}/__data.json`]) {
      await remove(file);
    }
    if (isPage)
      await writeDynamicPage(folder, route);
  }
  const withMatcher = [];
  const unanswered = [];
  const needNode = new Set;
  for (const route of builder.routes) {
    if (route.prerender === true)
      continue;
    const folder = folderOfRoute(route.id);
    const isPage = routeHasPage(route, files);
    const folders = foldersUp(route.id);
    const own = folders[0];
    const scripts = isPage ? [`${own}:page`, ...folders.map((above) => `${above}:layout`)] : [`${own}:endpoint`];
    for (const key of scripts)
      if (js.has(key))
        needNode.add(js.get(key));
    if (!isPage || entries.has(folder))
      continue;
    if (phpFilesOf(php, route.id).length || endpoints.has(folder)) {
      await writeDynamicPage(folder, route);
      if (hasMatcher(route.id))
        withMatcher.push(route.id);
    } else if (!hasFallback) {
      unanswered.push(route.id);
    }
  }
  await writeFolders(endpoints, true, async (folder, file) => {
    if (entries.has(folder))
      return;
    if (answered.has(folder)) {
      site.warn(`${file.rel} does not run: SvelteKit rendered /${folder} at build time, and that answer stays.`);
      site.used.add(file);
    } else {
      await writeEndpoint(site, folder, file);
    }
  });
  if (mode === "js-ssr") {
    if (!entries.has(""))
      await writeShellPage(site, "", { id: "/" });
    return;
  }
  if (withMatcher.length) {
    site.warn(`Parameter matchers are JavaScript and cannot run in PHP. The PHP files of these pages also get values that do not match, and have to check them:
${list(withMatcher)}`);
  }
  if (needNode.size) {
    site.warn(`Nothing runs these files after the build, because php-static has no JavaScript on the server. Prerender what they are for, write them in PHP, or use js-ssr:
${list(needNode)}`);
  }
  if (unanswered.length) {
    site.warn(`Nothing answers at the addresses of these pages. Prerender them, or set the option \`fallback\` so that the browser renders them:
${list(unanswered)}`);
  }
  const unused = [...php.values()].filter((file) => !site.used.has(file));
  if (unused.length) {
    site.warn(`No page needs these files, so they never run:
${list(unused.map(({ rel }) => rel))}`);
  }
  if (site.unannounced.size) {
    site.warn(`The browser does not know that PHP loads data for these pages or guards them, and does not ask it when a visitor comes by a link. Add phpLoads(), which sveltekit-php exports, to the plugins in vite.config.js, before sveltekit():
${list(site.unannounced)}`);
  }
}

// adapter/src/build/htaccess.ts
var COMPRESSED = {
  css: "text/css; charset=utf-8",
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  json: "application/json",
  md: "text/markdown; charset=utf-8",
  mdx: "text/markdown; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  svg: "image/svg+xml",
  txt: "text/plain; charset=utf-8",
  wasm: "application/wasm",
  xml: "text/xml; charset=utf-8"
};
var ANY_COMPRESSED = `\\.(?:${Object.keys(COMPRESSED).join("|")})`;
var compressedCopies = `
	# Smaller copies of files, for browsers that can read them.
	RewriteCond %{HTTP:Accept-Encoding} \\bbr\\b
	RewriteCond %{REQUEST_FILENAME}.br -f
	RewriteRule ^[\\w./~-]+${ANY_COMPRESSED}$ %{ENV:SK_BASE}/$0.br [L]
	RewriteCond %{HTTP:Accept-Encoding} \\bgzip\\b
	RewriteCond %{REQUEST_FILENAME}.gz -f
	RewriteRule ^[\\w./~-]+${ANY_COMPRESSED}$ %{ENV:SK_BASE}/$0.gz [L]
`;
var compressedHeaders = `
<IfModule mod_mime.c>
	<FilesMatch "${ANY_COMPRESSED}\\.br$">
		AddEncoding br .br
	</FilesMatch>
	<FilesMatch "${ANY_COMPRESSED}\\.gz$">
		AddEncoding gzip .gz
	</FilesMatch>
</IfModule>
<IfModule mod_headers.c>
	<FilesMatch "${ANY_COMPRESSED}(?:\\.(?:br|gz))?$">
		Header merge Vary Accept-Encoding
	</FilesMatch>
</IfModule>
${Object.entries(COMPRESSED).map(([extension, type]) => `<FilesMatch "\\.${extension}\\.(?:br|gz)$">
	ForceType "${type}"
</FilesMatch>
`).join("")}`;
var data = `
	# The data of pages with PHP files. The router finds it for addresses with parameters.
	RewriteCond %{REQUEST_FILENAME} ^(.+/)__data\\.json$
	RewriteCond %1__data.php -f
	RewriteRule ^((?:[\\w./~-]+/)?)__data\\.json$ %{ENV:SK_BASE}/$1__data.php [L]
`;
function getHtaccess({
  appDir,
  hasData,
  precompress,
  own = ""
}) {
  own = own.trim();
  return `# Written by sveltekit-php, together with the site. The next build replaces it.
${own && `
# From .htaccess in the app's folder for static files:
${own}

# From sveltekit-php:
`}Options -MultiViews -Indexes
DirectoryIndex index.php index.html
AddDefaultCharset utf-8

<IfModule mod_rewrite.c>
	RewriteEngine On

	# Pages are in folders, and their addresses have no slash at the end. Apache would add it.
	DirectorySlash Off
	RewriteOptions AllowNoSlash

	# Only the address of the site itself always has one.
	RewriteCond %{REQUEST_FILENAME}::$0 ^(.+)::\\1$
	RewriteRule .* %{REQUEST_URI}/ [R=301,L]

	# The address of the folder with this file. It is empty at the root of a domain.
	RewriteCond %{REQUEST_URI}::$0 ^(/.+)/(.*)::\\2$
	RewriteRule .* - [E=SK_BASE:%1]

	# Files that only the server may read.
	RewriteRule ^_runtime/build-stamp\\.json$ - [L]
	RewriteRule ^(?:server|adapter|_runtime)[.\\x20]*(?:/|$) - [F,NC]
	RewriteRule (?:^|/)(?:_protected[.\\x20]*(?:/|$)|_page\\.php|[^/]*\\.server(?:[.\\x20]|/|$)) - [F,NC]
	RewriteRule ^\\.(?!well-known(?:/|$))|/\\. - [F]

	# PHP does not get this header from every server.
	RewriteCond %{HTTP:Authorization} .
	RewriteRule .* - [E=HTTP_AUTHORIZATION:%{HTTP:Authorization}]
${hasData ? data : ""}${precompress ? compressedCopies : ""}
	# Files answer for themselves.
	RewriteCond %{REQUEST_FILENAME} -f
	RewriteRule .* - [L]

	# Pages and endpoints.
	RewriteCond %{REQUEST_FILENAME}/index.php -f
	RewriteRule ^([\\w./~-]*?)/?$ %{ENV:SK_BASE}/$1/index.php [L]

	# Other pages: /folder/ for its index.html, and /name for name.php or name.html.
	RewriteCond %{REQUEST_FILENAME}/index.html -f
	RewriteRule ^([\\w./~-]+)/$ %{ENV:SK_BASE}/$1/index.html [L]
	RewriteCond %{PATH_INFO} ^$
	RewriteCond %{REQUEST_FILENAME}.php -f
	RewriteRule ^(?!(?:.*/)?(?:index|__data)$)[\\w./~-]*[\\w~-]$ %{ENV:SK_BASE}/$0.php [L]
	RewriteCond %{PATH_INFO} ^$
	RewriteCond %{REQUEST_FILENAME}.html -f
	RewriteRule ^(?!(?:.*/)?(?:index|__data)$)[\\w./~-]*[\\w~-]$ %{ENV:SK_BASE}/$0.html [L]

	# The router takes all others: it knows about parameters and special names.
	RewriteRule .* %{ENV:SK_BASE}/router.php [L]
</IfModule>

<IfModule mod_mime.c>
	# Some servers do not know these types.
	AddType application/manifest+json .webmanifest
	AddType application/wasm .wasm
	AddType font/woff2 .woff2
	AddType image/avif .avif
	AddType image/webp .webp
	AddType text/csv .csv
	AddType text/javascript .mjs
	AddType text/markdown .md .mdx
	AddCharset utf-8 .css .csv .js .md .mdx .mjs .xml
</IfModule>

<IfModule mod_headers.c>
	Header always set X-Content-Type-Options "nosniff"

	# The names of these files change with their content.
	SetEnvIf Request_URI "/${appDir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/immutable/" SK_IMMUTABLE
	Header set Cache-Control "public, max-age=31536000, immutable" env=SK_IMMUTABLE

	<FilesMatch "^__data\\.json(?:\\.(?:br|gz))?$">
		Header set Cache-Control "no-cache"
	</FilesMatch>
</IfModule>
${precompress ? compressedHeaders : ""}`;
}

// adapter/src/build/manifest.ts
function withEndpoints(routeIds, phpEndpoints) {
  if (!phpEndpoints.length)
    return routeIds;
  const known = new Set(routeIds);
  const extra = [...new Set(phpEndpoints)].filter((id) => !known.has(id));
  if (!extra.length)
    return routeIds;
  const routes = routeIds.map(routeOrder);
  const endpoints = extra.map(routeOrder);
  if (!routeIds.some((id) => id.includes("[...")) && !extra.some((id) => id.includes("[...")) && routes.every((route, i) => i === 0 || compareRoutes(routes[i - 1], route) <= 0)) {
    return routes.concat(endpoints).sort(compareRoutes).map(({ id }) => id);
  }
  for (const endpoint of endpoints) {
    const at = routes.findIndex((route) => compareRoutes(endpoint, route) < 0);
    routes.splice(at < 0 ? routes.length : at, 0, endpoint);
  }
  return routes.map(({ id }) => id);
}
function buildManifest(routeIds, phpEndpoints, entries) {
  const ids = withEndpoints(routeIds, phpEndpoints);
  const rows = [];
  const later = new RouteIndex;
  const matchesLater = (address) => {
    for (const pattern of later.candidates(address))
      if (pattern.test(address))
        return true;
    return false;
  };
  for (let i = ids.length - 1;i >= 0; i--) {
    const id = ids[i];
    const folder = addressParts(id).join("/");
    const hasParameters = id.includes("[");
    if (entries.has(folder)) {
      if (!hasParameters)
        continue;
      const { source, phpRegex } = compilePhpRouteMatcher(id);
      rows.push([id, phpRegex, folder]);
      later.add(id, new RegExp(source));
    } else if (rows.length && !hasMatcher(id)) {
      if (hasParameters || matchesLater("/" + folder)) {
        rows.push([id, compilePhpRouteMatcher(id).phpRegex, null]);
      }
    }
  }
  const manifest = new RouteIndex;
  rows.reverse().forEach(([id, pattern, folder], i) => manifest.add(id, [i, pattern, folder]));
  return manifest;
}

// adapter/src/build/runtime.ts
import { copyFile, mkdir as mkdir2, readFile as readFile5, writeFile as writeFile2 } from "node:fs/promises";
import path7 from "node:path";
import { fileURLToPath } from "node:url";
async function runtimeFile(name) {
  for (const folder of ["./src/runtime/", "../runtime/"]) {
    const file = fileURLToPath(new URL(folder + name, import.meta.url));
    if (await exists(file))
      return file;
  }
  throw new Error(`sveltekit-php: ${name} is missing from the installed package`);
}
var ERROR_TEMPLATE = `<!doctype html>
<html lang="en">
	<head>
		<meta charset="utf-8" />
		<meta name="viewport" content="width=device-width" />
		<title>%sveltekit.error.message%</title>
		<style>
			body { display: grid; place-content: center; min-height: 100vh; margin: 0; font-family: system-ui, sans-serif; color-scheme: light dark }
			main { display: flex; align-items: center; gap: 1rem }
			b { font-size: 3rem; font-weight: 200 }
			h1 { font-size: 1rem; font-weight: 400; margin: 0 }
		</style>
	</head>
	<body>
		<main><b>%sveltekit.status%</b><h1>%sveltekit.error.message%</h1></main>
	</body>
</html>
`;
async function writeRuntime(site, builder, { manifest, fallback }) {
  const kinds = new Set([...site.php.values()].map(({ kind }) => kind));
  const files = [
    "static.php",
    "router.php",
    ...kinds.has("page") || kinds.has("layout") ? ["page.php"] : [],
    ...kinds.has("endpoint") ? ["endpoint.php"] : [],
    ...site.mode === "js-ssr" ? ["proxy.php"] : []
  ];
  await mkdir2(path7.join(site.out, "_runtime"), { recursive: true });
  for (const file of files) {
    await copyFile(await runtimeFile("php/" + file), path7.join(site.out, "_runtime", file));
  }
  const compat = await readFile5(await runtimeFile("php/compat.php"), "utf8");
  const origins = `const SK_ORIGINS = ${phpValue(site.origins)};`;
  await writeOutput(site, "_runtime/compat.php", compat.replace(/^const SK_ORIGINS = .*$/m, () => origins));
  const { errorTemplate } = builder.config.kit.files;
  const hasTemplate = errorTemplate !== undefined && await exists(errorTemplate);
  const template = hasTemplate ? await readFile5(errorTemplate, "utf8") : ERROR_TEMPLATE;
  await writeOutput(site, "_runtime/error.html", template);
  await writeOutput(site, "_runtime/route-manifest.php", `<?php
return [${manifest.depth}, [
${Object.entries(manifest.groups).map(([prefix, entries]) => {
    const group = entries.length === 1 ? JSON.stringify(entries) : entries;
    return `	${phpValue(prefix)} => ${phpValue(group)},
`;
  }).join("")}]];
`);
  const app = {
    base: site.base,
    assets: site.appDir,
    fallback,
    proxy: site.mode === "js-ssr"
  };
  const router = `<?php
require_once __DIR__ . '/_runtime/router.php';
$skFile = sk_route(${phpValue(app)});
if ($skFile !== null) require $skFile;
`;
  await writeOutput(site, "router.php", router);
}
async function writeProtectedFiles(site) {
  const folder = path7.join(site.out, "_protected");
  await mkdir2(folder, { recursive: true });
  await writeFile2(path7.join(folder, ".htaccess"), `Require all denied
`);
  const used = [...site.used];
  await mapFiles(used, (file) => writeFile2(path7.join(folder, file.copy), file.source));
  const names = used.map((file) => file.copy).sort();
  await writeFile2(path7.join(folder, ".sveltekit-php.json"), JSON.stringify(names));
}

// adapter/src/build/sidecar.ts
import { readFile as readFile6, writeFile as writeFile3 } from "node:fs/promises";
import path8 from "node:path";
var SIDECAR_MARKER = ".sveltekit-php-server";
async function nodeHandler({ base, origin }, hasInstance) {
  const server = hasInstance ? "import { server } from './instance.js';" : `import { Server } from './index.js';
import { manifest } from './manifest.js';
const server = new Server(manifest);`;
  const source = await readFile6(await runtimeFile("node/handler.mjs"), "utf8");
  return [
    server,
    `const base = ${JSON.stringify(base)};`,
    `const builtOrigin = ${JSON.stringify(origin)};`,
    source.replace(/^\/\* global .*\n/, "")
  ].join(`
`);
}
async function writeSidecar(builder, dir, paths) {
  builder.mkdirp(dir);
  await writeFile3(path8.join(dir, SIDECAR_MARKER), `sveltekit-php private server output
`);
  builder.writeServer(dir);
  const hasInstance = typeof builder.generateServerInstance === "function";
  if (hasInstance) {
    builder.generateServerInstance(path8.join(dir, "instance.js"), { serverDirectory: dir });
  } else {
    const manifest = builder.generateManifest({ relativePath: "." });
    await writeFile3(path8.join(dir, "manifest.js"), `export const manifest = ${manifest};
`);
  }
  const entrypoint = path8.join(dir, "handler.mjs");
  await writeFile3(entrypoint, await nodeHandler(paths, hasInstance));
  if (!builder.hasServerInstrumentationFile?.())
    return;
  if (!builder.instrument) {
    throw new Error("sveltekit-php: builder cannot instrument the JavaScript sidecar");
  }
  const initializer = builder.createInstrumentationInitializer?.({
    outputDirectory: dir,
    serverDirectory: dir
  });
  builder.instrument({
    entrypoint,
    instrumentation: path8.join(dir, "instrumentation.server.js"),
    start: path8.join(dir, "handler-start.mjs"),
    ...initializer ? { initializer } : {},
    module: { exports: [] }
  });
}

// adapter/src/build/vite.ts
import path9 from "node:path";
var DONE = Symbol.for("sveltekit-php.client");
var shared = globalThis;
var clientKnowsPhp = () => shared[DONE] === true;
var ROUTES = /\/generated\/(?:build\/)?client-optimized\/app\.js$/;
var CLIENT = /\/kit\/src\/runtime\/client\/client\.js$/;
function describeLoads(files, php) {
  const active = [...php.values()].filter(({ kind, handlers, runs }) => kind !== "endpoint" && (handlers.load || runs));
  if (!active.length)
    return "";
  const pages = [...files].filter(([, names]) => names.some((name) => /^\+page(?:@[^.]*)?\.(?!.*php$)/.test(name))).map(([folder]) => routeOrder("/" + folder)).sort(compareRoutes).map(({ id }) => id);
  const loaded = active.filter(({ kind, handlers }) => kind === "layout" && handlers.load);
  const first = new Map;
  const leaves = pages.filter((id) => {
    const positions = loaded.length ? layoutPositions(files, id) : [];
    positions.forEach(({ folder, empty }, i) => {
      if (!empty && !first.has(folder))
        first.set(folder, [id, i]);
    });
    return phpFilesOf(php, id).some(({ kind, folder, handlers, runs }) => runs || handlers.load && (kind === "page" || !positions.some((p) => !p.empty && p.folder === folder)));
  });
  const layouts = loaded.flatMap(({ folder }) => {
    const example = first.get(folder);
    return example ? [example] : [];
  });
  if (leaves.length + layouts.length === 0)
    return "";
  return `
// Added by sveltekit-php: what loads its data with PHP.
for (const id of ${JSON.stringify(leaves)}) {
	const route = dictionary[id];
	if (route && route[0] >= 0) route[0] = ~route[0];
}
for (const [id, position] of ${JSON.stringify(layouts)}) {
	const node = position === 0 ? 0 : dictionary[id]?.[1]?.[position - 1];
	if (node !== undefined && !server_loads.includes(node)) server_loads.push(node);
}
server_loads.sort((a, b) => a - b);
`;
}
function phpLoads({ routes = "src/routes" } = {}) {
  let loads;
  shared[DONE] = false;
  return {
    name: "sveltekit-php:loads",
    apply: "build",
    enforce: "pre",
    async buildStart() {
      const root = path9.resolve(routes);
      const files = await readRouteFiles(root);
      const { php } = await readServerFiles(root, files, "php-static");
      loads = describeLoads(files, php);
      for (const { rel } of php.values())
        this.addWatchFile(path9.join(root, rel));
    },
    transform(code, id) {
      const file = id.split("?")[0].replaceAll("\\", "/");
      if (ROUTES.test(file)) {
        shared[DONE] = true;
        return loads ? code + loads : undefined;
      }
      if (loads && CLIENT.test(file)) {
        return code.replaceAll("__SVELTEKIT_HAS_SERVER_LOAD__", "true");
      }
    }
  };
}

// adapter/src/utils/builder.ts
function normalizeBuilder(input) {
  const builder = input;
  const config = builder.config;
  const legacyKit = Object.getOwnPropertyDescriptor(config, "kit");
  if (legacyKit && "value" in legacyKit && legacyKit.value)
    return builder;
  const normalized = Object.create(builder);
  Object.defineProperty(normalized, "config", { value: { kit: config } });
  return normalized;
}

// adapter/src/utils/guards.ts
import path10 from "node:path";
import os from "node:os";
import { readdir as readdir2, stat, readFile as readFile7 } from "node:fs/promises";
var DEFAULT_BUILD_IDENTITY_EXTENSIONS = [".php", ".html", ".json"];
var RESERVED_START = /^(?:_app|_runtime|adapter|server|router\.php)$/i;
var RESERVED_PART = /^(?:_protected|_page\.php|index\.php|__data(?:\.\w+)?|\..*|.*\.server(?:\..*)?)$/i;
var REMOTE_FUNCTIONS_ALPHA_POLICY_MARKER = "remote-functions-alpha-policy";
var REMOTE_FUNCTIONS_UNSUPPORTED_MESSAGE = "sveltekit-php: SvelteKit remote functions are not supported by the PHP runtime. Remote functions generate server HTTP endpoints that are not mapped through the PHP router. Disable kit.experimental.remoteFunctions and remove .remote.* files, or use a Node/edge adapter until remote-functions-alpha-policy has fixture proof.";
var REMOTE_FUNCTION_FILE_RE = /\.remote(?:\.svelte)?\.(?:js|ts|mjs|mts|cjs|cts)$/i;
var pathKey = (value) => process.platform === "win32" ? path10.resolve(value).toLowerCase() : path10.resolve(value);
function isInside(parent, child) {
  const rel = path10.relative(pathKey(parent), pathKey(child));
  return rel !== "" && !rel.startsWith("..") && !path10.isAbsolute(rel);
}
function isInsideOrSame(parent, child) {
  return pathKey(parent) === pathKey(child) || isInside(parent, child);
}
var ignoredDirectories = new Set(["node_modules", ".git", ".svelte-kit", "build"]);
async function collectRemoteFunctionFiles(root, read = directoryReader()) {
  const files = [];
  for (const [folder, entries] of await read(root, ignoredDirectories)) {
    for (const entry of entries) {
      if (entry.isFile() && REMOTE_FUNCTION_FILE_RE.test(entry.name)) {
        files.push(path10.join(root, folder, entry.name));
      }
    }
  }
  return files;
}
async function assertRemoteFunctionsUnsupported(builder, read = directoryReader()) {
  const kit = builder.config.kit;
  const remoteFunctionsEnabled = kit.experimental?.remoteFunctions === true;
  const cwd = path10.resolve(process.cwd());
  const roots = Array.from(new Set([
    path10.join(cwd, "src"),
    kit.files?.routes ? path10.resolve(kit.files.routes) : "",
    kit.files?.lib ? path10.resolve(kit.files.lib) : ""
  ].filter(Boolean)));
  const remoteFiles = (await Promise.all(roots.map((root) => collectRemoteFunctionFiles(root, read)))).flat().map((file) => path10.relative(cwd, file).replaceAll(path10.sep, "/")).sort();
  const uniqueRemoteFiles = Array.from(new Set(remoteFiles));
  if (!remoteFunctionsEnabled && uniqueRemoteFiles.length === 0)
    return;
  const reasons = [
    remoteFunctionsEnabled ? "- kit.experimental.remoteFunctions is enabled" : "",
    ...uniqueRemoteFiles.map((file) => `- ${file}`)
  ].filter(Boolean);
  throw new Error([
    REMOTE_FUNCTIONS_UNSUPPORTED_MESSAGE,
    `Policy marker: ${REMOTE_FUNCTIONS_ALPHA_POLICY_MARKER}`,
    "Detected unsupported remote-functions surface:",
    ...reasons
  ].join(`
`));
}
function normalizeMarkerList(value) {
  if (value == null)
    return [];
  if (Array.isArray(value)) {
    return value.flatMap((item) => normalizeMarkerList(item)).map((item) => item.trim()).filter(Boolean);
  }
  if (typeof value !== "string")
    return [];
  const trimmed = value.trim();
  if (!trimmed)
    return [];
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed))
      return normalizeMarkerList(parsed);
  } catch {}
  return trimmed.split(/\r?\n|;;/).map((item) => item.trim()).filter(Boolean);
}
function normalizeSafeExternalRoots(value) {
  if (!value)
    return [];
  const trimmed = value.trim();
  if (!trimmed)
    return [];
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return parsed.filter((item) => typeof item === "string").map((item) => item.trim()).filter(Boolean).map((item) => path10.resolve(item));
    }
  } catch {}
  return trimmed.split(";").map((item) => item.trim()).filter(Boolean).map((item) => path10.resolve(item));
}
function resolveBuildIdentityContract(buildIdentity) {
  if (buildIdentity === false)
    return null;
  const option = buildIdentity && typeof buildIdentity === "object" ? buildIdentity : undefined;
  const envRequired = normalizeMarkerList(process.env.SVELTEKIT_PHP_BUILD_REQUIRED_MARKERS);
  const envForbidden = normalizeMarkerList(process.env.SVELTEKIT_PHP_BUILD_FORBIDDEN_MARKERS);
  const optionRequired = normalizeMarkerList(option?.required);
  const optionForbidden = normalizeMarkerList(option?.forbidden);
  const required = [...optionRequired, ...envRequired];
  const forbidden = [...optionForbidden, ...envForbidden];
  if (required.length === 0 && forbidden.length === 0)
    return null;
  const extensions = normalizeMarkerList(option?.extensions).map((extension) => extension.startsWith(".") ? extension.toLowerCase() : `.${extension.toLowerCase()}`);
  return {
    name: option?.name ?? process.env.SVELTEKIT_PHP_BUILD_IDENTITY ?? "generated-output",
    required,
    forbidden,
    extensions: extensions.length > 0 ? extensions : DEFAULT_BUILD_IDENTITY_EXTENSIONS
  };
}
async function verifyBuildIdentityContract(outDir, contract, builder) {
  const extensions = new Set(contract.extensions);
  const textFiles = [];
  const collectTextFiles = async (dir) => {
    let entries;
    try {
      entries = await readdir2(dir);
    } catch {
      return;
    }
    for (const entry of entries) {
      const file = path10.join(dir, entry);
      try {
        const info = await stat(file);
        if (info.isDirectory()) {
          await collectTextFiles(file);
        } else if (info.isFile() && extensions.has(path10.extname(file).toLowerCase())) {
          textFiles.push(file);
        }
      } catch {}
    }
  };
  await collectTextFiles(outDir);
  let corpus = "";
  for (const file of textFiles) {
    corpus += `
/* ${path10.relative(outDir, file)} */
`;
    corpus += await readFile7(file, "utf8");
  }
  const missing = contract.required.filter((marker) => !corpus.includes(marker));
  const presentForbidden = contract.forbidden.filter((marker) => corpus.includes(marker));
  if (missing.length > 0 || presentForbidden.length > 0) {
    const lines = [`Build identity contract "${contract.name ?? "generated-output"}" failed.`];
    if (missing.length > 0)
      lines.push(`Missing required markers: ${missing.join(", ")}`);
    if (presentForbidden.length > 0)
      lines.push(`Forbidden markers present: ${presentForbidden.join(", ")}`);
    throw new Error(lines.join(`
`));
  }
  builder.log.minor(`Build identity contract "${contract.name ?? "generated-output"}" passed (${textFiles.length} files scanned)`);
}
function normalizeRouteIdSegments(routeId) {
  return routeId.split("/").map((segment) => segment.trim()).filter(Boolean).filter((segment) => !(segment.startsWith("(") && segment.endsWith(")")));
}
function isRouteParamSegment(segment) {
  return segment.startsWith("[") && segment.endsWith("]");
}
function validateReservedRouteIds(routes, strict, builder) {
  const appDir = (builder.config.kit.appDir ?? "_app").toLowerCase();
  const conflicts = routes.map((route) => route.id).filter(Boolean).filter((routeId) => {
    const segments = normalizeRouteIdSegments(routeId);
    return segments.some((segment, i) => !isRouteParamSegment(segment) && (segment.includes("..") || i === 0 && (RESERVED_START.test(segment) || segment.toLowerCase() === appDir) || RESERVED_PART.test(segment) && !(i === 0 && segment === ".well-known")));
  });
  if (conflicts.length === 0)
    return;
  const message = [
    "sveltekit-php reserved route collision detected.",
    "These route ids overlap files that the adapter writes, or names that its server rules keep private:",
    ...conflicts.map((routeId) => `- ${routeId}`),
    "Rename these routes or move them under a non-reserved segment."
  ].join(`
`);
  if (strict) {
    throw new Error(message);
  }
  builder.log.warn(message);
}
function assertSafeBuildTarget(target, label, sources) {
  const resolved = path10.resolve(target);
  const cwd = path10.resolve(process.cwd());
  const home = path10.resolve(os.homedir());
  const temp = path10.resolve(os.tmpdir());
  const kept = [
    "src",
    "static",
    "node_modules",
    ".git",
    "adapter/src",
    "scripts",
    "tests",
    ...sources
  ];
  const isKept = (folder) => [path10.parse(folder).root, cwd, home].map(pathKey).includes(pathKey(folder)) || kept.some((source) => isInsideOrSame(source, folder));
  if (isKept(resolved) || [cwd, ...kept].some((folder) => isInside(resolved, folder))) {
    throw new Error(`Unsafe build target for ${label}: ${resolved}`);
  }
  const external = normalizeSafeExternalRoots(process.env.SVELTEKIT_PHP_SAFE_EXTERNAL_ROOTS);
  for (const folder of external) {
    if (!isKept(folder))
      continue;
    throw new Error(`Unsafe configured external build root for ${label}: ${folder}`);
  }
  const denied = [
    ...process.platform === "win32" ? [process.env.SystemRoot || "C:\\Windows"] : ["/etc", "/usr", "/var", "/opt", "/boot", "/dev", "/proc", "/sys"],
    ...["Documents", "Downloads", "Desktop", "OneDrive"].map((name) => path10.join(home, name))
  ];
  const isDenied = (own) => denied.some((folder) => isInsideOrSame(folder, resolved) && (own === undefined || !isInsideOrSame(folder, own)));
  if (pathKey(resolved) === pathKey(temp)) {
    throw new Error(`Unsafe build target for ${label}: ${resolved} (denied directory)`);
  }
  if ([cwd, temp].some((own) => isInside(own, resolved) && !isDenied(own)))
    return;
  if (isDenied()) {
    throw new Error(`Unsafe build target for ${label}: ${resolved} (denied directory)`);
  }
  if (!external.some((folder) => isInsideOrSame(folder, resolved))) {
    throw new Error(`Unsafe build target for ${label}: ${resolved}`);
  }
}

// adapter/src/utils/options.ts
import path11 from "node:path";
var CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
var VALID_MODES = ["php-static", "js-ssr"];
var VALID_BASE_MODES = ["fixed", "auto"];
var REMOVED_OPTIONS = ["ssr", "omitUnusedBridges", "precomputeHydration"];
function decodeForValidation(value, label) {
  let decoded = value;
  for (let pass = 0;pass < 8; pass += 1) {
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded)
        return decoded;
      decoded = next;
    } catch {
      throw new Error(`sveltekit-php: ${label} contains invalid percent encoding.`);
    }
  }
  throw new Error(`sveltekit-php: ${label} contains excessive nested percent encoding.`);
}
function assertNoControlCharacters(value, label) {
  if (CONTROL_CHARACTERS.test(value) || CONTROL_CHARACTERS.test(decodeForValidation(value, label))) {
    throw new Error(`sveltekit-php: ${label} must not contain control characters.`);
  }
}
function assertBoolean(value, label) {
  if (value !== undefined && typeof value !== "boolean") {
    throw new Error(`sveltekit-php: ${label} must be a boolean.`);
  }
}
function assertOptionalString(value, label) {
  if (value !== undefined && (typeof value !== "string" || value.trim() === "")) {
    throw new Error(`sveltekit-php: ${label} must be a non-empty string.`);
  }
}
function normalizeBasePathOption(value) {
  if (value === undefined)
    return;
  if (value === "" || value === "/")
    return "";
  assertNoControlCharacters(value, "basePath");
  if (!value.startsWith("/") || value.endsWith("/")) {
    throw new Error("sveltekit-php: basePath must be empty or start with one slash and omit the trailing slash.");
  }
  if (value.includes("\\") || value.includes("?") || value.includes("#") || value.includes("//")) {
    throw new Error("sveltekit-php: basePath must be a normalized URL path without backslashes, queries, fragments, or empty segments.");
  }
  const decoded = decodeForValidation(value, "basePath");
  if (decoded.includes("\\") || decoded.includes("?") || decoded.includes("#") || decoded.split("/").length !== value.split("/").length) {
    throw new Error("sveltekit-php: basePath must not contain encoded URL separators or reserved characters.");
  }
  const segments = decoded.slice(1).split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new Error("sveltekit-php: basePath must not contain empty, current-directory, or parent-directory segments.");
  }
  return value;
}
function normalizeFallbackOption(value) {
  if (value === undefined)
    return false;
  if (typeof value === "boolean")
    return value;
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error("sveltekit-php: fallback must be a boolean or a non-empty relative path.");
  }
  if (value !== value.trim()) {
    throw new Error("sveltekit-php: fallback must not have leading or trailing whitespace.");
  }
  assertNoControlCharacters(value, "fallback");
  if (value.includes("\\") || value.includes("?") || value.includes("#") || path11.posix.isAbsolute(value) || path11.win32.isAbsolute(value) || /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(value)) {
    throw new Error("sveltekit-php: fallback must be a relative URL path without a scheme, drive, query, fragment, or backslash.");
  }
  const decoded = decodeForValidation(value, "fallback");
  if (decoded.includes("\\") || decoded.includes("?") || decoded.includes("#") || decoded.split("/").length !== value.split("/").length || path11.posix.isAbsolute(decoded) || path11.win32.isAbsolute(decoded)) {
    throw new Error("sveltekit-php: fallback must not contain encoded separators or reserved characters.");
  }
  const segments = decoded.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new Error("sveltekit-php: fallback must not contain empty, current-directory, or parent-directory segments.");
  }
  return value;
}
function resolveContainedOutputPath(root, relativePath, label) {
  const resolvedRoot = path11.resolve(root);
  const resolvedTarget = path11.resolve(resolvedRoot, relativePath);
  const relative = path11.relative(resolvedRoot, resolvedTarget);
  if (relative === ".." || relative.startsWith(`..${path11.sep}`) || path11.isAbsolute(relative)) {
    throw new Error(`sveltekit-php: ${label} escaped its output root.`);
  }
  return resolvedTarget;
}
function normalizeAdapterOptions(options = {}) {
  if (options === null || typeof options !== "object" || Array.isArray(options)) {
    throw new Error("sveltekit-php: adapter options must be an object.");
  }
  const mode = options.mode ?? "php-static";
  if (!VALID_MODES.includes(mode)) {
    throw new Error(`sveltekit-php: mode must be one of ${VALID_MODES.join(", ")}.`);
  }
  const baseMode = options.baseMode ?? "fixed";
  if (!VALID_BASE_MODES.includes(baseMode)) {
    throw new Error(`sveltekit-php: baseMode must be one of ${VALID_BASE_MODES.join(", ")}.`);
  }
  assertBoolean(options.precompress, "precompress");
  assertBoolean(options.strict, "strict");
  assertOptionalString(options.out, "out");
  assertOptionalString(options.assets, "assets");
  return {
    ...options,
    mode,
    baseMode,
    basePath: normalizeBasePathOption(options.basePath),
    fallback: normalizeFallbackOption(options.fallback),
    removed: REMOVED_OPTIONS.filter((name) => Object.hasOwn(options, name))
  };
}

// adapter/src/index.ts
var ADAPTER_VERSION = "2.0.0-alpha.1";
function sveltekitPhpAdapter(options = {}) {
  const normalized = normalizeAdapterOptions(options);
  const { mode, baseMode, basePath, precompress = false, strict = true, removed } = normalized;
  const { out = "./build", assets = out } = normalized;
  const fallback = normalized.fallback === true ? "200.html" : normalized.fallback;
  const identity = resolveBuildIdentityContract(normalized.buildIdentity);
  const onlyInNode = (feature, advice) => () => {
    if (mode === "js-ssr")
      return true;
    throw new Error(`sveltekit-php: ${feature} is not supported in php-static production runtime. ${advice}`);
  };
  const adapter = {
    name: "sveltekit-php",
    supports: {
      read: onlyInNode("$app/server read", "Use js-ssr for dynamic server reads, or prerender/copy the asset into public static output."),
      instrumentation: onlyInNode("instrumentation.server.js", "Use js-ssr for JavaScript server instrumentation.")
    },
    emulate: async () => ({
      platform: async ({ prerender } = {}) => ({
        php: {
          adapter: "sveltekit-php",
          adapterVersion: ADAPTER_VERSION,
          mode,
          prerendering: Boolean(prerender),
          output: { out, assets, fallback, precompress, strict, baseMode },
          paths: { base: basePath ?? "" },
          runtime: {
            documentSsr: mode === "js-ssr",
            phpStaticClientFallback: mode === "php-static",
            phpHandlers: true,
            actionHandlers: true,
            endpointHandlers: true,
            javascriptSidecar: mode === "js-ssr",
            nativeHostRuntime: false
          },
          remoteFunctions: {
            supported: false,
            policy: "unsupported-alpha",
            marker: REMOTE_FUNCTIONS_ALPHA_POLICY_MARKER,
            generatedHttpEndpointSupport: false
          },
          buildIdentity: { configured: Boolean(identity) }
        }
      })
    }),
    async adapt(kitBuilder) {
      const builder = normalizeBuilder(kitBuilder);
      const { log } = builder;
      const kit = builder.config.kit;
      const warn = (message) => log.warn(message);
      const problem = (message) => {
        if (strict)
          throw new Error(`sveltekit-php: ${message}`);
        warn(message);
      };
      if (removed.length) {
        warn(`These adapter options had their last use in version 1 and do nothing now: ${removed.join(", ")}.`);
      }
      const read = directoryReader();
      await assertRemoteFunctionsUnsupported(builder, read);
      const routesRoot = path12.resolve(kit.files.routes);
      const files = await readRouteFiles(routesRoot, read);
      const server = await readServerFiles(routesRoot, files, mode);
      for (const { php, js } of server.replaced) {
        const [used, unused] = mode === "js-ssr" ? [js, php] : [php, js];
        log.minor(`Mode ${mode}: Precedence -> Using ${used}, ignoring ${unused}`);
      }
      server.warnings.forEach(warn);
      if (server.conflicts.length) {
        problem(`Conflicting server modules detected:
- ${server.conflicts.join(`
- `)}`);
      }
      const phpEndpoints = [...server.php.values()].filter(({ kind }) => kind === "endpoint");
      const phpEndpointIds = phpEndpoints.map(({ folder }) => "/" + folder);
      validateReservedRouteIds([...builder.routes, ...phpEndpointIds.map((id) => ({ id }))], strict, builder);
      const outDir = path12.resolve(out);
      const assetsDir = /^[a-z][a-z\d+.-]*:\/\//i.test(assets) ? outDir : path12.resolve(assets);
      const sidecarDir = mode === "js-ssr" ? `${outDir}-server` : null;
      const { routes, assets: staticFiles = "static", lib = "src/lib" } = kit.files;
      await prepareTargets(outDir, assetsDir, sidecarDir, [routes, staticFiles, lib]);
      const builtBase = normalizeBasePathOption(kit.paths.base) ?? "";
      const relative = kit.paths.relative !== false;
      let base = baseMode === "auto" ? null : basePath ?? builtBase;
      if (base !== builtBase && mode === "js-ssr") {
        warn("In js-ssr mode the app is always at the path in the `paths.base` option of SvelteKit.");
        base = builtBase;
      } else if (base !== builtBase && !relative) {
        problem(`\`paths.relative: false\` in the SvelteKit config ties the client's files to ${builtBase || "the root of the host"}, so the site cannot be anywhere else, as ${baseMode === "auto" ? "`baseMode: 'auto'`" : "`basePath`"} in the adapter's options asks for. Remove \`paths.relative\`, or set \`paths.base\` to the address of the site.`);
        base = builtBase;
      }
      const site = {
        mode,
        out: outDir,
        routesRoot,
        files,
        php: server.php,
        builtBase,
        base,
        relative,
        origins: {
          own: kit.paths.origin ?? "",
          trusted: kit.csrf?.checkOrigin === false ? ["*"] : kit.csrf?.trustedOrigins ?? []
        },
        appDir: kit.appDir ?? "_app",
        clientAsksForPhp: clientKnowsPhp(),
        entries: new Set,
        used: new Set,
        unannounced: new Set,
        needsShell: false,
        hasData: false,
        warn,
        problem
      };
      log.minor(`Writing the site for ${mode}`);
      builder.mkdirp(outDir);
      builder.writeClient(assetsDir);
      if (mode === "js-ssr" && assetsDir !== outDir)
        builder.writeClient(outDir);
      if (mode === "php-static")
        builder.generateEnvModule?.();
      builder.writePrerendered(outDir);
      await writeEntries(site, builder, server.js, fallback !== false);
      await writeShell(site, builder, fallback);
      if (precompress) {
        for (const dir of new Set([outDir, assetsDir]))
          await builder.compress(dir);
      }
      const ids = builder.routes.map(({ id }) => id);
      await writeRuntime(site, builder, {
        manifest: buildManifest(ids, phpEndpointIds, site.entries),
        fallback: fallback && isMoved(site) ? "_runtime/shell.php" : fallback || null
      });
      await writeProtectedFiles(site);
      const own = await readFile8(path12.join(assetsDir, ".htaccess"), "utf8").catch(() => "");
      if (own)
        log.minor("Adding the rules for Apache from .htaccess in the static files");
      const { appDir, hasData } = site;
      await writeOutput(site, ".htaccess", getHtaccess({ appDir, hasData, precompress, own }));
      if (sidecarDir) {
        await writeSidecar(builder, sidecarDir, { base: builtBase, origin: site.origins.own });
      }
      if (identity)
        await verifyBuildIdentityContract(outDir, identity, builder);
      const stamp = {
        mode,
        basePath: base ?? "",
        adapterVersion: ADAPTER_VERSION,
        publicSiteId: process.env.PUBLIC_SITE_ID ?? null,
        publicSiteUrl: process.env.PUBLIC_SITE_URL ?? null,
        buildIdentity: identity && {
          name: identity.name,
          requiredMarkers: identity.required,
          forbiddenMarkers: identity.forbidden,
          extensions: identity.extensions
        },
        builtAt: new Date().toISOString()
      };
      await writeOutput(site, "_runtime/build-stamp.json", JSON.stringify(stamp, null, 2));
    }
  };
  if (mode === "php-static") {
    adapter.vite = ({ config }) => ({ plugins: [phpLoads({ routes: config.files.routes })] });
  }
  return adapter;
}
async function prepareTargets(outDir, assetsDir, sidecarDir, sources) {
  assertSafeBuildTarget(outDir, "out", sources);
  assertSafeBuildTarget(assetsDir, "assets", sources);
  if (sidecarDir) {
    assertSafeBuildTarget(sidecarDir, "private server", sources);
    if (isInsideOrSame(assetsDir, sidecarDir) || isInsideOrSame(sidecarDir, assetsDir)) {
      throw new Error("sveltekit-php: private server output must not overlap public assets");
    }
    const entries = await readdir3(sidecarDir).catch(() => []);
    if (entries.length > 0 && !entries.includes(SIDECAR_MARKER)) {
      throw new Error("sveltekit-php: refusing to clean an unowned private server directory");
    }
  }
  for (const dir of new Set([outDir, assetsDir, ...sidecarDir ? [sidecarDir] : []])) {
    await rm3(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
async function writeShell(site, builder, fallback) {
  if (fallback === false && !site.needsShell)
    return;
  const temporary = path12.join(site.out, "_runtime", "shell.html");
  builder.mkdirp(path12.dirname(temporary));
  await builder.generateFallback(temporary);
  const html = await readFile8(temporary, "utf8");
  await rm3(temporary);
  if (fallback !== false) {
    if (await exists(resolveContainedOutputPath(site.out, fallback, "fallback"))) {
      site.warn(`The fallback replaces another file of the site, /${fallback}. Give it a different name.`);
    }
    await writeOutput(site, fallback, /\.php$/i.test(fallback) ? toPhp(html) : html);
  }
  if (site.needsShell || fallback !== false && isMoved(site)) {
    await writeOutput(site, "_runtime/shell.php", convertShell(site, html));
  }
}
export {
  phpLoads,
  sveltekitPhpAdapter as default
};
