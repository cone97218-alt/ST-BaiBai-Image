/**
 * NAI 多接入点（多 Key）并发池。
 *
 * 背景：NAI 的 generate-image 是阻塞式 POST，服务端不排队，所以"快"只有一个办法——
 * 用**不同的账号/Key** 同时发。单 Key 并发压多了就是 429（见 genQueue.ts 的闸门与
 * naiRateLimit.ts 的退避），多 Key 才既有并发又不互相拖累。
 *
 * 本模块只做三件事，且刻意保持无状态依赖（不吃 settings 单例，全部从入参读）：
 * 1. **挑一条最闲的可用接入点**：正在飞的请求数最少者优先，平手按轮转；
 * 2. **记住冷却**：某条 Key 刚吃过 429/401，就别再派活给它，冷却期内跳过；
 * 3. **记账**：lease 时 +1，release 时 -1，调用方必须在 finally 里还（否则池子会饿死）。
 *
 * 不阻塞、不排队：池子里所有 Key 都在忙时，仍然挑最闲的那条立刻发——排队交给
 * genQueue 的闸门，这里再排一次会让"谁在等"变成两套账。
 */

import type { NaiEndpoint, NaiSettings } from '@/state/settings';

/** 一条 Key 的租约：`nai` 已经换成这条接入点的 url/key，直接交给后端层用。 */
export interface NaiKeyLease {
  /** 本次请求专用的设置副本（只改了 url/key/activeEndpointId）。 */
  nai: NaiSettings;
  /** 本次用的接入点 id，失败时回报冷却用。 */
  endpointId: string;
  /** 必须在 finally 里调用；重复调用无副作用。 */
  release: () => void;
}

/** 正在飞的请求数（endpointId → 数量）。 */
const inflight = new Map<string, number>();
/** 冷却截止时间（endpointId → 毫秒时间戳）。 */
const cooldownUntil = new Map<string, number>();
/** 平手时的轮转游标，避免永远压同一条。 */
let cursor = 0;

/** 429 默认冷却时长：比 NAI 的典型窗口短一点，够让它喘口气。 */
export const NAI_KEY_COOLDOWN_MS = 45_000;

function keyOf(endpoint: NaiEndpoint): string {
  return endpoint.key.trim();
}

function urlOf(endpoint: NaiEndpoint): string {
  return endpoint.url.trim();
}

/** 有 key 也有地址的接入点才算可用。 */
export function eligibleNaiEndpoints(nai: NaiSettings): NaiEndpoint[] {
  const list = Array.isArray(nai.endpoints) ? nai.endpoints : [];
  return list.filter(endpoint => !!keyOf(endpoint) && !!urlOf(endpoint));
}

/** 可并发的 Key 数量（UI 显示与闸门上限都用它）。 */
export function naiKeyPoolSize(nai: NaiSettings): number {
  return eligibleNaiEndpoints(nai).length;
}

/** 当前可用的 Key 数量扣除冷却中的那些。 */
export function availableNaiKeyCount(nai: NaiSettings, now = Date.now()): number {
  return eligibleNaiEndpoints(nai).filter(endpoint => (cooldownUntil.get(endpoint.id) ?? 0) <= now).length;
}

/** 还清一条 Key 的租约（幂等）。 */
function releaseKey(endpointId: string): void {
  const left = (inflight.get(endpointId) ?? 0) - 1;
  if (left > 0) inflight.set(endpointId, left);
  else inflight.delete(endpointId);
}

/**
 * 挑一条接入点并租出去。
 *
 * 选择顺序：冷却中的先排除 → 取正在飞的最少的 → 平手按轮转。
 * 全都冷却中时退回"全部可用"再挑一次：宁可试一条可能还在冷却的，也不让请求卡死在这里
 * （真正被限流时后端层自己的退避还会兜一层）。
 */
export function leaseNaiKey(nai: NaiSettings, now = Date.now()): NaiKeyLease {
  const all = eligibleNaiEndpoints(nai);
  const fresh = all.filter(endpoint => (cooldownUntil.get(endpoint.id) ?? 0) <= now);
  const pool = fresh.length ? fresh : all;
  // 一条 Key 都没有时退回当前设置本身：让后端层按原有路径报"未配置"，而不是在这里抛。
  if (!pool.length) {
    return { nai, endpointId: '', release: () => undefined };
  }

  const start = cursor++ % pool.length;
  let picked = pool[start];
  let pickedLoad = inflight.get(picked.id) ?? 0;
  for (let offset = 1; offset < pool.length; offset += 1) {
    const candidate = pool[(start + offset) % pool.length];
    const load = inflight.get(candidate.id) ?? 0;
    if (load < pickedLoad) {
      picked = candidate;
      pickedLoad = load;
    }
  }

  inflight.set(picked.id, pickedLoad + 1);
  let released = false;
  return {
    nai: { ...nai, url: picked.url, key: picked.key, activeEndpointId: picked.id },
    endpointId: picked.id,
    release: () => {
      if (released) return;
      released = true;
      releaseKey(picked.id);
    },
  };
}

/**
 * 回报一条 Key 失败。只对"换一条就没事"的状态码冷却是划算的：
 * 429（限流）、401/403（Key 失效）、402（额度用尽）。5xx 是对方抖动，冷却意义不大。
 */
export function noteNaiKeyFailure(
  endpointId: string,
  status: number | undefined,
  retryAfterMs: number | null = null,
  now = Date.now(),
): void {
  if (!endpointId) return;
  const coolable = status === 429 || status === 401 || status === 402 || status === 403;
  if (!coolable) return;
  const ms = retryAfterMs && retryAfterMs > 0 ? retryAfterMs : NAI_KEY_COOLDOWN_MS;
  const until = now + ms;
  const previous = cooldownUntil.get(endpointId) ?? 0;
  if (until > previous) cooldownUntil.set(endpointId, until);
}

/** 该接入点是否在冷却中（测试与 UI 用）。 */
export function naiKeyCoolingDown(endpointId: string, now = Date.now()): boolean {
  return (cooldownUntil.get(endpointId) ?? 0) > now;
}

/** 测试用：清空记账与冷却。 */
export function resetNaiKeyPool(): void {
  inflight.clear();
  cooldownUntil.clear();
  cursor = 0;
}
