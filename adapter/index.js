import { createRequire } from "node:module";
var __create = Object.create;
var __getProtoOf = Object.getPrototypeOf;
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __toESM = (mod, isNodeMode, target) => {
  target = mod != null ? __create(__getProtoOf(mod)) : {};
  const to = isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target;
  for (let key of __getOwnPropNames(mod))
    if (!__hasOwnProp.call(to, key))
      __defProp(to, key, {
        get: () => mod[key],
        enumerable: true
      });
  return to;
};
var __commonJS = (cb, mod) => () => (mod || cb((mod = { exports: {} }).exports, mod), mod.exports);
var __require = /* @__PURE__ */ createRequire(import.meta.url);

// node_modules/globrex/index.js
var require_globrex = __commonJS((exports, module) => {
  var isWin = process.platform === "win32";
  var SEP = isWin ? `\\\\+` : `\\/`;
  var SEP_ESC = isWin ? `\\\\` : `/`;
  var GLOBSTAR = `((?:[^/]*(?:/|$))*)`;
  var WILDCARD = `([^/]*)`;
  var GLOBSTAR_SEGMENT = `((?:[^${SEP_ESC}]*(?:${SEP_ESC}|$))*)`;
  var WILDCARD_SEGMENT = `([^${SEP_ESC}]*)`;
  function globrex(glob, { extended = false, globstar = false, strict = false, filepath = false, flags = "" } = {}) {
    let regex = "";
    let segment = "";
    let path = { regex: "", segments: [] };
    let inGroup = false;
    let inRange = false;
    const ext = [];
    function add(str, { split, last, only } = {}) {
      if (only !== "path")
        regex += str;
      if (filepath && only !== "regex") {
        path.regex += str === "\\/" ? SEP : str;
        if (split) {
          if (last)
            segment += str;
          if (segment !== "") {
            if (!flags.includes("g"))
              segment = `^${segment}$`;
            path.segments.push(new RegExp(segment, flags));
          }
          segment = "";
        } else {
          segment += str;
        }
      }
    }
    let c, n;
    for (let i = 0;i < glob.length; i++) {
      c = glob[i];
      n = glob[i + 1];
      if (["\\", "$", "^", ".", "="].includes(c)) {
        add(`\\${c}`);
        continue;
      }
      if (c === "/") {
        add(`\\${c}`, { split: true });
        if (n === "/" && !strict)
          regex += "?";
        continue;
      }
      if (c === "(") {
        if (ext.length) {
          add(c);
          continue;
        }
        add(`\\${c}`);
        continue;
      }
      if (c === ")") {
        if (ext.length) {
          add(c);
          let type = ext.pop();
          if (type === "@") {
            add("{1}");
          } else if (type === "!") {
            add("([^/]*)");
          } else {
            add(type);
          }
          continue;
        }
        add(`\\${c}`);
        continue;
      }
      if (c === "|") {
        if (ext.length) {
          add(c);
          continue;
        }
        add(`\\${c}`);
        continue;
      }
      if (c === "+") {
        if (n === "(" && extended) {
          ext.push(c);
          continue;
        }
        add(`\\${c}`);
        continue;
      }
      if (c === "@" && extended) {
        if (n === "(") {
          ext.push(c);
          continue;
        }
      }
      if (c === "!") {
        if (extended) {
          if (inRange) {
            add("^");
            continue;
          }
          if (n === "(") {
            ext.push(c);
            add("(?!");
            i++;
            continue;
          }
          add(`\\${c}`);
          continue;
        }
        add(`\\${c}`);
        continue;
      }
      if (c === "?") {
        if (extended) {
          if (n === "(") {
            ext.push(c);
          } else {
            add(".");
          }
          continue;
        }
        add(`\\${c}`);
        continue;
      }
      if (c === "[") {
        if (inRange && n === ":") {
          i++;
          let value = "";
          while (glob[++i] !== ":")
            value += glob[i];
          if (value === "alnum")
            add("(\\w|\\d)");
          else if (value === "space")
            add("\\s");
          else if (value === "digit")
            add("\\d");
          i++;
          continue;
        }
        if (extended) {
          inRange = true;
          add(c);
          continue;
        }
        add(`\\${c}`);
        continue;
      }
      if (c === "]") {
        if (extended) {
          inRange = false;
          add(c);
          continue;
        }
        add(`\\${c}`);
        continue;
      }
      if (c === "{") {
        if (extended) {
          inGroup = true;
          add("(");
          continue;
        }
        add(`\\${c}`);
        continue;
      }
      if (c === "}") {
        if (extended) {
          inGroup = false;
          add(")");
          continue;
        }
        add(`\\${c}`);
        continue;
      }
      if (c === ",") {
        if (inGroup) {
          add("|");
          continue;
        }
        add(`\\${c}`);
        continue;
      }
      if (c === "*") {
        if (n === "(" && extended) {
          ext.push(c);
          continue;
        }
        let prevChar = glob[i - 1];
        let starCount = 1;
        while (glob[i + 1] === "*") {
          starCount++;
          i++;
        }
        let nextChar = glob[i + 1];
        if (!globstar) {
          add(".*");
        } else {
          let isGlobstar = starCount > 1 && (prevChar === "/" || prevChar === undefined) && (nextChar === "/" || nextChar === undefined);
          if (isGlobstar) {
            add(GLOBSTAR, { only: "regex" });
            add(GLOBSTAR_SEGMENT, { only: "path", last: true, split: true });
            i++;
          } else {
            add(WILDCARD, { only: "regex" });
            add(WILDCARD_SEGMENT, { only: "path" });
          }
        }
        continue;
      }
      add(c);
    }
    if (!flags.includes("g")) {
      regex = `^${regex}$`;
      segment = `^${segment}$`;
      if (filepath)
        path.regex = `^${path.regex}$`;
    }
    const result = { regex: new RegExp(regex, flags) };
    if (filepath) {
      path.segments.push(new RegExp(segment, flags));
      path.regex = new RegExp(path.regex, flags);
      path.globstar = new RegExp(!flags.includes("g") ? `^${GLOBSTAR_SEGMENT}$` : GLOBSTAR_SEGMENT, flags);
      result.path = path;
    }
    return result;
  }
  module.exports = globrex;
});

// node_modules/globalyzer/src/index.js
var require_src = __commonJS((exports, module) => {
  var os = __require("os");
  var path = __require("path");
  var isWin = os.platform() === "win32";
  var CHARS = { "{": "}", "(": ")", "[": "]" };
  var STRICT = /\\(.)|(^!|\*|[\].+)]\?|\[[^\\\]]+\]|\{[^\\}]+\}|\(\?[:!=][^\\)]+\)|\([^|]+\|[^\\)]+\)|(\\).|([@?!+*]\(.*\)))/;
  var RELAXED = /\\(.)|(^!|[*?{}()[\]]|\(\?)/;
  function isglob(str, { strict = true } = {}) {
    if (str === "")
      return false;
    let match, rgx = strict ? STRICT : RELAXED;
    while (match = rgx.exec(str)) {
      if (match[2])
        return true;
      let idx = match.index + match[0].length;
      let open = match[1];
      let close = open ? CHARS[open] : null;
      if (open && close) {
        let n = str.indexOf(close, idx);
        if (n !== -1)
          idx = n + 1;
      }
      str = str.slice(idx);
    }
    return false;
  }
  function parent(str, { strict = false } = {}) {
    if (isWin && str.includes("/"))
      str = str.split("\\").join("/");
    if (/[\{\[].*[\/]*.*[\}\]]$/.test(str))
      str += "/";
    str += "a";
    do {
      str = path.dirname(str);
    } while (isglob(str, { strict }) || /(^|[^\\])([\{\[]|\([^\)]+$)/.test(str));
    return str.replace(/\\([\*\?\|\[\]\(\)\{\}])/g, "$1");
  }
  function globalyzer(pattern, opts = {}) {
    let base = parent(pattern, opts);
    let isGlob = isglob(pattern, opts);
    let glob;
    if (base != ".") {
      glob = pattern.substr(base.length);
      if (glob.startsWith("/"))
        glob = glob.substr(1);
    } else {
      glob = pattern;
    }
    if (!isGlob) {
      base = path.dirname(pattern);
      glob = base !== "." ? pattern.substr(base.length) : pattern;
    }
    if (glob.startsWith("./"))
      glob = glob.substr(2);
    if (glob.startsWith("/"))
      glob = glob.substr(1);
    return { base, glob, isGlob };
  }
  module.exports = globalyzer;
});

// node_modules/tiny-glob/index.js
var require_tiny_glob = __commonJS((exports, module) => {
  var fs = __require("fs");
  var globrex = require_globrex();
  var { promisify } = __require("util");
  var globalyzer = require_src();
  var { join, resolve, relative } = __require("path");
  var isHidden = /(^|[\\\/])\.[^\\\/\.]/g;
  var readdir = promisify(fs.readdir);
  var stat = promisify(fs.stat);
  var CACHE = {};
  async function walk(output, prefix, lexer, opts, dirname = "", level = 0) {
    const rgx = lexer.segments[level];
    const dir = resolve(opts.cwd, prefix, dirname);
    const files = await readdir(dir);
    const { dot, filesOnly } = opts;
    let i = 0, len = files.length, file;
    let fullpath, relpath, stats, isMatch;
    for (;i < len; i++) {
      fullpath = join(dir, file = files[i]);
      relpath = dirname ? join(dirname, file) : file;
      if (!dot && isHidden.test(relpath))
        continue;
      isMatch = lexer.regex.test(relpath);
      if ((stats = CACHE[relpath]) === undefined) {
        CACHE[relpath] = stats = fs.lstatSync(fullpath);
      }
      if (!stats.isDirectory()) {
        isMatch && output.push(relative(opts.cwd, fullpath));
        continue;
      }
      if (rgx && !rgx.test(file))
        continue;
      !filesOnly && isMatch && output.push(join(prefix, relpath));
      await walk(output, prefix, lexer, opts, relpath, rgx && rgx.toString() !== lexer.globstar && level + 1);
    }
  }
  module.exports = async function(str, opts = {}) {
    if (!str)
      return [];
    let glob = globalyzer(str);
    opts.cwd = opts.cwd || ".";
    if (!glob.isGlob) {
      try {
        let resolved = resolve(opts.cwd, str);
        let dirent = await stat(resolved);
        if (opts.filesOnly && !dirent.isFile())
          return [];
        return opts.absolute ? [resolved] : [str];
      } catch (err) {
        if (err.code != "ENOENT")
          throw err;
        return [];
      }
    }
    if (opts.flush)
      CACHE = {};
    let matches = [];
    const { path } = globrex(glob.glob, { filepath: true, globstar: true, extended: true });
    path.globstar = path.globstar.toString();
    await walk(matches, glob.base, path, opts, ".", 0);
    return opts.absolute ? matches.map((x) => resolve(opts.cwd, x)) : matches;
  };
});

// adapter/src/index.ts
var import_tiny_glob = __toESM(require_tiny_glob(), 1);
import path7 from "node:path";
import { fileURLToPath } from "node:url";
import { readFile as readFile5, writeFile, rename, stat as stat2, readdir as readdir4 } from "node:fs/promises";

// adapter/src/utils/paths.ts
import path from "node:path";
var posixify = (p) => p.split(path.sep).join(path.posix.sep);
var stripLeadingSlash = (s) => s.startsWith("/") ? s.slice(1) : s;
function toPhpIdentifier(s) {
  const t = s.replace(/[^A-Za-z0-9_]/g, "_");
  return /^\d/.test(t) ? `_${t}` : t;
}
function fnPrefixForServerFile(serverRelPosix) {
  const base = serverRelPosix.replace(/^\//, "").replace(/\.php$/i, "").replace(/\//g, "_").replace(/\+/g, "").replace(/\./g, "_");
  return `sk_${toPhpIdentifier(base)}`;
}
function phpRelToRootFromNav(navPath) {
  const depth = navPath.split("/").filter(Boolean).length;
  return depth === 0 ? "./" : `./${"../".repeat(depth)}`;
}
function phpArrayString(obj) {
  if (obj === null || obj === undefined)
    return "null";
  if (typeof obj === "boolean")
    return obj ? "true" : "false";
  if (typeof obj === "number")
    return String(obj);
  if (typeof obj === "string")
    return `'${obj.replace(/'/g, "\\'")}'`;
  if (Array.isArray(obj)) {
    const items = obj.map((item) => phpArrayString(item)).join(", ");
    return `[${items}]`;
  }
  if (typeof obj === "object") {
    const entries = Object.entries(obj).map(([key, value]) => {
      const phpKey = /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key) ? `'${key}'` : `'${key}'`;
      return `${phpKey} => ${phpArrayString(value)}`;
    }).join(", ");
    return `[${entries}]`;
  }
  return "null";
}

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
    found.push({ name: text.slice(slash), at: token.index + slash, declared });
  });
  return found;
}
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function kindForServerFile(rel) {
  if (rel.endsWith("+server.php"))
    return "endpoint";
  if (rel.includes("+layout"))
    return "layout";
  return "page";
}
function actionName(name, prefix, kind) {
  const canonical = name.match(/^action_([A-Za-z0-9_]+)$/);
  if (canonical)
    return canonical[1];
  const expected = name.match(new RegExp(`^${escapeRegExp(prefix)}_action_([A-Za-z0-9_]+)$`));
  if (expected)
    return expected[1];
  const legacy = name.match(new RegExp(`^sk_[A-Za-z0-9_]+_${kind}_server_action_([A-Za-z0-9_]+)$`));
  return legacy?.[1] ?? null;
}
function loadTarget(name, prefix, kind) {
  if (name === "load" || name === `${prefix}_load`)
    return `${prefix}_load`;
  if (new RegExp(`^sk_[A-Za-z0-9_]+_${kind}_server_load$`).test(name)) {
    return `${prefix}_load`;
  }
  return null;
}
function endpointTarget(name, prefix) {
  if (HTTP_METHODS.includes(name))
    return `${prefix}_${name}`;
  const expected = name.match(new RegExp(`^${escapeRegExp(prefix)}_(${HTTP_METHODS.join("|")})$`));
  if (expected)
    return `${prefix}_${expected[1]}`;
  const legacy = name.match(new RegExp(`^sk_[A-Za-z0-9_]+_server_(${HTTP_METHODS.join("|")})$`));
  if (legacy)
    return `${prefix}_${legacy[1]}`;
  return null;
}
function handlerTarget(name, kind, prefix) {
  if (kind === "endpoint")
    return endpointTarget(name, prefix);
  const load = loadTarget(name, prefix, kind);
  if (load)
    return load;
  const action = actionName(name, prefix, kind);
  return action ? `${prefix}_action_${action}` : null;
}
function looksLikeUnsupportedHandler(name, kind) {
  if (kind === "endpoint") {
    if (HTTP_METHODS.some((method) => method.toLowerCase() === name.toLowerCase()))
      return true;
    return /^sk_[A-Za-z0-9_]+_server_(get|post|put|delete|patch|options|head)$/i.test(name);
  }
  if (name === "action" || /^action[A-Z]/.test(name))
    return true;
  return /_(page|layout)_server_(load|action)(_|$)/.test(name);
}
function normalizePhpHandlerSource(source, rel, prefix) {
  const kind = kindForServerFile(rel);
  const renames = new Map;
  const targets = new Map;
  const errors = [];
  const functions = phpFunctions(source);
  for (const { name, declared } of functions) {
    if (!declared)
      continue;
    const target = handlerTarget(name, kind, prefix);
    if (!target) {
      if (looksLikeUnsupportedHandler(name, kind)) {
        errors.push(`Unsupported PHP handler export "${name}" in ${rel}`);
      }
      continue;
    }
    const existing = targets.get(target);
    if (existing && existing !== name) {
      errors.push(`Duplicate PHP handler export for "${target}" in ${rel}: ${existing}, ${name}`);
    }
    targets.set(target, name);
    renames.set(name, target);
  }
  if (targets.size === 0) {
    errors.push(`No callable PHP handler exports found in ${rel}`);
  }
  if (errors.length > 0) {
    throw new Error(errors.join(`
`));
  }
  let normalized = "";
  let end = 0;
  for (const { name, at } of functions) {
    normalized += source.slice(end, at) + (renames.get(name) ?? name);
    end = at + name.length;
  }
  return normalized + source.slice(end);
}

