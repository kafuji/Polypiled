// Extracts pline-family message formats from a NetHack source tree and builds
// representative sample messages for each, with argument values guessed from
// the C expressions (Monnam() -> "The jackal", Tobjnam(x, "toot") -> "The flute
// toots", ...). src/i18n/source-message-coverage.test.ts runs the samples
// through the display translation and lists those still shown in English.
// Usage: node scripts/i18n/extract-source-messages.mjs <NetHack src dir> <out.json>
// Sprintf() formats with prose of their own are included, since they become
// prompts, window lines and messages. An argument made only of literals
// ("dess" or "") is a form of the sentence, and every form is checked.
// Static triage only: guessed arguments can produce nonsense samples, so
// review the report by hand.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const [srcDir, outFile] = process.argv.slice(2);
const prefixes = {
  You: "You ", Your: "Your ", You_feel: "You feel ", You_hear: "You hear ", You_see: "You see ", You_cant: "You can't ",
  You_are: "You are ", pline_The: "The ", There: "There ", pline: "", Norep: "", verbalize: "", urgent_pline: "",
  pline_mon: "", pline_xy: "", custompline: "", com_pline: "", Sprintf: "", Snprintf: "",
  // Questions: hack.h's yn()/ynq()/... macros, yn_function(), paranoid_query() and getlin().
  yn_function: "", yn: "", y_n: "", ynq: "", ynaq: "", nyaq: "", nyNaq: "", ynNaq: "", paranoid_query: "", getlin: "",
};
// pline.c verbalize() shows its text in double quotes.
const quote = (fn, text) => (fn === "verbalize" ? `"${text}"` : text);
// Arguments skipped before the format for some functions.
const skipArgs = { pline_mon: 1, pline_xy: 2, custompline: 1, Sprintf: 1, Snprintf: 2, paranoid_query: 1 };
// Calls whose text is shown as a question (QuestionDialog/TextInputDialog).
const promptCalls = new Set(["yn_function", "yn", "y_n", "ynq", "ynaq", "nyaq", "nyNaq", "ynNaq", "paranoid_query", "getlin"]);
// Calls that only assemble text for a later prompt, window line or message.
const sprintfCalls = new Set(["Sprintf", "Snprintf"]);

function stripComments(src) {
  let out = "";
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== ch) j += src[j] === "\\" ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j;
    } else if (ch === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      out += " " + src.slice(i, end < 0 ? src.length : end).replace(/[^\n]/g, "");
      i = end < 0 ? src.length : end + 1;
    } else if (ch === "/" && src[i + 1] === "/") {
      const end = src.indexOf("\n", i);
      i = end < 0 ? src.length : end - 1;
    } else out += ch;
  }
  return out;
}

/** Split call arguments at top level starting at index of "(". Returns [args, endIndex]. */
function callArgs(src, open) {
  const args = [];
  let depth = 0, start = open + 1;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== ch) j += src[j] === "\\" ? 2 : 1;
      i = j;
    } else if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) { args.push(src.slice(start, i).trim()); return args; }
    } else if (ch === "," && depth === 1) { args.push(src.slice(start, i).trim()); start = i + 1; }
  }
  return null;
}

const literalRe = /"((?:[^"\\\n]|\\.)*)"/g;
function literalValue(expr) {
  if (!/^\s*(?:"(?:[^"\\\n]|\\.)*"\s*)+$/.test(expr)) return null;
  return [...expr.matchAll(literalRe)].map((m) => {
    try {
      return JSON.parse(`"${m[1].replace(/\\'/g, "'").replace(/\\033/g, "\\u001b").replace(/\\([0-7]{1,3})/g, "")}"`);
    } catch {
      return m[1].replace(/\\(.)/g, "$1"); // escapes JSON lacks, such as "\." in a path
    }
  }).join("");
}

const verbS = (v) => {
  if (/^(?:is|are)$/.test(v)) return "is";
  if (/[^aeiou]y$/.test(v)) return v.slice(0, -1) + "ies";
  if (/(?:s|sh|ch|x|z|o)$/.test(v)) return v + "es";
  return v + "s";
};

