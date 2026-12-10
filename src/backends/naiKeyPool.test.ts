import { beforeEach, describe, expect, it } from 'vitest';

import {
  availableNaiKeyCount,
  eligibleNaiEndpoints,
  leaseNaiKey,
  naiKeyCoolingDown,
  naiKeyPoolSize,
  noteNaiKeyFailure,
  resetNaiKeyPool,
  NAI_KEY_COOLDOWN_MS,
} from '@/backends/naiKeyPool';
import { naiDefaults, type NaiEndpoint, type NaiSettings } from '@/state/settings';

function endpoint(id: string, key: string, url = 'https://image.novelai.net'): NaiEndpoint {
  return { id, name: id, url, key };
}

function nai(over: Partial<NaiSettings> = {}): NaiSettings {
  return {
    ...naiDefaults(),
    endpoints: [endpoint('a', 'ka'), endpoint('b', 'kb'), endpoint('c', 'kc')],
    activeEndpointId: 'a',
    ...over,
  };
}

beforeEach(() => {
  resetNaiKeyPool();
});

describe('NAI 多 Key 池', () => {
  it('只认「有 key 也有地址」的接入点', () => {
    const config = nai({
      endpoints: [endpoint('a', 'ka'), endpoint('b', ''), endpoint('c', 'kc', '   ')],
    });
    expect(eligibleNaiEndpoints(config).map(e => e.id)).toEqual(['a']);
    expect(naiKeyPoolSize(config)).toBe(1);
  });

  it('挑最闲的一条，并把 url/key 换成本次那条', () => {
    const config = nai();
    const first = leaseNaiKey(config);
    const second = leaseNaiKey(config);

    // 两条不能落在同一个接入点上（第一次租出去的那条已经 +1）
    expect(first.endpointId).not.toBe(second.endpointId);
    expect(second.nai.key).toBe(eligibleNaiEndpoints(config).find(e => e.id === second.endpointId)!.key);
    expect(second.nai.activeEndpointId).toBe(second.endpointId);

    first.release();
    second.release();
  });

  it('release 之后同一条又能被租到（记账不会只涨不落）', () => {
    const config = nai({ endpoints: [endpoint('a', 'ka')] });
    const lease = leaseNaiKey(config);
    expect(lease.endpointId).toBe('a');
    lease.release();
    lease.release(); // 幂等
    expect(leaseNaiKey(config).endpointId).toBe('a');
  });

  it('429 / 鉴权失败进冷却，冷却期内跳过它；冷却过了再回来', () => {
    const config = nai();
    const now = 1_000_000;
    const lease = leaseNaiKey(config, now);
    noteNaiKeyFailure(lease.endpointId, 429, null, now);
    expect(naiKeyCoolingDown(lease.endpointId, now)).toBe(true);
    lease.release();

    // 冷却期内不会再租到它
    for (let i = 0; i < 4; i += 1) {
      const next = leaseNaiKey(config, now + 10);
      expect(next.endpointId).not.toBe(lease.endpointId);
      next.release();
    }
    expect(availableNaiKeyCount(config, now)).toBe(2);

    // 冷却过后又能轮到
    const after = leaseNaiKey(config, now + NAI_KEY_COOLDOWN_MS + 1);
    const seen = new Set<string>();
    seen.add(after.endpointId);
    after.release();
    expect(seen.size).toBe(1);
    expect(availableNaiKeyCount(config, now + NAI_KEY_COOLDOWN_MS + 1)).toBe(3);
  });

  it('Retry-After 比默认冷却长时按对方给的来', () => {
    const config = nai();
    const now = 5_000;
    noteNaiKeyFailure('a', 429, 120_000, now);
    expect(naiKeyCoolingDown('a', now + 46_000)).toBe(true);
    expect(naiKeyCoolingDown('a', now + 120_001)).toBe(false);
  });

  it('5xx 不冷却（对方抖动，换 key 也没用）', () => {
    noteNaiKeyFailure('a', 500);
    expect(naiKeyCoolingDown('a')).toBe(false);
  });

  it('全都在冷却时仍然派活，不把请求卡死', () => {
    const config = nai();
    const now = 9_000;
    config.endpoints.forEach(endpointItem => noteNaiKeyFailure(endpointItem.id, 401, null, now));
    const lease = leaseNaiKey(config, now + 1);
    expect(lease.endpointId).toMatch(/^[abc]$/);
    lease.release();
  });

  it('一条可用 key 都没有时原样退回当前设置（交给后端层报未配置）', () => {
    const config = nai({ endpoints: [endpoint('a', '')] });
    const lease = leaseNaiKey(config);
    expect(lease.endpointId).toBe('');
    expect(lease.nai).toBe(config);
    lease.release();
  });
});
