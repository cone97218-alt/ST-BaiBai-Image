/**
 * 柏宝书「历史剧情」读取。
 *
 * 与 bookMemory.ts 的分工：
 * - bookMemory 读的是角色状态（主角/NPC 的当前外貌、着装、状态），给图片 tag 用；
 * - 这里读的是**压缩后的历史摘要**（柏宝书正常记忆注入同一套节点），给文字稿的「历史上下文」用。
 *
 * 两者都走柏宝书公开 API v1，不碰内部响应式对象。
 */

interface BookHistoryResult {
  text?: string;
  relativeText?: string;
}

interface BookContextAtFloor {
  historyBefore?: BookHistoryResult;
}

interface BookHistoryApi {
  apiVersion?: number;
  getHistory?: (options: { before: number }) => BookHistoryResult;
  getContextAtFloor?: (options: { floor: number }) => BookContextAtFloor;
}

function api(): BookHistoryApi | null {
  const found = (globalThis as { STBaiBaiBook?: BookHistoryApi }).STBaiBaiBook;
  return found?.apiVersion === 1 ? found : null;
}

/**
 * 读截止到 `floor` 之前（不含该楼）的压缩历史。
 * 返回空串 = 柏宝书不可用 / 没有历史摘要；调用方直接跳过这个插槽，不阻断生成。
 */
export function readBookHistory(floor: number): string {
  const found = api();
  if (!found) return '';
  const before = Number.isInteger(floor) ? Math.max(0, floor) : 0;
  try {
    if (typeof found.getHistory === 'function') {
      const result = found.getHistory({ before });
      return String(result?.text || result?.relativeText || '').trim();
    }
    if (typeof found.getContextAtFloor === 'function') {
      const context = found.getContextAtFloor({ floor: before });
      const history = context?.historyBefore;
      return String(history?.text || history?.relativeText || '').trim();
    }
  } catch (error) {
    console.warn('[柏宝绘] 读取柏宝书历史摘要失败（本条插槽留空）', error);
  }
  return '';
}