/** Top-level "cond ? a : b" of an expression, ignoring parentheses and strings. */
function splitTernary(expr) {
  let depth = 0, question = -1, nested = 0;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < expr.length && expr[j] !== ch) j += expr[j] === "\\" ? 2 : 1;
      i = j;
    } else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (depth === 0 && ch === "?") {
      if (question < 0) question = i; else nested++;
    } else if (depth === 0 && ch === ":" && question >= 0) {
      if (nested > 0) nested--;
      else return [expr.slice(question + 1, i).trim(), expr.slice(i + 1).trim()];
    }
  }
  return null;
}

const bodyParts = { HAND: "hand", LEG: "leg", FACE: "face", FOOT: "foot", ARM: "arm", HEAD: "head", FINGER: "finger", FINGERTIP: "fingertip", BLOOD: "blood", NECK: "neck", HAIR: "hair", EYE: "eye", STOMACH: "stomach", TOE: "toe", LUNG: "lung", SPINE: "spine", NOSE: "nose", BONE: "bone", TONGUE: "tongue", BELLY: "belly", CHEST: "chest", BACK: "back", SKIN: "skin", LIGHT_HEADED: "light headed" };
const colorNames = { NH_RED: "red", NH_BLUE: "blue", NH_GREEN: "green", NH_BLACK: "black", NH_WHITE: "white", NH_AMBER: "amber", NH_SILVER: "silver", NH_GOLDEN: "golden", NH_LIGHT_BLUE: "light blue", NH_PURPLE: "purple", NH_ORANGE: "orange", NH_YELLOW: "yellow", NH_BROWN: "brown", NH_GRAY: "gray" };

// The enclosing function's source, set for each call: variables and tables resolve against it.
let scope = "";
let fileSource = "";
const resolving = new Set();

function resolveName(name) {
  if (resolving.has(name)) return null;
  resolving.add(name);
  try {
    const values = [];
    for (const m of scope.matchAll(new RegExp(String.raw`\b${name}\s*=\s*([^;=][^;]*);`, "g"))) values.push(...fills(m[1].trim()));
    for (const m of scope.matchAll(new RegExp(String.raw`\bStrcpy\(\s*${name}\s*,\s*([^;]+)\);`, "g"))) values.push(...fills(m[1].trim()));
    const table = new RegExp(String.raw`\b${name.replace(/\[.*$/, "")}\s*\[[^\]]*\]\s*=\s*\{([^}]*)\}`).exec(fileSource);
    if (table) values.push(...[...table[1].matchAll(literalRe)].map((m) => m[1]));
    const known = values.filter((value) => !/^(?:the jackal|the dagger|it)$/.test(value));
    return known.length ? [...new Set(known)].slice(0, 8) : null;
  } finally {
    resolving.delete(name);
  }
}

/**
 * Every value of an argument made only of string literals ("dess" in
 * `flags.female ? "dess" : ""`), or null when any branch is computed.
 */
