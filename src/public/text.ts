import { requestCompletion, requestViaMainApi } from '@/api/client';
import { buildTextMessages } from '@/autoTag/textPrompt';
import {
  BUILTIN_TEXT_PRESETS,
  isBuiltinTextPreset,
  type TextPromptPreset,
} from '@/autoTag/textPresets';
import { getTagGenChannel, settings } from '@/state/settings';
import { getContext } from '@/st/context';
import { PLUGIN_VERSION } from '@/version';
import { publicError, toPublicError } from './api';
import {
  PUBLIC_API_VERSION,
  type PublicGenerateTextRequest,
  type PublicGenerateTextResult,
  type PublicTextPromptPreset,
} from './types';

/**
 * 文字预设（留声稿）的公开接口。
 *
 * 与 recipe.ts 的分工：
 * - recipe 负责「正文 → 图片 tag → 图」；
 * - 这里负责「模板 → 可朗读文稿」，之后由调用方交给 TTS。
 *
 * 两者都复用柏宝绘已有的渠道、重试、上下文与请求历史，不另造一套。
 */

export function listTextPresets(): PublicTextPromptPreset[] {
  const seen = new Set<string>();
  const list: TextPromptPreset[] = [];
  for (const preset of [...(settings.textGen?.presets ?? []), ...BUILTIN_TEXT_PRESETS]) {
    if (!preset || seen.has(preset.id)) continue;
    seen.add(preset.id);
    list.push(preset);
  }
  return list.map(preset => ({
    id: preset.id,
    name: preset.name,
    builtin: preset.builtin === true || isBuiltinTextPreset(preset.id),
    output: preset.output === 'text' ? 'text' : 'json',
  }));
}

function findTextPreset(id: string): TextPromptPreset | null {
  return (
    [...(settings.textGen?.presets ?? []), ...BUILTIN_TEXT_PRESETS].find(
      preset => preset.id === id,
    ) ?? null
  );
}

export async function generateText(
  request: PublicGenerateTextRequest,
  options: { signal?: AbortSignal } = {},
): Promise<PublicGenerateTextResult> {
  if (!request || typeof request !== 'object') {
    throw publicError('invalid_args', 'generateText 需要一个参数对象');
  }
  const presetId = String(request.presetId ?? '').trim();
  if (!presetId) throw publicError('invalid_args', 'presetId 不能为空');
  const preset = findTextPreset(presetId);
  if (!preset) throw publicError('invalid_args', '找不到指定的文字预设');
  const brief = String(request.brief ?? '').trim();
  if (!brief) throw publicError('invalid_args', 'brief 不能为空');

  const context = getContext();
  if (!context) throw publicError('invalid_args', 'SillyTavern 还没就绪');

  const channel: 'sub' | 'main' = request.channel === 'main' ? 'main' : 'sub';

  // 先验渠道再拼上下文：没配副 API 时不该先扫一遍世界书/角色卡才发现用不了。
  const sub = channel === 'sub' ? getTagGenChannel() : null;
  if (channel === 'sub') {
    if (!sub) {
      throw publicError(
        'not_configured',
        '还没有指派副 API 渠道：请到柏宝绘设置 → 副 API 里配置一条并指派给「生成 tag」',
      );
    }
    if (!sub.url?.trim() || !sub.model?.trim()) {
      throw publicError('not_configured', `副 API 渠道「${sub.name || '未命名'}」还缺地址或模型`);
    }
  }

  try {
    const built = await buildTextMessages(context, preset, {
      brief,
      seed: Number.isFinite(request.seed) ? Number(request.seed) : 0,
      anchorFloor: request.context?.anchorFloor,
      contextMessages: request.context?.recentFloors,
    });

    if (channel === 'main') {
      const text = await requestViaMainApi(built.messages, {
        signal: options.signal,
        source: '留声文稿（酒馆主 API）',
      });
      return {
        apiVersion: PUBLIC_API_VERSION,
        pluginVersion: PLUGIN_VERSION,
        text,
        channel,
        model: '',
        presetId: preset.id,
      };
    }

    const text = await requestCompletion(sub!, built.messages, {
      signal: options.signal,
      source: '留声文稿（柏宝绘副 API）',
    });
    return {
      apiVersion: PUBLIC_API_VERSION,
      pluginVersion: PLUGIN_VERSION,
      text,
      channel,
      model: sub!.model,
      presetId: preset.id,
    };
  } catch (error) {
    if ((error as { code?: string })?.code) throw error;
    throw toPublicError(error);
  }
}