// adapter/src/utils/routing.ts
import { readFile, readdir, access } from "fs/promises";
import path2 from "path";
function matchingRoutes(builder, navPath) {
  const withSlash = navPath.endsWith("/") ? navPath : `${navPath}/`;
  const withoutSlash = navPath.endsWith("/") ? navPath.slice(0, -1) : navPath;
  return builder.routes.filter((r) => r.pattern?.test(withSlash) || r.pattern?.test(withoutSlash));
}
function findRouteForNavPath(builder, navPath) {
  const matches = matchingRoutes(builder, navPath);
  const literal = navPath.replace(/\/$/, "") || "/";
  return matches.find((route) => route.id === literal) ?? matches[0] ?? null;
}
function escapeRegexSegment(s) {
  return s.replace(/[.*+?^${}()|[\]\\~]/g, "\\$&").replaceAll("'", "\\x27");
}
function normalizeParamName(raw) {
  return raw.split("=")[0] ?? raw;
}
function compilePhpRouteMatcher(routeId) {
  const id = routeId.startsWith("/") ? routeId : `/${routeId}`;
  const parts = stripLeadingSlash(id).split("/").filter(Boolean);
  let re = "^";
  const map = [];
  let groupIdx = 0;
  for (let i = 0;i < parts.length; i++) {
    const seg = parts[i];
    if (seg.startsWith("(") && seg.endsWith(")"))
      continue;
    const restMatch = seg.match(/^\[\.\.\.(.+)\]$/);
    if (restMatch) {
      groupIdx += 1;
      map.push({ idx: groupIdx, name: normalizeParamName(restMatch[1]) });
      re += `(?:/(.*))?`;
      continue;
    }
    const optMatch = seg.match(/^\[\[(.+)\]\]$/);
    if (optMatch) {
      groupIdx += 1;
      map.push({ idx: groupIdx, name: normalizeParamName(optMatch[1]) });
      re += `(?:/([^/]+))?`;
      continue;
    }
    const pieces = seg.split(/\[(.+?)\](?!\])/);
    const whole = pieces.length === 3 && !pieces[0] && !pieces[2];
    re += "/";
    pieces.forEach((piece, j) => {
      if (j % 2 === 0) {
        re += escapeRegexSegment(piece);
        return;
      }
      const code = piece.match(/^[xu]\+(.+)$/);
      if (code) {
        const points = code[1].split("-").map((point) => parseInt(point, 16));
        re += escapeRegexSegment(String.fromCodePoint(...points));
        return;
      }
      groupIdx += 1;
      map.push({ idx: groupIdx, name: normalizeParamName(piece.replace(/^\[|^\.\.\.|\]$/g, "")) });
      if (piece.startsWith("..."))
        re += "(.*?)";
      else if (piece.startsWith("["))
        re += "([^/]*)?";
      else
        re += whole ? "([^/]+)" : "([^/]+?)";
    });
  }
  if (re === "^")
    re += "/";
  re += "/?$";
  const phpRegex = `~${re}~`;
  const phpMap = `[${map.map((m) => `'${m.idx}' => '${m.name}'`).join(", ")}]`;
  return { phpRegex, phpMap };
}
function buildLayoutChainCandidates(routeIdPosix) {
  const parts = stripLeadingSlash(routeIdPosix).split("/").filter(Boolean);
  const chain = [];
  for (let i = parts.length;i >= 0; i--) {
    const seg = parts.slice(0, i).join("/");
    chain.push(seg);
  }
  return chain;
}
var NO_PART = { type: "static", content: "", matched: false };
function routeParts(id) {
  return id.replace(/\[\[[^\]]+\]\](?!(?:\/\([^/]+\))*$)/g, "").split("/").filter((segment) => segment && !/^\([^)]+\)$/.test(segment)).map((segment) => segment.split(/(\[\[.+?\]\]|\[.+?\])/).map((content, i) => {
    if (i % 2 === 0)
      return { ...NO_PART, content };
    const type = content[1] === "[" ? "optional" : content[1] === "." ? "rest" : "required";
    return { type, content, matched: content.includes("=") };
  }));
}
function compareRouteIds(idA, idB) {
  const segmentsA = routeParts(idA);
  const segmentsB = routeParts(idB);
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
  return idA < idB ? 1 : -1;
}
async function pageDataFolders(routeId, routesBasePath) {
  const folders = [];
  const chain = buildLayoutChainCandidates(routeId);
  const resetOf = (files, kind) => files.map((file) => file.match(`^\\+${kind}@(.*)\\.\\w+$`)?.[1]).find((name) => name != null);
  let reset;
  for (const folder of chain) {
    const files = (await readdir(path2.join(routesBasePath, folder)).catch(() => [])).filter((file) => !/\.php$|\.d\.ts$|\.(?:test|spec|stories)\./.test(file));
    if (folder === chain[0])
      reset = resetOf(files, "page");
    if (reset !== undefined && folder.split("/").at(-1) !== reset)
      continue;
    const layout = !folder || files.some((file) => /^\+layout[@.]/.test(file));
    if (layout || files.some((file) => /^\+error\./.test(file))) {
      folders.unshift({ folder, empty: !layout });
    }
    reset = layout ? resetOf(files, "layout") : undefined;
  }
  return folders;
}
async function fileExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}
async function hasServerFile(routeId, routesBasePath) {
  try {
    const strippedRouteId = stripLeadingSlash(routeId);
    const serverJsPath = path2.join(routesBasePath, strippedRouteId, "+server.js");
    const serverTsPath = path2.join(routesBasePath, strippedRouteId, "+server.ts");
    const serverPhpPath = path2.join(routesBasePath, strippedRouteId, "+server.php");
    if (await fileExists(serverJsPath))
      return true;
    if (await fileExists(serverTsPath))
      return true;
    if (await fileExists(serverPhpPath))
      return true;
    return false;
  } catch {
    return false;
  }
}
async function generateRouteManifest(builder, {
  phpEndpoints = [],
  written
} = {}) {
  const entries = [];
  const ids = builder.routes.map((route) => route.id);
  const phpOnly = new Set(phpEndpoints.filter((id) => !ids.includes(id)));
  for (const id of phpOnly) {
    const at = ids.findIndex((other) => compareRouteIds(id, other) < 0);
    ids.splice(at < 0 ? ids.length : at, 0, id);
  }
  for (const id of ids) {
    const routeId = id.startsWith("/") ? id : `/${id}`;
    const { phpRegex } = compilePhpRouteMatcher(id);
    const add = (entry) => entries.push({ id, entry: { re: phpRegex, ...entry } });
    const routesBasePath = path2.resolve(builder.config.kit.files.routes);
    let trailingSlash = await readTrailingSlashFromRoute(routeId, routesBasePath);
    if (!trailingSlash) {
      trailingSlash = builder.config.kit.trailingSlash || "never";
    }
    const base = builder.config.kit.paths.base;
    let checkPath = routeId;
    if (base) {
      checkPath = path2.posix.join(base, routeId);
    }
    const hasPage = builder.prerendered.pages.has(routeId) || builder.prerendered.pages.has(`${routeId}/`) || builder.prerendered.pages.has(checkPath) || builder.prerendered.pages.has(`${checkPath}/`);
    let hasServerEndpoint = false;
    try {
      hasServerEndpoint = await hasServerFile(routeId, routesBasePath);
    } catch {
      hasServerEndpoint = false;
    }
    if (hasPage && hasServerEndpoint) {
      add({
        type: "negotiate",
        page: path2.posix.join(base || "", `${routeId}/index.html`),
        endpoint: path2.posix.join(base || "", `${routeId}/index.php`),
        trailingSlash
      });
    } else if (hasServerEndpoint) {
      add({
        type: "endpoint",
        shim: path2.posix.join(base || "", `${routeId}/index.php`),
        trailingSlash: phpOnly.has(id) ? "ignore" : trailingSlash
      });
    } else {
      add({
        type: "page",
        shim: path2.posix.join(base || "", `${routeId}/index.php`),
        trailingSlash
      });
    }
  }
  if (!written)
    return entries.map(({ entry }) => entry);
  const manifest = [];
  let shadowed = false;
  for (const { id, entry } of entries.reverse()) {
    const files = [entry.shim, entry.page, entry.endpoint].filter((file) => file !== undefined);
    const byFolder = phpOnly.has(id) && !/[[(]/.test(id);
    if (!byFolder && (await Promise.all(files.map(written))).includes(true)) {
      manifest.push(entry);
      shadowed ||= id.includes("[");
    } else if (shadowed && !id.includes("=")) {
      manifest.push({ re: entry.re, type: "static" });
    }
  }
  return manifest.reverse();
}
async function readTrailingSlashFromRoute(routeId, routesBasePath) {
  const chain = buildLayoutChainCandidates(routeId);
  for (const currentId of chain) {
    const dir = path2.join(routesBasePath, currentId);
    const normalizedRouteId = stripLeadingSlash(routeId);
    const normalizedCurrentId = currentId;
    if (normalizedCurrentId === normalizedRouteId) {
      const pageConfig = await checkFileForTrailingSlash(dir, "+page");
      if (pageConfig)
        return pageConfig;
    }
    const layoutConfig = await checkFileForTrailingSlash(dir, "+layout");
    if (layoutConfig)
      return layoutConfig;
  }
  return;
}
async function checkFileForTrailingSlash(dir, prefix) {
  for (const ext of [".js", ".ts"]) {
    try {
      const content = await readFile(path2.join(dir, prefix + ext), "utf-8");
      const match = content.match(/export\s+const\s+trailingSlash\s*=\s*['"](never|always|ignore)['"]/);
      if (match) {
        return match[1];
      }
    } catch {}
  }
  return;
}

// adapter/src/runtime/page-module.ts
import { createHash } from "node:crypto";

// adapter/src/runtime/router/js-ssr.ts
function getRouterJsSsrPhp() {
  return `
// 0. Try to serve exact file match; preserves base path nesting
$full_path = __DIR__ . $uri;
if ($uri !== '/') {
    $real_full_path = router_safe_path(__DIR__, $full_path);
    if ($real_full_path !== null && is_file($real_full_path)) {
        if (strtolower(pathinfo($real_full_path, PATHINFO_EXTENSION)) === 'php') {
            $_SERVER["SCRIPT_FILENAME"] = $real_full_path;
            require $real_full_path;
            return;
        }
        router_send_file($real_full_path);
        return;
    } elseif ($real_full_path !== null && is_dir($real_full_path)) {
        // If accessing directory, check for index
        foreach (["/index.php", "/index.html"] as $idx) {
            $candidate = router_safe_path(__DIR__, $real_full_path . $idx);
            if ($candidate !== null && is_file($candidate)) {
                if (substr($uri, -1) !== '/') {
                    // Redirect to slash
                    $target = $uri . '/';
                    if (isset($_SERVER["QUERY_STRING"]) && $_SERVER["QUERY_STRING"] !== "") {
                        $target .= "?" . $_SERVER["QUERY_STRING"];
                    }
                    header("Location: $target", true, 301);
                    return;
                }

                if (substr($candidate, -4) === ".php") {
                    $_SERVER["SCRIPT_FILENAME"] = $candidate;
                    require $candidate;
                    return;
                }
                router_send_file($candidate, 'text/html; charset=utf-8');
                return;
            }
        }
    }
}

if ($base !== '' && strpos($uri, $base) === 0) {
    $uri = substr($uri, strlen($base));
    if ($uri === '' || $uri === false) $uri = '/';
}
if (strlen($uri) > 0 && $uri[0] !== '/') {
    $uri = '/' . $uri;
}
$path = __DIR__ . $uri;
if ($uri !== '/') {
    $real_path = router_safe_path(__DIR__, $path);
} else {
    $real_path = null;
}
if ($real_path !== null && is_dir($real_path)) {
    foreach (["/index.php", "/index.html"] as $idx) {
        $candidate = router_safe_path(__DIR__, $real_path . $idx);
        if ($candidate !== null && is_file($candidate)) {
            if (substr($candidate, -4) === ".php") {
                $_SERVER["SCRIPT_FILENAME"] = $candidate;
                require $candidate;
                return;
            }
            router_send_file($candidate, 'text/html; charset=utf-8');
            return;
        }
    }
}
if ($real_path !== null && is_file($real_path)) {
    if (strtolower(pathinfo($real_path, PATHINFO_EXTENSION)) === 'php') {
        $_SERVER["SCRIPT_FILENAME"] = $real_path;
        require $real_path;
        return;
    }
    router_send_file($real_path);
    return;
}

// Fallback to index.php
$_SERVER["SCRIPT_FILENAME"] = __DIR__ . "/index.php";
require __DIR__ . "/index.php";
`;
}

// adapter/src/runtime/router/php-static.ts
function getRouterPhpStaticPhp(fallback, fallbackFile) {
  const hasFallback = Boolean(fallback);
  const resolvedFallback = fallbackFile ?? "index.php";
  const fallbackPathLiteral = JSON.stringify("/" + resolvedFallback.replace(/^\/+/, ""));
  return `
$root = __DIR__;
$q = $_SERVER['QUERY_STRING'] ?? '';

if ($base !== '') {
	if ($uri === $base || strpos($uri, $base . '/') === 0) {
		$uri = substr($uri, strlen($base));
		if ($uri === '' || $uri === false) $uri = '/';
		router_log("Stripped URI: $uri");
	} else {
		http_response_code(404);
		echo "404 Not Found";
		return;
	}
}

if (strlen($uri) > 0 && $uri[0] !== '/') {
    $uri = '/' . $uri;
}

if (router_has_bad_path($uri)) {
	http_response_code(400);
	echo "Bad Request";
	return;
}

if (!function_exists('router_mime_type')) {
function router_mime_type($path) {
	$ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
	$mimes = [
		'js' => 'application/javascript',
		'mjs' => 'application/javascript',
		'cjs' => 'application/javascript',
		'css' => 'text/css',
		'json' => 'application/json',
		'html' => 'text/html',
		'htm' => 'text/html',
		'xml' => 'text/xml',
		'txt' => 'text/plain',
		'svg' => 'image/svg+xml',
		'png' => 'image/png',
		'jpg' => 'image/jpeg',
		'jpeg' => 'image/jpeg',
		'gif' => 'image/gif',
		'webp' => 'image/webp',
		'ico' => 'image/x-icon',
		'woff2' => 'font/woff2',
		'woff' => 'font/woff',
		'ttf' => 'font/ttf',
		'eot' => 'application/vnd.ms-fontobject'
	];
	return $mimes[$ext] ?? (function_exists('mime_content_type') ? mime_content_type($path) : 'application/octet-stream');
}
}

if (!function_exists('router_send_file')) {
function router_send_file($path, $mime = null) {
	$file = router_safe_path(__DIR__, $path);
	if ($file === null || !is_file($file)) {
		http_response_code(404);
		return false;
	}
	$path = $file;
	$mime = $mime ?? router_mime_type($path);
	header('Content-Type: '.$mime);
	header('Content-Length: '.filesize($path));
	if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'HEAD') {
		readfile($path);
	}
	return true;
}
}

// Load Route Manifest
$manifest_file = $root . '/adapter/route-manifest.php';
$manifest_real = router_safe_path($root, $manifest_file);
$manifest = ($manifest_real !== null && is_file($manifest_real)) ? require $manifest_real : [];

if (!function_exists('router_page_file')) {
    // A page with parameters keeps its data and action files next to its route's shim.
    function router_page_file($manifest, $root, $page_uri, $name) {
        foreach ($manifest as $route) {
            if (!preg_match($route['re'], $page_uri === '' ? '/' : $page_uri)) continue;
            return isset($route['shim']) ? router_safe_path($root, $root . dirname($route['shim']) . $name) : null;
        }
        return null;
    }
}

// Special handling for SvelteKit __data.json requests, ahead of the route list:
// a page with parameters would otherwise match the longer address.
// Map /path/__data.json to /path/__data.php
$suffix = '/__data.json';
if (substr($uri, -strlen($suffix)) === $suffix) {
    $php_file_rel = str_replace($suffix, '/__data.php', $uri);
    // If base path is set, the data files are nested under it (created by adapter)
    $prefix = ($base !== '' && $base !== '/') ? $base : '';
    $php_file = $root . $prefix . $php_file_rel;
    $php_file_real = router_safe_path($root, $php_file)
        ?? router_page_file($manifest, $root, substr($uri, 0, -strlen($suffix)), '/__data.php');

    if ($php_file_real !== null && is_file($php_file_real)) {
		header('Content-Type: application/json');
		header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
		$_SERVER['SCRIPT_FILENAME'] = $php_file_real;
		require $php_file_real;
		return;
	} else {
        http_response_code(404);
        header('Content-Type: application/json');
        echo json_encode(["error" => "Data not found", "path" => $uri]);
        $out = ob_get_clean();
        echo $out;
        return;
    }
}

$action_suffix = '/__action';
if (substr($uri, -strlen($action_suffix)) === $action_suffix) {
    $php_file_rel = str_replace($action_suffix, '/__action.php', $uri);
    // If base path is set, the action files are nested under it (created by adapter)
    $prefix = ($base !== '' && $base !== '/') ? $base : '';
    $php_file = $root . $prefix . $php_file_rel;
    $php_file_real = router_safe_path($root, $php_file)
        ?? router_page_file($manifest, $root, substr($uri, 0, -strlen($action_suffix)), '/__action.php');

    if ($php_file_real !== null && is_file($php_file_real)) {
        $_SERVER['SCRIPT_FILENAME'] = $php_file_real;
        require $php_file_real;
        // Same here
        return;
    } else {
        http_response_code(404);
        return;
    }
}

// Check Manifest Routes, most specific first. A missing asset is never a page.
foreach (strpos($uri, '/_app/') === 0 ? [] : $manifest as $route) {
    if (preg_match($route['re'], $uri)) {
        router_log("Matched regex: {$route['re']} for URI: $uri");

        // This address belongs to a route without a PHP entry. Later routes must not answer for it.
        if ($route['type'] === 'static') break;

        // Enforce canonical trailing slash redirects (308)
        // If manifest entry says "always" but URI lacks slash -> 308 redirect
        // If manifest entry says "never" but URI has slash -> 308 redirect
        // Note: The regex usually handles matching both, but we need to enforce the canonical version.

        $trailingSlash = $route['trailingSlash'] ?? 'ignore'; // 'always', 'never', 'ignore'

        if ($trailingSlash === 'always' && substr($uri, -1) !== '/') {
            // Redirect to slash
            // Use 308 for Permanent Redirect (preserves method)
            $target = $base . $uri . '/';
            if ($q !== '') {
                $target .= '?' . $q;
            }
            header("Location: $target", true, 308);
            http_response_code(308); // Explicitly set response code
            return;
        } elseif ($trailingSlash === 'never' && substr($uri, -1) === '/' && $uri !== '/') {
            // Redirect to no slash
            $target = $base . substr($uri, 0, -1);
            if ($q !== '') {
                $target .= '?' . $q;
            }
            header("Location: $target", true, 308);
            http_response_code(308); // Explicitly set response code
            return;
        }

        if ($route['type'] === 'page' || $route['type'] === 'endpoint') {
            $shim = null;
            if ($route['type'] === 'page') {
                // A page prerendered at this address outranks the one its route builds on request.
                $shim = router_safe_path($root, $root . $base . rtrim($uri, '/') . '/index.php');
            }
            $shim = $shim ?? router_safe_path($root, $root . ($route['shim'] ?? ''));
            router_log("Checking shim: $shim");
            if ($shim !== null && is_file($shim)) {
                $_SERVER['SCRIPT_FILENAME'] = $shim;
                require $shim;
                return;
            } else {
                router_log("Shim not found: $shim");
            }
        } elseif ($route['type'] === 'negotiate') {
            // Negotiation logic
            // Check Accept header
            header('Vary: Accept', false);
            $accept = $_SERVER['HTTP_ACCEPT'] ?? '';
            $prefersHtml = (strpos($accept, 'text/html') !== false);

            // Also check method. GET/HEAD can be page or endpoint. POST/PUT/etc usually endpoint.
            $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
            $isRead = ($method === 'GET' || $method === 'HEAD');

            $served = false;

            if ($isRead && $prefersHtml) {
                // Try page first
                $page = router_safe_path($root, $root . ($route['page'] ?? ''));
                if ($page !== null && is_file($page)) {
                    // Check if it's .html or .php
                    if (substr($page, -4) === '.php') {
                        $_SERVER['SCRIPT_FILENAME'] = $page;
                        require $page;
                        $served = true;
                    } else {
                        // Serve static HTML
                        // We must serve it with correct headers?
                        // Actually, just readfile. Apache/PHP handles content-type usually?
                        // We should set Content-Type: text/html explicitly to be safe
                        header('Content-Type: text/html; charset=utf-8');
                        readfile($page);
                        $served = true;
                    }
                }
            }

            if (!$served) {
                // Try endpoint
                $endpoint = router_safe_path($root, $root . ($route['endpoint'] ?? ''));
                if ($endpoint !== null && is_file($endpoint)) {
                    $_SERVER['SCRIPT_FILENAME'] = $endpoint;
                    require $endpoint;
                    $served = true;
                }
            }

            // Fallback to page if endpoint missing? Or 404?
            // If we preferred HTML but page missing, try endpoint?
            // If we preferred JSON but endpoint missing, try page?
            // For now, simple priority.

            if ($served) {
                // $out = ob_get_clean();
                // echo $out;
                return;
            }
        }
    }
}

// 0. Try to serve exact file match - nested under base path
// This handles cases where static files are nested under the base path in the build output.
// We use stripped URI but reconstructed path including base.
$nested_path = __DIR__ . ($base === '/' ? '' : $base) . $uri;
$nested_real = router_safe_path($root, $nested_path);
// A grouped or optional-language route can produce a concrete index
// without a literal root manifest entry. Resolve only the exact mounted directory.
if ($nested_real !== null) {
	if (is_file($nested_real)) {
		$ext = pathinfo($nested_real, PATHINFO_EXTENSION);

		if ($ext === 'php') {
			$_SERVER['SCRIPT_FILENAME'] = $nested_real;
			require $nested_real;
			return;
		}

		router_send_file($nested_real);
		return;
	} elseif (is_dir($nested_real)) {
		// If accessing directory, check for index
		foreach (['/index.php', '/index.html'] as $idx) {
			$candidate = router_safe_path($root, $nested_real . $idx);
			if ($candidate !== null && is_file($candidate)) {
				if (substr($uri, -1) !== '/') {
					// Redirect to slash
                    // We use $base . $uri because $uri is stripped
					$target = $base . $uri . '/';
					if (isset($_SERVER['QUERY_STRING']) && $_SERVER['QUERY_STRING'] !== '') {
						$target .= '?' . $_SERVER['QUERY_STRING'];
					}
					header("Location: $target", true, 301);
					return;
				}

				if (substr($candidate, -4) === '.php') {
					$_SERVER['SCRIPT_FILENAME'] = $candidate;
					require $candidate;
					return;
				}

				router_send_file($candidate, 'text/html; charset=utf-8');
				return;
			}
		}
	}
}

// 1. Serve static files if they exist
$static_path = __DIR__.$uri;
$static_real = router_safe_path($root, $static_path);
if ($uri !== '/' && $static_real !== null && is_file($static_real)) {
	router_send_file($static_real);
	return;
}

if (strpos($uri, '/_app/') === 0) {
	http_response_code(404);
	return;
}

if (preg_match('/\\.(css|js|map|mjs|cjs|json|png|jpg|jpeg|gif|webp|svg|ico|txt|xml|woff2|woff|ttf|eot)$/', $uri)) {
	http_response_code(404);
	return;
}

// 2. If it's a directory, manually serve index.php or index.html
if ($uri !== '/' && $static_real !== null && is_dir($static_real)) {
    // If manifest said "never" for this route, we should have already redirected.
    // If we are here, and it's a directory, and the URI ends in slash (which is_dir implies usually unless trailing slash missing but is_dir still works on some OS?),
    // actually, if URI doesn't end in slash but is_dir is true, we should redirect to slash IF we want canonical directories.
    // But let's check manifest logic first.

    // Check if we need to redirect to slash for directory if missing
    if (substr($uri, -1) !== '/') {
         // This is a directory but accessed without slash.
         // Apache/Nginx usually do this automatically (301).
         // We should probably do it too if we are the router.
         $target = $base . $uri . '/';
         if (isset($_SERVER['QUERY_STRING']) && $_SERVER['QUERY_STRING'] !== '') {
             $target .= '?' . $_SERVER['QUERY_STRING'];
         }
         header("Location: $target", true, 301); // 301 for directory canonicalization (standard)
         return;
    }

    foreach (['/index.php', '/index.html'] as $idx) {
        $candidate = router_safe_path($root, $static_real . $idx);
        if ($candidate !== null && is_file($candidate)) {
            // Check for trailing slash policy if it's a directory serving index
            // If the URI doesn't end in slash, we should have redirected above.

            if (substr($candidate, -4) === '.php') {
                $_SERVER['SCRIPT_FILENAME'] = $candidate;
                require $candidate;
                return;
            }

            // Fix: If serving directory index.html, we must redirect non-slash URI to slash first
            // Otherwise relative links in that HTML will be broken.
            // (We did a 301 redirect check above, but that was generic. The previous block handles generic dir redirect.)
            // But if we are here, it means we found an index file.

            router_send_file($candidate, 'text/html; charset=utf-8');
            return;
        }
    }
}

// 3. Extensionless matching: /foo -> /foo.php or /foo.html
// But NOT if URI ends with slash (already handled by directory check above)
if ($uri !== '/' && substr($uri, -1) !== '/') {
    $candidate_path = __DIR__ . $uri;
    foreach (['.php', '.html'] as $ext) {
        $candidate = router_safe_path($root, $candidate_path . $ext);
        if ($candidate !== null && is_file($candidate)) {
            if ($ext === '.php') {
                $_SERVER['SCRIPT_FILENAME'] = $candidate;
                require $candidate;
                return;
            }

            router_send_file($candidate, 'text/html; charset=utf-8');
            return;
        }
    }
}

${hasFallback ? `
$fallback_file = router_safe_path($root, $root . ${fallbackPathLiteral});
$fallback_php_ext = $fallback_file !== null ? router_safe_path($root, str_replace('.html', '.php', $fallback_file)) : null;

if ($fallback_php_ext !== null && is_file($fallback_php_ext)) {
    $_SERVER['SCRIPT_FILENAME'] = $fallback_php_ext;
    require $fallback_php_ext;
    $out = ob_get_clean();
    echo $out;
    return;
}
if ($fallback_file !== null && is_file($fallback_file)) {
    router_send_file($fallback_file, 'text/html; charset=utf-8');
    $out = ob_get_clean();
    echo $out;
    return;
}
router_log("Fallback enabled but file not found. Checked: $fallback_file and $fallback_php_ext");
` : 'router_log("Fallback disabled");'}

// Explicit 404 for non-existent routes when no fallback is configured
http_response_code(404);
echo "404 Not Found";
$out = ob_get_clean();
echo $out;
`;
}

// adapter/src/runtime/router/shared.ts
function getRouterSharedPhp(base) {
  return `<?php
// Simple router to emulate Apache .htaccess mod_rewrite
// for the PHP built-in server.
// Generated by sveltekit-php

require_once __DIR__ . '/_runtime/compat.php';

$request_target = preg_replace('#^/+#', '/', (string)($_SERVER['REQUEST_URI'] ?? '/'));
$path = parse_url($request_target, PHP_URL_PATH);
if (!is_string($path) || $path === '') $path = '/';
$path = preg_replace('#/+#', '/', $path);
$uri_raw = rawurldecode($path);
$uri_raw = str_replace('\\\\', '/', $uri_raw);
// Decoding can bring back a double slash. A redirect to //host would leave this site.
$uri_raw = preg_replace('#/+#', '/', $uri_raw);
$base_env = getenv('SK_BASE_PATH');
$base = $base_env !== false ? $base_env : '${base}';
if ($base === '/' || $base === '.') $base = '';
if ($base !== '' && $base[0] !== '/') $base = '/' . $base;
$base = rtrim($base, '/');
$uri = $uri_raw;

if (!function_exists('router_debug_enabled')) {
    function router_debug_enabled() {
        $value = getenv('SK_DEBUG');
        if ($value === false) $value = getenv('ADAPTER_DEBUG');
        if ($value === false) return false;
        return in_array(strtolower((string)$value), ['1', 'true', 'yes', 'on'], true);
    }
}

if (!function_exists('router_log')) {
    function router_log($msg) {
        if (!router_debug_enabled()) return;
        file_put_contents('php://stderr', "[Router] ".$msg. "\\n", FILE_APPEND);
    }
}

if (!function_exists('router_has_bad_path')) {
    function router_has_bad_path($path) {
        $decoded = (string)$path;
        for ($i = 0; $i < 3; $i++) {
            $next = rawurldecode($decoded);
            if ($next === $decoded) break;
            $decoded = $next;
        }
        if (preg_match('/[\\x00-\\x1f\\x7f]/', $decoded)) return true;
        $decoded = str_replace('\\\\', '/', $decoded);
        foreach (explode('/', $decoded) as $segment) {
            if ($segment === '..' || $segment === '.') return true;
        }
        return false;
    }
}

if (!function_exists('router_safe_path')) {
    function router_safe_path($root, $candidate) {
        if (!is_string($candidate) || $candidate === '') return null;
        $rootReal = realpath($root);
        if ($rootReal === false) return null;
        $real = realpath($candidate);
        if ($real === false) return null;

        $rootNorm = rtrim(str_replace('\\\\', '/', $rootReal), '/');
        $realNorm = str_replace('\\\\', '/', $real);
        if ($realNorm !== $rootNorm && strpos($realNorm, $rootNorm . '/') !== 0) {
            return null;
        }
        return $real;
    }
}

if (!function_exists('router_mime_type')) {
    function router_mime_type($path) {
        $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
        $mimes = [
            'js' => 'application/javascript',
            'mjs' => 'application/javascript',
            'cjs' => 'application/javascript',
            'css' => 'text/css',
            'json' => 'application/json',
            'map' => 'application/json',
            'webmanifest' => 'application/manifest+json',
            'wasm' => 'application/wasm',
            'html' => 'text/html',
            'htm' => 'text/html',
            'xml' => 'text/xml',
            'txt' => 'text/plain',
            'svg' => 'image/svg+xml',
            'png' => 'image/png',
            'jpg' => 'image/jpeg',
            'jpeg' => 'image/jpeg',
            'gif' => 'image/gif',
            'webp' => 'image/webp',
            'avif' => 'image/avif',
            'ico' => 'image/x-icon',
            'woff2' => 'font/woff2',
            'woff' => 'font/woff',
            'ttf' => 'font/ttf',
            'eot' => 'application/vnd.ms-fontobject'
        ];
        return $mimes[$ext] ?? (function_exists('mime_content_type') ? mime_content_type($path) : 'application/octet-stream');
    }
}

if (!function_exists('router_send_file')) {
    function router_send_file($path, $mime = null) {
        $file = router_safe_path(__DIR__, $path);
        if ($file === null || !is_file($file)) {
            http_response_code(404);
            return false;
        }

        $mime = $mime ?? router_mime_type($file);
        header('Content-Type: '.$mime);
        header('Content-Length: '.filesize($file));
        if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'HEAD') {
            readfile($file);
        }
        return true;
    }
}

if (router_has_bad_path($path) || router_has_bad_path($uri_raw)) {
	http_response_code(400);
	echo "Bad Request";
	return;
}

// Deny private artifacts before exact-file delegation, including Windows path aliases.
$guard_uri = $uri_raw;
for ($i = 0; $i < 3; $i++) {
    $next = rawurldecode($guard_uri);
    if ($next === $guard_uri) break;
    $guard_uri = $next;
}
$guard_segments = array_values(array_filter(explode('/', str_replace('\\\\', '/', $guard_uri)), 'strlen'));
$private_roots = [0];
$base_segments = array_values(array_filter(explode('/', $base), 'strlen'));
if (count($base_segments) > 0 && count($guard_segments) >= count($base_segments)) {
    $matches_base = true;
    foreach ($base_segments as $index => $segment) {
        if (strtolower(rtrim($guard_segments[$index], ' .')) !== strtolower(rtrim($segment, ' .'))) {
            $matches_base = false;
            break;
        }
    }
    if ($matches_base) $private_roots[] = count($base_segments);
}
foreach ($guard_segments as $index => $segment) {
    $normalized = strtolower(rtrim($segment, ' .'));
    $at_private_root = in_array($index, $private_roots, true);
    $private = $normalized === '_protected' || ($at_private_root && in_array($normalized, ['server', 'adapter'], true));
    if ($at_private_root && $normalized === '_runtime') {
        $private = count($guard_segments) !== $index + 2 || $guard_segments[$index + 1] !== 'build-stamp.json';
    }
    if ($private || (isset($segment[0]) && $segment[0] === '.') || preg_match('/\\.server(?:\\.|$)/i', $normalized)) {
        http_response_code(403);
        echo "Access Denied";
        return;
    }
}

// Windows and other case-insensitive filesystems resolve case aliases to the same directory.
if (preg_match('#(^|/)_protected(?:/|$)#i', $uri_raw)) {
	http_response_code(403);
	echo "Access Denied";
	return;
}

$file = router_safe_path(__DIR__, __DIR__ . $uri_raw);
if ($uri_raw !== '/' && $file !== null && is_file($file)) {
	return false;
}

// Router Runtime Hardening
if (!defined('SK_ROUTER_HARDENED')) {
    define('SK_ROUTER_HARDENED', 1);

    ob_start();
    ini_set('display_errors', '0');
    ini_set('log_errors', '1');
    ini_set('error_log', 'php://stderr');
    error_reporting(E_ALL);

    set_error_handler(function($severity, $message, $file, $line) {
        if (!(error_reporting() & $severity)) {
            return false;
        }
        error_log("[php-warning] $message in $file:$line");
        return true; // Don't execute PHP internal error handler
    });
}

router_log("Request path: " . (parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/'));
router_log("Base Env: '$base_env'");
router_log("Base Used: '$base'");

if ($base !== '' && ($uri === '/' || $uri === '')) {
    $target = $base . '/';
    $q = $_SERVER['QUERY_STRING'] ?? '';
    if ($q !== '') {
        $target .= '?' . $q;
    }
    header("Location: $target", true, 308);
    http_response_code(308);
    return;
}

if ($base !== '' && $uri !== $base && strpos($uri, $base . '/') !== 0) {
	http_response_code(404);
	echo "404 Not Found";
	return;
}

if (preg_match('#^/_protected(?:/|$)#i', $uri) || ($base !== '' && preg_match('#^' . preg_quote($base, '#') . '/_protected(?:/|$)#i', $uri))) {
	http_response_code(403);
    echo "Access Denied";
	return;
}
`;
}

// adapter/src/runtime/php-templates.ts
function getPhpRequestSecurity() {
  return String.raw`
if (!function_exists('sk_is_ascii_digits')) {
function sk_is_ascii_digits(string $value): bool {
    // ctype is optional; numeric request limits must work without shared extensions.
    return $value !== '' && strspn($value, '0123456789') === strlen($value);
}
}
if (!function_exists('sk_normalize_origin')) {
function sk_normalize_origin($value): ?string {
    if (!is_string($value) || $value === '' || preg_match('/[\x00-\x20\x7f,\\\\]/', $value)) return null;
    $parts = parse_url($value);
    if (!is_array($parts) || !isset($parts['scheme'], $parts['host'])) return null;
    $scheme = strtolower($parts['scheme']);
    $host = strtolower($parts['host']);
    if (!in_array($scheme, ['http', 'https'], true) || isset($parts['user']) || isset($parts['pass']) || isset($parts['query']) || isset($parts['fragment'])) return null;
    if (($parts['path'] ?? '') !== '' && $parts['path'] !== '/') return null;
    if (!preg_match('/^(?:[a-z0-9.-]+|\[[a-f0-9:.]+\])$/', $host)) return null;
    $port = $parts['port'] ?? null;
    if ($port !== null && ($port < 1 || $port > 65535)) return null;
    $default = ($scheme === 'https' ? 443 : 80);
    return $scheme . '://' . $host . ($port !== null && $port !== $default ? ':' . $port : '');
}
}
if (!function_exists('sk_trust_proxy_headers')) {
function sk_trust_proxy_headers(): bool {
    if (getenv('SK_TRUSTED_PROXY_HEADERS') !== 'true') return false;
    $remote = $_SERVER['REMOTE_ADDR'] ?? '';
    if (str_starts_with($remote, '::ffff:')) $remote = substr($remote, 7);
    $trusted = explode(',', getenv('SK_TRUSTED_PROXY_IPS') ?: '127.0.0.1,::1');
    return in_array($remote, array_map('trim', $trusted), true);
}
}
if (!function_exists('sk_request_origin')) {
function sk_request_origin(): ?string {
    $configured = getenv('SK_ORIGIN');
    if ($configured !== false && $configured !== '') return sk_normalize_origin($configured);
    $scheme = (($_SERVER['HTTPS'] ?? '') === 'on' || ($_SERVER['HTTPS'] ?? '') === '1') ? 'https' : 'http';
    $host = $_SERVER['HTTP_HOST'] ?? '';
    if (sk_trust_proxy_headers()) {
        $scheme = $_SERVER['HTTP_X_FORWARDED_PROTO'] ?? $scheme;
        $host = $_SERVER['HTTP_X_FORWARDED_HOST'] ?? $host;
    }
    return sk_normalize_origin($scheme . '://' . $host);
}
}
if (!function_exists('sk_request_origin_strict')) {
function sk_request_origin_strict(): ?string {
    $configured = getenv('SK_ORIGIN');
    if ($configured === false || $configured === '') return null;
    return sk_normalize_origin($configured);
}
}
if (!function_exists('sk_client_address')) {
function sk_client_address(): string {
    $remote = $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1';
    if (!sk_trust_proxy_headers() || !isset($_SERVER['HTTP_X_FORWARDED_FOR'])) return $remote;
    $depth = getenv('SK_XFF_DEPTH') ?: '1';
    if (!sk_is_ascii_digits($depth) || (int)$depth < 1) return $remote;
    $chain = array_map('trim', explode(',', $_SERVER['HTTP_X_FORWARDED_FOR']));
    $index = count($chain) - (int)$depth;
    return $index >= 0 && filter_var($chain[$index], FILTER_VALIDATE_IP) !== false ? $chain[$index] : $remote;
}
}
if (!function_exists('sk_read_limited_body')) {
function sk_read_limited_body(): string {
    static $body = null;
    if ($body !== null) return $body;
    $limit = getenv('SK_BODY_SIZE_LIMIT');
    if ($limit === false || $limit === '') $limit = '10485760';
    if (!sk_is_ascii_digits($limit) || (int)$limit < 1 || (int)$limit >= PHP_INT_MAX) {
        http_response_code(500);
        exit('Invalid SK_BODY_SIZE_LIMIT');
    }
    $length = $_SERVER['CONTENT_LENGTH'] ?? null;
    if ($length !== null && (!sk_is_ascii_digits((string)$length) || (int)$length > (int)$limit)) {
        http_response_code(413);
        exit('Payload Too Large');
    }
    $raw = file_get_contents('php://input', false, null, 0, (int)$limit + 1);
    $body = is_string($raw) ? $raw : '';
    if (strlen($body) > (int)$limit) {
        http_response_code(413);
        exit('Payload Too Large');
    }
    return $body;
}
}
if (!function_exists('sk_check_action_origin')) {
function sk_check_action_origin(): void {
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if (in_array($method, ['GET', 'HEAD', 'OPTIONS'], true)) return;
    $expected = sk_request_origin_strict();
    if ($expected === null) {
        http_response_code(400);
        exit('Invalid request origin configuration');
    }
    $origin = $_SERVER['HTTP_ORIGIN'] ?? null;
    $allowMissing = $origin === null && getenv('SK_ALLOW_MISSING_ORIGIN') === '1';
    if (!$allowMissing && ($origin === null || sk_normalize_origin($origin) !== $expected)) {
        http_response_code(403);
        exit('Cross-site form submissions are forbidden');
    }
}
}
if (!function_exists('sk_validate_action_origin')) {
function sk_validate_action_origin(): void {
    sk_check_action_origin();
    // Safe methods keep their previous behavior: no body read, no body-limit enforcement.
    if (!in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET', 'HEAD', 'OPTIONS'], true)) sk_read_limited_body();
}
}
`;
}
function getBridgeRuntime(inline = true) {
  return {
    "request.php": `<?php
declare(strict_types=1);
${getPhpRequestSecurity()}
function sk_init_page_runtime(): void {
// Runtime Hardening
if (!defined('SK_HARDENED')) {
	define('SK_HARDENED', 1);
	// 1. Output Buffering
	if (ob_get_level() === 0) ob_start();

	// 2. Error Output Policy
	ini_set('display_errors', '0');
	ini_set('log_errors', '1');
	ini_set('error_log', 'php://stderr');

	// 3. Capture warnings/notices
	set_error_handler(function($severity, $message, $file, $line) {
		if (!(error_reporting() & $severity)) {
			return false;
		}
		error_log("[php-warning] $message in $file:$line");
		return true;
	});
}
}
`,
    "data.php": getSharedDataPhp(),
    "action.php": getSharedActionPhp(),
    ...inline ? { "bootstrap.php": getSharedBootstrapPhp(), "footer.php": getSharedFooterPhp() } : {}
  };
}
function requestGuard(relToRoot) {
  return `require_once __DIR__ . '/${relToRoot}_runtime/request.php';
sk_validate_action_origin();`;
}
function getDataPhp(includes, base = "", relToRoot = "./", gaps = []) {
  return `<?php
declare(strict_types=1);
${requestGuard(relToRoot)}
sk_init_page_runtime();
require_once __DIR__ . '/${relToRoot}_runtime/compat.php';
if (!defined('SK_REL_TO_ROOT')) {
	define('SK_REL_TO_ROOT', '${relToRoot}');
}

if (!defined('SK_BASE_PATH')) {
	define('SK_BASE_PATH', getenv('SK_BASE_PATH') ?: '${base}');
}
if (!defined('SK_ROUTE_REGEX')) {
	define('SK_ROUTE_REGEX', 'PLACEHOLDER_ROUTE_REGEX');
}
if (!defined('SK_ROUTE_PARAM_MAP')) {
	define('SK_ROUTE_PARAM_MAP', PLACEHOLDER_ROUTE_PARAM_MAP);
}

${includes.join(`
`)}

if (!defined('SK_PAGE_APP_ID')) define('SK_PAGE_APP_ID', 'PLACEHOLDER_APP_ID');
if (isset($skPageDirectory) || basename($_SERVER['SCRIPT_FILENAME']) === '__data.php') {
	$skPageTemplate = 'PLACEHOLDER_TEMPLATE_B64';
	$skPageLoads = PLACEHOLDER_LOAD_FNS;
	$skPageRoute = PLACEHOLDER_ROUTE_ID;
	$skPageMode = PLACEHOLDER_INLINE_MODE;${gaps.length ? `
	$skPageGaps = [${gaps.join(", ")}];` : ""}
}
require_once __DIR__ . '/${relToRoot}_runtime/data.php';
`;
}
function getSharedDataPhp() {
  return `<?php
declare(strict_types=1);
if (!defined('SK_PAGE_APP_ID')) { http_response_code(404); exit; }
if (!function_exists('sk_json_encode')) {
function sk_json_encode($value): string {
	$json = json_encode(
		$value,
		JSON_UNESCAPED_SLASHES
			| JSON_UNESCAPED_UNICODE
			| JSON_HEX_TAG
			| JSON_HEX_AMP
			| JSON_HEX_APOS
			| JSON_HEX_QUOT
	);
	return $json === false ? 'null' : $json;
}
}

if (!class_exists('SK_URLSearchParams')) {
final class SK_URLSearchParams {
	private array $pairs = [];

	public function __construct(string $queryString) {
		$qs = ltrim($queryString, '?');
		if ($qs === '') return;
		foreach (explode('&', $qs) as $part) {
			if ($part === '') continue;
			$kv = explode('=', $part, 2);
			$key = urldecode($kv[0]);
			$val = urldecode($kv[1] ?? '');
			if (!array_key_exists($key, $this->pairs)) $this->pairs[$key] = [];
			$this->pairs[$key][] = $val;
		}
	}

	public function get(string $key): ?string {
		$vals = $this->pairs[$key] ?? null;
		if (!$vals) return null;
		return $vals[0] ?? null;
	}

	public function has(string $key): bool {
		return array_key_exists($key, $this->pairs);
	}

	public function __get(string $key): ?string {
		return $this->get($key);
	}

	public function __isset(string $key): bool {
		return $this->has($key);
	}

	public function all(string $key): array {
		return $this->pairs[$key] ?? [];
	}

	public function toString(): string {
		$out = [];
		foreach ($this->pairs as $k => $vals) {
			foreach ($vals as $v) {
				$out[] = rawurlencode($k) . '=' . rawurlencode($v);
			}
		}
		return implode('&', $out);
	}
}
}

if (!class_exists('__SK_Deferred')) {
final class __SK_Deferred {
	public $fn;
	public function __construct($fn) {
		$this->fn = $fn;
	}
}
}
if (!class_exists('__SK_Deferred_Placeholder')) {
final class __SK_Deferred_Placeholder {
	public int $id;
	public function __construct(int $id) {
		$this->id = $id;
	}
}
}

if (!function_exists('sk_defer')) {
function sk_defer(callable $fn): __SK_Deferred { return new __SK_Deferred($fn); }
}


if (!function_exists('sk_assert_jsonable')) {
function sk_assert_jsonable($value, string $path = '', int $depth = 0): void {
	if ($depth > 256) {
		throw new RuntimeException("Possible cyclic or too-deep JSON value at $path");
	}
	if ($value instanceof __SK_Deferred || $value instanceof __SK_Deferred_Placeholder) return;
	if (is_null($value) || is_bool($value) || is_int($value) || is_string($value)) return;
	if (is_float($value)) {
		if (is_nan($value) || is_infinite($value)) {
			throw new RuntimeException("Non-JSON float at $path");
		}
		return;
	}
	if (is_array($value)) {
		foreach ($value as $k => $v) {
			$next = $path === '' ? (string)$k : ($path . '.' . (string)$k);
			sk_assert_jsonable($v, $next, $depth + 1);
		}
		return;
	}
	if (is_object($value)) {
		if ($value instanceof JsonSerializable) {
			sk_assert_jsonable($value->jsonSerialize(), $path, $depth + 1);
			return;
		}
		throw new RuntimeException("Non-JSON object at $path");
	}
	if (is_resource($value)) throw new RuntimeException("Non-JSON resource at $path");
	throw new RuntimeException("Non-JSON value at $path");
}
}

if (!function_exists('sk_recursive_resolve')) {
function sk_recursive_resolve($data, ?array &$deferreds = null) {
	if ($data instanceof __SK_Deferred) {
		if ($deferreds !== null) {
			$id = count($deferreds) + 1;
			$deferreds[$id] = $data;
			return new __SK_Deferred_Placeholder($id);
		}
		$fn = $data->fn;
		return sk_recursive_resolve($fn(), $deferreds);
	}
	if (is_array($data)) {
		foreach ($data as $k => $v) {
			$data[$k] = sk_recursive_resolve($v, $deferreds);
		}
	}
	return $data;
}
}

/**
 * Locates the "nodes" array within the template payload.
 * Supports:
 *   A) { "type":"data", "nodes":[ ... ] }
 *   B) devalue-like: [ { "type":1, "nodes":2 }, ..., <nodes at index 2>, ... ]
 */
if (!function_exists('sk_get_nodes_ref')) {
function sk_get_nodes_ref(array &$payload): array {
	// A) associative with nodes
	if (array_key_exists('nodes', $payload) && is_array($payload['nodes'])) {
		return ['kind' => 'assoc', 'key' => 'nodes'];
	}

	// B) packed array with header object at 0
	if (isset($payload[0]) && is_array($payload[0]) && array_key_exists('nodes', $payload[0]) && is_int($payload[0]['nodes'])) {
		$idx = $payload[0]['nodes'];
		if (isset($payload[$idx]) && is_array($payload[$idx])) {
			return ['kind' => 'index', 'idx' => $idx];
		}
	}

	// fallback: treat as already nodes
	return ['kind' => 'self'];
}
}

if (!function_exists('sk_serialize')) {
function sk_serialize($value): array {
	$flattened = [];
	$map = [];
	$object_stack = [];

	$add_primitive = function($val) use (&$flattened, &$map) {
		$key = is_string($val)
			? 's_'.$val
			: (is_int($val)
				? 'i_'.$val
				: (is_float($val) ? 'f_'.$val : json_encode($val)));
		if (array_key_exists($key, $map)) {
			return $map[$key];
		}

		$flattened[] = $val;
		$idx = count($flattened) - 1;
		$map[$key] = $idx;
		return $idx;
	};

	// Recursive closure to flatten the structure.
	// Composite identity is intentionally not deduped into shared references; this keeps output
	// devalue-compatible enough for SvelteKit hydration while avoiding incorrect identity claims.
	$fn = function($val, int $depth = 0) use (&$flattened, &$map, &$object_stack, &$fn, $add_primitive) {
		if ($depth > 256) {
			throw new RuntimeException('Cannot serialize cyclic or too-deep data structure');
		}

		// Primitives
		if (is_string($val) || is_int($val) || is_float($val) || is_bool($val) || is_null($val)) {
			return $add_primitive($val);
		}

		if ($val instanceof __SK_Deferred_Placeholder) {
			$id_idx = $add_primitive($val->id);
			$flattened[] = ["Promise", $id_idx];
			return count($flattened) - 1;
		}

		if (!is_array($val) && !is_object($val)) {
			throw new RuntimeException('Cannot serialize unsupported value type');
		}

		if (is_object($val)) {
			$oid = spl_object_id($val);
			if (isset($object_stack[$oid])) {
				throw new RuntimeException('Cannot serialize cyclic object graph');
			}
			$object_stack[$oid] = true;
		}

		// Arrays / Objects
		// Detect if it's a list (array) or object (associative)
		$is_list = is_array($val) && array_is_list($val);
		$flattened[] = $is_list ? [] : (object)[];
		$idx = count($flattened) - 1;
		$map['o_'.$idx] = $idx;

		foreach ($val as $k => $v) {
			$vIdx = $fn($v, $depth + 1);
			if (is_array($flattened[$idx])) {
				$flattened[$idx][] = $vIdx;
			} else {
				$flattened[$idx]->{$k} = $vIdx;
			}
		}
		if (is_object($val)) {
			unset($object_stack[spl_object_id($val)]);
		}
		return $idx;
	};

	try {
		$fn($value);
		return $flattened;
	} finally {
		// Break the recursive closure's reference to its own tables, even on failure.
		$fn = null;
	}
}
}

/**
 * Unflattens a Devalue-serialized array back into a PHP structure (array/object).
 * This is used to provide hydrated data to the client in a format SvelteKit's start() accepts (objects).
 */
if (!function_exists('sk_unflatten')) {
function sk_unflatten(array $data) {
	if (empty($data)) return null;
	$memo = [];
	$costs = [];
	$heights = [];
	$visiting = [];
	$limit = 100000;
	$resolve = function($idx, int $depth = 0) use ($data, &$resolve, &$memo, &$costs, &$heights, &$visiting, $limit) {
		if (!is_int($idx) || $idx < 0 || !array_key_exists($idx, $data)) {
			throw new RuntimeException('Unsupported devalue reference or non-JSON sentinel in PHP hydration');
		}
		if ($depth > 256) throw new RuntimeException('PHP hydration data exceeds maximum depth 256');
		if (isset($visiting[$idx])) throw new RuntimeException('Cyclic devalue data is unsupported in PHP hydration');
		if (array_key_exists($idx, $memo)) {
			if ($depth + $heights[$idx] > 256) throw new RuntimeException('PHP hydration data exceeds maximum depth 256');
			return $memo[$idx];
		}
		$val = $data[$idx];
		if (!is_array($val) && !is_object($val)) {
			if (is_resource($val) || (is_float($val) && !is_finite($val))) {
				throw new RuntimeException('Non-JSON value is unsupported in PHP hydration');
			}
			$costs[$idx] = 1;
			$heights[$idx] = 0;
			return $memo[$idx] = $val;
		}
		$visiting[$idx] = true;
		if (is_array($val) && isset($val[0]) && is_string($val[0])) {
			if ($val[0] !== 'Promise' || count($val) !== 2) {
				throw new RuntimeException('Unsupported devalue tag in PHP JSON hydration: ' . $val[0]);
			}
			$id = $resolve($val[1], $depth + 1);
			if (!is_int($id) || $id < 1) throw new RuntimeException('Invalid deferred promise ID in PHP hydration');
			unset($visiting[$idx]);
			$costs[$idx] = 2;
			$heights[$idx] = 1;
			return $memo[$idx] = '%%%SK_DEFER_' . $id . '%%%';
		}
		if (is_object($val) && !($val instanceof stdClass)) {
			throw new RuntimeException('Non-JSON object is unsupported in PHP hydration');
		}
		$is_list = is_array($val) && array_is_list($val);
		$res = $is_list ? [] : (object)[];
		$cost = 1;
		$height = 0;
		foreach ($val as $key => $ref) {
			$child = $resolve($ref, $depth + 1);
			// JSON repeats shared subtrees. Bound that expanded size, not just table size.
			if ($cost > $limit - $costs[$ref]) throw new RuntimeException('PHP hydration data exceeds expanded node limit 100000');
			$cost += $costs[$ref];
			$height = max($height, 1 + $heights[$ref]);
			if ($is_list) $res[] = $child;
			else $res->{$key} = $child;
		}
		unset($visiting[$idx]);
		$costs[$idx] = $cost;
		$heights[$idx] = $height;
		return $memo[$idx] = $res;
	};

	// Devalue root is always at index 0
	try {
		return $resolve(0);
	} finally {
		$resolve = null;
	}
}
}

if (!function_exists('sk_set_node_data')) {
function sk_set_node_data(&$node, $server_data): void {
	if (!is_array($node)) {
		$node = [];
	}

	$node['type'] = 'data';

	sk_assert_jsonable($server_data);

	// SvelteKit expects data to be the serialized array (devalue format).
	// We use sk_serialize to produce a devalue-compatible flattened array.
	// We force array_values to ensure it's encoded as a JSON list, not an object.
	$encoded = sk_serialize($server_data);
	$node['data'] = array_values($encoded);

	$node['uses'] = $node['uses'] ?? (object)[];
	// Force uses to be an object if it's an empty array
	if (is_array($node['uses']) && count($node['uses']) === 0) {
		$node['uses'] = (object)[];
	}
}
}

if (!function_exists('sk_set_payload_form')) {
function sk_set_payload_form(&$payload, $form): void {
	if (is_array($payload) && isset($payload[0]) && is_array($payload[0])) {
		$payload[0]['form'] = $form;
		return;
	}

	if (is_array($payload)) {
		$payload['form'] = $form;
	}
}
}

if (!function_exists('sk_apply_loads')) {
function sk_apply_loads(string $routeid, array $loadFns, array &$payload, string $inline_mode, ?array &$deferreds = null): array {
	if (!$loadFns && !sk_debug_enabled()) return $payload;
	$base = [];
	$server_results = [];
	$next_chunk_id = 1;
	$params = sk_extract_params($_SERVER['REQUEST_URI'] ?? '', SK_BASE_PATH, SK_ROUTE_REGEX, SK_ROUTE_PARAM_MAP);

	// Loop through load functions (from root layout to leaf page)
	foreach ($loadFns as $i => $fn) {
		if (!function_exists($fn)) {
			continue;
		}

		// Prepare URL object to match dev environment
		$qs = $_SERVER['QUERY_STRING'] ?? '';
		$searchParams = new SK_URLSearchParams($qs);
		sk_debug_log("DEBUG: sk_apply_loads - route: $routeid, fn: $fn, qs: $qs");

		// Execute the load function
		// Pass $base (merged parent data) as 'parentdata' if needed, though SvelteKit usually
		// passes a parent() function. For this simple adapter, we simulate parent merging
		// by accumulating data in $base.
		$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
		$locals = &sk_locals();

		try {
			$res = $fn([
				'params' => $params,
				'url' => (object)[
					'searchParams' => $searchParams,
					'pathname' => $_SERVER['REQUEST_URI'] ?? ''
				],
				'request' => (object)[
					'method' => $method,
					'headers' => (object)[
						'cookie' => $_SERVER['HTTP_COOKIE'] ?? ''
					]
				],
				'cookies' => new SK_Cookies($_COOKIE),
				'route' => (object)[
					'id' => $routeid
				],
				'parent' => function() use (&$base) {
					return $base;
				},
				'locals' => &$locals,
				'depends' => function(...$deps) {
					return null;
				},
				'fetch' => function($input, $init = []) {
					return sk_fetch($input, $init ?? []);
				},
				'routeid' => $routeid,
				'parentdata' => $base,
				'method' => $method,
				'query' => $_GET,
				'server' => $_SERVER
			]);
		} catch (SK_Redirect $e) {
			header('Location: ' . $e->location, true, $e->status);
			exit;
		} catch (SK_Error $e) {
			http_response_code($e->status);
			echo sk_json_encode(['error' => $e->body]);
			exit;
		}

		// Merge result into base for next level
		if (is_array($res)) {
			$res = sk_recursive_resolve($res, $deferreds);
			$base = array_merge($base, $res);
			$server_results[$i] = $res;
		} else {
			// Handle non-array results? (e.g. redirect/error usually throw)
			$res = sk_recursive_resolve($res, $deferreds);
			$server_results[$i] = $res;
		}
	}

    sk_debug_log("DEBUG: server_results=" . json_encode($server_results));

	// Update the payload with server results
	$ref = sk_get_nodes_ref($payload);

	// Helper to access nodes array by reference
	$nodes = [];
	if ($ref['kind'] === 'assoc') {
		$nodes = &$payload[$ref['key']];
	} else if ($ref['kind'] === 'index') {
		$nodes = &$payload[$ref['idx']];
	} else {
		$nodes = &$payload;
	}

	foreach ($server_results as $i => $data) {
		// Map load index to node index
		// $i is string (key from loadFns)
		$nodeIdx = $i;

		if (array_key_exists($nodeIdx, $nodes)) {
			sk_set_node_data($nodes[$nodeIdx], $data);
		}
	}

	// Inline Mode: return full payload (no streaming needed for now)
	return $payload;
}
}

// Kit metadata uses associative arrays. Only devalue tables retain JSON object identity.
if (!function_exists('sk_template_metadata')) {
function sk_template_metadata($value) {
	if (!is_object($value) && !is_array($value)) return $value;
	$fields = (array)$value;
	foreach ($fields as $key => $field) {
		if (is_object($field) || is_array($field)) $fields[$key] = sk_template_metadata($field);
	}
	return $fields;
}
}

if (!function_exists('sk_decode_template_payload')) {
function sk_decode_template_payload(string $templateJson): array {
	// Decode once. Leave the large, typed data arrays untouched while converting
	// just the envelope, node records and metadata to the shapes expected by PHP.
	$decoded = json_decode($templateJson);
	if (!is_array($decoded) && !is_object($decoded)) {
		// PHP only permits keys starting with NUL in associative mode.
		if (json_last_error() === JSON_ERROR_INVALID_PROPERTY_NAME) return json_decode($templateJson, true) ?? [];
		return [];
	}
	$payload = (array)$decoded;
	unset($decoded);
	if (isset($payload[0]) && is_object($payload[0])) $payload[0] = (array)$payload[0];
	$templateRef = sk_get_nodes_ref($payload);
	if ($templateRef['kind'] === 'self') {
		$templateNodes = &$payload;
	} else {
		$index = $templateRef['key'] ?? $templateRef['idx'];
		foreach ($payload as $key => $field) {
			if ($key !== $index && (is_object($field) || is_array($field))) $payload[$key] = sk_template_metadata($field);
		}
		unset($field);
		$templateNodes = &$payload[$index];
	}
	foreach ($templateNodes as &$node) {
		if (!is_object($node) && !is_array($node)) continue;
		$node = (array)$node;
		foreach ($node as $key => $field) {
			if ($key === 'data' && is_array($field)) continue;
			if (is_object($field) || is_array($field)) $node[$key] = sk_template_metadata($field);
		}
	}
	unset($node);
	return $payload;
}
}

if (!function_exists('sk_build_embed_data')) {
function sk_build_embed_data(string $routeid, array $loadFns, string $templateJson, string $inline_mode, bool $streaming = false, array $gaps = []): array {
	$payload = sk_decode_template_payload($templateJson);
	if (!$payload) return ['[]', []];

	$deferreds = $streaming ? [] : null;
	$finalPayload = sk_apply_loads($routeid, $loadFns, $payload, $inline_mode, $deferreds);
	unset($payload);
	if (array_key_exists('__SK_ACTION_RESULT', $GLOBALS)) {
		sk_set_payload_form($finalPayload, $GLOBALS['__SK_ACTION_RESULT']);
	}

	// Extract nodes to generate the hydration array
	$ref = sk_get_nodes_ref($finalPayload);
	$nodes = [];
	if ($ref['kind'] === 'assoc') {
		$nodes = &$finalPayload[$ref['key']];
	} elseif ($ref['kind'] === 'index') {
		$nodes = &$finalPayload[$ref['idx']];
	} else {
		$nodes = &$finalPayload;
	}
	// Kit lists positions without a layout in __data.json, but not in the page's own data.
	if ($gaps) $nodes = array_values(array_diff_key($nodes, array_flip($gaps)));
	// Inline hydration receives decoded values; only __data navigation receives wire tables.
	foreach ($nodes as &$node) {
		if (is_array($node) && ($node['type'] ?? '') === 'data' && is_array($node['data'] ?? null)) {
			$node['data'] = sk_unflatten($node['data']);
		} elseif (is_array($node) && ($node['type'] ?? '') === 'data' && is_int($node['data'] ?? null) && $node['data'] < 0) {
			throw new RuntimeException('Unsupported non-JSON devalue sentinel in PHP hydration');
		}
	}
	unset($node);

	$outputPayload = $finalPayload;

	// If inline_mode is 'nodes', we want the parallel array of data objects
	// SvelteKit hydration expects [ data_0, data_1, ... ] matching node_ids
	// The nodes use { type: 'data', data: { ...decoded values }, uses: ... } here.
	if ($inline_mode === 'nodes' || $inline_mode === 'unknown') {
		$outputPayload = $nodes;
	}

	$json = sk_json_encode($outputPayload);
	// Debug dumps are opt-in and go only to an operator-chosen file (SK_DEBUG_PAYLOAD_FILE, outside the document root).
	$debugPayloadFile = getenv('SK_DEBUG_PAYLOAD_FILE');
	if (sk_debug_enabled() && is_string($debugPayloadFile) && $debugPayloadFile !== '') {
		file_put_contents($debugPayloadFile, $json . "
", FILE_APPEND);
	}

	// Replace deferred placeholders with JS calls
	if ($streaming && $deferreds) {
		// We need to be careful not to replace things inside strings that look like our marker,
		// but our marker is very specific.
		// The marker is "%%%SK_DEFER_ID%%%" (quoted in JSON).
		// We want to replace "%%%SK_DEFER_ID%%%" with the page app ID and .defer(ID).
		// Note the lack of quotes in the replacement.

		$json = preg_replace_callback('/"%%%SK_DEFER_(\\d+)%%%"/', function($matches) {
			$id = (int)$matches[1];
			// sk_recursive_resolve uses 1-based IDs to match SvelteKit chunk ids.
			return SK_PAGE_APP_ID . ".defer($id)";
		}, $json);
	}

	return [$json, $deferreds];
}
}

// Main execution if called directly (client navigation)
if (basename($_SERVER['SCRIPT_FILENAME']) === '__data.php') {
	header('Content-Type: application/json; charset=utf-8');

    // Intercept redirects to ensure they point to __data.json
    // This fixes the issue where SvelteKit client navigation receives HTML instead of JSON
    // when a load function redirects to a page URL.
    register_shutdown_function(function() {
        if (headers_sent()) return;

        $headers = headers_list();
        foreach ($headers as $h) {
            // Case-insensitive check for Location header
            if (stripos($h, 'Location:') === 0) {
                $location = trim(substr($h, 9));

                // If redirecting to a page (not already __data.json)
                if (strpos($location, '__data.json') === false) {
                    // Only rewrite local paths (starting with /)
                    // This covers most SvelteKit redirects.
                    if (strpos($location, '/') === 0) {
                         $parts = parse_url($location);
                         $path = $parts['path'] ?? '';

                         // Append /__data.json
                         // SvelteKit normalization usually strips trailing slash, but we are appending a file.
                         // /foo -> /foo/__data.json
                         // /foo/ -> /foo/__data.json
                         $newPath = rtrim($path, '/') . '/__data.json';
						 if (SK_BASE_PATH !== '' && strpos($newPath, SK_BASE_PATH . '/') !== 0 && $newPath !== SK_BASE_PATH) {
							 $newPath = SK_BASE_PATH . $newPath;
						 }

                         $newLocation = $newPath;
                         if (isset($parts['query'])) $newLocation .= '?' . $parts['query'];
                         if (isset($parts['fragment'])) $newLocation .= '#' . $parts['fragment'];

                         // Replace the Location header
                         header("Location: $newLocation", true);
                    }
                }
            }
        }
	});

	// Execute loads
	$templateJson = base64_decode($skPageTemplate);
	$payload = sk_decode_template_payload(is_string($templateJson) ? $templateJson : '');
	$loadFns = $skPageLoads;
	$routeId = $skPageRoute;
	$inlineMode = $skPageMode;

	// Blocking mode for client navigation
	sk_debug_log("DEBUG: __data.php processing request for $routeId");
	$finalPayload = sk_apply_loads($routeId, $loadFns, $payload, $inlineMode);
	$json = sk_json_encode($finalPayload);

	header('Content-Length: ' . strlen($json));

	if ($_SERVER['REQUEST_METHOD'] !== 'HEAD') {
		echo $json;
	}
	sk_debug_log("DEBUG: __data.php response sent");
}
`;
}
function getMissingActionPhp(relToRoot = "./") {
  return `<?php
$skMissingActionDirectory = __DIR__;
require __DIR__ . '/${relToRoot}_runtime/action.php';
`;
}
function getActionPhp(includes, routeId, pagePrefix, relToRoot = "./") {
  return `<?php
declare(strict_types=1);
${requestGuard(relToRoot)}
require_once __DIR__ . '/${relToRoot}_runtime/compat.php';
${includes.join(`
`)}
require_once __DIR__ . '/__data.php';
$skActionPrefix = ${phpArrayString(pagePrefix ?? "")};
$skActionRoute = ${phpArrayString(routeId)};
require __DIR__ . '/${relToRoot}_runtime/action.php';
`;
}
function getSharedActionPhp() {
  return `<?php
declare(strict_types=1);
if (isset($skMissingActionDirectory)) {
    if (in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET','HEAD','OPTIONS'], true)) {
        http_response_code(405);
        exit('Method Not Allowed');
    }
    // This import also validates Origin and enforces the request size limit.
    require_once $skMissingActionDirectory . '/__data.php';
    $skActionPrefix = '';
    $skActionRoute = '';
}
if (!isset($skActionPrefix, $skActionRoute)) { http_response_code(404); exit; }
// Helper for SvelteKit fail()
if (!function_exists('sk_fail')) {
function sk_fail(int $status, $data): array {
	return ['type' => 'failure', 'status' => $status, 'data' => $data];
}
}

if (!function_exists('sk_action_serialize')) {
function sk_action_serialize($value): string {
	if (!is_array($value) || !isset($value['type'])) {
		$value = ['type' => 'success', 'data' => $value];
	}
	if ($value['type'] === 'success' || $value['type'] === 'failure') {
		$value['status'] = (int)($value['status'] ?? ($value['type'] === 'failure' ? 400 : 200));
		$value['location'] = sk_action_location();
		http_response_code($value['status']);
		if (array_key_exists('data', $value)) {
			// Kit deserializes a JSON object whose data field alone is devalue encoded.
			$value['data'] = sk_json_encode(array_values(sk_serialize($value['data'])));
		}
	}
	if ($value['type'] === 'error') {
		$error = $value['error'] ?? [];
		if (is_object($error)) $error = get_object_vars($error);
		if (is_string($error)) $error = ['message' => $error];
		if (!is_array($error)) $error = [];
		$status = (int)($value['status'] ?? $error['status'] ?? 500);
		if ($status < 400 || $status > 599) $status = 500;
		$error['status'] = $status;
		if (!isset($error['message']) || !is_string($error['message'])) $error['message'] = 'Internal Server Error';
		$value['error'] = $error;
		$value['status'] = $status;
		$value['location'] = sk_action_location();
		http_response_code($status);
	}
	return sk_json_encode($value);
}
}

if (!function_exists('sk_action_location')) {
function sk_action_location(): string {
	$uri = explode('?', (string)($_SERVER['REQUEST_URI'] ?? '/'), 2);
	$pathname = preg_replace('~/__action(?:[.]php)?$~', '', $uri[0]) ?: '/';
	if (!str_starts_with($pathname, '/')) $pathname = '/' . $pathname;
	// Match Kit 3: leading double slashes must not become a protocol-relative URL.
	if (str_starts_with($pathname, '//')) $pathname = '/.' . $pathname;
	$query = [];
	$actionKey = null;
	foreach (explode('&', $uri[1] ?? '') as $part) {
		$key = urldecode(explode('=', $part, 2)[0]);
		if ($actionKey === null && str_starts_with($key, '/')) $actionKey = $key;
		// URLSearchParams.delete removes every occurrence of the selected decoded key.
		if ($key === $actionKey) continue;
		if ($part !== '') $query[] = $part;
	}
	return $pathname . ($query ? '?' . implode('&', $query) : '');
}
}

if (!function_exists('sk_action_content_type')) {
function sk_action_content_type(): string {
	$raw = $_SERVER['CONTENT_TYPE'] ?? $_SERVER['HTTP_CONTENT_TYPE'] ?? '';
	$parts = explode(';', (string)$raw, 2);
	return strtolower(trim($parts[0]));
}
}

if (!function_exists('sk_action_raw_body')) {
function sk_action_raw_body(): string {
	return sk_read_limited_body();
}
}

if (!function_exists('sk_action_parse_body')) {
function sk_action_parse_body() {
	$contentType = sk_action_content_type();

	if ($contentType === 'application/json' || str_ends_with($contentType, '+json')) {
		$decoded = json_decode(sk_action_raw_body(), true);
		return json_last_error() === JSON_ERROR_NONE ? $decoded : null;
	}

	if ($contentType === 'application/x-www-form-urlencoded' && empty($_POST)) {
		$parsed = [];
		parse_str(sk_action_raw_body(), $parsed);
		return $parsed;
	}

	if (!empty($_POST)) return $_POST;

	$raw = sk_action_raw_body();
	return $raw === '' ? [] : ['_body' => $raw];
}
}

if (!function_exists('sk_action_form_data')) {
function sk_action_form_data(): array {
	$parsed = sk_action_parse_body();
	$form = is_array($parsed) ? $parsed : ['_body' => $parsed];
	return array_merge($form, $_FILES);
}
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
	http_response_code(405);
	exit('Method Not Allowed');
}

// 1. Determine Action Name
// SvelteKit passes action name in query string usually ?/actionName
// Or default action if ?/
$actionName = 'default';
foreach($_GET as $key => $val) {
	if (str_starts_with($key, '/')) {
		$name = substr($key, 1);
		$actionName = $name === '' ? 'default' : $name;
		break;
	}
}

// 2. Call the action
$isEnhanced = (($_SERVER['HTTP_X_SVELTEKIT_ACTION'] ?? '') === 'true');
$pagePrefix = $skActionPrefix;
$fnName = $pagePrefix . '_action_' . $actionName;

if (!function_exists($fnName)) {
	http_response_code(404);
	header('Content-Type: application/json; charset=utf-8');
	$error = ['type' => 'error', 'error' => ['message' => 'Action not found']];
	echo $isEnhanced ? sk_action_serialize($error + ['status' => 404]) : sk_json_encode($error);
	exit;
}

// 3. Execute
// PHP populates $_POST only for form-urlencoded and multipart bodies.
// Fall back to php://input so JSON/raw action posts do not silently become empty input.

try {
	$params = sk_extract_params($_SERVER['REQUEST_URI'] ?? '', SK_BASE_PATH, SK_ROUTE_REGEX, SK_ROUTE_PARAM_MAP);
	$method = $_SERVER['REQUEST_METHOD'] ?? 'POST';
	$locals = &sk_locals();
	$actionBody = sk_action_parse_body();
	$actionFormData = sk_action_form_data();

	$result = $fnName([
		'request' => (object)[
			'method' => $method,
			'formData' => function () {
				return sk_action_form_data();
			},
			'body' => $actionBody,
			'rawBody' => sk_action_raw_body(),
			'json' => function () {
				return json_decode(sk_action_raw_body(), true);
			},
			'text' => function () {
				return sk_action_raw_body();
			}
		],
		'url' => (object)[
			'searchParams' => new SK_URLSearchParams($_SERVER['QUERY_STRING'] ?? ''),
			'pathname' => parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH)
		],
		'params' => $params,
		'route' => (object)[
			'id' => $skActionRoute
		],
		'locals' => &$locals,
		'depends' => function(...$deps) {
			return null;
		},
		'fetch' => function($input, $init = []) {
			return sk_fetch($input, $init ?? []);
		},
		'cookies' => new SK_Cookies($_COOKIE),
		'post' => is_array($actionBody) ? $actionBody : ['_body' => $actionBody],
		'body' => $actionBody,
		'rawBody' => sk_action_raw_body(),
		'formData' => $actionFormData,
		'files' => $_FILES
    ]);

	// 4. Return result
	// SvelteKit actions return { type: 'success'|'failure'|'redirect'|'error', data: ... }
	// We assume the PHP code returns an array/object matching this.

	if ($isEnhanced) {
		header('Content-Type: application/json; charset=utf-8');
		echo sk_action_serialize($result);
		exit;
	}

	$accept = $_SERVER['HTTP_ACCEPT'] ?? '';
	$expectsJson = strpos($accept, 'application/json') !== false;

	if (isset($result['type']) && $result['type'] === 'redirect') {
		if ($expectsJson) {
			header('Content-Type: application/json; charset=utf-8');
			echo sk_json_encode($result);
			exit;
		}

		header('Location: '.$result['location']);
		http_response_code($result['status'] ?? 303);
		exit;
	}

	if ($expectsJson) {
		header('Content-Type: application/json; charset=utf-8');
		echo sk_json_encode($result);
		exit;
	}

	if (isset($result['type']) && $result['type'] === 'failure') {
		http_response_code($result['status'] ?? 400);
		$GLOBALS['__SK_ACTION_RESULT'] = $result['data'] ?? null;
		return;
	}

	if (isset($result['type']) && $result['type'] === 'error') {
		http_response_code($result['status'] ?? 500);
		$GLOBALS['__SK_ACTION_RESULT'] = $result['error'] ?? null;
		return;
	}

	if (isset($result['type']) && $result['type'] === 'success') {
		$GLOBALS['__SK_ACTION_RESULT'] = $result['data'] ?? null;
		return;
	}

	if (is_array($result)) {
		$GLOBALS['__SK_ACTION_RESULT'] = $result;
		return;
	}

	http_response_code(500);

} catch (SK_Redirect $e) {
	if (!$isEnhanced) {
		header('Location: ' . $e->location, true, $e->status);
		exit;
	}
	header('Content-Type: application/json; charset=utf-8');
	echo sk_json_encode(['type' => 'redirect', 'location' => $e->location, 'status' => $e->status]);
	exit;
} catch (SK_Error $e) {
	http_response_code($e->status);
	if ($isEnhanced) {
		header('Content-Type: application/json; charset=utf-8');
		echo sk_action_serialize(['type' => 'error', 'error' => $e->body, 'status' => $e->status]);
		exit;
	}
	$GLOBALS['__SK_ACTION_RESULT'] = $e->body;
	return;
} catch (Throwable $e) {
	http_response_code(500);
	error_log('[sveltekit-php] action error: ' . $e->getMessage());
	header('Content-Type: application/json; charset=utf-8');
	$error = ['type' => 'error', 'error' => ['message' => 'Internal Server Error'], 'status' => 500];
	echo $isEnhanced ? sk_action_serialize($error) : sk_json_encode($error);
	exit;
}
`;
}
function getBootstrapPhp(requirePrefix = "", relToRoot = "./", load = "require_once $skPageDirectory . '/__data.php';", inline = null, layoutFile) {
  const runtime = `$skPageDirectory = __DIR__ . '${requirePrefix}';
${load}
require __DIR__ . '/${relToRoot}_runtime/bootstrap.php';`;
  if (inline === null)
    return `<?php
${runtime}
?>`;
  const literal = inline.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
  if (layoutFile && !/^layout-[0-9a-f]{24}\.php$/.test(layoutFile))
    throw new Error("Invalid shared layout filename");
  const prefix = layoutFile ? `if (!defined('SK_PAGE_ENTRY')) define('SK_PAGE_ENTRY', true);
    $dataPayload = (require __DIR__ . '/${relToRoot}_runtime/${layoutFile}')[0] . ` : "$dataPayload = ";
  return `<?php
if (in_array($_SERVER['REQUEST_METHOD'] ?? '', ['GET','HEAD'], true) &&
    getenv('SK_DEBUG') === false && getenv('ADAPTER_DEBUG') === false) {
    ${prefix}'${literal}';
} else {
${runtime}
}
?>`;
}
function getSharedBootstrapPhp() {
  return `<?php
if (!defined('SK_PAGE_APP_ID') || !isset($skPageDirectory, $skPageTemplate)) { http_response_code(404); exit; }
ini_set('output_buffering', '0');
ini_set('zlib.output_compression', '0');
ini_set('implicit_flush', '1');
while (ob_get_level()) ob_end_flush();

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    require $skPageDirectory . '/__action.php';
} elseif (!in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET','HEAD'], true)) {
    http_response_code(405);
    header('Allow: GET, HEAD');
    exit('Method Not Allowed');
}
$routeId = $skPageRoute;
$loadFns = $skPageLoads;
$templateJson = base64_decode($skPageTemplate);
$inlineMode = $skPageMode;
// Build data with streaming support
list($data, $sk_deferreds) = sk_build_embed_data($routeId, $loadFns, $templateJson, $inlineMode, true, $skPageGaps ?? []);

$dataPayload = $data;
sk_debug_log("DEBUG: dataPayload=" . substr($dataPayload, 0, 500));

?>`;
}
function getFooterPhp(relToRoot = "./") {
  return `<?php if (!empty($sk_deferreds)) require __DIR__ . '/${relToRoot}_runtime/footer.php'; ?>`;
}
function getSharedFooterPhp() {
  return `<?php
if (!defined('SK_PAGE_APP_ID') || !isset($skPageDirectory)) { http_response_code(404); exit; }
// Footer to handle streaming
// Flush HTML
while (ob_get_level()) ob_end_flush();
flush();

sk_debug_log("DEBUG: Footer running. deferreds count: " . (isset($sk_deferreds) ? count($sk_deferreds) : '0'));

if (!empty($sk_deferreds)) {
	foreach($sk_deferreds as $id => $deferred) {
		$fn = $deferred -> fn;
		// Resolve
		// We use sk_recursive_resolve to resolve the deferred value (blocking for this chunk)
		$data = sk_recursive_resolve($fn());

		// Serialize
		// TODO: Support full Devalue serialization for deferreds (requires client-side unflattening)
		// For now, we use simple JSON encoding to avoid the need for unflattening on the client.
		$serialized = sk_json_encode($data);

		echo '<script>if(typeof '.SK_PAGE_APP_ID.' !== "undefined") { '.SK_PAGE_APP_ID.'.resolve('.$id. ', () => ['.$serialized.', null]); } else { globalThis.console.error("App ID undefined: '.SK_PAGE_APP_ID.'"); }</script>';
		flush();
	}
}
?>`;
}
function getMinimalBootstrapPhp(requirePrefix = "", relToRoot = "./") {
  return `<?php
if (!in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET','HEAD','OPTIONS'], true)) {
	${requestGuard(relToRoot)}
}
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST' && file_exists(__DIR__ . '${requirePrefix}/__action.php')) {
    require __DIR__ . '${requirePrefix}/__action.php';
} elseif (!in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET','HEAD'], true)) {
    http_response_code(405);
    header('Allow: GET, HEAD');
    exit('Method Not Allowed');
}
?>
`;
}
function getApiPhp(includes, prefix, base, routeRegex, routeParamMapPhp, compatRel = "./_runtime/compat.php", relToRoot = compatRel.replace(/_runtime\/compat\.php$/, "")) {
  return `<?php
/**
 * Generated by sveltekit-php
 * - Handles API endpoints (+server.php)
 */
declare(strict_types=1);

require_once __DIR__ . '/${compatRel}';

if (!defined('SK_REL_TO_ROOT')) {
	define('SK_REL_TO_ROOT', '${relToRoot}');
}

// Allow env override for base path
define('SK_BASE_PATH', getenv('SK_BASE_PATH') ?: '${base}');
const SK_ROUTE_REGEX = '${routeRegex}';
const SK_ROUTE_PARAM_MAP = ${routeParamMapPhp};

${includes.join(`
`)}

const SK_API_PREFIX = ${phpArrayString(prefix)};
require __DIR__ . '/${relToRoot}_runtime/api.php';
`;
}
function getSharedApiPhp() {
  return `<?php
declare(strict_types=1);
if (!defined('SK_API_PREFIX')) { http_response_code(404); exit; }
if (!function_exists('sk_json_encode')) {
function sk_json_encode($value): string {
	$json = json_encode(
		$value,
		JSON_UNESCAPED_SLASHES
			| JSON_UNESCAPED_UNICODE
			| JSON_HEX_TAG
			| JSON_HEX_AMP
			| JSON_HEX_APOS
			| JSON_HEX_QUOT
	);
	return $json === false ? 'null' : $json;
}
}

if (!class_exists('SK_URLSearchParams')) {
final class SK_URLSearchParams {
	private array $pairs = [];

	public function __construct(string $queryString) {
		$qs = ltrim($queryString, '?');
		if ($qs === '') return;
		foreach (explode('&', $qs) as $part) {
			if ($part === '') continue;
			$kv = explode('=', $part, 2);
			$key = urldecode($kv[0]);
			$val = urldecode($kv[1] ?? '');
			if (!array_key_exists($key, $this->pairs)) $this->pairs[$key] = [];
			$this->pairs[$key][] = $val;
		}
	}

	public function get(string $key): ?string {
		$vals = $this->pairs[$key] ?? null;
		if (!$vals) return null;
		return $vals[0] ?? null;
	}

	public function has(string $key): bool {
		return array_key_exists($key, $this->pairs);
	}

	public function __get(string $key): ?string {
		return $this->get($key);
	}

	public function __isset(string $key): bool {
		return $this->has($key);
	}

	public function all(string $key): array {
		return $this->pairs[$key] ?? [];
	}

	public function toString(): string {
		$out = [];
		foreach ($this->pairs as $k => $vals) {
			foreach ($vals as $v) {
				$out[] = rawurlencode($k) . '=' . rawurlencode($v);
			}
		}
		return implode('&', $out);
	}
}
}

if (!function_exists('sk_extract_params')) {
function sk_extract_params(string $request_uri, string $base, string $regex, array $map): array {
	$path = parse_url($request_uri, PHP_URL_PATH) ?? '';
	if ($base !== '' && str_starts_with($path, $base)) {
		$path = substr($path, strlen($base));
		if ($path === '') $path = '/';
	}
	// A page's data and action addresses carry the same parameters as the page.
	$path = preg_replace('~/(?:__data\\.json|__action)$~', '', $path);
	if ($path !== '/' && str_ends_with($path, '/')) $path = rtrim($path, '/');
	if ($path === '') $path = '/';

	$m = [];
	if (!preg_match($regex, $path, $m)) return [];

	$params = [];
	foreach ($map as $idx => $name) {
		$i = (int)$idx;
		if (!isset($m[$i])) continue;
		if ($m[$i] === '') continue;
		$params[(string)$name] = rawurldecode($m[$i]);
	}
	return $params;
}
}

${getPhpRequestSecurity()}
if (!function_exists('sk_request_body')) {
function sk_request_body(): string {
	// Bounded by SK_BODY_SIZE_LIMIT (413 before dispatch); the result is cached per request.
	return sk_read_limited_body();
}
}

if (!function_exists('sk_json_body')) {
function sk_json_body() {
	$raw = sk_request_body();
	return json_decode($raw, true);
}
}

// Build param object similar to RequestEvent
if (!function_exists('sk_api_param')) {
function sk_api_param(): array {
	$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
	$headers = [];
	if (function_exists('getallheaders')) {
		$headers = getallheaders();
	} else {
		foreach ($_SERVER as $name => $value) {
			if (substr($name, 0, 5) == 'HTTP_') {
				$headers[str_replace(' ', '-', ucwords(strtolower(str_replace('_', ' ', substr($name, 5)))))] = $value;
			}
		}
	}

	$url = (object)[
		'searchParams' => new SK_URLSearchParams($_SERVER['QUERY_STRING'] ?? ''),
		'pathname' => parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH)
	];
	$locals = &sk_locals();

	return [
		'request' => (object)[
			'method' => $method,
			'headers' => $headers,
			'body' => sk_json_body(), // Default to parsed JSON for convenience
			'rawBody' => sk_request_body()
		],
		'url' => $url,
		'cookies' => new SK_Cookies($_COOKIE),
		'params' => sk_extract_params($_SERVER['REQUEST_URI'] ?? '', SK_BASE_PATH, SK_ROUTE_REGEX, SK_ROUTE_PARAM_MAP),
		'route' => (object)[
			'id' => SK_API_PREFIX
		],
		'locals' => &$locals,
		'depends' => function(...$deps) {
			return null;
		},
		'fetch' => function($input, $init = []) {
			return sk_fetch($input, $init ?? []);
		}
	];
}
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$fn_name = SK_API_PREFIX.'_'.$method;

if (!function_exists($fn_name)) {
	// HEAD fallback to GET
	if ($method === 'HEAD' && function_exists(SK_API_PREFIX.'_GET')) {
		$fn_name = SK_API_PREFIX.'_GET';
	} else {
		http_response_code(405);
		exit;
	}
}

$param = sk_api_param();

try {
	$res = $fn_name($param);
} catch (SK_Redirect $e) {
	header('Location: ' . $e->location, true, $e->status);
	exit;
} catch (SK_Error $e) {
	http_response_code($e->status);
	header('Content-Type: application/json; charset=utf-8');
	echo sk_json_encode(['type' => 'error', 'error' => $e->body, 'status' => $e->status]);
	exit;
} catch (Throwable $e) {
	http_response_code(500);
	error_log('[sveltekit-php] endpoint error: ' . $e->getMessage());
	header('Content-Type: text/plain; charset=utf-8');
	echo 'Internal Server Error';
	exit;
}

// Normalize response
$status = $res['status'] ?? 200;
$headers = $res['headers'] ?? [];
$body = $res['body'] ?? null;

// Apply headers
http_response_code((int)$status);
foreach($headers as $k => $v) {
	if (is_array($v)) {
		foreach($v as $val) {
			header("$k: $val", false);
		}
	} else {
		header("$k: $v");
	}
}

if ($body !== null) {
	$content = '';
	if (is_array($body) || is_object($body)) {
		if (!isset($headers['Content-Type']) && !isset($headers['content-type'])) {
			header('Content-Type: application/json');
		}
		$content = sk_json_encode($body);
	} else {
		$content = (string)$body;
	}

	if (!isset($headers['Content-Length']) && !isset($headers['content-length'])) {
		header('Content-Length: '.strlen($content));
	}

	if ($method !== 'HEAD') {
		echo $content;
	}
}
`;
}
function getRouterPhp(base, mode, fallback) {
  let fallbackFile = "index.php";
  if (typeof fallback === "string" && fallback) {
    fallbackFile = fallback;
  } else if (fallback === true) {
    fallbackFile = "200.html";
  }
  const shared = getRouterSharedPhp(base);
  const routerBody = mode === "php-static" ? getRouterPhpStaticPhp(fallback, fallbackFile) : getRouterJsSsrPhp();
  return `${shared}${routerBody}
?>`;
}

// adapter/src/runtime/page-module.ts
var MAX_BYTES = 16 * 1024;
var MIN_LAYOUT = 512;
function canShareLayout(input) {
  return input.staticGet && input.templateJson.length >= MIN_LAYOUT && input.templateJson.length <= MAX_BYTES;
}
var unsupported = new Error("Use the regular hydration runtime");
function object(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function precomputeNodes(template) {
  if (Buffer.byteLength(template) > MAX_BYTES)
    return null;
  try {
    let visit = function(value, depth, table) {
      if (depth > 64 || --remaining < 0)
        throw unsupported;
      function child(item) {
        if (!table)
          return visit(item, depth + 1);
        if (typeof item !== "number" || !Number.isInteger(item) || item < 0 || item >= table.length)
          throw unsupported;
        return visit(table[item], depth + 1, table);
      }
      if (Array.isArray(value))
        return value.map(child);
      if (object(value)) {
        const fields = Object.entries(value);
        if (!table && !fields.length)
          return [];
        return Object.fromEntries(fields.map(([key, v]) => {
          remaining -= key.length;
          if (/^(?:\d+|__proto__)$/.test(key) || key.includes("\x00"))
            throw unsupported;
          return [key, child(v)];
        }));
      }
      if (typeof value === "number" && (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER || value !== 0 && Math.abs(value) < 0.0001))
        throw unsupported;
      if (typeof value === "string")
        remaining -= value.length;
      if (remaining < 0)
        throw unsupported;
      return value;
    };
    const payload = JSON.parse(template);
    if (!object(payload) || payload.type !== "data" || !Array.isArray(payload.nodes))
      return null;
    let remaining = MAX_BYTES;
    const nodes = payload.nodes.map((node) => {
      if (node === null)
        return null;
      if (!object(node) || node.type !== "data" || !Array.isArray(node.data))
        throw unsupported;
      const table = node.data;
      if (Object.keys(node).some((k) => !["type", "data", "uses", "slash"].includes(k)))
        throw unsupported;
      return Object.fromEntries(Object.entries(node).map(([key, value]) => [
        key,
        key === "data" ? table.length ? visit(table[0], 0, table) : null : visit(value, 0)
      ]));
    });
    const escaped = JSON.stringify(nodes).replace(/\\\\|\\"|[<>&'\u2028\u2029]/g, (s) => s === "\\\\" ? s : "\\u" + s.charCodeAt(s.length - 1).toString(16).toUpperCase().padStart(4, "0"));
    return Buffer.byteLength(escaped) <= MAX_BYTES ? escaped : null;
  } catch (error) {
    if (error === unsupported || error instanceof SyntaxError)
      return null;
    throw error;
  }
}
function hash(source) {
  return createHash("sha256").update(source).digest("hex").slice(0, 24);
}
function render(input, inline, layout, encodedPrefix = "") {
  const { dataPhp, relToRoot, templateJson } = input;
  const entry = `<?php
declare(strict_types=1);
`;
  if (!dataPhp.startsWith(entry) || !/^(?:\.\/)?(?:\.\.\/)*$/.test(relToRoot))
    throw new Error("Unexpected generated page entry or relative path");
  let source = entry + `if (!defined('SK_PAGE_ENTRY')) { http_response_code(404); exit; }
` + dataPhp.slice(entry.length).replaceAll("__DIR__ . '/" + relToRoot + "_runtime/", "__DIR__ . '/").replaceAll("__DIR__ . '/" + relToRoot + "_protected/", "__DIR__ . '/../_protected/");
  if (layout) {
    const encoded = Buffer.from(templateJson).toString("base64");
    const assignment = "$skPageTemplate = '" + encoded + "';";
    if (!source.includes(assignment) || !encoded.startsWith(encodedPrefix))
      throw new Error("Shared layout does not match generated data template");
    source = source.replace(assignment, () => "$skPageTemplate = (require __DIR__ . '/" + layout.filename + "')[1] . '" + encoded.slice(encodedPrefix.length) + "';");
  }
  const filename = "page-" + hash(source) + ".php";
  const load = `if (!defined('SK_PAGE_ENTRY')) define('SK_PAGE_ENTRY', true);
` + "require_once __DIR__ . '/" + relToRoot + "_runtime/" + filename + "';";
  const dataEntry = `<?php
` + load + `
`;
  const bootstrap = getBootstrapPhp("", relToRoot, load, inline, layout?.filename);
  return { filename, source, dataEntry, bootstrap, precomputed: inline !== null, layout };
}
function buildPageModule(input) {
  const inline = input.staticGet && input.precompute !== false ? precomputeNodes(input.templateJson) : null;
  return render(input, inline);
}
function commonPrefix(parts) {
  const first = parts[0];
  let length = first.length;
  for (const part of parts) {
    let i = 0;
    while (i < length && first[i] === part[i])
      i++;
    length = i;
  }
  if (length && /[\uD800-\uDBFF]/.test(first[length - 1]))
    length--;
  return first.slice(0, length);
}
function bytes(page) {
  return Buffer.byteLength(page.bootstrap) + Buffer.byteLength(page.source) + Buffer.byteLength(page.dataEntry);
}
function buildPageModules(inputs) {
  const groups = new Map;
  const inline = [];
  const pages = inputs.map((input, i) => {
    if (!canShareLayout(input))
      return buildPageModule(input);
    const payload = precomputeNodes(input.templateJson);
    if (!payload)
      return render(input, null);
    const page = render(input, input.precompute === false ? null : payload);
    const nodes = JSON.parse(payload);
    if (nodes.length < 2)
      return page;
    const ancestors = JSON.stringify(nodes.slice(0, -1));
    if (Buffer.byteLength(ancestors) < MIN_LAYOUT)
      return page;
    const key = (page.precomputed ? "inline:" : "data:") + ancestors;
    const group = groups.get(key) ?? [];
    group.push(i);
    groups.set(key, group);
    inline[i] = page.precomputed ? payload : "";
    return page;
  });
  for (const group of groups.values()) {
    if (group.length < 3)
      continue;
    const encoded = commonPrefix(group.map((i) => Buffer.from(inputs[i].templateJson).toString("base64")));
    if (encoded.length < MIN_LAYOUT)
      continue;
    const prefix = commonPrefix(group.map((i) => inline[i]));
    const literal = prefix.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
    const source = `<?php
if (!defined('SK_PAGE_ENTRY')) { http_response_code(404); exit; }
` + "return ['" + literal + "','" + encoded + `'];
`;
    const layout = { source, filename: "layout-" + hash(source) + ".php" };
    const shared = group.map((i) => render(inputs[i], pages[i].precomputed ? inline[i].slice(prefix.length) : null, layout, encoded));
    const before = group.reduce((sum, i) => sum + bytes(pages[i]), 0);
    const after = shared.reduce((sum, page) => sum + bytes(page), Buffer.byteLength(source));
    if (before - after >= 1024)
      group.forEach((pageIndex, i) => {
        pages[pageIndex] = shared[i];
      });
  }
  return pages;
}

// adapter/src/utils/html.ts
function* inlineScripts(html) {
  const tags = /<!--[\s\S]*?(?:-->|$)|<\/?([a-z][\w:-]*)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
  let templateDepth = 0;
  for (let tag;tag = tags.exec(html); ) {
    if (!tag[1])
      continue;
    const name = tag[1].toLowerCase();
    const closing = tag[0].startsWith("</");
    if (name === "template") {
      templateDepth = Math.max(0, templateDepth + (closing ? -1 : 1));
      continue;
    }
    if (closing)
      continue;
    if (name === "plaintext")
      return;
    if (![
      "script",
      "style",
      "textarea",
      "title",
      "xmp",
      "iframe",
      "noembed",
      "noframes",
      "noscript"
    ].includes(name))
      continue;
    const endTag = new RegExp(`</${name}\\s*>`, "gi");
    endTag.lastIndex = tags.lastIndex;
    const end = endTag.exec(html);
    if (!end)
      return;
    if (name === "script" && templateDepth === 0) {
      const attributes = new Map;
      const attrs = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
      const source = tag[0].slice("<script".length, -1);
      for (let attr;attr = attrs.exec(source); ) {
        const key = attr[1].toLowerCase();
        if (!attributes.has(key))
          attributes.set(key, attr[2] ?? attr[3] ?? attr[4] ?? "");
      }
      const type = (attributes.get("type") ?? "").trim().toLowerCase();
      if (!attributes.has("src") && ["", "module", "text/javascript", "application/javascript"].includes(type)) {
        yield { source: html.slice(tags.lastIndex, end.index), offset: tags.lastIndex };
      }
    }
    tags.lastIndex = endTag.lastIndex;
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
function literalNodeIds(tokens, [start, end]) {
  if (end - start < 3 || tokens[end - 1].text !== "]" || (end - start) % 2 === 0)
    return;
  const ids = [];
  for (let i = start + 1;i < end - 1; i += 2) {
    if (i > start + 1 && tokens[i - 1].text !== ",")
      return;
    const raw = tokens[i].text;
    if (!/^(0|[1-9]\d*)$/.test(raw) || !Number.isSafeInteger(Number(raw)))
      return;
    ids.push(Number(raw));
  }
  return ids;
}
function findInlineData(html) {
  const matches = [];
  for (const script of inlineScripts(html)) {
    const ts = scanTokens(script.source).tokens;
    for (let i = 2;i < ts.length; i++) {
      if (ts[i].text !== "start" || ts[i - 1].text !== "." || !["kit", "app"].includes(ts[i - 2].text) || ts[i + 1]?.text !== "(")
        continue;
      const callEnd = closeGroup(ts, i + 1);
      if (callEnd < 0)
        continue;
      for (let arg = i + 2;arg < callEnd; arg++) {
        if (["[", "(", "{"].includes(ts[arg].text)) {
          const end = closeGroup(ts, arg);
          if (end < 0)
            break;
          if (ts[arg].text === "{" && end === callEnd - 1) {
            const fields = new Map;
            let valid = true;
            for (let field = arg + 1;field < end; ) {
              if (ts[field + 1]?.text !== ":") {
                valid = false;
                break;
              }
              const value = field + 2;
              let valueEnd = value;
              while (valueEnd < end && ts[valueEnd].text !== ",") {
                if (["[", "(", "{"].includes(ts[valueEnd].text)) {
                  const groupEnd = closeGroup(ts, valueEnd);
                  if (groupEnd < 0)
                    break;
                  valueEnd = groupEnd;
                }
                valueEnd++;
              }
              if (fields.has(ts[field].text))
                return null;
              fields.set(ts[field].text, [value, valueEnd]);
              field = valueEnd + 1;
            }
            if (!valid)
              break;
            const ids = fields.get("node_ids");
            const data = fields.get("data");
            if (!ids || ts[ids[0]].text !== "[" || !data)
              break;
            let [start, finish] = data;
            if (finish === start + 1 && ts[start].text === "data") {
              const declarations = [];
              for (let d = 0;d < i; d++) {
                if (["const", "let", "var"].includes(ts[d].text) && ts[d + 1]?.text === "data" && ts[d + 2]?.text === "=") {
                  const end2 = closeGroup(ts, d + 3);
                  if (end2 >= 0 && end2 < i && ts[end2 + 1]?.text === ";")
                    declarations.push([d + 3, end2 + 1]);
                }
              }
              if (declarations.length !== 1)
                break;
              [start, finish] = declarations[0];
            }
            if (!["[", "{"].includes(ts[start].text) || closeGroup(ts, start) !== finish - 1)
              break;
            const error = fields.get("error");
            const success = error && error[1] === error[0] + 1 && ts[error[0]].text === "null";
            matches.push({
              nodeIds: success ? literalNodeIds(ts, ids) : undefined,
              start: script.offset + ts[start].start,
              end: script.offset + ts[finish - 1].end,
              mode: ts[start].text === "[" ? "nodes" : "payload"
            });
          }
          arg = end;
        }
      }
    }
  }
  return matches.length === 1 ? matches[0] : null;
}
function rewriteInlineData(html) {
  const data = findInlineData(html);
  if (!data)
    return null;
  return {
    html: html.slice(0, data.start) + "(function(){ const d = <?php echo $dataPayload; ?>; return d; })()" + html.slice(data.end),
    mode: data.mode,
    nodeIds: data.nodeIds
  };
}

// adapter/src/utils/prerender-route.ts
import { createHash as createHash2 } from "node:crypto";
import { readFile as readFile2 } from "node:fs/promises";
import path3 from "node:path";
import { pathToFileURL } from "node:url";
function confirmsRenderedRoute(routes, matches, selected, nodeIds) {
  let matcher = false;
  let owners = 0;
  for (const candidate of matches) {
    const entry = routes.get(candidate.id);
    if (!entry?.page || entry.pattern.source !== candidate.pattern.source || entry.pattern.flags !== candidate.pattern.flags)
      return false;
    matcher ||= entry.params.some((p) => !!p.matcher);
    const { layouts, leaf } = entry.page;
    const chain = [...layouts.filter((id) => id !== undefined), leaf];
    if (chain.length === nodeIds.length && chain.every((id, i) => id === nodeIds[i])) {
      if (candidate.id !== selected.id)
        return false;
      owners++;
    }
  }
  return matcher && owners === 1;
}
async function readKitRoutes(builder) {
  try {
    if (!builder.getServerDirectory)
      return null;
    const file = path3.join(builder.getServerDirectory(), "manifest-full.js");
    const native = process.platform === "win32" && process.versions.bun;
    if (native && /[?#]/.test(file))
      return null;
    const location = native ? path3.resolve(file) : pathToFileURL(file).href;
    const hash2 = createHash2("sha256").update(await readFile2(file)).digest("hex");
    const { manifest } = await import(location + "?build=" + hash2);
    const entries = (manifest._ ?? manifest).routes;
    const routes = new Map;
    for (const entry of entries) {
      if (routes.has(entry.id) || !(entry.pattern instanceof RegExp) || !Array.isArray(entry.params))
        return null;
      if (entry.page && (!Array.isArray(entry.page.layouts) || entry.page.layouts.some((id) => id !== undefined && !Number.isSafeInteger(id)) || !Number.isSafeInteger(entry.page.leaf)))
        return null;
      if (entry.params.some((p) => !p || p.matcher !== undefined && typeof p.matcher !== "string"))
        return null;
      routes.set(entry.id, entry);
    }
    return routes;
  } catch {
    return null;
  }
}
function createPrerenderProof(builder) {
  let pending;
  return async (matches, selected, ids) => {
    if (matches.length === 1)
      return matches[0].id === selected.id;
    if (!ids?.length || !matches.some((route) => route.id.includes("=")))
      return false;
    const routes = await (pending ??= readKitRoutes(builder));
    return !!routes && confirmsRenderedRoute(routes, matches, selected, ids);
  };
}

// adapter/src/utils/fs.ts
import { access as access2 } from "node:fs/promises";
import { existsSync, rmSync } from "node:fs";
async function exists(p) {
  try {
    await access2(p);
    return true;
  } catch {
    return false;
  }
}
async function cleanBuildDirectory(dir, {
  strict,
  warn,
  remove = rmSync,
  pathExists = existsSync,
  wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))
}) {
  if (!pathExists(dir))
    return;
  try {
    remove(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    return;
  } catch {
    await wait(200);
  }
  try {
    remove(dir, { recursive: true, force: true });
  } catch (error) {
    const message = `Failed to clean ${dir}: ${String(error)}`;
    if (!strict)
      warn(`${message} Refusing to build into stale output.`);
    throw new Error(message, { cause: error });
  }
}

// adapter/src/runtime/js-ssr-templates.ts
function getNodeHandlerMjs(base = "", serverInstance = false) {
  return `
${serverInstance ? "import { server } from './instance.js';" : `import { Server } from './index.js';
import { manifest } from './manifest.js';
const server = new Server(manifest);`}
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { isIP } from 'node:net';

await server.init({ env: process.env, read: (file) => Readable.toWeb(createReadStream(new URL('./' + file, import.meta.url))) });

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.SK_SIDECAR_HOST || '127.0.0.1';
const BODY_SIZE_LIMIT = Number(process.env.SK_BODY_SIZE_LIMIT || 10485760);
if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) throw new Error('Invalid PORT');
if (!Number.isSafeInteger(BODY_SIZE_LIMIT) || BODY_SIZE_LIMIT < 1) throw new Error('Invalid SK_BODY_SIZE_LIMIT');
const normalizeOrigin = (value) => {
    if (typeof value !== 'string' || /[\\\\\\x00-\\x20\\x7f,]/.test(value)) return null;
    try {
        const parsed = new URL(value);
        if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) return null;
        return parsed.origin;
    } catch { return null; }
};
const configuredOrigin = process.env.SK_ORIGIN ? normalizeOrigin(process.env.SK_ORIGIN) : null;
if (process.env.SK_ORIGIN && !configuredOrigin) throw new Error('Invalid SK_ORIGIN');
if (!['127.0.0.1', '::1', 'localhost'].includes(HOST) && !configuredOrigin) throw new Error('SK_ORIGIN is required for non-loopback sidecar binding');
const proxyAddresses = (process.env.SK_TRUSTED_PROXY_IPS || '127.0.0.1,::1').split(',').map((value) => value.trim());
const proxyDepth = Number(process.env.SK_XFF_DEPTH || 1);
if (!Number.isSafeInteger(proxyDepth) || proxyDepth < 1) throw new Error('Invalid SK_XFF_DEPTH');
const trustedProxy = (req) => process.env.SK_TRUSTED_PROXY_HEADERS === 'true' && proxyAddresses.includes((req.socket.remoteAddress || '').replace(/^::ffff:/, ''));
const readBody = (req) => new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
        size += chunk.length;
        if (size > BODY_SIZE_LIMIT) {
            chunks.length = 0;
            reject(Object.assign(new Error('Payload Too Large'), { status: 413 }));
        } else chunks.push(chunk);
    });
    req.once('end', () => resolve(Buffer.concat(chunks)));
    req.once('error', () => reject(Object.assign(new Error('Bad Request'), { status: 400 })));
    req.once('aborted', () => reject(Object.assign(new Error('Bad Request'), { status: 400 })));
});
const DEBUG = process.env.SK_DEBUG === 'true' || process.env.ADAPTER_DEBUG === 'true';
const debugLog = (...args) => {
    if (DEBUG) globalThis.console.log(...args);
};

http.createServer(async (req, res) => {
	try {
		const trustsProxy = trustedProxy(req);
		const protocol = trustsProxy ? req.headers['x-forwarded-proto'] || 'http' : 'http';
		const host = trustsProxy ? req.headers['x-forwarded-host'] || req.headers.host : req.headers.host;
		const origin = configuredOrigin || normalizeOrigin(protocol + '://' + host);
		if (!origin || !req.url.startsWith('/') || req.url.startsWith('//') || /[\\\\\\x00-\\x20\\x7f]/.test(req.url)) {
            res.writeHead(400); res.end('Bad Request'); return;
        }
		const url = new URL(req.url, origin);

    // Health/Ready Checks
    const base = '${base}';
    const pathname = url.pathname;
    const ensureBase = (rawPathname, basePath) => {
        if (!basePath) return rawPathname;
        if (rawPathname === basePath || rawPathname.startsWith(basePath + '/')) return rawPathname;
        if (rawPathname === '/') return basePath + '/';
        return basePath + rawPathname;
    };
    const prefixBase = (location, basePath) => {
        if (!basePath || !location) return location;
        if (/^https?:\\/\\//i.test(location)) return location;
        if (!location.startsWith('/')) return location;
        if (location === basePath || location.startsWith(basePath + '/')) return location;
        if (location === '/') return basePath + '/';
        return basePath + location;
    };
    const healthPath = base + '/__health';
    const readyPath = base + '/__ready';

    if (pathname === '/__health' || pathname === '/__ready' ||
        (base && (pathname === healthPath || pathname === readyPath))) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({
            ok: true,
            mode: 'js-ssr',
            ts: Date.now()
        }));
        return;
    }

    const routedPathname = ensureBase(pathname, base);
    if (routedPathname !== pathname) {
        url.pathname = routedPathname;
    }

    debugLog('[Handler] Request: ' + req.method + ' ' + pathname + ' -> ' + url.pathname);

    // Polyfill: SvelteKit may not handle HEAD for __data.json, so we simulate it by doing GET and stripping body
    const isHead = req.method === 'HEAD';
    const isDataRequest = url.pathname.endsWith('__data.json');
    const method = (isHead && isDataRequest) ? 'GET' : req.method;

    if (isHead && isDataRequest) {
        debugLog('[Handler] Converting HEAD to GET for ' + url.pathname);
    }

    const requestHeaders = { ...req.headers, host: url.host };
    if (!trustsProxy) {
        for (const name of Object.keys(requestHeaders)) {
            if (name === 'forwarded' || name.startsWith('x-forwarded-')) delete requestHeaders[name];
        }
    }
    const contentLength = req.headers['content-length'];
    if (contentLength !== undefined && (!/^\\d+$/.test(contentLength) || Number(contentLength) > BODY_SIZE_LIMIT)) {
        req.resume(); res.writeHead(413, { Connection: 'close' }); res.end('Payload Too Large'); return;
    }
    const body = method === 'GET' || method === 'HEAD' ? undefined : await readBody(req);
    const request = new Request(url, {
        method: method,
        headers: requestHeaders,
        body
    });

    const response = await server.respond(request, {
        getClientAddress: () => {
            const remote = req.socket.remoteAddress || '127.0.0.1';
            if (!trustsProxy || typeof req.headers['x-forwarded-for'] !== 'string') return remote;
            const chain = req.headers['x-forwarded-for'].split(',').map((value) => value.trim());
            const address = chain[chain.length - proxyDepth];
            return isIP(address || '') ? address : remote;
        },
        platform: { req, res }
    });

    res.statusCode = response.status;

    for (const [key, value] of response.headers) {
        // Handle Set-Cookie as array
        if (key === 'set-cookie') {
            const cookies = response.headers.getSetCookie();
            res.setHeader('set-cookie', cookies);
        } else if (key === 'location') {
            res.setHeader('location', prefixBase(value, base));
        } else {
            res.setHeader(key, value);
        }
    }

    if (response.body && (!isHead || !isDataRequest)) {
        const reader = response.body.getReader();
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                res.write(value);
            }
        } finally {
            res.end();
        }
    } else {
        res.end();
    }

} catch (e) {
    globalThis.console.error(e);
    res.statusCode = e.status === 413 || e.status === 400 ? e.status : 500;
    if (res.statusCode === 413) { req.resume(); res.setHeader('Connection', 'close'); }
    res.end(res.statusCode === 413 ? 'Payload Too Large' : res.statusCode === 400 ? 'Bad Request' : 'Internal Server Error');
}
}).listen(PORT, HOST, () => {
    globalThis.console.log(\`Listening on port \${PORT}\`);
});
`;
}
function getPhpProxyRequestBody() {
  return String.raw`
function sk_proxy_body_fail(int $status): never {
    http_response_code($status);
    exit($status === 413 ? 'Payload Too Large' : 'Invalid request body');
}
function sk_proxy_ini_bytes(string $value): int {
    // Keep the PHP 8.1 code floor; ini_parse_quantity was added in PHP 8.2.
    if (trim($value) === '-1') return 0;
    if (!preg_match('/^([0-9]+)\s*([KMG]?)$/iD', trim($value), $parts)) sk_proxy_body_fail(500);
    $quantity = (int)$parts[1];
    $factor = ['' => 1, 'K' => 1024, 'M' => 1048576, 'G' => 1073741824][strtoupper($parts[2])];
    return $quantity > intdiv(PHP_INT_MAX, $factor) ? PHP_INT_MAX : $quantity * $factor;
}
function sk_proxy_body_append($stream, string $bytes, int &$size, int $limit): void {
    $length = strlen($bytes);
    if ($length > $limit - $size) sk_proxy_body_fail(413);
    if ($length > 0 && fwrite($stream, $bytes) !== $length) sk_proxy_body_fail(500);
    $size += $length;
}
function sk_proxy_part_parameter(string $value): string {
    return preg_replace_callback('/[\x00-\x1f\x7f"\\\\]/',
        static fn($match) => sprintf('%%%02X', ord($match[0])), $value);
}
function sk_proxy_form_fields($stream, string $name, $value, string $boundary, int &$size, int $limit, int $depth = 0): void {
    if ($depth > 64) sk_proxy_body_fail(400);
    if (is_array($value)) {
        $list = array_is_list($value);
        foreach ($value as $key => $child) {
            $suffix = $list && !is_array($child) ? '[]' : '[' . $key . ']';
            sk_proxy_form_fields($stream, $name . $suffix, $child, $boundary, $size, $limit, $depth + 1);
        }
        return;
    }
    if (!is_string($value)) sk_proxy_body_fail(400);
    sk_proxy_body_append($stream, '--' . $boundary . "\r\nContent-Disposition: form-data; name=\"" . sk_proxy_part_parameter($name) . "\"\r\n\r\n", $size, $limit);
    sk_proxy_body_append($stream, $value, $size, $limit);
    sk_proxy_body_append($stream, "\r\n", $size, $limit);
}
function sk_proxy_form_files($stream, string $name, array $file, string $boundary, int &$size, int $limit, int $depth = 0): void {
    if ($depth > 64 || !array_key_exists('error', $file)) sk_proxy_body_fail(400);
    if (is_array($file['error'])) {
        $list = array_is_list($file['error']);
        foreach ($file['error'] as $key => $error) {
            $child = [];
            foreach (['name', 'type', 'tmp_name', 'error', 'size'] as $property) {
                if (!isset($file[$property]) || !is_array($file[$property]) || !array_key_exists($key, $file[$property])) sk_proxy_body_fail(400);
                $child[$property] = $file[$property][$key];
            }
            $suffix = $list && !is_array($error) ? '[]' : '[' . $key . ']';
            sk_proxy_form_files($stream, $name . $suffix, $child, $boundary, $size, $limit, $depth + 1);
        }
        return;
    }
    $error = $file['error'];
    if ($error === UPLOAD_ERR_INI_SIZE || $error === UPLOAD_ERR_FORM_SIZE) sk_proxy_body_fail(413);
    if ($error !== UPLOAD_ERR_OK && $error !== UPLOAD_ERR_NO_FILE) sk_proxy_body_fail(400);
    if (!is_string($file['name'] ?? null) || !is_string($file['type'] ?? null)) sk_proxy_body_fail(400);
    $type = $file['type'] ?: 'application/octet-stream';
    if (!preg_match('~^[a-zA-Z0-9!#$&^_.+-]+/[a-zA-Z0-9!#$&^_.+-]+$~D', $type)) sk_proxy_body_fail(400);
    sk_proxy_body_append($stream, '--' . $boundary . "\r\nContent-Disposition: form-data; name=\"" . sk_proxy_part_parameter($name) . "\"; filename=\"" . sk_proxy_part_parameter($file['name']) . "\"\r\nContent-Type: " . $type . "\r\n\r\n", $size, $limit);
    if ($error === UPLOAD_ERR_OK) {
        $tmp = $file['tmp_name'] ?? null;
        if (!is_string($tmp) || !is_uploaded_file($tmp)) sk_proxy_body_fail(400);
        $input = @fopen($tmp, 'rb');
        if ($input === false) sk_proxy_body_fail(400);
        while (!feof($input)) {
            $bytes = fread($input, 8192);
            if ($bytes === false) sk_proxy_body_fail(400);
            sk_proxy_body_append($stream, $bytes, $size, $limit);
        }
        fclose($input);
    }
    sk_proxy_body_append($stream, "\r\n", $size, $limit);
}

$requestBody = null;
$requestBodySize = 0;
$requestContentType = $_SERVER['CONTENT_TYPE'] ?? '';
if ($hasBody) {
    $isMultipart = (bool)preg_match('~^multipart/form-data(?:\s*;|\s*$)~i', $requestContentType);
    if ($isMultipart) {
        // A failed PHP parse can leave raw input readable. Validate before choosing
        // raw forwarding or reconstruction so parser failures cannot bypass limits.
        if (!preg_match('~;\s*boundary=(?:"[^"\r\n]+"|[^\s;"\r\n]+)~i', $requestContentType)) sk_proxy_body_fail(400);
        if ($method === 'POST' && filter_var(ini_get('enable_post_data_reading'), FILTER_VALIDATE_BOOLEAN)) {
            $postLimit = sk_proxy_ini_bytes((string)ini_get('post_max_size'));
            if ($postLimit > 0 && $contentLength !== null && $contentLength > $postLimit) sk_proxy_body_fail(413);
            if ($proxyParseError !== null && preg_match('~(?:POST Content-Length|input variables exceeded|input variable nesting|multipart|file upload|upload.*error)~i', $proxyParseError['message'] ?? '')) sk_proxy_body_fail(400);
        }
    }
    $requestBody = fopen('php://temp/maxmemory:2097152', 'w+b');
    $input = @fopen('php://input', 'rb');
    if ($requestBody === false || $input === false) sk_proxy_body_fail(500);
    while (!feof($input)) {
        $bytes = fread($input, 8192);
        if ($bytes === false) sk_proxy_body_fail(400);
        sk_proxy_body_append($requestBody, $bytes, $requestBodySize, $maxBodyBytes);
    }
    fclose($input);
    if ($requestBodySize === 0 && $isMultipart) {
        if ($method !== 'POST' || !filter_var(ini_get('enable_post_data_reading'), FILTER_VALIDATE_BOOLEAN) || $contentLength === 0) sk_proxy_body_fail(400);
        // PHP consumes POST multipart bodies before this script. Rebuild only its parsed semantics.
        // Bare duplicate names, original name spelling, and cross-field ordering cannot be recovered.
        $boundary = 'sk-proxy-' . bin2hex(random_bytes(16));
        foreach ($_POST as $name => $value) sk_proxy_form_fields($requestBody, (string)$name, $value, $boundary, $requestBodySize, $maxBodyBytes);
        foreach ($_FILES as $name => $file) {
            if (!is_array($file)) sk_proxy_body_fail(400);
            sk_proxy_form_files($requestBody, (string)$name, $file, $boundary, $requestBodySize, $maxBodyBytes);
        }
        sk_proxy_body_append($requestBody, '--' . $boundary . "--\r\n", $requestBodySize, $maxBodyBytes);
        $requestContentType = 'multipart/form-data; boundary=' . $boundary;
    }
    rewind($requestBody);
}
`;
}
function getPhpProxy(sidecarUrl, base = "") {
  return `<?php
$proxyParseError = error_get_last();
require_once __DIR__ . '/_runtime/compat.php';
${getPhpRequestSecurity()}
/**
 * SvelteKit Node Sidecar Proxy
 * - Forwards requests to the running Node/Bun sidecar
 * - Preserves Method, Headers, Cookies
 * - Streams Response
 * - Fallback: Uses fopen/stream_context if curl is missing
 */

// Configuration
$timeoutMs = getenv('PROXY_TIMEOUT_MS') ?: 10000;
$connectTimeoutMs = getenv('PROXY_CONNECT_TIMEOUT_MS') ?: 500;
$configuredMaxBodyBytes = getenv('MAX_BODY_BYTES');
$maxBodyBytes = $configuredMaxBodyBytes === false || $configuredMaxBodyBytes === '' ? '10485760' : $configuredMaxBodyBytes; // 10MB default
if (!sk_is_ascii_digits((string)$maxBodyBytes) || (int)$maxBodyBytes < 1 || (int)$maxBodyBytes >= PHP_INT_MAX) {
    http_response_code(500);
    exit('Invalid MAX_BODY_BYTES');
}
$maxBodyBytes = (int)$maxBodyBytes;

// Disable output buffering for streaming
ini_set('output_buffering', '0');
ini_set('zlib.output_compression', '0');
ini_set('implicit_flush', '1');
ini_set('display_errors', '0'); // Suppress notices/warnings from breaking output
while (ob_get_level()) ob_end_clean();

// Configuration & Validation (Security: Prevent SSRF)
$sidecar = getenv('PHP_SIDECAR_URL');

if (!$sidecar) {
    $sidecarHost = getenv('SIDECAR_HOST') ?: '127.0.0.1';
    $sidecarPort = getenv('SIDECAR_PORT') ?: '3000';
    $allowNonLocal = getenv('ALLOW_NONLOCAL_SIDECAR') ?: '0';

    if ($allowNonLocal !== '1' && $sidecarHost !== '127.0.0.1' && $sidecarHost !== 'localhost') {
        file_put_contents('php://stderr', "[Proxy Config Error] SIDECAR_HOST must be local unless ALLOW_NONLOCAL_SIDECAR=1
", FILE_APPEND);
        http_response_code(500);
        echo "Configuration Error: Insecure SIDECAR_HOST";
        exit;
    }

    if (!is_numeric($sidecarPort)) {
        file_put_contents('php://stderr', "[Proxy Config Error] SIDECAR_PORT must be numeric
", FILE_APPEND);
        http_response_code(500);
        echo "Configuration Error: Invalid SIDECAR_PORT";
        exit;
    }
    $sidecar = "http://$sidecarHost:$sidecarPort";
}

$sidecar = rtrim($sidecar, '/');
$sidecarOrigin = sk_normalize_origin($sidecar);
$sidecarHost = $sidecarOrigin === null ? '' : parse_url($sidecarOrigin, PHP_URL_HOST);
if ($sidecarOrigin === null || (getenv('ALLOW_NONLOCAL_SIDECAR') !== '1' && !in_array($sidecarHost, ['127.0.0.1', 'localhost', '[::1]'], true))) {
    http_response_code(500);
    exit('Configuration Error: Invalid sidecar origin');
}
$sidecar = $sidecarOrigin;
$publicOrigin = sk_request_origin();
if ($publicOrigin === null) {
    http_response_code(400);
    exit('Invalid request origin configuration');
}
$base = '${base}';

$method = $_SERVER['REQUEST_METHOD'];
if (!in_array($method, ['GET', 'HEAD', 'OPTIONS'], true)) {
    sk_check_action_origin();
}
// Collapse leading slashes before forwarding: the sidecar would otherwise read "//host/..." as an authority.
$uri = preg_replace('#^/+#', '/', (string)$_SERVER['REQUEST_URI']);
$path = parse_url($uri, PHP_URL_PATH);
$hasBody = !in_array($method, ['GET', 'HEAD'], true);
$contentLengthHeader = $_SERVER['CONTENT_LENGTH'] ?? null;
$contentLength = is_numeric($contentLengthHeader) ? (int)$contentLengthHeader : null;
// Normalize path for matching (e.g. // -> /)
if ($path && $path !== '/') {
    $path = preg_replace('#/+#', '/', $path);
}
$localPath = $path;
if ($base !== '' && ($path === $base || strpos($path, $base . '/') === 0)) {
    $localPath = substr($path, strlen($base)) ?: '/';
}

// 1. Prerendered Home Page Support
if (!$hasBody && ($localPath === '/' || $localPath === '/index.php')) {
    if (file_exists(__DIR__ . '/_home.php')) {
        require __DIR__ . '/_home.php';
        exit;
    }

    $htmlPath = __DIR__ . '/index.html';
    if (file_exists($htmlPath)) {
        header('Content-Type: text/html; charset=utf-8');
        readfile($htmlPath);
        exit;
    }
}

// 2. Prerendered Data Support
// If we have a local __data.php corresponding to the request, serve it directly.
// This handles /__data.json -> /__data.php (Root)
// And /about/__data.json -> /about/__data.php (Subdir)
if (substr($localPath, -12) === '/__data.json') {
    $phpDataRel = substr($localPath, 0, -12) . '/__data.php';
    // Prevent directory traversal attacks if someone requests /../../__data.json (though parse_url cleans some)
    // Realpath check is good.
    $phpData = __DIR__ . $phpDataRel;
    if (file_exists($phpData)) {
         $real = realpath($phpData);
         if ($real && strpos($real, realpath(__DIR__)) === 0) {
             $_SERVER['SCRIPT_FILENAME'] = $real;
             require $real;
             exit;
         }
    }
}

$reqId = uniqid('req_', true);

// Logging Helper
if (!function_exists('proxy_log')) {
    function proxy_log($msg) {
        global $reqId;
        $log = json_encode([
            'ts' => date('c'),
            'id' => $reqId,
            'msg' => $msg
        ]);
        file_put_contents('php://stderr', $log . "\\n", FILE_APPEND);
    }
}

if (!function_exists('proxy_debug_enabled')) {
    function proxy_debug_enabled() {
        $value = getenv('PROXY_DEBUG');
        if ($value === false) $value = getenv('SK_DEBUG');
        if ($value === false) $value = getenv('ADAPTER_DEBUG');
        if ($value === false) return false;
        return in_array(strtolower((string)$value), ['1', 'true', 'yes', 'on'], true);
    }
}

if (!function_exists('proxy_debug')) {
    function proxy_debug($msg) {
        if (proxy_debug_enabled()) proxy_log($msg);
    }
}

proxy_debug("Proxy Start: Method=$method, URI=$uri, Sidecar=$sidecar");

// Max Body Check
$len = $_SERVER['CONTENT_LENGTH'] ?? 'unknown';
proxy_debug("Body Check: Length=$len, Max=$maxBodyBytes");

if ($hasBody && $contentLength !== null && $contentLength > (int)$maxBodyBytes) {
    proxy_log("Payload Too Large: " . $_SERVER['CONTENT_LENGTH']);
    http_response_code(413);
    header("Status: 413 Payload Too Large"); // Explicit header for some SAPI
    echo "Payload Too Large";
    exit;
}

// Note: We do NOT strip base path here because SvelteKit sidecar (built with base path) expects the full URL.
// The base path is only stripped when mapping to the filesystem in php-static mode.

$url = $sidecar . $uri;

${getPhpProxyRequestBody()}

if (!function_exists('getallheaders')) {
    function getallheaders() {
        $headers = [];
        foreach ($_SERVER as $name => $value) {
            if (substr($name, 0, 5) == 'HTTP_') {
                $headers[str_replace(' ', '-', ucwords(strtolower(str_replace('_', ' ', substr($name, 5)))))] = $value;
            }
        }
        return $headers;
    }
}

// Gather headers to forward
$headers = [];

// Explicitly ignore client-provided Forwarded headers to prevent spoofing
$headersToIgnore = [
    'x-forwarded-for', 'x-forwarded-proto', 'x-forwarded-host', 'x-forwarded-prefix',
    'forwarded', 'x-request-id', 'connection', 'keep-alive', 'proxy-authenticate',
    'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'host', 'content-length', 'content-type'
];

// Reuse existing ID if valid, else generate (User requirement: generate if missing)
// But we must overwrite any client-provided X-Request-Id header in the loop below to ensure we control it?
// Actually, standard practice is to trust X-Request-Id from client for tracing, but here we want to ensure it is consistent.
// The user prompt said: "X-Request-Id (generate if missing)".
// Let's check if we have one.
$clientReqId = $_SERVER['HTTP_X_REQUEST_ID'] ?? null;
if ($clientReqId && preg_match('/^[a-zA-Z0-9-_]{1,200}$/', $clientReqId)) {
    $reqId = $clientReqId;
}
$headers[] = "X-Request-Id: $reqId";

foreach (getallheaders() as $name => $value) {
    if (in_array(strtolower($name), $headersToIgnore) || str_starts_with(strtolower($name), 'x-forwarded-')) continue;
    $headers[] = "$name: $value";
}
if ($requestContentType !== '') $headers[] = 'Content-Type: ' . $requestContentType;
if ($hasBody) $headers[] = 'Content-Length: ' . $requestBodySize;

$headers[] = "X-Forwarded-For: " . sk_client_address();
$headers[] = "X-Forwarded-Proto: " . parse_url($publicOrigin, PHP_URL_SCHEME);
$headers[] = "X-Forwarded-Host: " . parse_url($publicOrigin, PHP_URL_HOST) . (parse_url($publicOrigin, PHP_URL_PORT) !== null ? ':' . parse_url($publicOrigin, PHP_URL_PORT) : '');
if ($base) {
    $headers[] = "X-Forwarded-Prefix: " . $base;
}

// Use Curl if available (better for streaming/control)
if (function_exists('curl_init')) {
    $ch = curl_init($url);
    curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
    curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, false); // We handle output manually
    curl_setopt($ch, CURLOPT_HEADER, false); // Headers handled by callback
    curl_setopt($ch, CURLOPT_FOLLOWLOCATION, false); // Do not follow redirects
    curl_setopt($ch, CURLOPT_BUFFERSIZE, 16384); // Smaller buffer for streaming?
    curl_setopt($ch, CURLOPT_IPRESOLVE, CURL_IPRESOLVE_V4); // Force IPv4 to avoid localhost ::1 issues on Windows

    // Timeouts
    curl_setopt($ch, CURLOPT_CONNECTTIMEOUT_MS, (int)$connectTimeoutMs);
    curl_setopt($ch, CURLOPT_TIMEOUT_MS, (int)$timeoutMs);

    if ($hasBody) {
        curl_setopt($ch, CURLOPT_UPLOAD, true);
        curl_setopt($ch, CURLOPT_INFILE, $requestBody);
        curl_setopt($ch, CURLOPT_INFILESIZE, $requestBodySize);
    }

    if ($method === 'HEAD') {
        curl_setopt($ch, CURLOPT_NOBODY, true);
        curl_setopt($ch, CURLOPT_HEADER, true);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);

        $response = curl_exec($ch);

        if ($response !== false) {
              // Parse headers from response
              $headers = explode("\\r\\n", $response);
              foreach ($headers as $header) {
                  $parts = explode(':', $header, 2);
                  if (count($parts) < 2) {
                      if (str_starts_with(strtoupper($header), 'HTTP/')) {
                          $status_parts = explode(' ', trim($header), 3);
                          if (count($status_parts) >= 2) {
                              http_response_code((int)$status_parts[1]);
                          }
                      }
                      continue;
                  }
                  $name = trim($parts[0]);
                  $value = trim($parts[1]);
                  $hopByHop = [
                     'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
                     'te', 'trailer', 'transfer-encoding', 'upgrade'
                  ];
                  if (in_array(strtolower($name), $hopByHop)) continue;
                  header("$name: $value", false);
              }
         } else {
             $error = curl_error($ch);
             proxy_log("Proxy HEAD Error: $error");
             http_response_code(502);
         }
        curl_close($ch);
        exit;
    }

    // Handle Response Headers
    curl_setopt($ch, CURLOPT_HEADERFUNCTION, function($curl, $header) {
        $len = strlen($header);

        $parts = explode(':', $header, 2);

        // Status line
        if (count($parts) < 2) {
            if (str_starts_with(strtoupper($header), 'HTTP/')) {
                $status_parts = explode(' ', trim($header), 3);
                if (count($status_parts) >= 2) {
                    http_response_code((int)$status_parts[1]);
                }
            }
            return $len;
        }

        $name = trim($parts[0]);
        $value = trim($parts[1]);

        $hopByHop = [
            'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
            'te', 'trailer', 'transfer-encoding', 'upgrade'
        ];

        if (in_array(strtolower($name), $hopByHop)) return $len;

        // Important: false as second arg to append instead of replace (for Set-Cookie)
        header("$name: $value", false);
        return $len;
    });

    // Handle Response Body (Streaming)
    curl_setopt($ch, CURLOPT_WRITEFUNCTION, function($curl, $data) {
        echo $data;
        flush();
        return strlen($data);
    });

    $result = curl_exec($ch);

    if ($result === false) {
        $error = curl_error($ch);
        $errno = curl_errno($ch);
        proxy_log("Proxy Error (origin=$sidecar, errno=$errno): $error");

        // If we haven't sent headers yet, we can send 502/504
        if (!headers_sent()) {
            // Ensure we Vary on Accept if we are returning error, as negotiation might have happened or client expects specific format
            header('Vary: Accept', false);

            if ($errno == 28) { // CURLE_OPERATION_TIMEDOUT
                 http_response_code(504);
                 echo "Gateway Timeout";
            } else {
                 http_response_code(502);
                 echo "Bad Gateway: Upstream failed";
            }
        }
    }

    curl_close($ch);
    exit;
}

// Fallback: stream_context_create
$opts = [
    'http' => [
        'method' => $method,
        'header' => $headers,
        'follow_location' => false,
        'ignore_errors' => true,
        'timeout' => $timeoutMs / 1000
    ]
];

if ($hasBody) {
    $opts['http']['content'] = stream_get_contents($requestBody, $maxBodyBytes);
}

$context = stream_context_create($opts);
$fp = @fopen($url, 'rb', false, $context);

if ($fp) {
    // Headers
    $meta = stream_get_meta_data($fp);
    if (isset($meta['wrapper_data'])) {
        foreach ($meta['wrapper_data'] as $h) {
            if (str_starts_with(strtoupper($h), 'HTTP/')) {
                $parts = explode(' ', $h, 3);
                if (count($parts) >= 2) http_response_code((int)$parts[1]);
            } else {
                $parts = explode(':', $h, 2);
                if (count($parts) === 2) {
                    $name = trim($parts[0]);
                    $hopByHop = [
                        'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
                        'te', 'trailer', 'transfer-encoding', 'upgrade'
                    ];
                    if (in_array(strtolower($name), $hopByHop)) continue;
                    header($h, false);
                }
            }
        }
    }
    fpassthru($fp);
    fclose($fp);
} else {
    proxy_log("Proxy Fallback Error: Failed to connect to sidecar");
    http_response_code(502);
    echo "Bad Gateway: Failed to connect to sidecar";
}
?>`;
}
function getStandaloneApiPhp(serverFilePath, relativePathToRoot) {
  const negotiationLogic = relativePathToRoot ? `
// Content Negotiation: If HTML requested, proxy to Node (Page)
$accept = $_SERVER['HTTP_ACCEPT'] ?? '';
header('Vary: Accept');
if (($_SERVER['HTTP_X_SVELTEKIT_ACTION'] ?? '') === 'true') {
    $proxy = __DIR__ . '/${relativePathToRoot}/index.php';
    if (file_exists($proxy)) {
        $_SERVER['SCRIPT_FILENAME'] = realpath($proxy);
        require $proxy;
        return;
    }
}
if (!function_exists('sk_prefers_html')) {
    function sk_prefers_html($accept) {
        if (trim($accept) === '' || trim($accept) === '*/*') return false;
        $types = explode(',', $accept);
        $htmlQ = 0.0; $jsonQ = 0.0;
        foreach ($types as $type) {
            $parts = explode(';', $type);
            $mime = trim($parts[0]);
            $q = 1.0;
            for ($i = 1; $i < count($parts); $i++) {
                 $p = trim($parts[$i]);
                 if (strncmp($p, 'q=', 2) === 0) $q = (float)substr($p, 2);
            }
            if ($mime === 'text/html' || $mime === 'application/xhtml+xml') $htmlQ = max($htmlQ, $q);
            elseif ($mime === 'application/json') $jsonQ = max($jsonQ, $q);
        }
        return $htmlQ > $jsonQ;
    }
}

if (sk_prefers_html($accept)) {
    // 1. Check for Prerendered HTML
    $html = __DIR__ . '/index.html';
    if (file_exists($html)) {
        header('Content-Type: text/html');
        readfile($html);
        return;
    }

    // 2. Proxy to Node (Dynamic SSR)
    $proxy = __DIR__ . '/${relativePathToRoot}/index.php';
    if (file_exists($proxy)) {
        $_SERVER['SCRIPT_FILENAME'] = realpath($proxy);
        require $proxy;
        return;
    }
}
` : "";
  return `<?php
/**
 * SvelteKit PHP Adapter - Standalone API Wrapper
 * Wraps ${serverFilePath}
 */
${negotiationLogic}
require_once __DIR__ . '/${serverFilePath}';
${getPhpRequestSecurity()}
// Helper to access request body (bounded by SK_BODY_SIZE_LIMIT)
if (!function_exists('sk_request_body')) {
function sk_request_body(): string {
    return sk_read_limited_body();
}
}

if (!function_exists('sk_json_body')) {
function sk_json_body() {
    $raw = sk_request_body();
    return json_decode($raw, true);
}
}

// Build param object similar to RequestEvent
if (!function_exists('sk_api_param')) {
function sk_api_param(): array {
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $headers = [];
    if (function_exists('getallheaders')) {
        $headers = getallheaders();
    } else {
        foreach ($_SERVER as $name => $value) {
            if (substr($name, 0, 5) == 'HTTP_') {
                $headers[str_replace(' ', '-', ucwords(strtolower(str_replace('_', ' ', substr($name, 5)))))] = $value;
            }
        }
    }

    $url = (object)[
        'searchParams' => (object)$_GET,
        'pathname' => parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH)
    ];

    return [
        'request' => (object)[
            'method' => $method,
            'headers' => $headers,
            'body' => sk_json_body(),
            'rawBody' => sk_request_body()
        ],
        'url' => $url,
        'cookies' => $_COOKIE,
        'params' => []
    ];
}
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$fn_name = $method; // e.g. GET, POST

if (!function_exists($fn_name)) {
    // HEAD fallback to GET
    if ($method === 'HEAD' && function_exists('GET')) {
        $fn_name = 'GET';
    } else {
        http_response_code(405);
        exit;
    }
}

$param = sk_api_param();

try {
    $res = $fn_name($param);
} catch (Throwable $e) {
    http_response_code(500);
    error_log('[sveltekit-php] endpoint error: ' . $e->getMessage());
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Internal Server Error';
    exit;
}

// Normalize response
$status = $res['status'] ?? 200;
$headers = $res['headers'] ?? [];
$body = $res['body'] ?? null;

// Apply headers
http_response_code((int)$status);
foreach ($headers as $k => $v) {
    header("$k: $v");
}

if ($body !== null) {
    $content = '';
    if (is_array($body) || is_object($body)) {
        if (!isset($headers['Content-Type']) && !isset($headers['content-type'])) {
            header('Content-Type: application/json');
        }
        $content = json_encode($body);
    } else {
        $content = (string)$body;
    }

    if (!isset($headers['Content-Length']) && !isset($headers['content-length'])) {
        header('Content-Length: ' . strlen($content));
    }

    if ($method !== 'HEAD') {
        echo $content;
    }
}
?>`;
}

// adapter/src/runtime/htaccess/trailing-slash.ts
function htaccessTrailingSlashBlock(options) {
  const { basePath, trailingSlash } = options;
  if (trailingSlash === "ignore") {
    return "# trailingSlash: ignore";
  }
  if (trailingSlash === "always") {
    return `
	# trailingSlash: always
	RewriteCond %{REQUEST_FILENAME} !-f
	RewriteCond %{REQUEST_URI} !/__data\\.json$ [NC]
	RewriteCond %{REQUEST_URI} !/__action$ [NC]
	RewriteCond %{REQUEST_URI} !/_app/ [NC]
	RewriteCond %{REQUEST_URI} !/$
	RewriteRule ^(.*[^/])$ ${basePath}$1/ [L,R=308]
`.trim();
  }
  if (trailingSlash === "never") {
    return `
	# trailingSlash: never
	# We don't check !-d because Apache DirectorySlash On handles directories,
	# but SvelteKit wants 'never'.
	# Use THE_REQUEST to avoid loops with DirectorySlash On.
	# It ensures we only redirect if the client actually requested the slash.
	RewriteCond %{THE_REQUEST} \\s([^?]*)/+(\\s|\\?)
	RewriteCond %{REQUEST_URI} !/__data\\.json$ [NC]
	RewriteCond %{REQUEST_URI} !/__action$ [NC]
	RewriteCond %{REQUEST_URI} !/_app/ [NC]
	RewriteRule ^(.*)/$ ${basePath}$1 [L,R=308]
`.trim();
  }
  return "";
}

// adapter/src/utils/options.ts
import path4 from "node:path";
var CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
var VALID_MODES = ["php-static", "js-ssr"];
var VALID_BASE_MODES = ["fixed", "auto"];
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
  if (value.includes("\\") || value.includes("?") || value.includes("#") || path4.posix.isAbsolute(value) || path4.win32.isAbsolute(value) || /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(value)) {
    throw new Error("sveltekit-php: fallback must be a relative URL path without a scheme, drive, query, fragment, or backslash.");
  }
  const decoded = decodeForValidation(value, "fallback");
  if (decoded.includes("\\") || decoded.includes("?") || decoded.includes("#") || decoded.split("/").length !== value.split("/").length || path4.posix.isAbsolute(decoded) || path4.win32.isAbsolute(decoded)) {
    throw new Error("sveltekit-php: fallback must not contain encoded separators or reserved characters.");
  }
  const segments = decoded.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new Error("sveltekit-php: fallback must not contain empty, current-directory, or parent-directory segments.");
  }
  return value;
}
function resolveContainedOutputPath(root, relativePath, label) {
  const resolvedRoot = path4.resolve(root);
  const resolvedTarget = path4.resolve(resolvedRoot, relativePath);
  const relative = path4.relative(resolvedRoot, resolvedTarget);
  if (relative === ".." || relative.startsWith(`..${path4.sep}`) || path4.isAbsolute(relative)) {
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
  assertBoolean(options.ssr, "ssr");
  assertBoolean(options.precompress, "precompress");
  assertBoolean(options.strict, "strict");
  if (options.omitUnusedBridges !== "auto") {
    assertBoolean(options.omitUnusedBridges, "omitUnusedBridges");
  }
  if (typeof options.precomputeHydration !== "function") {
    assertBoolean(options.precomputeHydration, "precomputeHydration");
  }
  assertOptionalString(options.out, "out");
  assertOptionalString(options.assets, "assets");
  return {
    ...options,
    mode,
    baseMode,
    basePath: normalizeBasePathOption(options.basePath),
    fallback: normalizeFallbackOption(options.fallback)
  };
}

// adapter/src/runtime/htaccess/php-static.ts
var trimSlashes = (s) => s.replace(/^\/+|\/+$/g, "");
var escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function joinRoot(rootPrefix, target) {
  const t = trimSlashes(target);
  return `${rootPrefix}${t}`;
}
function normalizeFallback(rootPrefix, fallback) {
  if (fallback === false)
    return null;
  if (typeof fallback === "string" && fallback.trim())
    return joinRoot(rootPrefix, fallback);
  return joinRoot(rootPrefix, "index.php");
}
function getHtaccessPhpStatic(base, precompress = false, fallback, trailingSlash = "ignore", bridgeRewrites = true) {
  const normalizedBase = normalizeBasePathOption(base) ?? "";
  const normalizedFallback = normalizeFallbackOption(fallback);
  const baseTrimmed = trimSlashes(normalizedBase);
  const baseRe = baseTrimmed ? escapeRe(baseTrimmed) : "";
  const basePrefix = baseTrimmed ? `${baseTrimmed}/` : "";
  const baseOptional = baseTrimmed ? `(?:${baseRe}/)?` : "";
  const rootPrefix = baseTrimmed ? `/${basePrefix}` : `/`;
  const fallbackTarget = normalizeFallback(rootPrefix, normalizedFallback);
  const redirectRules = htaccessTrailingSlashBlock({ basePath: rootPrefix, trailingSlash });
  const guardRules = `
	# deny dotfiles anywhere
	RewriteRule (^|/)\\. - [F,L]
`;
  const precompressRules = precompress ? `
	# precompressed assets (br > gz) — EXCLUDES __data.json + __action
	RewriteCond %{REQUEST_URI} !/__data\\.json$ [NC]
	RewriteCond %{REQUEST_URI} !/__action$ [NC]
	RewriteCond %{HTTP:Accept-Encoding} br [NC]
	RewriteCond %{REQUEST_FILENAME}\\.br -f
	RewriteRule ^(.+\\.(?:css|js|mjs|json|map|svg|txt|wasm|woff2?))$ $1.br [QSA,L]

	RewriteCond %{REQUEST_URI} !/__data\\.json$ [NC]
	RewriteCond %{REQUEST_URI} !/__action$ [NC]
	RewriteCond %{HTTP:Accept-Encoding} gzip [NC]
	RewriteCond %{REQUEST_FILENAME}\\.gz -f
	RewriteRule ^(.+\\.(?:css|js|mjs|json|map|svg|txt|wasm|woff2?))$ $1.gz [QSA,L]
` : "";
  const headerRules = `
<IfModule mod_headers.c>
	Header always set X-Content-Type-Options "nosniff"

	<IfModule mod_setenvif.c>
		SetEnvIf Request_URI "^${rootPrefix}_app/" SK_ASSET=1
		SetEnvIf Request_URI "__data\\.json$" SK_DATA=1
		SetEnvIf Request_URI "__action$"    SK_ACTION=1
	</IfModule>

	Header set Cache-Control "public, max-age=31536000, immutable" env=SK_ASSET
	Header set Cache-Control "no-store" env=SK_DATA
	Header set Cache-Control "no-store" env=SK_ACTION

	${precompress ? `Header append Vary "Accept-Encoding"
` : ""}
</IfModule>
<IfModule mod_mime.c>
	AddType text/markdown       .md
	AddType text/csv            .csv
	AddType image/svg+xml       .svg
	AddType application/json    .json
</IfModule>
${precompress ? `<IfModule mod_mime.c>
	AddEncoding br .br
	AddEncoding gzip .gz

	# map content-types for double-extensions
	AddType text/css              .css.br  .css.gz
	AddType application/javascript .js.br   .js.gz
	AddType application/javascript .mjs.br  .mjs.gz
	AddType application/json      .json.br .json.gz
	AddType application/json      .map.br  .map.gz
	AddType image/svg+xml         .svg.br  .svg.gz
	AddType application/wasm      .wasm.br .wasm.gz
	AddType font/woff2            .woff2.br .woff2.gz
</IfModule>
` : ""}`.trim();
  const commonRules = `
	RewriteEngine On
	Options -MultiViews

${redirectRules}

	# Prefer PHP when a directory contains both index.php and index.html
	DirectoryIndex index.php index.html

${guardRules}
	# Private artifacts must be denied before any existing-file or asset shortcut.
	RewriteRule ^${baseOptional}(?:server|adapter)[.\\x20]*(?:/|$) - [F,L,NC]
	RewriteRule (^|/)_protected[.\\x20]*(?:/|$) - [F,L,NC]
	RewriteRule (^|/)[^/]*\\.server(?:\\.|\\x20*(?:/|$)) - [F,L,NC]
	RewriteCond %{REQUEST_URI} !^/${baseOptional}_runtime/build-stamp\\.json$ [NC]
	RewriteRule ^${baseOptional}_runtime[.\\x20]*(?:/|$) - [F,L,NC]
	# deny adapter private area (convention)
	RewriteRule ^${baseOptional}_protected/ - [F,L]

	# stop rewrite loops / direct hits
	RewriteRule ^${baseOptional}(?:index\\.php|router\\.php)$ - [L]

	${bridgeRewrites ? `RewriteRule ^${baseOptional}__data\\.php$ - [L]
	RewriteRule ^${baseOptional}__action\\.php$ - [L]
	# ALWAYS resolve SvelteKit data/action first
	${bridgeRewrites === "existing" ? `RewriteCond %{REQUEST_FILENAME} ^(.*)/__data\\.json$
	RewriteCond %1/__data.php -f` : ""}
	RewriteRule ^${baseOptional}(.*/)?__data\\.json$ ${rootPrefix}$1__data.php [QSA,L]
	${bridgeRewrites === "existing" ? `RewriteCond %{REQUEST_FILENAME} ^(.*)/__action$
	RewriteCond %1/__action.php -f` : ""}
	RewriteRule ^${baseOptional}(.*/)?__action$    ${rootPrefix}$1__action.php [QSA,L]
	` : ""}

${precompressRules}
	# normalize nested /_app asset hits to rootPrefix/_app
	RewriteCond %{REQUEST_URI} !^${rootPrefix}_app/ [NC]
	RewriteRule ^${baseOptional}.+/_app/(.*)$ ${rootPrefix}_app/$1 [L]
	RewriteCond %{REQUEST_URI} !^${rootPrefix}_app/ [NC]
	RewriteRule ^.+/_app/(.*)$ ${rootPrefix}_app/$1 [L]

	# let real _app assets through (after normalization)
	RewriteRule ^${baseOptional}_app/ - [L]

	# let existing files through
	RewriteCond %{REQUEST_FILENAME} -f
	RewriteRule ^ - [L]
${trailingSlash !== "never" ? `
	# let existing directories through (if not 'never')
	RewriteCond %{REQUEST_FILENAME} -d
	RewriteRule ^ - [L]
` : ""}
`;
  const dirAndFallbackRules = fallbackTarget ? `
	# directory index resolution (php > html)
	RewriteCond %{REQUEST_FILENAME} -d
	RewriteCond %{REQUEST_FILENAME}/index.php -f
	RewriteRule ^${baseOptional}(.+?)/?$ ${rootPrefix}$1/index.php [QSA,L]

	# base root -> index.php (covers /dev/sveltekit/)
	RewriteCond %{REQUEST_FILENAME} -d
	RewriteCond %{REQUEST_FILENAME}/index.php -f
	RewriteRule ^${baseOptional}$ ${rootPrefix}index.php [QSA,L]

	RewriteCond %{REQUEST_FILENAME} -d
	RewriteCond %{REQUEST_FILENAME}/index.html -f
	RewriteRule ^${baseOptional}(.+?)/?$ ${rootPrefix}$1/index.html [QSA,L]

	# extension-less to .php (route/page endpoints emitted by adapter)
	RewriteCond %{REQUEST_FILENAME}.php -f
	RewriteRule ^${baseOptional}(.+?)/?$ ${rootPrefix}$1.php [QSA,L]

	# final fallback (router or index)
	RewriteRule ^${baseOptional}.*$ ${fallbackTarget} [QSA,L]
` : `
	# no fallback (explicit)
`;
  return `
<IfModule mod_rewrite.c>
${commonRules}
${dirAndFallbackRules}
</IfModule>
${headerRules}
`.trimStart();
}

// adapter/src/runtime/htaccess-templates.ts
function getHtaccess(mode, base, precompress = false, fallback, trailingSlash = "ignore", bridgeRewrites = true) {
  return getHtaccessPhpStatic(base, precompress, fallback, trailingSlash, bridgeRewrites);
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

// adapter/src/utils/bridges.ts
import path5 from "node:path";
import { readdir as readdir2, readFile as readFile3 } from "node:fs/promises";
async function canOmitPageBridges(route, routesRoot) {
  if (!route || route.prerender !== true)
    return false;
  let csr = true;
  let ssr = true;
  for (const segment of buildLayoutChainCandidates(route.id).reverse()) {
    const dir = path5.join(routesRoot, segment);
    const entries = await readdir2(dir).catch(() => null);
    if (!entries)
      return false;
    const leaf = segment === route.id.replace(/^\//, "");
    for (const file of entries.sort()) {
      if (!/^\+(?:layout|page|server)(?:[.@]|$)/.test(file))
        continue;
      if (file.startsWith("+page") && !leaf)
        continue;
      if (file.startsWith("+server")) {
        if (leaf)
          return false;
        continue;
      }
      if (file.includes(".server") || file.includes("@"))
        return false;
      if (file.endsWith(".svelte"))
        continue;
      if (!/\.(?:js|ts)$/.test(file))
        return false;
      let source = await readFile3(path5.join(dir, file), "utf8");
      source = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, " ").trim();
      while (source) {
        const match = source.match(/^export\s+const\s+(csr|ssr|prerender|trailingSlash)\s*=\s*(true|false|'auto'|"auto"|'always'|"always"|'never'|"never"|'ignore'|"ignore")\s*(?:;|$|(?=\r?\n))/);
        if (!match)
          return false;
        if (match[1] === "csr") {
          if (!["true", "false"].includes(match[2]))
            return false;
          csr = match[2] === "true";
        }
        if (match[1] === "ssr") {
          if (!["true", "false"].includes(match[2]))
            return false;
          ssr = match[2] === "true";
        }
        if (match[1] === "prerender" && match[2] !== "true")
          return false;
        source = source.slice(match[0].length).trim();
      }
    }
  }
  return !csr && ssr;
}
function getBridgeFreePageGuard() {
  return `<?php
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method !== 'GET' && $method !== 'HEAD') {
    http_response_code(405);
    header('Allow: GET, HEAD');
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Method Not Allowed';
    exit;
}
header('Content-Type: text/html; charset=utf-8');
if ($method === 'HEAD') exit;
?>`;
}

// adapter/src/utils/guards.ts
import path6 from "node:path";
import os from "node:os";
import { readdir as readdir3, stat, readFile as readFile4 } from "node:fs/promises";
var DEFAULT_BUILD_IDENTITY_EXTENSIONS = [".php", ".html", ".json"];
var RESERVED_ROUTE_SEGMENTS = new Set([
  "_app",
  "_runtime",
  "_protected",
  "adapter",
  "server"
]);
var RESERVED_ROUTE_FILES = new Set([
  "__data",
  "__action",
  "router",
  "route-manifest",
  "compat"
]);
var REMOTE_FUNCTIONS_ALPHA_POLICY_MARKER = "remote-functions-alpha-policy";
var REMOTE_FUNCTIONS_UNSUPPORTED_MESSAGE = "sveltekit-php: SvelteKit remote functions are not supported by the PHP runtime in 1.0.2-alpha. Remote functions generate server HTTP endpoints that are not yet mapped through the PHP router. Disable kit.experimental.remoteFunctions and remove .remote.* files, or use a Node/edge adapter until remote-functions-alpha-policy has fixture proof.";
var REMOTE_FUNCTION_FILE_RE = /\.remote(?:\.svelte)?\.(?:js|ts|mjs|mts|cjs|cts)$/i;
function isInside(parent, child) {
  const rel = path6.relative(parent, child);
  return rel !== "" && !rel.startsWith("..") && !path6.isAbsolute(rel);
}
function isInsideOrSame(parent, child) {
  return path6.resolve(parent) === path6.resolve(child) || isInside(parent, child);
}
async function collectRemoteFunctionFiles(root) {
  const files = [];
  const visit = async (dir) => {
    let entries;
    try {
      entries = await readdir3(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const abs = path6.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === ".git" || entry.name === ".svelte-kit" || entry.name === "build") {
          continue;
        }
        await visit(abs);
      } else if (entry.isFile() && REMOTE_FUNCTION_FILE_RE.test(entry.name)) {
        files.push(abs);
      }
    }
  };
  await visit(root);
  return files;
}
async function assertRemoteFunctionsUnsupported(builder) {
  const kit = builder.config.kit;
  const remoteFunctionsEnabled = kit.experimental?.remoteFunctions === true;
  const cwd = path6.resolve(process.cwd());
  const roots = Array.from(new Set([
    path6.join(cwd, "src"),
    kit.files?.routes ? path6.resolve(kit.files.routes) : "",
    kit.files?.lib ? path6.resolve(kit.files.lib) : ""
  ].filter(Boolean)));
  const remoteFiles = (await Promise.all(roots.map((root) => collectRemoteFunctionFiles(root)))).flat().map((file) => path6.relative(cwd, file).replaceAll(path6.sep, "/")).sort();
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
      return parsed.filter((item) => typeof item === "string").map((item) => item.trim()).filter(Boolean).map((item) => path6.resolve(item));
    }
  } catch {}
  return trimmed.split(";").map((item) => item.trim()).filter(Boolean).map((item) => path6.resolve(item));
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
      entries = await readdir3(dir);
    } catch {
      return;
    }
    for (const entry of entries) {
      const file = path6.join(dir, entry);
      try {
        const info = await stat(file);
        if (info.isDirectory()) {
          await collectTextFiles(file);
        } else if (info.isFile() && extensions.has(path6.extname(file).toLowerCase())) {
          textFiles.push(file);
        }
      } catch {}
    }
  };
  await collectTextFiles(outDir);
  let corpus = "";
  for (const file of textFiles) {
    corpus += `
/* ${path6.relative(outDir, file)} */
`;
    corpus += await readFile4(file, "utf8");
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
  const conflicts = routes.map((route) => route.id).filter(Boolean).filter((routeId) => {
    const segments = normalizeRouteIdSegments(routeId);
    if (segments.length === 0)
      return false;
    const firstSegment = segments[0];
    const lastSegment = segments[segments.length - 1] ?? "";
    const lastBase = lastSegment.replace(/\.[^.]+$/, "");
    return RESERVED_ROUTE_SEGMENTS.has(firstSegment) || RESERVED_ROUTE_FILES.has(lastBase) || segments.some((segment) => !isRouteParamSegment(segment) && segment.includes(".."));
  });
  if (conflicts.length === 0)
    return;
  const message = [
    "sveltekit-php reserved route collision detected.",
    "These route ids overlap adapter-generated runtime paths and can break static assets, data/action dispatch, or protected PHP handler output:",
    ...conflicts.map((routeId) => `- ${routeId}`),
    "Rename these routes or move them under a non-reserved segment."
  ].join(`
`);
  if (strict) {
    throw new Error(message);
  }
  builder.log.warn(message);
}
function assertSafeBuildTarget(target, label, routesRoot) {
  const resolved = path6.resolve(target);
  const cwd = path6.resolve(process.cwd());
  const home = path6.resolve(os.homedir());
  const temp = path6.resolve(os.tmpdir());
  const root = path6.parse(resolved).root;
  const sourceRoots = [
    path6.join(cwd, "src"),
    path6.join(cwd, "adapter", "src"),
    path6.join(cwd, "scripts"),
    path6.join(cwd, "tests"),
    path6.resolve(routesRoot)
  ];
  const safeExternalRoots = normalizeSafeExternalRoots(process.env.SVELTEKIT_PHP_SAFE_EXTERNAL_ROOTS);
  if (resolved === root || resolved === cwd || resolved === home) {
    throw new Error(`Unsafe build target for ${label}: ${resolved}`);
  }
  if (sourceRoots.some((source) => resolved === source || isInside(source, resolved))) {
    throw new Error(`Unsafe build target for ${label}: ${resolved}`);
  }
  for (const safeRoot of safeExternalRoots) {
    const safeRootFsRoot = path6.parse(safeRoot).root;
    if (safeRoot === safeRootFsRoot || safeRoot === cwd || safeRoot === home || sourceRoots.some((source) => safeRoot === source || isInside(source, safeRoot))) {
      throw new Error(`Unsafe configured external build root for ${label}: ${safeRoot}`);
    }
  }
  const exactDenyRoots = new Set([temp]);
  const subtreeDenyRoots = [
    ...process.platform === "win32" ? [
      path6.resolve(process.env.SystemRoot || "C:\\Windows"),
      path6.resolve(path6.join(process.env.SystemRoot || "C:\\Windows", "System32"))
    ] : ["/etc", "/usr", "/var", "/opt", "/boot", "/dev", "/proc", "/sys"],
    path6.join(home, "Documents"),
    path6.join(home, "Downloads"),
    path6.join(home, "Desktop"),
    path6.join(home, "OneDrive")
  ].map((entry) => path6.resolve(entry));
  if (exactDenyRoots.has(resolved)) {
    throw new Error(`Unsafe build target for ${label}: ${resolved} (denied directory)`);
  }
  if (subtreeDenyRoots.some((deny) => resolved === deny || isInside(deny, resolved))) {
    throw new Error(`Unsafe build target for ${label}: ${resolved} (denied directory)`);
  }
  const isConfiguredExternalTarget = safeExternalRoots.some((safeRoot) => isInsideOrSame(safeRoot, resolved));
  if (!isInside(cwd, resolved) && !isInside(temp, resolved) && !isConfiguredExternalTarget) {
    throw new Error(`Unsafe build target for ${label}: ${resolved}`);
  }
}

// adapter/src/index.ts
var ADAPTER_VERSION = "1.1.0-alpha.7";
function buildStamp(mode, basePath, buildIdentity) {
  return {
    mode,
    basePath: basePath || "",
    adapterVersion: ADAPTER_VERSION,
    publicSiteId: process.env.PUBLIC_SITE_ID ?? null,
    publicSiteUrl: process.env.PUBLIC_SITE_URL ?? null,
    buildIdentity: buildIdentity ? {
      name: buildIdentity.name,
      requiredMarkers: buildIdentity.required,
      forbiddenMarkers: buildIdentity.forbidden,
      extensions: buildIdentity.extensions
    } : null,
    builtAt: new Date().toISOString()
  };
}
function sveltekitPhpAdapter(options = {}) {
  const normalizedOptions = normalizeAdapterOptions(options);
  const {
    ssr = true,
    out = "./build",
    assets = "./build",
    precompress = false,
    omitUnusedBridges = "auto",
    precomputeHydration = true,
    fallback,
    strict = true,
    baseMode,
    basePath: configuredBasePathOption
  } = normalizedOptions;
  const mode = normalizedOptions.mode;
  const debugEnabled = process.env.ADAPTER_DEBUG === "true" || process.env.SK_DEBUG === "true";
  const buildIdentity = resolveBuildIdentityContract(normalizedOptions.buildIdentity);
  return {
    name: "sveltekit-php",
    supports: {
      read: () => {
        if (mode === "js-ssr")
          return true;
        throw new Error("sveltekit-php: $app/server read is not supported in php-static production runtime. Use js-ssr for dynamic server reads, or prerender/copy the asset into public static output.");
      },
      instrumentation: () => {
        if (mode === "js-ssr")
          return true;
        throw new Error("sveltekit-php: instrumentation.server.js is not supported in php-static production runtime. Use js-ssr for JavaScript server instrumentation.");
      }
    },
    async emulate() {
      return {
        async platform({ prerender } = {}) {
          return {
            php: {
              adapter: "sveltekit-php",
              adapterVersion: ADAPTER_VERSION,
              mode,
              ssr,
              prerendering: Boolean(prerender),
              output: {
                out,
                assets,
                fallback: fallback === false ? false : typeof fallback === "string" ? fallback : "200.html",
                precompress,
                strict,
                baseMode
              },
              paths: {
                base: configuredBasePathOption ?? ""
              },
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
              buildIdentity: {
                configured: Boolean(buildIdentity)
              }
            }
          };
        }
      };
    },
    async adapt(kitBuilder) {
      const builder = normalizeBuilder(kitBuilder);
      const debug = (...args) => {
        if (debugEnabled)
          process.stdout.write(`${args.map(String).join(" ")}
`);
      };
      const debugMinor = (message) => {
        if (debugEnabled)
          builder.log.minor(message);
      };
      if (debugEnabled) {
        await writeFile("adapter_debug.log", JSON.stringify(options, null, 2));
      }
      const isUrlLike = (value) => /^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(value);
      const assetsIsUrl = isUrlLike(assets);
      const outDir = path7.resolve(out);
      const assetsDir = assetsIsUrl ? outDir : path7.resolve(assets);
      const privateServerDir = `${outDir}-server`;
      const tmpDir = builder.getBuildDirectory("sveltekit-php");
      const configuredBasePath = normalizeBasePathOption(configuredBasePathOption ?? builder.config.kit.paths.base ?? "") ?? "";
      const basePath = baseMode === "fixed" ? configuredBasePath : "";
      const routesBasePath = path7.resolve(builder.config.kit.files.routes);
      const trailingSlash = await readTrailingSlashFromRoute("/", routesBasePath) ?? "ignore";
      debug(`DEBUG: trailingSlash from root route: ${trailingSlash}`);
      const buildTimeBase = configuredBasePath;
      const compatCandidates = [
        fileURLToPath(new URL("./runtime/php-compat.php", import.meta.url)),
        fileURLToPath(new URL("./src/runtime/php-compat.php", import.meta.url))
      ];
      const compatSource = await exists(compatCandidates[0]) ? compatCandidates[0] : compatCandidates[1];
      const compatPhp = await readFile5(compatSource, "utf8");
      const isDevProxyServerFile = async (abs) => {
        const code = await readFile5(abs, "utf8");
        return code.includes("getPhpData") && code.includes("php-dev");
      };
      const isFile = async (abs) => {
        try {
          return (await stat2(abs)).isFile();
        } catch {
          return false;
        }
      };
      builder.log.minor(`Adapting for mode: ${mode}`);
      if (omitUnusedBridges === true && (mode !== "php-static" || baseMode !== "fixed" || !ssr)) {
        builder.log.warn("omitUnusedBridges retains bridges outside php-static with fixed baseMode and ssr enabled.");
      }
      let emittedPageBridges = false;
      let emittedInlinePage = false;
      let emittedApi = false;
      async function emitRuntime() {
        const modules = emittedPageBridges ? getBridgeRuntime(emittedInlinePage) : {};
        if (emittedApi)
          modules["api.php"] = getSharedApiPhp();
        for (const [filename, source] of Object.entries(modules)) {
          await writeFile(path7.join(outDir, "_runtime", filename), source, "utf8");
        }
      }
      builder.log.minor("Cleaning output/temp");
      await assertRemoteFunctionsUnsupported(builder);
      validateReservedRouteIds(builder.routes, strict, builder);
      assertSafeBuildTarget(outDir, "out", builder.config.kit.files.routes);
      if (!assetsIsUrl)
        assertSafeBuildTarget(assetsDir, "assets", builder.config.kit.files.routes);
      assertSafeBuildTarget(tmpDir, "tmp", builder.config.kit.files.routes);
      if (mode === "js-ssr") {
        assertSafeBuildTarget(privateServerDir, "private server", builder.config.kit.files.routes);
        if (!assetsIsUrl) {
          const overlaps = (parent, child) => {
            const rel = path7.relative(parent, child);
            return rel === "" || !rel.startsWith(`..${path7.sep}`) && rel !== ".." && !path7.isAbsolute(rel);
          };
          if (overlaps(assetsDir, privateServerDir) || overlaps(privateServerDir, assetsDir)) {
            throw new Error("sveltekit-php: private server output must not overlap public assets");
          }
        }
        if (await exists(privateServerDir)) {
          const entries = await readdir4(privateServerDir);
          if (entries.length > 0 && !entries.includes(".sveltekit-php-server")) {
            throw new Error("sveltekit-php: refusing to clean an unowned private server directory");
          }
        }
      }
      const clean = (dir) => cleanBuildDirectory(dir, { strict, warn: (message) => builder.log.warn(message) });
      await clean(outDir);
      if (!assetsIsUrl && assetsDir !== outDir)
        await clean(assetsDir);
      await clean(tmpDir);
      if (mode === "js-ssr")
        await clean(privateServerDir);
      builder.mkdirp(outDir);
      if (!assetsIsUrl && assetsDir !== outDir)
        builder.mkdirp(assetsDir);
      builder.mkdirp(tmpDir);
      builder.log.minor("Writing client assets");
      builder.writeClient(assetsDir);
      if (mode === "js-ssr" && assetsDir !== outDir) {
        builder.log.minor("Copying client assets to outDir for js-ssr");
        builder.writeClient(outDir);
      }
      builder.log.minor("Prerendering pages");
      const prerenderedRoot = path7.join(tmpDir, "prerendered");
      builder.mkdirp(prerenderedRoot);
      builder.writePrerendered(prerenderedRoot);
      if (fallback) {
        const fallbackFile = typeof fallback === "string" ? fallback : "200.html";
        builder.log.minor(`Generating fallback page: ${fallbackFile}`);
        const fallbackSrc = resolveContainedOutputPath(prerenderedRoot, fallbackFile, "fallback source");
        builder.mkdirp(path7.dirname(fallbackSrc));
        await builder.generateFallback(fallbackSrc);
        const fallbackDest = resolveContainedOutputPath(outDir, fallbackFile, "fallback destination");
        await builder.copy(fallbackSrc, fallbackDest);
      }
      const normalizeServerRel = (rel) => {
        if (rel.endsWith("/+page.server@.php"))
          return rel.replace("/+page.server@.php", "/+page@.server.php");
        if (rel.endsWith("/+layout.server@.php"))
          return rel.replace("/+layout.server@.php", "/+layout@.server.php");
        return rel;
      };
      const routesBaseFs = path7.resolve(builder.config.kit.files.routes);
      const routesBasePosix = posixify(routesBaseFs);
      const phpServerFilesAll = await import_tiny_glob.default("**/+*.server.php", {
        cwd: routesBaseFs,
        absolute: true
      });
      const phpEndpointFilesAll = await import_tiny_glob.default("**/+server.php", {
        cwd: routesBaseFs,
        absolute: true
      });
      const allPhpRel = new Set([...phpServerFilesAll, ...phpEndpointFilesAll].map(posixify).map((abs) => {
        const rel = abs.startsWith(routesBasePosix) ? abs.slice(routesBasePosix.length) : abs;
        return rel.startsWith("/") ? rel : "/" + rel;
      }));
      const allServerRelPosix = new Set([...phpServerFilesAll, ...phpEndpointFilesAll].map(posixify).map((abs) => {
        const rel = abs.startsWith(routesBasePosix) ? abs.slice(routesBasePosix.length) : abs;
        return normalizeServerRel(rel.startsWith("/") ? rel : "/" + rel);
      }));
      const protectedMap = new Map;
      const fnPrefixMap = new Map;
      for (const rel of allServerRelPosix) {
        const prefix = fnPrefixForServerFile(rel);
        fnPrefixMap.set(rel, prefix);
        const protectedRel = "/_protected/" + rel.replace(/^\//, "").replace(/\//g, "__").replace(/\+layout\.server\.php$/i, "_layout.php").replace(/\+page\.server\.php$/i, "_page.php").replace(/\+server\.php$/i, "_server.php").replace(/\.server\.php$/i, ".php");
        protectedMap.set(rel, protectedRel);
      }
      const usedServerFiles = new Set;
      debugMinor(`DEBUG: Searching for JS/TS files in: ${routesBaseFs}`);
      const tsServerFiles = await import_tiny_glob.default("**/+*.server.{js,ts}", {
        cwd: routesBaseFs,
        absolute: true
      });
      const tsEndpointFiles = await import_tiny_glob.default("**/+server.{js,ts}", {
        cwd: routesBaseFs,
        absolute: true
      });
      const allServerTsJsFs = [...tsServerFiles, ...tsEndpointFiles];
      debugMinor(`DEBUG: Found ${tsServerFiles.length} +*.server.{js,ts} files`);
      debugMinor(`DEBUG: Found ${tsEndpointFiles.length} +server.{js,ts} files`);
      debugMinor(`DEBUG: Total allServerTsJsFs files: ${allServerTsJsFs.length}`);
      allServerTsJsFs.forEach((file) => {
        debugMinor(`DEBUG: Discovered JS/TS file: ${file}`);
      });
      const allServerTsJsRel = new Set(allServerTsJsFs.map(posixify).map((abs) => {
        const rel = abs.startsWith(routesBasePosix) ? abs.slice(routesBasePosix.length) : abs;
        return normalizeServerRel(rel.startsWith("/") ? rel : "/" + rel);
      }));
      for (const rel of allServerTsJsRel) {
        const prefix = fnPrefixForServerFile(rel);
        fnPrefixMap.set(rel, prefix);
        const protectedRel = "/_protected/" + rel.replace(/^\//, "").replace(/\//g, "__").replace(/\+layout\.server\.(js|ts)$/i, "_layout.php").replace(/\+page\.server\.(js|ts)$/i, "_page.php").replace(/\+server\.(js|ts)$/i, "_server.php");
        protectedMap.set(rel, protectedRel);
      }
      const validTsFiles = new Set;
      for (const abs of allServerTsJsFs) {
        if (await isDevProxyServerFile(abs))
          continue;
        const rel = posixify(abs);
        const sliced = rel.startsWith(routesBasePosix) ? rel.slice(routesBasePosix.length) : rel;
        const normalized = normalizeServerRel(sliced.startsWith("/") ? sliced : "/" + sliced);
        validTsFiles.add(normalized);
      }
      const serverKey = (rel) => {
        const normalized = normalizeServerRel(rel);
        const lastSlash = normalized.lastIndexOf("/");
        const dir = lastSlash === -1 ? "" : normalized.slice(0, lastSlash);
        const file = lastSlash === -1 ? normalized : normalized.slice(lastSlash + 1);
        let kind = "server";
        if (file.startsWith("+page"))
          kind = "page";
        if (file.startsWith("+layout"))
          kind = "layout";
        return `${dir}:${kind}`;
      };
      const conflicts = [];
      const phpMap = new Map;
      for (const rel of allPhpRel) {
        const key = serverKey(rel);
        const list = phpMap.get(key);
        if (!list) {
          phpMap.set(key, [rel]);
        } else {
          list.push(rel);
        }
      }
      const tsMap = new Map;
      for (const rel of validTsFiles) {
        const key = serverKey(rel);
        const list = tsMap.get(key);
        if (!list) {
          tsMap.set(key, [rel]);
        } else {
          list.push(rel);
        }
      }
      const effectivePhpFiles = new Set;
      const effectiveTsFiles = new Set;
      const allKeys = new Set([...phpMap.keys(), ...tsMap.keys()]);
      for (const key of allKeys) {
        const phps = phpMap.get(key) || [];
        const tss = tsMap.get(key) || [];
        if (phps.length > 1) {
          conflicts.push(`Multiple PHP modules for ${key}: ${phps.join(", ")}`);
        }
        if (tss.length > 1) {
          conflicts.push(`Multiple TS/JS modules for ${key}: ${tss.join(", ")}`);
        }
        if (phps.length > 0 && tss.length > 0) {
          if (mode === "php-static") {
            effectivePhpFiles.add(phps[0]);
            builder.log.minor(`Mode ${mode}: Precedence -> Using PHP (${phps[0]}) for ${key}, ignoring TS/JS (${tss[0]})`);
          } else if (mode === "js-ssr") {
            effectiveTsFiles.add(tss[0]);
            builder.log.minor(`Mode ${mode}: Precedence -> Using TS/JS (${tss[0]}) for ${key}, ignoring PHP (${phps[0]})`);
          } else {
            conflicts.push(`${phps[0]} <-> ${tss[0]}`);
          }
        } else if (phps.length > 0) {
          effectivePhpFiles.add(phps[0]);
        } else if (tss.length > 0) {
          effectiveTsFiles.add(tss[0]);
        }
      }
      if (conflicts.length) {
        const prefix = path7.relative(".", builder.config.kit.files.routes);
        const errorLines = [
          "Conflicting PHP and TS/JS server modules detected:",
          ...conflicts.map((c) => "- " + path7.posix.join(prefix, c))
        ];
        if (strict) {
          builder.log.error(errorLines.join(`
`));
          throw new Error("Conflicting server modules detected");
        } else {
          builder.log.warn(errorLines.join(`
`));
          builder.log.warn("Continuing because strict mode is disabled.");
        }
      }
      const normalizedPhpSourceCache = new Map;
      for (const rel of effectivePhpFiles) {
        const normalized = normalizeServerRel(rel);
        const prefix = fnPrefixMap.get(normalized);
        if (!prefix) {
          throw new Error(`Missing PHP handler prefix for ${normalized}`);
        }
        const absFs = path7.join(routesBaseFs, stripLeadingSlash(rel));
        const src = await readFile5(absFs, "utf8");
        const normalizedSource = normalizePhpHandlerSource(src, normalized, prefix);
        normalizedPhpSourceCache.set(normalized, normalizedSource);
      }
      const layoutsWithoutPosition = new Set;
      async function getRouteDeps(routeIdPosix) {
        const chain = buildLayoutChainCandidates(routeIdPosix);
        const activeSegments = [];
        let stop = false;
        for (const seg of chain) {
          activeSegments.push(seg);
          const base = seg ? "/" + seg : "";
          const rid = stripLeadingSlash(seg);
          const isPage = seg === chain[0];
          if (isPage) {
            const pageResetA = "/" + (rid ? rid + "/" : "") + "+page@.server.php";
            const pageResetB = "/" + (rid ? rid + "/" : "") + "+page.server@.php";
            if (allServerRelPosix.has(pageResetA) || allServerRelPosix.has(pageResetB)) {
              stop = true;
            }
          } else {
            const layoutResetA = base + "/+layout@.server.php";
            const layoutResetB = base + "/+layout.server@.php";
            if (allServerRelPosix.has(layoutResetA) || allServerRelPosix.has(layoutResetB)) {
              stop = true;
            }
          }
          if (stop)
            break;
        }
        const hierarchy = activeSegments.reverse();
        const files = [];
        const loadMapItems = [];
        const folders = await pageDataFolders(routeIdPosix, routesBaseFs);
        hierarchy.forEach((seg, i) => {
          const base = seg ? "/" + seg : "";
          const rid = stripLeadingSlash(seg);
          const isLast = i === hierarchy.length - 1;
          const layoutCandidates = [
            base + "/+layout.server.php",
            base + "/+layout@.server.php",
            base + "/+layout.server@.php"
          ];
          const layoutFound = layoutCandidates.find((c) => allServerRelPosix.has(c));
          if (layoutFound) {
            files.push(layoutFound);
            const prefix = fnPrefixMap.get(layoutFound);
            if (prefix) {
              const position = folders.findIndex((f) => f.folder === seg && !f.empty);
              loadMapItems.push({ index: position, fn: prefix + "_load" });
              if (mode === "php-static" && position < 0 && !layoutsWithoutPosition.has(layoutFound)) {
                layoutsWithoutPosition.add(layoutFound);
                builder.log.warn(`${layoutFound} runs, but the browser does not receive its data: SvelteKit has no layout in that folder. Add a +layout.svelte or +layout.server.js next to it, or read the data through parentdata.`);
              }
            }
          }
          if (isLast) {
            const pageCandidates = [
              "/" + (rid ? rid + "/" : "") + "+page.server.php",
              "/" + (rid ? rid + "/" : "") + "+page@.server.php",
              "/" + (rid ? rid + "/" : "") + "+page.server@.php"
            ];
            const pageFound = pageCandidates.find((c) => allServerRelPosix.has(c));
            if (pageFound) {
              files.push(pageFound);
              const prefix = fnPrefixMap.get(pageFound);
              if (prefix) {
                loadMapItems.push({ index: "PAGE", fn: prefix + "_load" });
              }
            }
          }
        });
        return {
          files,
          loadMapItems,
          nodeCount: folders.length + 1,
          gaps: folders.flatMap((f, i) => f.empty ? [i] : [])
        };
      }
      const loadMapPhp = (items, nodeCount) => {
        const page = nodeCount - 1;
        const keys = items.map(({ index }, i) => index === "PAGE" ? page : index >= 0 && index < page ? index : `none${i}`);
        return `[${items.map(({ fn }, i) => `'${keys[i]}' => '${fn}'`).join(", ")}]`;
      };
      const prerenderedEndpointRoutes = new Set;
      const isEndpointOnlyRoute = async (route) => {
        if (!route)
          return false;
        const metadata = route;
        if (Array.isArray(metadata.page?.methods) && Array.isArray(metadata.api?.methods)) {
          return metadata.page.methods.length === 0 && metadata.api.methods.length > 0;
        }
        const routeDir = path7.join(routesBaseFs, stripLeadingSlash(route.id));
        const entries = await readdir4(routeDir).catch(() => []);
        return entries.some((file) => /^\+server\.(?:[jt]s|php)$/.test(file)) && !entries.some((file) => /^\+page(?:@[^.]*)?\./.test(file));
      };
      const localPrerenderPath = (navPath) => buildTimeBase && (navPath === buildTimeBase || navPath.startsWith(buildTimeBase + "/")) ? navPath.slice(buildTimeBase.length) || "/" : navPath;
      const prerenderedAssets = builder.prerendered.assets;
      for (const [navPath] of prerenderedAssets ?? []) {
        const localPath = localPrerenderPath(navPath);
        const route = findRouteForNavPath(builder, localPath);
        if (route && await isEndpointOnlyRoute(route) && await isFile(path7.join(prerenderedRoot, stripLeadingSlash(localPath)))) {
          prerenderedEndpointRoutes.add(route.id);
        }
      }
      const confirmPrerender = createPrerenderProof(builder);
      const pending = [];
      const runtimeDir = path7.join(prerenderedRoot, "_runtime");
      const emittedLayouts = new Set;
      async function emitModule(targetDir, navPath, page) {
        builder.mkdirp(runtimeDir);
        if (page.layout && !emittedLayouts.has(page.layout.filename)) {
          await writeFile(path7.join(runtimeDir, page.layout.filename), page.layout.source, "utf8");
          emittedLayouts.add(page.layout.filename);
        }
        await writeFile(path7.join(runtimeDir, page.filename), page.source, "utf8");
        await writeFile(path7.join(targetDir, "__data.php"), page.dataEntry, "utf8");
        if (page.precomputed)
          builder.log.minor("Precomputed static hydration: " + navPath);
      }
      for (const [navPathRaw, filePath] of builder.prerendered.pages) {
        const navPath = navPathRaw;
        builder.log.minor("Preparing PHP route: " + navPath);
        debug(`DEBUG: Processing prerendered route: ${navPath}`);
        const routePath = localPrerenderPath(navPath);
        const route = findRouteForNavPath(builder, routePath);
        const routeId = route?.id ?? routePath;
        if (await isEndpointOnlyRoute(route)) {
          prerenderedEndpointRoutes.add(routeId);
          builder.log.minor("Preserving prerendered endpoint: " + navPath);
          continue;
        }
        if (navPath.includes("matrix")) {
          debug(`DEBUG: Route for ${navPath}:`, JSON.stringify(route, null, 2));
          const routeConfig = route && typeof route === "object" && "config" in route ? route.config : undefined;
          debug(`DEBUG: Route config for ${navPath}:`, JSON.stringify(routeConfig, null, 2));
        }
        const { phpRegex: routeRegex, phpMap: routeParamMapPhp } = compilePhpRouteMatcher(routeId);
        const routeDeps = await getRouteDeps(routeId);
        const { files: deps, loadMapItems } = routeDeps;
        for (const d of deps)
          usedServerFiles.add(d);
        const htmlFs = path7.join(prerenderedRoot, filePath.file);
        const htmlDir = path7.dirname(htmlFs);
        const htmlBasename = path7.basename(htmlFs);
        if (!/\.(html|php)$/i.test(htmlBasename)) {
          debug(`DEBUG: Skipping non-page prerendered output: ${filePath.file}`);
          continue;
        }
        const isIndex = htmlBasename === "index.html" || htmlBasename === "index.php";
        let fallbackFile = "200.html";
        if (typeof fallback === "string" && fallback)
          fallbackFile = fallback;
        const isFallback = htmlBasename === fallbackFile;
        if (isFallback) {
          const fallbackDest = path7.join(outDir, htmlBasename);
          await builder.copy(htmlFs, fallbackDest);
          continue;
        }
        let targetDir = htmlDir;
        let targetHtmlFs = htmlFs;
        let requirePrefix = "";
        if (!isIndex && !isFallback) {
          const name = htmlBasename.replace(/\.(html|php)$/i, "");
          targetDir = path7.join(htmlDir, name);
          targetHtmlFs = path7.join(targetDir, "index.html");
          requirePrefix = "";
        }
        builder.mkdirp(targetDir);
        if (!await exists(htmlFs)) {
          builder.log.warn("HTML file not found: " + htmlFs + ". Skipping route.");
          continue;
        }
        if (mode === "js-ssr") {
          if (htmlFs !== targetHtmlFs) {
            await builder.copy(htmlFs, targetHtmlFs);
          }
          continue;
        }
        const candidates = [
          path7.join(prerenderedRoot, stripLeadingSlash(localPrerenderPath(navPath)), "__data.json"),
          path7.join(prerenderedRoot, stripLeadingSlash(navPath), "__data.json")
        ];
        if (!htmlFs.endsWith("index.html") && htmlFs.endsWith(".html")) {
          const baseName = path7.basename(htmlFs, ".html");
          candidates.push(path7.join(htmlDir, baseName, "__data.json"));
        }
        candidates.push(path7.join(htmlDir, "__data.json"));
        let html = await readFile5(htmlFs, "utf8");
        const injectBaseHref = (html2, basePath2) => {
          if (baseMode === "auto") {
            html2 = html2.replace(/<base\s[^>]*>/i, "");
          }
          if (/<base\s/i.test(html2))
            return html2;
          if (baseMode === "auto") {
            const phpHref = "<?php echo htmlspecialchars(sk_base_href(), ENT_QUOTES); ?>";
            return html2.replace(/<head(\s[^>]*)?>/i, (m) => `${m}
  <base href="${phpHref}">`);
          } else {
            if (!basePath2)
              return html2;
            const href = basePath2.replace(/\/$/, "") + "/";
            return html2.replace(/<head(\s[^>]*)?>/i, (m) => `${m}
  <base href="${href}">`);
          }
        };
        const rewriteAssetUrls = (html2) => {
          if (baseMode === "auto") {
            const phpBaseHref = "<?php echo htmlspecialchars(sk_base_href(), ENT_QUOTES); ?>";
            if (buildTimeBase && buildTimeBase !== "/") {
              const basePattern = buildTimeBase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
              const regex = new RegExp(`\\s(src|href)=(["'])${basePattern}/_app/`, "g");
              html2 = html2.replace(regex, (match, attr, quote) => {
                return ` ${attr}=${quote}${phpBaseHref}_app/`;
              });
            }
            html2 = html2.replace(/\s(src|href)="(\/|\.\/)?_app\//g, (match, attr) => {
              return ` ${attr}="${phpBaseHref}_app/`;
            });
            html2 = html2.replace(/\s(src|href)='(\/|\.\/)?_app\//g, (match, attr) => {
              return ` ${attr}='${phpBaseHref}_app/`;
            });
          }
          return html2;
        };
        const patchBootConfig = (html2) => {
          if (baseMode !== "auto")
            return html2;
          return html2.replace(/<script[^>]*>([\s\S]*?)<\/script>/g, (match, content) => {
            if (!content.includes("__sveltekit_"))
              return match;
            let newContent = content;
            newContent = newContent.replace(/(["']?)base\1:\s*(["']).*?\2/g, (m, q1) => {
              return `${q1}base${q1}: <?php echo json_encode(sk_base_path()); ?>`;
            });
            newContent = newContent.replace(/(["']?)assets\1:\s*(["']).*?\2/g, (m, q1) => {
              return `${q1}assets${q1}: <?php echo json_encode(sk_base_path()); ?>`;
            });
            return match.replace(content, newContent);
          });
        };
        html = injectBaseHref(html, basePath);
        html = rewriteAssetUrls(html);
        html = patchBootConfig(html);
        const inlineData = rewriteInlineData(html);
        const inlineMode = inlineData?.mode ?? "unknown";
        if (omitUnusedBridges && mode === "php-static" && matchingRoutes(builder, routePath).length === 1 && ssr && baseMode === "fixed" && !html.includes("__sveltekit_") && !(await Promise.all(candidates.map(exists))).some(Boolean) && await canOmitPageBridges(route, routesBaseFs)) {
          targetDir = path7.join(prerenderedRoot, stripLeadingSlash(navPath));
          builder.mkdirp(targetDir);
          const targetPhp = path7.join(targetDir, "index.php");
          await writeFile(targetPhp, getBridgeFreePageGuard() + html, "utf8");
          if (htmlFs !== targetPhp)
            await builder.rimraf(htmlFs);
          builder.log.minor("Omitted unused page bridges: " + navPath);
          continue;
        }
        let templateJsonFs = null;
        let templateJson = '{"type":"data","nodes":[]}';
        let nodeCount = 0;
        for (const c of candidates) {
          if (await exists(c)) {
            templateJsonFs = c;
            break;
          }
        }
        if (templateJsonFs) {
          try {
            templateJson = await readFile5(templateJsonFs, "utf8");
          } catch (e) {
            builder.log.warn(`Failed to read ${templateJsonFs} despite existence check: ${e}. Using synthesized template.`);
            templateJsonFs = null;
          }
        }
        if (templateJsonFs) {
          try {
            const parsed = JSON.parse(templateJson);
            if (Array.isArray(parsed.nodes)) {
              nodeCount = parsed.nodes.length;
            }
          } catch (e) {
            if (templateJson.includes(`
`)) {
              const firstLine = templateJson.split(`
`)[0];
              try {
                const parsed = JSON.parse(firstLine);
                if (Array.isArray(parsed.nodes)) {
                  nodeCount = parsed.nodes.length;
                  templateJson = firstLine;
                  builder.log.minor(`Detected streaming JSON for ${templateJsonFs}, using first line as template.`);
                }
              } catch (e2) {
                builder.log.warn(`Failed to parse first line of ${templateJsonFs}: ${e2}`);
              }
            } else {
              builder.log.warn(`Failed to parse ${templateJsonFs}: ${e}`);
            }
          }
        } else {
          const nodeIdsMatch = html.match(/node_ids\s*:\s*\[([\d,\s]+)\]/);
          if (nodeIdsMatch) {
            const ids = nodeIdsMatch[1].split(",").filter((s) => s.trim() !== "");
            nodeCount = ids.length;
          } else {
            nodeCount = loadMapItems.length ? routeDeps.nodeCount : 2;
          }
          if (loadMapItems.length && nodeCount + routeDeps.gaps.length === routeDeps.nodeCount) {
            nodeCount = routeDeps.nodeCount;
          }
          const nodes = new Array(nodeCount).fill(null);
          const synthTemplate = { type: "data", nodes };
          templateJson = JSON.stringify(synthTemplate);
        }
        if (nodeCount === 0) {
          const nodeIdsMatch = html.match(/node_ids:\s*\[([\d,\s]+)\]/);
          if (nodeIdsMatch) {
            const ids = nodeIdsMatch[1].split(",").filter((s) => s.trim() !== "");
            nodeCount = ids.length;
          }
        }
        if (nodeCount === 0) {
          nodeCount = 2;
        }
        const gaps = nodeCount === routeDeps.nodeCount ? routeDeps.gaps : [];
        const fsPath = navPath;
        targetDir = path7.join(prerenderedRoot, stripLeadingSlash(fsPath));
        builder.mkdirp(targetDir);
        const relToRoot = phpRelToRootFromNav(fsPath);
        const includes = deps.map((d) => {
          const protectedRel = protectedMap.get(d);
          return protectedRel ? "require_once __DIR__ . '/" + relToRoot + protectedRel.replace(/^\//, "") + "';" : "";
        }).filter(Boolean);
        const loadFnsPhp = loadMapPhp(loadMapItems, nodeCount);
        const pageDep = deps.find((d) => d.includes("+page.server"));
        const pagePrefix = pageDep ? fnPrefixMap.get(pageDep) : null;
        const appHashMatch = html.match(/__sveltekit_(\w+)/);
        const appHash = appHashMatch ? `__sveltekit_${appHashMatch[1]}` : "__sveltekit_unknown";
        const dataPhp = getDataPhp(includes, basePath, relToRoot, gaps).replace("PLACEHOLDER_ROUTE_ID", () => phpArrayString(navPath)).replace("PLACEHOLDER_TEMPLATE_B64", Buffer.from(templateJson, "utf8").toString("base64")).replace("PLACEHOLDER_ROUTE_REGEX", routeRegex).replace("PLACEHOLDER_ROUTE_PARAM_MAP", routeParamMapPhp).replace("PLACEHOLDER_LOAD_FNS", loadFnsPhp).replace("PLACEHOLDER_INLINE_MODE", JSON.stringify(inlineMode)).replaceAll("PLACEHOLDER_APP_ID", appHash);
        const missingAction = mode === "php-static" && !!omitUnusedBridges && route?.prerender === true && !deps.length && !pagePrefix;
        const staticGet = !!(ssr && inlineData && missingAction && baseMode === "fixed" && inlineMode === "nodes" && !loadMapItems.length && !gaps.length && !html.includes("<?") && !html.includes(".resolve(") && route && await confirmPrerender(matchingRoutes(builder, routePath), route, inlineData.nodeIds));
        const precompute = staticGet && (typeof precomputeHydration === "function" ? precomputeHydration(routePath) : precomputeHydration);
        if (typeof precompute !== "boolean")
          throw new Error("sveltekit-php: precomputeHydration must return a boolean.");
        const actionPhp = missingAction ? getMissingActionPhp(relToRoot) : getActionPhp(includes, navPath, pagePrefix ?? null, relToRoot);
        const dataDir = targetDir;
        requirePrefix = "";
        if (!ssr || !inlineData)
          await writeFile(path7.join(dataDir, "__data.php"), dataPhp, "utf8");
        await writeFile(path7.join(dataDir, "__action.php"), actionPhp, "utf8");
        emittedPageBridges = true;
        if (ssr) {
          debug(`DEBUG: SSR is enabled for ${navPath}. Converting HTML to PHP.`);
          if (inlineData) {
            html = inlineData.html;
            html = html.replace(/<script>__sveltekit_[A-Za-z0-9_]+\.resolve\([\s\S]*?<\/script>\s*/g, "");
            emittedInlinePage = true;
            const input = { dataPhp, relToRoot, templateJson, staticGet, precompute };
            let bootstrap = "";
            if (canShareLayout(input)) {
              pending.push({ targetDir, navPath, input });
            } else {
              const page = buildPageModule(input);
              await emitModule(targetDir, navPath, page);
              bootstrap = page.bootstrap;
            }
            const footer = getFooterPhp(relToRoot);
            html = bootstrap + html.replace(/<\/body>/i, `${footer}
</body>`);
          } else {
            const bootstrap = getMinimalBootstrapPhp(requirePrefix, relToRoot);
            html = bootstrap + html;
          }
          if (templateJsonFs)
            await builder.rimraf(templateJsonFs);
          const targetPhp = path7.join(targetDir, "index.php");
          debug(`DEBUG: Writing converted PHP to ${targetPhp}`);
          await writeFile(targetPhp, html, "utf8");
          if (await exists(htmlFs)) {
            debug(`DEBUG: Removing original HTML ${htmlFs}`);
            await builder.rimraf(htmlFs);
          }
        } else {
          const targetPhp = path7.join(targetDir, "index.php");
          if (htmlFs !== targetPhp) {
            await rename(htmlFs, targetPhp);
          }
        }
      }
      const pages = buildPageModules(pending.map((p) => p.input));
      for (const [i, { targetDir, navPath }] of pending.entries()) {
        const page = pages[i];
        await emitModule(targetDir, navPath, page);
        const file = path7.join(targetDir, "index.php");
        await writeFile(file, page.bootstrap + await readFile5(file, "utf8"), "utf8");
      }
      debugMinor(`DEBUG: About to check mode. Current mode: ${mode}`);
      debug(`DEBUG: About to check mode. Current mode: ${mode}`);
      if (mode === "js-ssr") {
        builder.log.minor("Generating JavaScript SSR sidecar output");
        builder.copy(prerenderedRoot, outDir);
        const possibleRootPhp = path7.join(outDir, "index.php");
        if (await exists(possibleRootPhp)) {
          builder.log.minor("Renaming prerendered root index.php to _home.php for js-ssr mode");
          await rename(possibleRootPhp, path7.join(outDir, "_home.php"));
        }
        builder.mkdirp(path7.join(outDir, "_runtime"));
        await writeFile(path7.join(outDir, "_runtime", "compat.php"), compatPhp, "utf8");
        const serverDir = privateServerDir;
        builder.mkdirp(serverDir);
        await writeFile(path7.join(serverDir, ".sveltekit-php-server"), `sveltekit-php private server output
`);
        builder.writeServer(serverDir);
        const serverInstance = typeof builder.generateServerInstance === "function";
        if (serverInstance) {
          builder.generateServerInstance(path7.join(serverDir, "instance.js"), {
            serverDirectory: serverDir
          });
        } else {
          const manifest = builder.generateManifest({ relativePath: "." });
          await writeFile(path7.join(serverDir, "manifest.js"), `export const manifest = ${manifest};
`);
        }
        const handler = getNodeHandlerMjs(basePath, serverInstance);
        await writeFile(path7.join(serverDir, "handler.mjs"), handler);
        if (builder.hasServerInstrumentationFile?.()) {
          const initializer = builder.createInstrumentationInitializer?.({
            outputDirectory: serverDir,
            serverDirectory: serverDir
          });
          if (!builder.instrument)
            throw new Error("sveltekit-php: builder cannot instrument the JavaScript sidecar");
          builder.instrument({
            entrypoint: path7.join(serverDir, "handler.mjs"),
            instrumentation: path7.join(serverDir, "instrumentation.server.js"),
            start: path7.join(serverDir, "handler-start.mjs"),
            ...initializer ? { initializer } : {},
            module: { exports: [] }
          });
        }
        const sidecarUrl = process.env.PHP_SIDECAR_URL || "http://127.0.0.1:3000";
        const proxy = getPhpProxy(sidecarUrl, basePath);
        await writeFile(path7.join(outDir, "index.php"), proxy);
        const htaccess = getHtaccess("js-ssr", basePath || "", precompress, undefined, trailingSlash);
        await writeFile(path7.join(outDir, ".htaccess"), htaccess.trim());
        if (precompress) {
          builder.log.minor("Compressing assets");
          await builder.compress(outDir);
          if (assetsDir !== outDir) {
            await builder.compress(assetsDir);
          }
        }
        const phpApiFiles = await import_tiny_glob.default("**/+server.php", { cwd: routesBaseFs });
        for (const file of phpApiFiles) {
          const srcFile = path7.join(routesBaseFs, file);
          const rel = posixify(srcFile);
          const sliced = rel.startsWith(routesBasePosix) ? rel.slice(routesBasePosix.length) : rel;
          const normalized = sliced.startsWith("/") ? sliced : "/" + sliced;
          if (!effectivePhpFiles.has(normalized)) {
            builder.log.minor(`Skipping shadowed/ignored PHP file: ${file}`);
            continue;
          }
          const routeDir = path7.dirname(file);
          const destDir = path7.join(outDir, routeDir);
          builder.mkdirp(destDir);
          await builder.copy(srcFile, path7.join(destDir, "_server.php"));
          const siblingPageCandidates = [
            path7.join(routesBaseFs, routeDir, "+page.svelte"),
            path7.join(routesBaseFs, routeDir, "+page.js"),
            path7.join(routesBaseFs, routeDir, "+page.ts"),
            path7.join(routesBaseFs, routeDir, "+page.server.js"),
            path7.join(routesBaseFs, routeDir, "+page.server.ts")
          ];
          let hasSiblingPage = false;
          for (const c of siblingPageCandidates) {
            if (await exists(c)) {
              hasSiblingPage = true;
              break;
            }
          }
          const relToRoot = path7.relative(destDir, outDir).replace(/\\/g, "/");
          const possibleHtml = destDir + ".html";
          if (await exists(possibleHtml)) {
            builder.log.minor(`Moving conflicting prerendered file ${possibleHtml} to ${path7.join(destDir, "index.html")}`);
            await rename(possibleHtml, path7.join(destDir, "index.html"));
            hasSiblingPage = true;
          }
          const wrapper = getStandaloneApiPhp("_server.php", hasSiblingPage ? relToRoot : undefined);
          await writeFile(path7.join(destDir, "index.php"), wrapper);
        }
        builder.log.minor("Generating router.php");
        const router = getRouterPhp(basePath, "js-ssr", fallback);
        await writeFile(path7.join(outDir, "router.php"), router, "utf8");
        builder.log.minor("Writing build stamp");
        const stamp = buildStamp(mode, basePath, buildIdentity);
        builder.mkdirp(path7.join(outDir, "_runtime"));
        await writeFile(path7.join(outDir, "_runtime", "build-stamp.json"), JSON.stringify(stamp, null, 2), "utf8");
        if (mode === "js-ssr") {
          const jsSsrOutputRoot = outDir;
          if (strict !== false) {
            const dynamic = builder.routes.filter((r) => r.prerender !== true);
            const trulyDynamic = dynamic.filter((r) => {
              const id = r.id.startsWith("/") ? r.id : "/" + r.id;
              const candidateServer = id + "/+server.php";
              const candidatePageServer = id + "/+page.server.php";
              if (allServerRelPosix.has(candidateServer) || allServerRelPosix.has(candidatePageServer)) {
                return false;
              }
              return true;
            });
            if (trulyDynamic.length) {
              const prefix = path7.relative(".", builder.config.kit.files.routes);
              const errorLines = [
                "Non-prerenderable routes detected:",
                "This adapter will build, but these routes require a fallback strategy to render at runtime."
              ];
              trulyDynamic.forEach((r) => {
                errorLines.push("- " + path7.posix.join(prefix, r.id));
              });
              if (!fallback) {
                errorLines.push("Set kit.prerender.fallback or adapter fallback if you want SPA-style fallback.");
              }
              builder.log.warn(errorLines.join(`
`));
            }
          }
          builder.log.minor("Prerendered pages: " + Array.from(builder.prerendered.pages.entries()).map(([k, v]) => k + " -> " + v.file).join(", "));
          builder.log.minor("Generating API endpoints");
          for (const relPosix of allServerRelPosix) {
            if (relPosix.endsWith("+server.php")) {
              const routeDir = path7.dirname(relPosix);
              const prefix = fnPrefixMap.get(relPosix);
              const protectedRel = protectedMap.get(relPosix);
              if (!prefix || !protectedRel)
                continue;
              usedServerFiles.add(relPosix);
              const outDir2 = path7.join(jsSsrOutputRoot, stripLeadingSlash(routeDir));
              if (await isFile(outDir2)) {
                builder.log.minor(`Skipping prerendered PHP endpoint file: ${routeDir}`);
                continue;
              }
              builder.log.minor(`Creating output directory: ${outDir2}`);
              builder.mkdirp(outDir2);
              const relToRoot = phpRelToRootFromNav(routeDir + "/");
              const include = "require_once __DIR__ . '/" + relToRoot + protectedRel.replace(/^\//, "") + "';";
              builder.log.minor(`Generated include: ${include}`);
              const { phpRegex: routeRegex, phpMap: routeParamMapPhp } = compilePhpRouteMatcher(routeDir);
              emittedApi = true;
              const apiPhp = getApiPhp([include], prefix, basePath || "", routeRegex, routeParamMapPhp, relToRoot + "_runtime/compat.php");
              const indexPhp = path7.join(outDir2, "index.php");
              let pageFile = null;
              if (await exists(indexPhp)) {
                pageFile = indexPhp;
              } else if (stripLeadingSlash(routeDir) !== "" && stripLeadingSlash(routeDir) !== ".") {
                const buildRoot = prerenderedRoot;
                const routeName = path7.basename(routeDir);
                const routeParent = path7.dirname(routeDir);
                const siblingPhp = path7.join(buildRoot, stripLeadingSlash(routeParent), routeName + ".php");
                const siblingHtml = path7.join(buildRoot, stripLeadingSlash(routeParent), routeName + ".html");
                if (await exists(siblingPhp)) {
                  pageFile = siblingPhp;
                } else if (await exists(siblingHtml)) {
                  pageFile = siblingHtml;
                }
              }
              builder.log.minor(`Checking for collision at ${indexPhp} or sibling`);
              builder.log.minor(`Route dir: ${routeDir}, outDir: ${outDir2}`);
              if (stripLeadingSlash(routeDir) !== "" && stripLeadingSlash(routeDir) !== ".") {
                const buildRoot = prerenderedRoot;
                const routeName = path7.basename(routeDir);
                const routeParent = path7.dirname(routeDir);
                const siblingPhp = path7.join(buildRoot, stripLeadingSlash(routeParent), routeName + ".php");
                const siblingHtml = path7.join(buildRoot, stripLeadingSlash(routeParent), routeName + ".html");
                builder.log.minor(`Sibling PHP check: ${siblingPhp}`);
                builder.log.minor(`Sibling HTML check: ${siblingHtml}`);
              }
              builder.log.minor(`Page file found: ${pageFile}`);
              if (pageFile) {
                builder.log.minor(`Collision found at ${pageFile}`);
                if (pageFile === indexPhp) {
                  await rename(pageFile, path7.join(outDir2, "_page.php"));
                } else {
                  let content = await readFile5(pageFile, "utf8");
                  if (pageFile.endsWith(".html")) {
                    content = `<?php
// Generated HTML content from ${path7.basename(pageFile)}
header('Content-Type: text/html; charset=utf-8');
echo <<<'HTML'
${content}
HTML;
?>`;
                  } else {
                    content = content.replace(/require_once __DIR__ \. '\//g, "require_once __DIR__ . '/../");
                  }
                  await writeFile(path7.join(outDir2, "_page.php"), content, "utf8");
                  await builder.rimraf(pageFile);
                }
                await writeFile(path7.join(outDir2, "_server_dispatch.php"), apiPhp, "utf8");
                const negotiationPhp = `<?php
// SvelteKit-style Content Negotiation
// Generated by sveltekit-php

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$accept = $_SERVER['HTTP_ACCEPT'] ?? '';

if (($_SERVER['HTTP_X_SVELTEKIT_ACTION'] ?? '') === 'true') {
    require __DIR__ . '/_page.php';
    return;
}

// 1. Method Precedence
// SvelteKit rules: PUT/PATCH/DELETE/OPTIONS -> always +server
// POST also goes to +server if it exists (conflicts with actions are not allowed by Kit)
if (in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])) {
    require __DIR__ . '/_server_dispatch.php';
    return;
}

// 2. Accept Header Negotiation (for GET/POST/HEAD)
// Always set Vary: Accept so CDNs/proxies cache HTML vs JSON separately
header('Vary: Accept');

function sk_prefers_html($accept) {
    if (trim($accept) === '' || trim($accept) === '*/*') return false;

    $types = explode(',', $accept);
    $htmlQ = 0.0;
    $jsonQ = 0.0;

    foreach ($types as $type) {
        $parts = explode(';', $type);
        $mime = trim($parts[0]);
        $q = 1.0;

        for ($i = 1; $i < count($parts); $i++) {
            $part = trim($parts[$i]);
            if (strncmp($part, 'q=', 2) === 0) {
                $q = (float)substr($part, 2);
            }
        }

        if ($mime === 'text/html' || $mime === 'application/xhtml+xml') {
            $htmlQ = max($htmlQ, $q);
        } elseif ($mime === 'application/json') {
            $jsonQ = max($jsonQ, $q);
        }
    }

    return $htmlQ > $jsonQ;
}

if (sk_prefers_html($accept)) {
    require __DIR__ . '/_page.php';
} else {
    require __DIR__ . '/_server_dispatch.php';
}
?>`;
                await writeFile(indexPhp, negotiationPhp, "utf8");
              } else {
                builder.log.minor(`Writing index.php to ${indexPhp}`);
                await writeFile(indexPhp, apiPhp, "utf8");
              }
            }
          }
          builder.log.minor("Converting PHP server files");
          const protectedRoot = path7.join(outDir, "_protected");
          builder.mkdirp(protectedRoot);
          await writeFile(path7.join(protectedRoot, ".htaccess"), `Require all denied
`, "utf8");
          const conversions = [];
          for (const relPosix of usedServerFiles) {
            const absFs = path7.join(routesBaseFs, stripLeadingSlash(relPosix));
            const protectedRel = protectedMap.get(relPosix);
            const prefix = fnPrefixMap.get(relPosix);
            if (!protectedRel || !prefix)
              continue;
            const outFs = path7.join(outDir, protectedRel.replace(/^\//, ""));
            const protectedOutDir = path7.dirname(outFs);
            builder.mkdirp(protectedOutDir);
            conversions.push((async () => {
              let src = normalizedPhpSourceCache.get(relPosix);
              if (src === undefined) {
                src = await readFile5(absFs, "utf8");
                try {
                  src = normalizePhpHandlerSource(src, relPosix, prefix);
                } catch (error) {
                  builder.log.minor(`Copied unused ${relPosix} as it is: ${error}`);
                }
              }
              await writeFile(outFs, src, "utf8");
            })());
          }
          await Promise.all(conversions);
          builder.log.minor("Generating route manifest");
          debug("DEBUG: About to call generateRouteManifest for php-static mode");
          const routeManifest = await generateRouteManifest(builder);
          debug("DEBUG: generateRouteManifest returned:", JSON.stringify(routeManifest, null, 2));
          const manifestPhp = `<?php
return ${phpArrayString(routeManifest)};
`;
          const manifestDir = path7.join(outDir, "adapter");
          builder.mkdirp(manifestDir);
          await writeFile(path7.join(manifestDir, "route-manifest.php"), manifestPhp, "utf8");
        }
        await emitRuntime();
        if (buildIdentity) {
          builder.log.minor("Verifying build identity contract (after js-ssr emission)");
          await verifyBuildIdentityContract(outDir, buildIdentity, builder);
        }
      } else if (mode === "php-static") {
        builder.log.minor("Generating php-static output");
        debugMinor(`DEBUG: Entering php-static mode section. Mode: ${mode}`);
        debug(`DEBUG: Entering php-static mode section. Mode: ${mode}`);
        builder.log.minor("Generating runtime shims for non-prerendered pages");
        debug(`DEBUG: allServerRelPosix size: ${allServerRelPosix.size}`);
        debug(`DEBUG: allServerRelPosix content:`, Array.from(allServerRelPosix));
        const fallbackFile = fallback === true ? "200.html" : fallback || "";
        const fallbackPage = fallbackFile.endsWith(".php") ? "" : fallbackFile;
        for (const r of builder.routes) {
          if (r.prerender === true)
            continue;
          const routeId = r.id.startsWith("/") ? r.id : "/" + r.id;
          if (routeId === "/" || routeId === "")
            continue;
          const pageServerRel = routeId + "/+page.server.php";
          debug(`DEBUG: Checking route ${routeId}, looking for ${pageServerRel}`);
          if (!allServerRelPosix.has(pageServerRel)) {
            debug(`DEBUG: ${pageServerRel} NOT found in allServerRelPosix`);
            continue;
          }
          debug(`DEBUG: Found ${pageServerRel}, generating shims`);
          let fsPath = routeId;
          if (buildTimeBase && buildTimeBase !== "/") {
            const normalizedBase = buildTimeBase.startsWith("/") ? buildTimeBase : "/" + buildTimeBase;
            fsPath = normalizedBase + (routeId.startsWith("/") ? routeId : "/" + routeId);
          }
          const outDirForRoute = path7.join(prerenderedRoot, stripLeadingSlash(fsPath));
          const outIndexPhp = path7.join(outDirForRoute, "index.php");
          const outSiblingPhp = outDirForRoute + ".php";
          const outSiblingHtml = outDirForRoute + ".html";
          if (await exists(outIndexPhp))
            continue;
          if (await exists(outSiblingPhp))
            continue;
          if (await exists(outSiblingHtml))
            continue;
          const { files: deps, loadMapItems, nodeCount } = await getRouteDeps(routeId);
          for (const d of deps)
            usedServerFiles.add(d);
          const fsPathForRel = fsPath.endsWith("/") ? fsPath : fsPath + "/";
          const relToRoot = phpRelToRootFromNav(fsPathForRel);
          const compatRel = relToRoot + "_runtime/compat.php";
          const includes = deps.map((d) => {
            const protectedRel = protectedMap.get(d);
            return protectedRel ? "require_once __DIR__ . '/" + relToRoot + protectedRel.replace(/^\//, "") + "';" : "";
          }).filter(Boolean);
          const loadFnList = loadMapItems.map((i) => i.fn);
          const loadFnsPhp = "[" + loadFnList.map((fn) => `'${fn}'`).join(", ") + "]";
          const { phpRegex: routeRegex, phpMap: routeParamMapPhp } = compilePhpRouteMatcher(routeId);
          const shimPhp = `<?php
declare(strict_types = 1);

require_once __DIR__ . '/${relToRoot}_runtime/request.php';
sk_validate_action_origin();
require_once __DIR__ . '/${compatRel}';

if (!defined('SK_BASE_PATH')) {
					define('SK_BASE_PATH', getenv('SK_BASE_PATH') ?: ${JSON.stringify(basePath || "")});
}

const SK_ROUTE_REGEX = '${routeRegex}';
const SK_ROUTE_PARAM_MAP = ${routeParamMapPhp};

${includes.join(`
`)}

// Handle Actions (POST) for this route
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
	if (file_exists(__DIR__ . '/__action.php')) {
		require __DIR__ . '/__action.php';
		// If action returned (did not exit), we continue to render the page (shim).
		// We must prevent the fallback root index.php from trying to handle the POST again.
		$_SERVER['REQUEST_METHOD'] = 'GET';
	}
}

$loadFns = ${loadFnsPhp};
$routeid = ${JSON.stringify(routeId)};

final class SK_URLSearchParams {
	private array $pairs = [];

	public function __construct(string $queryString) {
		$qs = ltrim($queryString, '?');
		if ($qs === '') return;
		foreach (explode('&', $qs) as $part) {
			if ($part === '') continue;
			$kv = explode('=', $part, 2);
			$key = urldecode($kv[0]);
			$val = urldecode($kv[1] ?? '');
			if (!array_key_exists($key, $this->pairs)) $this->pairs[$key] = [];
			$this->pairs[$key][] = $val;
		}
	}

	public function get(string $key): ?string {
		$vals = $this->pairs[$key] ?? null;
		if (!$vals) return null;
		return $vals[0] ?? null;
	}

	public function has(string $key): bool {
		return array_key_exists($key, $this->pairs);
	}

	public function __get(string $key): ?string {
		return $this->get($key);
	}

	public function __isset(string $key): bool {
		return $this->has($key);
	}

	public function all(string $key): array {
		return $this->pairs[$key] ?? [];
	}

	public function toString(): string {
		$out = [];
		foreach ($this->pairs as $k => $vals) {
			foreach ($vals as $v) {
				$out[] = rawurlencode($k) . '=' . rawurlencode($v);
			}
		}
		return implode('&', $out);
	}
}


$params = sk_extract_params($_SERVER['REQUEST_URI'] ?? '', SK_BASE_PATH, SK_ROUTE_REGEX, SK_ROUTE_PARAM_MAP);

$base = [];
foreach ($loadFns as $fn) {
	if (!function_exists($fn)) continue;

	$event = [
		'params' => $params,
		'url' => (object)[
			'searchParams' => new SK_URLSearchParams($_SERVER['QUERY_STRING'] ?? ''),
			'pathname' => parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH)
		],
		'request' => (object)[
			'headers' => (object)[
				'cookie' => $_SERVER['HTTP_COOKIE'] ?? ''
			]
		],
		'cookies' => new SK_Cookies($_COOKIE),
		'routeid' => $routeid,
		'parentdata' => $base,
		'method' => $_SERVER['REQUEST_METHOD'] ?? 'GET',
		'query' => $_GET,
		'server' => $_SERVER
	];

	try {
		$res = $fn($event);
	} catch (SK_Redirect $e) {
		header('Location: ' . $e->location, true, $e->status);
		exit;
	} catch (SK_Error $e) {
		http_response_code($e->status);
		header('Content-Type: application/json; charset=utf-8');
		echo json_encode(['error' => $e->body]);
		exit;
	}
	if (is_array($res)) {
		$base = array_merge($base, $res);
	}
}

$fallback_php = __DIR__ . '/${relToRoot.replace(/^\.\//, "")}${basePath ? stripLeadingSlash(basePath) + "/" : ""}index.php';
$fallback_html = __DIR__ . '/${relToRoot.replace(/^\.\//, "")}${basePath ? stripLeadingSlash(basePath) + "/" : ""}index.html';
$fallback_200 = __DIR__ . '/${relToRoot.replace(/^\.\//, "")}${basePath ? stripLeadingSlash(basePath) + "/" : ""}200.html';

header('X-SvelteKit-PHP-Page-Mode: client-fallback');
header('X-SvelteKit-PHP-SSR: unsupported-in-php-static');
${fallbackPage ? `
// The configured fallback can render any route. The home page below can only render itself.
$fallback_page = __DIR__ . '/${relToRoot.replace(/^\.\//, "")}${fallbackPage}';
if (is_file($fallback_page)) {
	header('content-type: text/html; charset=utf-8');
	readfile($fallback_page);
	exit;
}
` : ""}
if (is_file($fallback_php)) {
	$_SERVER['SCRIPT_FILENAME'] = realpath($fallback_php);
	require $fallback_php;
	exit;
}

if (is_file($fallback_html)) {
	header('content-type: text/html; charset=utf-8');
	readfile($fallback_html);
	exit;
}

if (is_file($fallback_200)) {
	header('content-type: text/html; charset=utf-8');
	readfile($fallback_200);
	exit;
}

					http_response_code(404);
					echo '404 Not Found (PHP Router)';
`;
          builder.mkdirp(outDirForRoute);
          await writeFile(outIndexPhp, shimPhp, "utf8");
          const nodes = new Array(nodeCount).fill(null);
          const templateJson = JSON.stringify({ type: "data", nodes });
          const inlineMode = "unknown";
          const appHash = "__sveltekit_unknown";
          const dataPhp = getDataPhp(includes, basePath, relToRoot).replace("PLACEHOLDER_ROUTE_ID", () => phpArrayString(routeId)).replace("PLACEHOLDER_TEMPLATE_B64", Buffer.from(templateJson, "utf8").toString("base64")).replace("PLACEHOLDER_ROUTE_REGEX", routeRegex).replace("PLACEHOLDER_ROUTE_PARAM_MAP", routeParamMapPhp).replace("PLACEHOLDER_LOAD_FNS", loadMapPhp(loadMapItems, nodeCount)).replace("PLACEHOLDER_INLINE_MODE", JSON.stringify(inlineMode)).replaceAll("PLACEHOLDER_APP_ID", appHash);
          const pageDep = deps.find((d) => d.includes("+page.server"));
          const pagePrefix = pageDep ? fnPrefixMap.get(pageDep) : null;
          const actionPhp = getActionPhp(includes, routeId, pagePrefix ?? null, relToRoot);
          await writeFile(path7.join(outDirForRoute, "__data.php"), dataPhp, "utf8");
          await writeFile(path7.join(outDirForRoute, "__action.php"), actionPhp, "utf8");
          emittedPageBridges = true;
        }
        builder.log.minor("Generating API endpoints");
        const phpEndpoints = [...allServerRelPosix].filter((rel) => rel.endsWith("/+server.php")).map((rel) => path7.posix.dirname(rel));
        const withMatcher = phpEndpoints.filter((id) => id.includes("=") && !builder.routes.some((route) => route.id === id));
        if (withMatcher.length) {
          const message = `Parameter matchers are JavaScript and cannot run in PHP, so these endpoints would never answer: ${withMatcher.join(", ")}. Use a plain [parameter] and check its value in PHP.`;
          if (strict)
            throw new Error(message);
          builder.log.warn(message);
        }
        for (const relPosix of allServerRelPosix) {
          if (relPosix.endsWith("+server.php")) {
            const routeDir = path7.dirname(relPosix);
            const prefix = fnPrefixMap.get(relPosix);
            const protectedRel = protectedMap.get(relPosix);
            if (!prefix || !protectedRel)
              continue;
            usedServerFiles.add(relPosix);
            let fsPath = routeDir;
            if (buildTimeBase && buildTimeBase !== "/") {
              const normalizedBase = buildTimeBase.startsWith("/") ? buildTimeBase : "/" + buildTimeBase;
              const routePart = routeDir.startsWith("/") ? routeDir : "/" + routeDir;
              fsPath = normalizedBase + routePart;
            }
            const outDir2 = path7.join(prerenderedRoot, stripLeadingSlash(fsPath));
            if (await isFile(outDir2)) {
              builder.log.minor(`Skipping prerendered PHP endpoint file: ${routeDir}`);
              continue;
            }
            builder.log.minor(`Creating output directory: ${outDir2}`);
            builder.mkdirp(outDir2);
            const relToRoot = phpRelToRootFromNav(fsPath + "/");
            const include = "require_once __DIR__ . '/" + relToRoot + protectedRel.replace(/^\//, "") + "';";
            builder.log.minor(`Generated include: ${include}`);
            const { phpRegex: routeRegex, phpMap: routeParamMapPhp } = compilePhpRouteMatcher(routeDir);
            emittedApi = true;
            const apiPhp = getApiPhp([include], prefix, basePath || "", routeRegex, routeParamMapPhp, relToRoot + "_runtime/compat.php");
            const indexPhp = path7.join(outDir2, "index.php");
            let pageFile = null;
            const indexHtml = path7.join(outDir2, "index.html");
            if (await exists(indexPhp)) {
              pageFile = indexPhp;
            } else if (await exists(indexHtml)) {
              pageFile = indexHtml;
            } else if (stripLeadingSlash(routeDir) !== "" && stripLeadingSlash(routeDir) !== ".") {
              const siblingPhp = outDir2 + ".php";
              const siblingHtml = outDir2 + ".html";
              if (await exists(siblingPhp)) {
                pageFile = siblingPhp;
              } else if (await exists(siblingHtml)) {
                pageFile = siblingHtml;
              }
            }
            builder.log.minor(`Checking for collision at ${indexPhp}, ${indexHtml} or sibling`);
            if (pageFile) {
              builder.log.minor(`Collision found at ${pageFile}`);
              if (pageFile === indexPhp) {
                await rename(pageFile, path7.join(outDir2, "_page.php"));
              } else {
                let content = await readFile5(pageFile, "utf8");
                content = content.replace(/require_once __DIR__ \. '\//g, "require_once __DIR__ . '/../");
                await writeFile(path7.join(outDir2, "_page.php"), content, "utf8");
                await builder.rimraf(pageFile);
              }
              await writeFile(path7.join(outDir2, "_server_dispatch.php"), apiPhp, "utf8");
              const negotiationPhp = `<?php
// SvelteKit-style Content Negotiation
// Generated by sveltekit-php

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$accept = $_SERVER['HTTP_ACCEPT'] ?? '';

if (($_SERVER['HTTP_X_SVELTEKIT_ACTION'] ?? '') === 'true') {
    require __DIR__ . '/_page.php';
    return;
}

// 1. Method Precedence
// SvelteKit rules: PUT/PATCH/DELETE/OPTIONS -> always +server
// POST also goes to +server if it exists (conflicts with actions are not allowed by Kit)
if (in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])) {
    require __DIR__ . '/_server_dispatch.php';
    return;
}

// 2. Accept Header Negotiation (for GET/POST/HEAD)
// Always set Vary: Accept so CDNs/proxies cache HTML vs JSON separately
header('Vary: Accept');

function sk_prefers_html($accept) {
    if (trim($accept) === '' || trim($accept) === '*/*') return false;

    $types = explode(',', $accept);
    $htmlQ = 0.0;
    $jsonQ = 0.0;

    foreach ($types as $type) {
        $parts = explode(';', $type);
        $mime = trim($parts[0]);
        $q = 1.0;

        for ($i = 1; $i < count($parts); $i++) {
            $part = trim($parts[$i]);
            if (strncmp($part, 'q=', 2) === 0) {
                $q = (float)substr($part, 2);
            }
        }

        if ($mime === 'text/html' || $mime === 'application/xhtml+xml') {
            $htmlQ = max($htmlQ, $q);
        } elseif ($mime === 'application/json') {
            $jsonQ = max($jsonQ, $q);
        }
    }

    return $htmlQ > $jsonQ;
}

if (sk_prefers_html($accept)) {
    require __DIR__ . '/_page.php';
} else {
    require __DIR__ . '/_server_dispatch.php';
}
?>`;
              await writeFile(indexPhp, negotiationPhp, "utf8");
            } else {
              builder.log.minor(`Writing index.php to ${indexPhp}`);
              await writeFile(indexPhp, apiPhp, "utf8");
            }
          }
        }
        builder.log.minor("Processing JS/TS server endpoints");
        debugMinor(`DEBUG: Starting JS/TS endpoint processing loop with ${allServerTsJsFs.length} files`);
        debug(`DEBUG: Starting JS/TS endpoint processing loop with ${allServerTsJsFs.length} files`);
        for (const absPath of allServerTsJsFs) {
          debugMinor(`DEBUG: Checking file: ${absPath}`);
          debug(`DEBUG: Checking file: ${absPath}`);
          const relPosixPath = posixify(absPath);
          const sliced = relPosixPath.startsWith(routesBasePosix) ? relPosixPath.slice(routesBasePosix.length) : relPosixPath;
          const relative = sliced.startsWith("/") ? sliced : "/" + sliced;
          const normalized = normalizeServerRel(relative);
          if (!effectiveTsFiles.has(normalized)) {
            builder.log.minor(`Skipping ignored TS/JS file: ${absPath}`);
            continue;
          }
          if (absPath.endsWith("+server.js") || absPath.endsWith("+server.ts")) {
            builder.log.minor(`Processing JS/TS endpoint: ${absPath}`);
            debug(`Processing JS/TS endpoint: ${absPath}`);
            debugMinor(`DEBUG: Converted to normalized path: ${normalized}`);
            debug(`DEBUG: Converted to normalized path: ${normalized}`);
            const routeDir = path7.dirname(normalized);
            if (prerenderedEndpointRoutes.has(routeDir)) {
              builder.log.minor(`Preserving static JS/TS endpoint output: ${routeDir}`);
              continue;
            }
            const prefix = fnPrefixMap.get(normalized);
            const protectedRel = protectedMap.get(normalized);
            debug(`DEBUG: Looking up ${normalized} in maps`);
            debug(`DEBUG: prefix: ${prefix}, protectedRel: ${protectedRel}`);
            debug(`DEBUG: fnPrefixMap has ${fnPrefixMap.size} entries`);
            debug(`DEBUG: protectedMap has ${protectedMap.size} entries`);
            if (!prefix || !protectedRel) {
              builder.log.minor(`Skipping ${normalized} - missing prefix or protectedRel`);
              debug(`DEBUG: Skipping ${normalized} - prefix: ${prefix}, protectedRel: ${protectedRel}`);
              continue;
            }
            usedServerFiles.add(normalized);
            let fsPath = routeDir;
            if (buildTimeBase && buildTimeBase !== "/") {
              const normalizedBase = buildTimeBase.startsWith("/") ? buildTimeBase : "/" + buildTimeBase;
              const routePart = routeDir.startsWith("/") ? routeDir : "/" + routeDir;
              fsPath = normalizedBase + routePart;
            }
            const outDir2 = path7.join(prerenderedRoot, stripLeadingSlash(fsPath));
            if (await isFile(outDir2)) {
              builder.log.minor(`Skipping prerendered JS/TS endpoint file: ${routeDir}`);
              continue;
            }
            builder.mkdirp(outDir2);
            const relToRoot = phpRelToRootFromNav(fsPath + "/");
            const include = "require_once __DIR__ . '/" + relToRoot + protectedRel.replace(/^\//, "") + "';";
            const { phpRegex: routeRegex, phpMap: routeParamMapPhp } = compilePhpRouteMatcher(routeDir);
            emittedApi = true;
            const apiPhp = getApiPhp([include], prefix, basePath || "", routeRegex, routeParamMapPhp, relToRoot + "_runtime/compat.php");
            const indexPhp = path7.join(outDir2, "index.php");
            let pageFile = null;
            if (await exists(indexPhp)) {
              pageFile = indexPhp;
            } else if (stripLeadingSlash(routeDir) !== "" && stripLeadingSlash(routeDir) !== ".") {
              const siblingPhp = outDir2 + ".php";
              if (await exists(siblingPhp)) {
                pageFile = siblingPhp;
              }
            }
            builder.log.minor(`Checking for collision at ${indexPhp} or sibling for JS/TS endpoint`);
            if (pageFile) {
              builder.log.minor(`Collision found at ${pageFile} for JS/TS endpoint`);
              if (pageFile === indexPhp) {
                await rename(pageFile, path7.join(outDir2, "_page.php"));
              } else {
                let content = await readFile5(pageFile, "utf8");
                content = content.replace(/require_once __DIR__ \. '\//g, "require_once __DIR__ . '/../");
                await writeFile(path7.join(outDir2, "_page.php"), content, "utf8");
                await builder.rimraf(pageFile);
              }
              await writeFile(path7.join(outDir2, "_server_dispatch.php"), apiPhp, "utf8");
              const negotiationPhp = `<?php
// SvelteKit-style Content Negotiation
// Generated by sveltekit-php

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$accept = $_SERVER['HTTP_ACCEPT'] ?? '';

if (($_SERVER['HTTP_X_SVELTEKIT_ACTION'] ?? '') === 'true') {
    require __DIR__ . '/_page.php';
    return;
}

// 1. Method Precedence
// SvelteKit rules: PUT/PATCH/DELETE/OPTIONS -> always +server
// POST also goes to +server if it exists (conflicts with actions are not allowed by Kit)
if (in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])) {
    require __DIR__ . '/_server_dispatch.php';
    return;
}

// 2. Accept Header Negotiation (for GET/POST/HEAD)
// Always set Vary: Accept so CDNs/proxies cache HTML vs JSON separately
header('Vary: Accept');

function sk_prefers_html($accept) {
    if (trim($accept) === '' || trim($accept) === '*/*') return false;

    $types = explode(',', $accept);
    $htmlQ = 0.0;
    $jsonQ = 0.0;

    foreach ($types as $type) {
        $parts = explode(';', $type);
        $mime = trim($parts[0]);
        $q = 1.0;

        for ($i = 1; $i < count($parts); $i++) {
            $part = trim($parts[$i]);
            if (strncmp($part, 'q=', 2) === 0) {
                $q = (float)substr($part, 2);
            }
        }

        if ($mime === 'text/html' || $mime === 'application/xhtml+xml') {
            $htmlQ = max($htmlQ, $q);
        } elseif ($mime === 'application/json') {
            $jsonQ = max($jsonQ, $q);
        }
    }

    return $htmlQ > $jsonQ;
}

if (sk_prefers_html($accept)) {
    require __DIR__ . '/_page.php';
} else {
    require __DIR__ . '/_server_dispatch.php';
}
?>`;
              await writeFile(indexPhp, negotiationPhp, "utf8");
            } else {
              debugMinor(`DEBUG: No collision found, writing index.php to ${indexPhp}`);
              debug(`DEBUG: No collision found, writing index.php to ${indexPhp}`);
              await writeFile(indexPhp, apiPhp, "utf8");
              debugMinor(`DEBUG: Successfully wrote index.php to ${indexPhp}`);
              debug(`DEBUG: Successfully wrote index.php to ${indexPhp}`);
            }
          }
        }
        builder.log.minor("Converting PHP server files");
        const protectedRoot = path7.join(prerenderedRoot, "_protected");
        builder.mkdirp(protectedRoot);
        await writeFile(path7.join(protectedRoot, ".htaccess"), `Require all denied
`, "utf8");
        const conversions = [];
        for (const relPosix of usedServerFiles) {
          if (!relPosix.endsWith(".php"))
            continue;
          const absFs = path7.join(routesBaseFs, stripLeadingSlash(relPosix));
          const protectedRel = protectedMap.get(relPosix);
          const prefix = fnPrefixMap.get(relPosix);
          if (!protectedRel || !prefix)
            continue;
          const outFs = path7.join(prerenderedRoot, protectedRel.replace(/^\//, ""));
          const outDir2 = path7.dirname(outFs);
          builder.mkdirp(outDir2);
          conversions.push((async () => {
            const src = normalizedPhpSourceCache.get(relPosix) ?? normalizePhpHandlerSource(await readFile5(absFs, "utf8"), relPosix, prefix);
            await writeFile(outFs, src, "utf8");
          })());
        }
        await Promise.all(conversions);
        builder.log.minor("Generating route manifest");
        debug("DEBUG: About to call generateRouteManifest for php-static mode");
        const routeManifest = await generateRouteManifest(builder, {
          phpEndpoints: phpEndpoints.filter((id) => !withMatcher.includes(id)),
          written: (file) => exists(path7.join(prerenderedRoot, stripLeadingSlash(file)))
        });
        debug("DEBUG: generateRouteManifest returned:", JSON.stringify(routeManifest, null, 2));
        const manifestPhp = `<?php
return ${phpArrayString(routeManifest)};
`;
        const manifestDir = path7.join(prerenderedRoot, "adapter");
        builder.mkdirp(manifestDir);
        await writeFile(path7.join(manifestDir, "route-manifest.php"), manifestPhp, "utf8");
        builder.log.minor("Copying build to output");
        builder.copy(prerenderedRoot, outDir);
        builder.mkdirp(path7.join(outDir, "_runtime"));
        await writeFile(path7.join(outDir, "_runtime", "compat.php"), compatPhp, "utf8");
        await emitRuntime();
        builder.log.minor("Generating .htaccess");
        const htaccess = getHtaccess("php-static", basePath || "", precompress, "router.php", trailingSlash, omitUnusedBridges ? emittedPageBridges ? "existing" : false : true);
        await writeFile(path7.join(outDir, ".htaccess"), htaccess.trim(), "utf8");
        builder.log.minor("Generating router.php");
        const routerFallback = fallback;
        const router = getRouterPhp(basePath, "php-static", routerFallback);
        await writeFile(path7.join(outDir, "router.php"), router, "utf8");
        if (precompress) {
          builder.log.minor("Compressing assets");
          await builder.compress(outDir);
          if (!assetsIsUrl && assetsDir !== outDir) {
            await builder.compress(assetsDir);
          }
        }
        if (buildIdentity) {
          builder.log.minor("Verifying build identity contract");
          await verifyBuildIdentityContract(outDir, buildIdentity, builder);
        }
        builder.log.minor("Writing build stamp");
        const stamp = buildStamp(mode, basePath, buildIdentity);
        await writeFile(path7.join(outDir, "_runtime", "build-stamp.json"), JSON.stringify(stamp, null, 2), "utf8");
      }
      builder.log.minor("Done");
    }
  };
}
export {
  sveltekitPhpAdapter as default
};
