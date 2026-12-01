import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import en from "../js/data/i18n/en.js";
import pt from "../js/data/i18n/pt.js";
import { setLang, getLang, toggleLang, t, applyStatic } from "../js/i18n.js";
import { on } from "../js/bus.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

function extractPlaceholders(str) {
  const matches = String(str).match(/\{(\w+)\}/g) || [];
  return [...new Set(matches)].sort();
}

test("en.js and pt.js contain identical keys and matching interpolation placeholders", () => {
  const enKeys = Object.keys(en).sort();
  const ptKeys = Object.keys(pt).sort();

  const missingInPt = enKeys.filter((k) => !(k in pt));
  const missingInEn = ptKeys.filter((k) => !(k in en));

  assert.deepEqual(missingInPt, [], `Keys missing in pt.js: ${missingInPt.join(", ")}`);
  assert.deepEqual(missingInEn, [], `Keys missing in en.js: ${missingInEn.join(", ")}`);

  for (const key of enKeys) {
    assert.equal(typeof en[key], "string", `en["${key}"] must be a string`);
    assert.equal(typeof pt[key], "string", `pt["${key}"] must be a string`);
    assert.ok(en[key].length > 0, `en["${key}"] must not be empty`);
    assert.ok(pt[key].length > 0, `pt["${key}"] must not be empty`);

    const enVars = extractPlaceholders(en[key]);
    const ptVars = extractPlaceholders(pt[key]);
    assert.deepEqual(
      ptVars,
      enVars,
      `Placeholder mismatch for "${key}": EN=[${enVars.join(",")}] vs PT=[${ptVars.join(",")}]`
    );
  }
});

test("setLang and toggleLang switch deterministically without emitting redundant lang events", () => {
  let langEvents = 0;
  const off = on("lang", () => { langEvents += 1; });

  try {
    setLang("en");
    const afterEn = langEvents;
    assert.equal(getLang(), "en");
    assert.equal(t("ws.tabShift"), en["ws.tabShift"]);
    assert.equal(t("rest.tabEat"), en["rest.tabEat"]);

    // Repeating same language must not emit redundant events
    setLang("en");
    assert.equal(langEvents, afterEn, "Setting same language must not re-emit lang event");

    setLang("pt");
    assert.equal(langEvents, afterEn + 1, "Switching EN -> PT must emit exactly one lang event");
    assert.equal(getLang(), "pt");
    assert.equal(t("ws.tabShift"), pt["ws.tabShift"]);
    assert.equal(t("rest.tabEat"), pt["rest.tabEat"]);

    setLang("pt");
    assert.equal(langEvents, afterEn + 1, "Setting PT again must not re-emit lang event");

    toggleLang();
    assert.equal(getLang(), "en");
    assert.equal(langEvents, afterEn + 2);
  } finally {
    off();
    setLang("en");
  }
});

test("index.html prevents browser auto-translate oscillation and applyStatic updates all attributes cleanly", () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, "index.html"), "utf8");
  assert.match(html, /<html[^>]*translate="no"/i, "<html> must declare translate=\"no\"");
  assert.match(html, /<html[^>]*class="[^"]*\bnotranslate\b[^"]*"/i, "<html> must carry notranslate class");
  assert.match(html, /<meta[^>]*name="google"[^>]*content="notranslate"/i, "index.html must include google notranslate meta");
  assert.match(html, /id="chat-input"[^>]*data-i18n-ph="chat\.placeholder"/, "#chat-input must use data-i18n-ph");

  // Minimal mocked DOM to verify applyStatic updates text, placeholders, titles, and html.lang without oscillation
  const prevDoc = globalThis.document;
  const textEl = { dataset: { i18n: "ws.tabDaily" }, textContent: "" };
  const phEl = { dataset: { i18nPh: "chat.placeholder" }, placeholder: "" };
  const phAliasEl = { dataset: { i18nPlaceholder: "chat.placeholder" }, placeholder: "" };
  const titleEl = {
    dataset: { i18nTitle: "ad.signDismiss" },
    title: "",
    ariaLabel: "",
    setAttribute(k, v) { if (k === "aria-label") this.ariaLabel = v; }
  };
  const langBtn = { textContent: "" };
  const classSet = new Set();
  const rootAttrs = {};
  const mockDoc = {
    documentElement: {
      lang: "en",
      setAttribute(k, v) { rootAttrs[k] = v; },
      classList: { add(c) { classSet.add(c); } }
    },
    title: "",
    querySelectorAll(sel) {
      if (sel === "[data-i18n]") return [textEl];
      if (sel === "[data-i18n-ph], [data-i18n-placeholder]") return [phEl, phAliasEl];
      if (sel === "[data-i18n-title]") return [titleEl];
      return [];
    },
    getElementById(id) {
      return id === "langBtn" ? langBtn : null;
    }
  };

  globalThis.document = mockDoc;
  try {
    setLang("pt");
    applyStatic(mockDoc);
    assert.equal(mockDoc.documentElement.lang, "pt");
    assert.equal(rootAttrs.translate, "no");
    assert.ok(classSet.has("notranslate"));
    assert.equal(textEl.textContent, pt["ws.tabDaily"]);
    assert.equal(phEl.placeholder, pt["chat.placeholder"]);
    assert.equal(phAliasEl.placeholder, pt["chat.placeholder"]);
    assert.equal(titleEl.title, pt["ad.signDismiss"]);
    assert.equal(titleEl.ariaLabel, pt["ad.signDismiss"]);
    assert.equal(langBtn.textContent, "EN");
    assert.equal(mockDoc.title, pt["app.title"]);

    setLang("en");
    applyStatic(mockDoc);
    assert.equal(mockDoc.documentElement.lang, "en");
    assert.equal(textEl.textContent, en["ws.tabDaily"]);
    assert.equal(phEl.placeholder, en["chat.placeholder"]);
    assert.equal(titleEl.title, en["ad.signDismiss"]);
    assert.equal(langBtn.textContent, "PT");
    assert.equal(mockDoc.title, en["app.title"]);
  } finally {
    globalThis.document = prevDoc;
  }
});
