import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";

const SITE = "https://metalogrom.com";
const LANGS = ["en", "pl"]; // the first one is the default (no URL prefix)

const esc = (s) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function readPage(file) {
  const text = readFileSync(join("src/pages", file), "utf8").replaceAll("\r\n", "\n");
  const match = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) throw new Error(`${file}: missing front matter`);

  const meta = Object.fromEntries(
    [...match[1].matchAll(/^(\w+):(.*)$/gm)].map(([, key, value]) => [key, value.trim()])
  );
  if (!meta.title || !meta.description) throw new Error(`${file}: title and description are required`);

  const [lang, ...rest] = file.replaceAll("\\", "/").split("/");
  if (!LANGS.includes(lang)) throw new Error(`${file}: must be inside ${LANGS.join(" or ")}`);

  const name = rest.join("/");                                 // "docs/index.html"
  const out = lang === LANGS[0] ? name : `${lang}/${name}`;    // "pl/docs/index.html"
  const path = "/" + out.replace(/(index)?\.html$/, "");       // "/pl/docs/"
  return { meta, content: match[2], lang, name, out, path };
}

const pages = readdirSync("src/pages", { recursive: true })
  .filter((file) => file.endsWith(".html"))
  .map(readPage);

// <link> tags pointing to the same page in every language
function hreflang(page) {
  const versions = pages.filter((p) => p.name === page.name);
  if (versions.length < 2) return "";

  const link = (lang, p) => `<link rel="alternate" hreflang="${lang}" href="${SITE}${p.path}">`;
  const links = versions.map((p) => link(p.lang, p));
  const fallback = versions.find((p) => p.lang === LANGS[0]);
  if (fallback) links.push(link("x-default", fallback));
  return links.join("\n  ");
}

function jsonLd({ meta, lang, name, path }) {
  const data = {
    "@context": "https://schema.org",
    "@type": name === "index.html" ? "WebSite" : "TechArticle",
    name: name === "index.html" ? "Metalogrom" : meta.title,
    headline: meta.title,
    description: meta.description,
    inLanguage: lang,
    url: SITE + path,
    dateModified: meta.updated,
  };
  return `<script type="application/ld+json">${JSON.stringify(data).replaceAll("<", "\\u003c")}</script>`;
}

rmSync("public", { recursive: true, force: true });
cpSync("src/static", "public", { recursive: true });

for (const page of pages) {
  const vars = {
    title: esc(page.meta.title),
    description: esc(page.meta.description),
    site: SITE,
    path: page.path,
    hreflang: hreflang(page),
    jsonld: jsonLd(page),
    content: page.content,
  };
  const layout = readFileSync(`src/layouts/${page.lang}.html`, "utf8");
  const html = layout.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in vars)) throw new Error(`${page.lang}.html: unknown placeholder {{${key}}}`);
    return vars[key];
  });

  mkdirSync(dirname(join("public", page.out)), { recursive: true });
  writeFileSync(join("public", page.out), html);
}

const urls = pages
  .filter((p) => !p.name.endsWith("404.html"))
  .map((p) => {
    const lastmod = p.meta.updated ? `<lastmod>${p.meta.updated}</lastmod>` : "";
    return `  <url><loc>${SITE}${p.path}</loc>${lastmod}</url>`;
  });

writeFileSync(
  "public/sitemap.xml",
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`
);

console.log(`built ${pages.length} pages`);
