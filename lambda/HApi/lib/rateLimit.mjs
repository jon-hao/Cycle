/**
 * 未登录请求按 IP 限流（DynamoDB + TTL）。
 * 登录用户不受此限制（月度 soft quota 仍生效）。
 */

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  UpdateCommand,
  GetCommand,
} from "@aws-sdk/lib-dynamodb";

const TABLE = process.env.HAPI_TABLE || "HApi";

/** 未登录总请求：每窗口上限 */
const UNAUTH_LIMIT = Math.max(
  1,
  Number(process.env.HAPI_UNAUTH_LIMIT || 60)
);
/** 登录 / 改密：更严 */
const AUTH_LIMIT = Math.max(
  1,
  Number(process.env.HAPI_AUTH_LIMIT || 12)
);
/** 窗口长度（秒），默认 15 分钟 */
const WINDOW_SEC = Math.max(
  60,
  Number(process.env.HAPI_RATE_WINDOW_SEC || 900)
);

const client = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});

function windowId(nowSec = Math.floor(Date.now() / 1000)) {
  return String(Math.floor(nowSec / WINDOW_SEC));
}

function normalizeIp(raw) {
  let ip = String(raw || "")
    .split(",")[0]
    .trim()
    .replace(/^::ffff:/i, "");
  if (!ip || ip === "unknown") return "unknown";
  // 截断异常长串，避免撑爆 pk
  if (ip.length > 64) ip = ip.slice(0, 64);
  return ip;
}

export function clientIp(event) {
  const headers = event?.headers || {};
  const xf =
    headers["x-forwarded-for"] ||
    headers["X-Forwarded-For"] ||
    headers["x-real-ip"] ||
    headers["X-Real-Ip"];
  if (xf) return normalizeIp(xf);
  const src =
    event?.requestContext?.http?.sourceIp ||
    event?.requestContext?.identity?.sourceIp ||
    "";
  return normalizeIp(src);
}

async function bump(pk, sk, ttl) {
  const out = await client.send(
    new UpdateCommand({
      TableName: TABLE,
      Key: { pk, sk },
      UpdateExpression:
        "SET #c = if_not_exists(#c, :z) + :one, #ttl = :ttl, updatedAt = :ts",
      ExpressionAttributeNames: {
        "#c": "count",
        "#ttl": "ttl",
      },
      ExpressionAttributeValues: {
        ":z": 0,
        ":one": 1,
        ":ttl": ttl,
        ":ts": new Date().toISOString(),
      },
      ReturnValues: "UPDATED_NEW",
    })
  );
  return Math.max(0, Number(out.Attributes && out.Attributes.count) || 0);
}

async function readCount(pk, sk) {
  const out = await client.send(
    new GetCommand({
      TableName: TABLE,
      Key: { pk, sk },
      ConsistentRead: true,
    })
  );
  return Math.max(0, Number(out.Item && out.Item.count) || 0);
}

/**
 * @param {string} ip
 * @param {"unauth"|"auth"} kind
 * @returns {{ ok: boolean, limit: number, remaining: number, reset: number, count: number, windowSec: number }}
 */
export async function checkUnauthRate(ip, kind = "unauth") {
  const safeIp = normalizeIp(ip);
  const limit = kind === "auth" ? AUTH_LIMIT : UNAUTH_LIMIT;
  const now = Math.floor(Date.now() / 1000);
  const wid = windowId(now);
  const pk = `ratelimit#${kind}#${safeIp}`;
  const sk = wid;
  const ttl = now + WINDOW_SEC * 2;

  let count;
  try {
    count = await bump(pk, sk, ttl);
  } catch (err) {
    // 限流存储失败时放行，避免锁死登录；打日志由 caller 处理
    console.warn("[HApi] rateLimit store failed", String(err && err.message ? err.message : err));
    return {
      ok: true,
      limit,
      remaining: limit,
      reset: now + WINDOW_SEC,
      count: 0,
      windowSec: WINDOW_SEC,
      degraded: true,
    };
  }

  const reset = (Number(wid) + 1) * WINDOW_SEC;
  return {
    ok: count <= limit,
    limit,
    remaining: Math.max(0, limit - count),
    reset,
    count,
    windowSec: WINDOW_SEC,
  };
}

export function rateLimitHeaders(info) {
  if (!info) return {};
  return {
    "x-ratelimit-limit": String(info.limit),
    "x-ratelimit-remaining": String(Math.max(0, info.remaining)),
    "x-ratelimit-reset": String(info.reset),
  };
}

export function rateLimitConfig() {
  return {
    unauthLimit: UNAUTH_LIMIT,
    authLimit: AUTH_LIMIT,
    windowSec: WINDOW_SEC,
  };
}

/** 测试/诊断用 */
export async function peekUnauthRate(ip, kind = "unauth") {
  const safeIp = normalizeIp(ip);
  const wid = windowId();
  const count = await readCount(`ratelimit#${kind}#${safeIp}`, wid);
  const limit = kind === "auth" ? AUTH_LIMIT : UNAUTH_LIMIT;
  return { ip: safeIp, kind, window: wid, count, limit, windowSec: WINDOW_SEC };
}
