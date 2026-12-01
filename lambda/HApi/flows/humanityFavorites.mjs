/**
 * Humanity 收藏：
 *  - 影片 pk=humanity#fav#<email> sk=<videoId>
 *  - 演员 pk=humanity#actor#<email> sk=<normalizedName>
 */

import { dbGet, dbPut, dbDelete, dbQueryPk } from "../lib/db.mjs";
import { fetchText } from "../lib/http.mjs";
import { requireHumanitySession } from "./humanityAuth.mjs";
import { srcPornhubSite } from "../lib/sources.mjs";
import {
  publicizeItem,
  toInternalItemId,
  toInternalSource,
} from "../lib/humanitySources.mjs";

const UA = {
  "user-agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  "accept-language": "en-US,en;q=0.9",
};

function favPk(email) {
  return "humanity#fav#" + email;
}

function actorPk(email) {
  return "humanity#actor#" + email;
}

function normalizeActorName(raw) {
  return String(raw || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

function actorSk(name) {
  return normalizeActorName(name).toLowerCase();
}

function clean(s) {
  return String(s || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function joinUrl(base, path) {
  const b = String(base || "").replace(/\/$/, "");
  if (!path) return b;
  if (/^https?:/i.test(path)) return path;
  return b + (path.startsWith("/") ? path : "/" + path);
}

function normalizeThumb(url) {
  let u = clean(url);
  if (!u || /^javascript:/i.test(u)) return null;
  if (u.startsWith("//")) u = "https:" + u;
  if (/^http:\/\//i.test(u)) u = "https://" + u.slice(7);
  if (!/^https:\/\//i.test(u)) return null;
  return u.slice(0, 800);
}

function sortFavRows(rows) {
  return [...rows].sort((a, b) => {
    const as = a.sort != null && a.sort !== "" ? Number(a.sort) : null;
    const bs = b.sort != null && b.sort !== "" ? Number(b.sort) : null;
    if (as != null && bs != null && Number.isFinite(as) && Number.isFinite(bs)) {
      return as - bs;
    }
    if (as != null && Number.isFinite(as)) return -1;
    if (bs != null && Number.isFinite(bs)) return 1;
    return String(b.savedAt || "").localeCompare(String(a.savedAt || ""));
  });
}

function normalizeItem(raw) {
  const pubId = String(raw.id || "").trim();
  if (!pubId) return null;
  const id = toInternalItemId(pubId);
  const internalSource =
    toInternalSource(raw.source) ||
    (id.includes(":") ? id.split(":")[0] : "") ||
    String(raw.source || "");
  return {
    id,
    source: internalSource.slice(0, 32),
    title: String(raw.title || "").slice(0, 300),
    thumb: raw.thumb ? String(raw.thumb).slice(0, 800) : null,
    preview: raw.preview ? String(raw.preview).slice(0, 800) : null,
    url: raw.url ? String(raw.url).slice(0, 800) : null,
    embed: raw.embed ? String(raw.embed).slice(0, 800) : null,
    duration: raw.duration != null ? String(raw.duration).slice(0, 32) : null,
    quality: raw.quality != null ? String(raw.quality).slice(0, 16) : null,
  };
}

function parsePornhubActorSearch(html) {
  const out = [];
  const seen = new Set();
  const blockRe =
    /<li\b([^>]*)>([\s\S]*?)<\/li>|<div\b([^>]*class="[^"]*(?:pornstar|model|thumb).*?"[^>]*)>([\s\S]*?)<\/div>/gi;
  let m;
  while ((m = blockRe.exec(html)) && out.length < 24) {
    const chunk = (m[1] || "") + " " + (m[2] || m[4] || "");
    const path =
      (chunk.match(/href="(\/(?:pornstar|model|channels)\/[^"?#]+)"/i) ||
        [])[1];
    if (!path) continue;
    const slug = decodeURIComponent(
      path.replace(/^\/(?:pornstar|model|channels)\//i, "").replace(/\/$/, "")
    );
    const name = clean(
      (chunk.match(/\stitle="([^"]+)"/i) ||
        chunk.match(/\balt="([^"]+)"/i) ||
        chunk.match(/class="[^"]*title[^"]*"[^>]*>([^<]+)/i) ||
        [])[1] ||
        slug.replace(/-/g, " ")
    );
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    const thumb = normalizeThumb(
      (chunk.match(/(?:data-src|src|data-thumb_url)="(https?:\/\/[^"]+)"/i) ||
        chunk.match(/(https:\/\/(?:ei|ci)\.phncdn\.com\/[^"'\s]+)/i) ||
        [])[1]
    );
    seen.add(key);
    out.push({ name, thumb });
  }
  if (out.length) return out;
  const linkRe =
    /href="(\/(?:pornstar|model)\/[^"?#]+)"[^>]*>[\s\S]{0,400}?(?:alt|title)="([^"]+)"/gi;
  while ((m = linkRe.exec(html)) && out.length < 24) {
    const name = clean(m[2]);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, thumb: null });
  }
  return out;
}

async function searchActorsExternal(q) {
  let site;
  try {
    site = srcPornhubSite();
  } catch (_) {
    return [];
  }
  const url =
    joinUrl(site, "/pornstars/search") +
    "?" +
    new URLSearchParams({ search: String(q || "").trim() }).toString();
  try {
    const html = await fetchText(url, {
      timeout: 15000,
      headers: { ...UA, accept: "text/html", referer: site + "/" },
    });
    return parsePornhubActorSearch(html);
  } catch (_) {
    return [];
  }
}

export async function handleHumanityFavorites(payload) {
  const sess = await requireHumanitySession(payload);
  if (!sess.ok) return sess;

  const action = String(payload.action || "list").toLowerCase();
  const pk = favPk(sess.email);
  const apk = actorPk(sess.email);

  if (action === "list") {
    const [rows, actorRows] = await Promise.all([
      dbQueryPk(pk, { limit: 200 }),
      dbQueryPk(apk, { limit: 200 }),
    ]);
    const items = sortFavRows(rows).map((r) =>
      publicizeItem({
        id: r.sk,
        source: r.source,
        title: r.title,
        thumb: r.thumb,
        preview: r.preview,
        url: r.url,
        embed: r.embed,
        duration: r.duration,
        quality: r.quality,
        savedAt: r.savedAt,
        sort: r.sort,
      })
    );
    const actors = sortFavRows(actorRows).map((r) => ({
      id: r.sk,
      name: r.name || r.sk,
      thumb: r.thumb || null,
      savedAt: r.savedAt || null,
      sort: r.sort,
    }));
    return {
      flow: "hfav",
      ok: true,
      count: items.length,
      actorCount: actors.length,
      items,
      actors,
    };
  }

  if (action === "searchactor" || action === "search_actor") {
    const q = normalizeActorName(payload.q || payload.query || "");
    if (!q) {
      return { flow: "hfav", ok: true, actors: [] };
    }
    const actors = await searchActorsExternal(q);
    return { flow: "hfav", ok: true, actors };
  }

  if (action === "add") {
    const item = normalizeItem(payload.item || payload);
    if (!item) {
      return { flow: "hfav", ok: false, __status: 400, error: "item.id required" };
    }
    await dbPut({
      pk,
      sk: item.id,
      ...item,
      email: sess.email,
      app: "humanity",
      savedAt: new Date().toISOString(),
      sort: -Date.now(),
    });
    const pub = publicizeItem(item);
    return { flow: "hfav", ok: true, saved: pub.id };
  }

  if (action === "remove" || action === "delete") {
    const rawId = String((payload.item && payload.item.id) || payload.id || "").trim();
    if (!rawId) {
      return { flow: "hfav", ok: false, __status: 400, error: "id required" };
    }
    const internalId = toInternalItemId(rawId);
    await dbDelete(pk, internalId);
    if (internalId !== rawId) await dbDelete(pk, rawId).catch(() => {});
    return {
      flow: "hfav",
      ok: true,
      removed: publicizeItem({
        id: internalId,
        source: internalId.split(":")[0],
      }).id,
    };
  }

  if (action === "batchremove" || action === "batch_remove") {
    const kind = String(payload.kind || "").toLowerCase();
    const ids = Array.isArray(payload.ids)
      ? payload.ids.map((x) => String(x || "").trim()).filter(Boolean)
      : [];
    if (kind !== "actors" && kind !== "videos") {
      return { flow: "hfav", ok: false, __status: 400, error: "kind required" };
    }
    if (!ids.length) {
      return { flow: "hfav", ok: false, __status: 400, error: "ids required" };
    }
    const targetPk = kind === "actors" ? apk : pk;
    await Promise.all(
      ids.map((id) => {
        const sk = kind === "actors" ? actorSk(id) : toInternalItemId(id);
        return dbDelete(targetPk, sk);
      })
    );
    return { flow: "hfav", ok: true, removed: ids.length, kind };
  }

  if (action === "reorder") {
    const kind = String(payload.kind || "").toLowerCase();
    const ids = Array.isArray(payload.ids)
      ? payload.ids.map((x) => String(x || "").trim()).filter(Boolean)
      : [];
    if (kind !== "actors" && kind !== "videos") {
      return { flow: "hfav", ok: false, __status: 400, error: "kind required" };
    }
    if (!ids.length) {
      return { flow: "hfav", ok: false, __status: 400, error: "ids required" };
    }
    const targetPk = kind === "actors" ? apk : pk;
    await Promise.all(
      ids.map(async (id, idx) => {
        const sk = kind === "actors" ? actorSk(id) : toInternalItemId(id);
        const row = (await dbGet(targetPk, sk)) || {
          pk: targetPk,
          sk,
          email: sess.email,
          app: "humanity",
        };
        await dbPut({ ...row, sort: idx });
      })
    );
    return { flow: "hfav", ok: true, kind, count: ids.length };
  }

  if (action === "has") {
    const rawId = String(payload.id || "").trim();
    if (!rawId) {
      return { flow: "hfav", ok: false, __status: 400, error: "id required" };
    }
    const internalId = toInternalItemId(rawId);
    const row =
      (await dbGet(pk, internalId)) ||
      (internalId !== rawId ? await dbGet(pk, rawId) : null);
    return { flow: "hfav", ok: true, saved: !!row };
  }

  if (action === "addactor" || action === "add_actor") {
    const name = normalizeActorName(payload.name || payload.actor || "");
    if (!name) {
      return { flow: "hfav", ok: false, __status: 400, error: "name required" };
    }
    const sk = actorSk(name);
    const thumbRaw = payload.thumb != null ? String(payload.thumb).trim() : "";
    const thumb = thumbRaw ? normalizeThumb(thumbRaw) : null;
    await dbPut({
      pk: apk,
      sk,
      name,
      thumb,
      email: sess.email,
      app: "humanity",
      type: "actor",
      savedAt: new Date().toISOString(),
      sort: -Date.now(),
    });
    return { flow: "hfav", ok: true, actor: { id: sk, name, thumb } };
  }

  if (
    action === "removeactor" ||
    action === "remove_actor" ||
    action === "deleteactor"
  ) {
    const name = normalizeActorName(
      payload.name || payload.actor || payload.id || ""
    );
    if (!name) {
      return { flow: "hfav", ok: false, __status: 400, error: "name required" };
    }
    const sk = actorSk(name);
    await dbDelete(apk, sk);
    return { flow: "hfav", ok: true, removed: sk };
  }

  return { flow: "hfav", ok: false, __status: 400, error: "unknown action" };
}