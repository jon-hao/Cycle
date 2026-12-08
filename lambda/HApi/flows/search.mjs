/**
 * 联网搜索：供浏览器端模型作事实补充。
 * GET/POST ?flow=search&q=...
 *
 * 源：Google News RSS · Bing News RSS · DuckDuckGo Instant · wttr.in（天气问句）
 */

import { srcDuckDuckGo, srcGoogleNewsRss } from "../lib/sources.mjs";

const UA =
  "Mozilla/5.0 (compatible; HApi/2.0; +https://github.com/jon-hao/Cycle)";

function stripHtml(s) {
  return String(s || "")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseRssItems(xml, limit, source) {
  const out = [];
  const chunks = String(xml || "").split(/<item[\s>]/i).slice(1);
  for (const chunk of chunks) {
    if (out.length >= limit) break;
    const title = stripHtml(
      (chunk.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || ""
    );
    let link =
      stripHtml((chunk.match(/<link[^>]*>([\s\S]*?)<\/link>/i) || [])[1] || "") ||
      ((chunk.match(/<link[^>]+href=["']([^"']+)["']/i) || [])[1] || "");
    const desc = stripHtml(
      (chunk.match(/<description[^>]*>([\s\S]*?)<\/description>/i) || [])[1] ||
        (chunk.match(/<media:description[^>]*>([\s\S]*?)<\/media:description>/i) ||
          [])[1] ||
        ""
    );
    const pub = stripHtml(
      (chunk.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i) || [])[1] || ""
    );
    if (!title) continue;
    out.push({
      title,
      url: link || null,
      snippet: desc.slice(0, 280),
      published: pub || null,
      source: source || "rss",
    });
  }
  return out;
}

async function fetchText(url, headers) {
  const res = await fetch(url, {
    headers: Object.assign(
      { accept: "*/*", "user-agent": UA },
      headers || {}
    ),
    redirect: "follow",
  });
  if (!res.ok) throw new Error("http " + res.status);
  return await res.text();
}

async function duckDuckGo(q) {
  const base = srcDuckDuckGo();
  const url =
    base +
    (base.includes("?") ? "&" : "?") +
    "format=json&no_html=1&skip_disambig=1&q=" +
    encodeURIComponent(q);
  const res = await fetch(url, {
    headers: { accept: "application/json", "user-agent": UA },
  });
  if (!res.ok) return [];
  const data = await res.json();
  const out = [];
  if (data.AbstractText) {
    out.push({
      title: data.Heading || q,
      url: data.AbstractURL || null,
      snippet: String(data.AbstractText).slice(0, 400),
      published: null,
      source: "duckduckgo",
    });
  }
  if (data.Answer) {
    out.push({
      title: data.Heading || q,
      url: data.AbstractURL || null,
      snippet: String(data.Answer).slice(0, 400),
      published: null,
      source: "duckduckgo-answer",
    });
  }
  for (const t of data.RelatedTopics || []) {
    if (out.length >= 6) break;
    if (t.Text && t.FirstURL) {
      out.push({
        title: String(t.Text).slice(0, 120),
        url: t.FirstURL,
        snippet: String(t.Text).slice(0, 280),
        published: null,
        source: "duckduckgo",
      });
    } else if (Array.isArray(t.Topics)) {
      for (const sub of t.Topics) {
        if (out.length >= 6) break;
        if (sub.Text && sub.FirstURL) {
          out.push({
            title: String(sub.Text).slice(0, 120),
            url: sub.FirstURL,
            snippet: String(sub.Text).slice(0, 280),
            published: null,
            source: "duckduckgo",
          });
        }
      }
    }
  }
  return out;
}

async function googleNews(q) {
  const base = srcGoogleNewsRss();
  const url =
    base +
    (base.includes("?") ? "&" : "?") +
    "q=" +
    encodeURIComponent(q) +
    "&hl=zh-CN&gl=CN&ceid=CN:zh-Hans";
  const xml = await fetchText(url, {
    accept: "application/rss+xml,application/xml,text/xml,*/*",
  });
  return parseRssItems(xml, 8, "google-news");
}

async function bingNews(q) {
  const url =
    "https://www.bing.com/news/search?q=" +
    encodeURIComponent(q) +
    "&format=rss&setlang=zh-CN";
  const xml = await fetchText(url, {
    accept: "application/rss+xml,application/xml,text/xml,*/*",
  });
  return parseRssItems(xml, 8, "bing-news");
}

function isWeatherQuery(q) {
  return /天气|天氣|气温|氣溫|温度|溫度|降雨|下雨|weather|temperature|forecast/i.test(
    q
  );
}

function guessPlace(q) {
  const m = String(q || "").match(
    /([\u4e00-\u9fff]{2,12}|[A-Za-z][A-Za-z\s\-']{1,40}?)(?=.*(天气|天氣|气温|氣溫|温度|溫度|weather|temperature|forecast|几度|幾度))/
  );
  if (m && m[1]) return m[1].trim();
  const bare = String(q || "")
    .replace(/今天|今日|现在|現在|怎么样|怎麼樣|如何|的|天气|天氣|气温|氣溫|温度|溫度|预报|預報|weather|temperature|forecast|today|now|\?/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return bare.slice(0, 40) || "Guangzhou";
}

async function wttrWeather(q) {
  const place = guessPlace(q);
  const url =
    "https://wttr.in/" +
    encodeURIComponent(place) +
    "?format=j1&lang=zh";
  const res = await fetch(url, {
    headers: { accept: "application/json", "user-agent": "curl/8.0 HApi" },
  });
  if (!res.ok) return [];
  const data = await res.json();
  const cur = data && data.current_condition && data.current_condition[0];
  if (!cur) return [];
  const desc =
    (cur.lang_zh && cur.lang_zh[0] && cur.lang_zh[0].value) ||
    (cur.weatherDesc && cur.weatherDesc[0] && cur.weatherDesc[0].value) ||
    "";
  const temp = cur.temp_C;
  const feels = cur.FeelsLikeC;
  const humidity = cur.humidity;
  const wind = cur.windspeedKmph;
  const snippet = [
    place,
    desc,
    temp != null ? `气温 ${temp}°C` : "",
    feels != null ? `体感 ${feels}°C` : "",
    humidity != null ? `湿度 ${humidity}%` : "",
    wind != null ? `风速 ${wind} km/h` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const today = data.weather && data.weather[0];
  let hiLo = "";
  if (today) {
    hiLo = `今日最高 ${today.maxtempC}°C / 最低 ${today.mintempC}°C`;
  }
  return [
    {
      title: `${place} 实时天气`,
      url: "https://wttr.in/" + encodeURIComponent(place),
      snippet: snippet + (hiLo ? "；" + hiLo : ""),
      published: null,
      source: "wttr",
    },
  ];
}

function mergeResults(lists) {
  const seen = new Set();
  const results = [];
  for (const item of lists.flat()) {
    if (!item) continue;
    const key = (item.url || item.title || "").slice(0, 160);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    results.push(item);
    if (results.length >= 10) break;
  }
  return results;
}

export async function handleSearch(payload) {
  const q = String(
    (payload && (payload.q || payload.query || payload.text)) || ""
  ).trim();
  if (!q) {
    return { flow: "search", query: "", results: [], error: "missing q" };
  }

  const tasks = [
    googleNews(q).catch(() => []),
    bingNews(q).catch(() => []),
    duckDuckGo(q).catch(() => []),
  ];
  if (isWeatherQuery(q)) tasks.unshift(wttrWeather(q).catch(() => []));

  const parts = await Promise.all(tasks);
  // 天气问句：把 wttr 结果置顶
  let results = mergeResults(parts);
  if (isWeatherQuery(q) && parts[0] && parts[0].length) {
    const rest = results.filter((r) => r.source !== "wttr");
    results = [...parts[0], ...rest].slice(0, 10);
  }

  return {
    flow: "search",
    query: q,
    results,
    sourcesTried: isWeatherQuery(q)
      ? ["wttr", "google-news", "bing-news", "duckduckgo"]
      : ["google-news", "bing-news", "duckduckgo"],
  };
}