function literalChoices(arg) {
  const lit = literalValue(arg);
  if (lit !== null) return [lit];
  const paren = /^\((?:const char \*|char \*)\)\s*(.+)$/.exec(arg);
  if (paren) return literalChoices(paren[1]);
  const ternary = splitTernary(arg);
  if (ternary) {
    const a = literalChoices(ternary[0]);
    const b = a && literalChoices(ternary[1]);
    return a && b ? [...new Set([...a, ...b])] : null;
  }
  if (/^\(.*\)$/.test(arg) && !/^\([^()]*\)[^()]*\(/.test(arg)) return literalChoices(arg.slice(1, -1).trim());
  return null;
}

/** Representative values for one %s argument expression. */
function fills(arg) {
  const lit = literalValue(arg);
  if (lit !== null) return [lit];
  const paren = /^\((?:const char \*|char \*)\)\s*(.+)$/.exec(arg);
  if (paren) return fills(paren[1]);
  const ternary = splitTernary(arg);
  if (ternary) return [...new Set([...fills(ternary[0]), ...fills(ternary[1])])];
  if (/^\(.*\)$/.test(arg) && !/^\([^()]*\)[^()]*\(/.test(arg)) return fills(arg.slice(1, -1).trim());
  const part = /\b(?:body_part|mbodypart)\s*\((?:[^,()]*,\s*)?([A-Z_]+)\)/.exec(arg);
  if (part && bodyParts[part[1]]) return [/makeplural/.test(arg) ? ({ foot: "feet", tooth: "teeth" })[bodyParts[part[1]]] ?? `${bodyParts[part[1]]}s` : bodyParts[part[1]]];
  const color = /\bhcolor\s*\((NH_[A-Z_]+)\)/.exec(arg);
  if (color && colorNames[color[1]]) return [colorNames[color[1]]];
  // strcat(s_suffix(whom), " flesh"): the pieces joined.
  const joined = /^(?:strcat|Strcat)\s*\((.+),\s*("(?:[^"\\]|\\.)*")\s*\)$/.exec(arg);
  if (joined) return fills(joined[1].trim()).map((value) => value + literalValue(joined[2]));
  // Adjmonnam(mtmp, "immobile") and x_monnam(mtmp, ARTICLE_THE, "poor", ...): the adjective is part of the name.
  const adjective = /\b(Adjmonnam|x_monnam)\s*\([^,]+,\s*(?:(ARTICLE_\w+|[^,"]+),\s*)?"([a-z][a-z ]*)"/.exec(arg);
  if (adjective) {
    const article = adjective[1] === "Adjmonnam" ? "The" : /ARTICLE_A\b/.test(adjective[2] ?? "") ? (/^[aeiou]/.test(adjective[3]) ? "an" : "a") : "the";
    return [`${article} ${adjective[3]} jackal`];
  }
  // A struct's saved object name (uhitm.c saved_oname): an xname() without article.
  if (/^[\w>.-]*\bsaved_oname$/.test(arg)) return ["silver saber", "spear"];
  if (/\bcurrency\s*\(/.test(arg)) return ["zorkmids"];
  if (/\bshkname\s*\(/.test(arg)) return ["Asidonhopo"];
  if (/\bshtypes\b/.test(arg)) return ["general store"];
  if (/\bplur\s*\(/.test(arg)) return ["", "s"];
  if (/\bexclam\s*\(/.test(arg)) return ["!", "."];
  if (/\bShk_Your\s*\(/.test(arg)) return ["Your "];
  if (/\bceiling\s*\(/.test(arg)) return ["ceiling"];
  if (/\btrapname\s*\(/.test(arg)) return ["pit"];
  if (/^[a-z_][a-z0-9_]*(?:\[[^\]]*\])?$/i.test(arg)) {
    const resolved = resolveName(arg.replace(/\[.*$/, ""));
    if (resolved) return resolved;
  }
  const verb = /"([a-z][a-z ]*)"/.exec(arg)?.[1];
  // Tobjnam(obj, Blind ? "hit" : "fly"): every verb it can take.
  const verbs = [...arg.matchAll(/"([a-z][a-z ]*)"/g)].map((m) => verbS(m[1]));
  if (/\bTobjnam\s*\(/.test(arg) && verb) return verbs.flatMap((v) => [`The flute ${v}`, `The dagger ${v}`]);
  if (/\bYobjnam2\s*\(/.test(arg) && verb) return verbs.map((v) => `Your dagger ${v}`);
  if (/\bTobjnam\s*\(|\bYobjnam2\s*\(/.test(arg)) return ["The dagger"];
  if (/\b(?:otense|vtense|vobj)\s*\(/.test(arg) && verb) return [verbS(verb)];
  if (/\bMonnam\s*\(|\bYMonnam|\bAmonnam|\bMonnam/.test(arg)) return ["The jackal", "It"];
  if (/\b(?:mon_nam|a_monnam|y_monnam|noit_mon_nam|some_mon_nam|mon_nam_too|x_monnam)\s*\(/.test(arg)) return ["the jackal", "it"];
  if (/\bmhis\b|\bmhis\s*\(/.test(arg)) return ["its"];
  if (/\bmhim\b|\bmhim\s*\(/.test(arg)) return ["it"];
  if (/\bmhe\b|\bmhe\s*\(/.test(arg)) return ["it"];
  if (/\bs_suffix\s*\(/.test(arg)) return ["the jackal's"];
  if (/\bbody_part\s*\(|\bmbodypart\s*\(/.test(arg)) return ["hand", "hands"];
  if (/\bmakeplural\s*\(/.test(arg)) return ["hands"];
  if (/\b(?:plur|vtense)\s*\(/.test(arg)) return [""];
  if (/\b(?:Doname2|The|An|A)\s*\(/.test(arg) && /^[A-Z]/.test(arg)) return ["The dagger"];
  if (/\b(?:yname|Yname2|yobjnam|ysimple_name)\s*\(/.test(arg)) return ["your dagger"];
  if (/\b(?:xname|doname|the|an|simple_typename|cxname|distant_name|aobjnam|singular|killer_xname|ansimpleoname|thesimpleoname)\s*\(/.test(arg)) return ["the dagger", "a dagger"];
  if (/\bsurface\s*\(|ceiling\s*\(/.test(arg)) return ["floor"];
  if (/\bhcolor\s*\(|\bNH_[A-Z]+|colors?\b/.test(arg)) return ["red"];
  if (/\ba_gname|\bu_gname|\bgname|\balign_gname|\bhalu_gname/.test(arg)) return ["Anhur"];
  if (/plname|svp\.plname|\bplname\b/.test(arg)) return ["Agent"];
  if (/\bsomeone|\bsomething/.test(arg)) return ["something"];
  return ["the jackal", "the dagger", "it"];
}

const conversionRe = /%(?:\d+\$)?[-+ #0]*(\d*|\*)(?:\.\d+)?(?:ll|l|h|z)?([sdiucfoxXp])|%%/g;

// String constants by name, from every file: `static const char thump[] = "...";`
// and `msg = "..."`, so a format passed as a variable can be found.
const sourceFiles = readdirSync(srcDir).filter((name) => name.endsWith(".c"))
  .map((file) => ({ file, src: stripComments(readFileSync(path.join(srcDir, file), "latin1")) }));
// Declared ones only (`char name[] =` or `char *name =`), so a scratch buffer
// that some other function fills is never taken for a constant.
const constantRe = /(?:\bchar\s*\*\s*(?:const\s+)?([A-Za-z_]\w*)|\b([A-Za-z_]\w*)\s*\[\s*\])\s*=\s*((?:"(?:[^"\\\n]|\\.)*"\s*)+)(?=[,;])/g;
const globalConstants = new Map();
for (const { src } of sourceFiles) {
  for (const m of src.matchAll(constantRe)) {
    const name = m[1] ?? m[2];
    if (!globalConstants.has(name)) globalConstants.set(name, []);
    globalConstants.get(name).push(literalValue(m[3]));
  }
}

/**
 * The formats a non-literal format argument can hold, each with the
 * arguments its own building call already consumed: `pline(fmt, whom)` after
 * `fmt = "The silver sears %s!"`, or after `Snprintf(buf, n, "Your %s %s", a, b);
 * strncat(buf, " %s!", ...); fmt = buf;`.
 */
function formatsOf(expr, depth = 0) {
  if (depth > 4) return [];
  const lit = literalValue(expr);
  if (lit !== null) return [{ format: lit, args: [] }];
  const ternary = splitTernary(expr);
  if (ternary) return [...formatsOf(ternary[0], depth + 1), ...formatsOf(ternary[1], depth + 1)];
  if (/^\(.*\)$/.test(expr) && !/^\([^()]*\)[^()]*\(/.test(expr)) return formatsOf(expr.slice(1, -1).trim(), depth + 1);
  const inline = /^safe_qbuf\s*\(/.exec(expr);
  if (inline) return safeQbufFormats(callArgs(expr, inline[0].length - 1), depth);
  const named = /^([A-Za-z_]\w*)(?:\[\s*(\d+)\s*\])?$/.exec(expr);
  if (!named) return [];
  const [, name, index] = named;
  const results = [];
  const word = String.raw`\b${name}\b`;
  // Assignments in the enclosing function (the last one wins at run time, but any can).
  for (const m of scope.matchAll(new RegExp(String.raw`(?<![\w.>])${name}\s*=\s*([^;=][^;]*);`, "g"))) {
    if (m[1].trim() !== name) results.push(...formatsOf(m[1].trim(), depth + 1));
  }
  // A buffer built with Sprintf()/Snprintf(), then extended with Strcat()/strncat() literals.
  for (const m of scope.matchAll(new RegExp(String.raw`\b(Sprintf|Snprintf|Strcpy)\s*\(\s*${name}\s*,`, "g"))) {
    const args = callArgs(scope, m.index + m[0].indexOf("("));
    if (!args) continue;
    const skip = m[1] === "Snprintf" ? 2 : 1;
    const base = literalValue(args[skip] ?? "");
    if (base === null) continue;
    let format = m[1] === "Strcpy" ? base.replace(/%/g, "%%") : base;
    const after = scope.slice(m.index);
    for (const cat of after.matchAll(new RegExp(String.raw`\b(?:Strcat|strcat|strncat)\s*\(\s*${name}\s*,\s*((?:"(?:[^"\\\n]|\\.)*"\s*)+)`, "g"))) {
      format += literalValue(cat[1]);
    }
    results.push({ format, args: m[1] === "Strcpy" ? [] : args.slice(skip + 1) });
  }
  // objnam.c safe_qbuf(buf, prefix, suffix, obj, func, ...): prefix, the object's name, suffix.
  for (const m of scope.matchAll(new RegExp(String.raw`\bsafe_qbuf\s*\(\s*${name}\s*,`, "g"))) {
    const args = callArgs(scope, m.index + m[0].indexOf("("));
    // safe_qbuf(qbuf, qbuf, ...) extends an earlier build of the same buffer.
    if (args && args[1] !== name) results.push(...safeQbufFormats(args, depth));
  }
  // A parameter or a local variable never assigned a literal here: its value comes from elsewhere.
  const declaredHere = new RegExp(String.raw`(?:\*\s*|char\s+)${name}\s*[\[,;)=]`).test(scope);
  if (!results.length && !declaredHere) {
    // A file-level constant, else one from another file, else a table of messages.
    const local = [...fileSource.matchAll(constantRe)].filter((m) => (m[1] ?? m[2]) === name).map((m) => literalValue(m[3]));
    for (const value of local.length ? local : globalConstants.get(name) ?? []) results.push({ format: value, args: [] });
    const table = new RegExp(String.raw`${word}\s*\[[^\]]*\]\s*=\s*\{([^}]*)\}`).exec(fileSource);
    if (!results.length && table) {
      const values = [...table[1].matchAll(literalRe)].map((m) => literalValue(m[0]));
      for (const value of index !== undefined && values[Number(index)] !== undefined ? [values[Number(index)]] : values) results.push({ format: value, args: [] });
    }
  }
  const seen = new Set();
  return results.filter(({ format }) => format && !seen.has(format) && seen.add(format));
}

/** Formats of safe_qbuf(buf, prefix, suffix, obj, func, altfunc, last): prefix + name + suffix. */
function safeQbufFormats(args, depth) {
  if (!args || args.length < 5) return [];
  const part = (expr) => (/^\(\s*char\s*\*\s*\)\s*0$|^NULL$|^0$/.test(expr) ? [{ format: "", args: [] }] : formatsOf(expr, depth + 1));
  const results = [];
  for (let pre of part(args[1])) {
    // apply.c builds the candelabrum question in two steps, cutting the first
    // one's suffix at an ESC marker (" to\033...") before adding the second name.
    const mark = pre.format.indexOf("\x1b");
    if (args[1] === args[0] && mark >= 0) {
      const head = pre.format.slice(0, mark);
      pre = { format: `${head} `, args: pre.args.slice(0, [...head.matchAll(conversionRe)].filter((c) => c[0] !== "%%").length) };
    }
    for (const suf of part(args[2])) {
      results.push({ format: `${pre.format}%s${suf.format}`, args: [...pre.args, `${args[4]}(${args[3]})`, ...suf.args] });
    }
  }
  return results;
}

const entries = [];
for (const { file, src } of sourceFiles) {
  fileSource = src;
  const callRe = new RegExp(String.raw`\b(${Object.keys(prefixes).join("|")})\s*\(`, "g");
  for (const match of src.matchAll(callRe)) {
    const fn = match[1];
    const open = match.index + match[0].length - 1;
    const before = src.slice(Math.max(0, match.index - 12), match.index);
    if (/(?:void|static|define)\s*$/.test(before)) continue;
    const args = callArgs(src, open);
    if (!args) continue;
    // A function starts at a closing brace in the first column.
    scope = src.slice(Math.max(src.lastIndexOf("\n}", match.index), 0), match.index);
    const skip = skipArgs[fn] ?? 0;
    const line = src.slice(0, match.index).split("\n").length;
    const literal = literalValue(args[skip] ?? "");
    // A format held in a variable: only for calls that show it, not ones that build text.
    const resolved = literal !== null ? [{ format: literal, args: [] }]
      : sprintfCalls.has(fn) ? [] : formatsOf((args[skip] ?? "").trim());
    for (const { format, args: built } of resolved) {
      addEntry(file, line, fn, format, [...built, ...args.slice(skip + 1)], literal === null ? args[skip].trim() : undefined);
    }
  }
}

function addEntry(file, line, fn, format, rest, via) {
    if (!format.trim() || /\n/.test(format)) return;
    // Sprintf() builds pieces too; keep only formats with some prose of their own.
    if (sprintfCalls.has(fn) && (format.replace(conversionRe, " ").match(/[A-Za-z]{2,}/g) ?? []).length < 2) return;
    const convs = [...format.matchAll(conversionRe)].filter((m) => m[0] !== "%%");
    let argIndex = 0;
    const slots = convs.map((c) => {
      if (c[1] === "*") argIndex++;
      const arg = rest[argIndex++] ?? "";
      if (c[2] === "s") {
        // Literal choices are part of the sentence: each one is a form of its own.
        const choices = literalChoices(arg);
        return choices ? { choices } : { fills: fills(arg) };
      }
      if (c[2] === "c") return { fills: [c.index + c[0].length === format.length ? "!" : "a"] };
      return { fills: ["2"] };
    });
    // One group of samples per combination of literal choices; a form is
    // translated when any sample of its group is.
    const choiceSlots = slots.filter((slot) => slot.choices);
    const formCount = Math.min(32, choiceSlots.reduce((product, slot) => product * slot.choices.length, 1));
    const groups = [];
    const forms = [];
    for (let form = 0; form < formCount; form++) {
      let pick = form;
      const chosen = new Map(choiceSlots.map((slot) => {
        const value = slot.choices[pick % slot.choices.length];
        pick = Math.floor(pick / slot.choices.length);
        return [slot, value];
      }));
      const slotFills = slots.map((slot) => (slot.choices ? [chosen.get(slot)] : slot.fills));
      const samples = new Set();
      const total = slotFills.reduce((product, f) => product * f.length, 1);
      const limit = Math.max(4, Math.floor(24 / formCount));
      const step = Math.max(1, Math.floor(total / limit));
      for (let k = 0; k < total && samples.size < limit; k += step) {
        let i = 0, remaining = k;
        const text = format.replace(conversionRe, (m) => {
          if (m === "%%") return "%";
          const f = slotFills[i++];
          const value = f[remaining % f.length];
          remaining = Math.floor(remaining / f.length);
          return value;
        });
        samples.add(quote(fn, (prefixes[fn] + text).replace(/\s+$/, "")));
      }
      groups.push([...samples]);
      // The format with this form's literal choices written in: a dictionary key.
      let slotIndex = 0;
      forms.push(quote(fn, prefixes[fn] + format.replace(conversionRe, (m) => {
        if (m === "%%") return m;
        const slot = slots[slotIndex++];
        return slot.choices ? chosen.get(slot).replace(/%/g, "%%") : m;
      })));
    }
    entries.push({
      file, line, call: fn, format: prefixes[fn] + format, ...(via ? { via } : {}), args: rest.join(" ,, ").replace(/\s+/g, " ").slice(0, 300),
      samples: [...new Set(groups.flat())], groups, forms,
    });
}
writeFileSync(outFile, JSON.stringify(entries, null, 1));
console.log(entries.length);
