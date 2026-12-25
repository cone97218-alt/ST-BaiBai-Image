import { normalizeOrientation, type Orientation } from '@/backends/size';
import { readImageSidecar, saveExternalImage } from '@/floor/storage';
import { backendStatus, decideSeed, generateImage } from '@/generate';
import { parseImageTagContent, serializeImageTag } from '@/st/imageTagRegex';
import { settings } from '@/state/settings';
import { toPublicError, publicError } from './api';
import type { GenerateOptions, PublicRecipePage, PublicRegenerateRequest } from './types';

/**
 * 按侧写重画。
 *
 * 和 generateFromRecipe 的区别：不碰 LLM。侧写里已经存了完整 tag 原文
 * （含 characters / comic / size），这里只换画师串/种子，所以“同一套提示词换画风”
 * 不会因为重跑 AI 而把提示词悄悄改掉。
 */
export async function regeneratePage(
  request: PublicRegenerateRequest,
  options: GenerateOptions = {},
): Promise<PublicRecipePage> {
  if (!request || typeof request.path !== 'string' || !request.path.trim()) {
    throw publicError('invalid_args', 'path 必须是非空字符串');
  }
  const status = backendStatus();
  if (!status.configured) throw publicError('not_configured', status.reason || '柏宝绘出图后端未配置');

  const sidecar = await readImageSidecar(request.path);
  if (!sidecar) throw publicError('invalid_args', '这张图没有可用的侧写，无法按原提示词重画');

  const content = parseImageTagContent(sidecar.prompt);
  if (!content.tag.trim()) throw publicError('invalid_args', '侧写里没有可用的正向提示词');

  const seed = decideSeed(
    settings.defaultBackend,
    request.seed,
    typeof request.artistId === 'string' ? request.artistId : undefined,
  );
  const explicit =
    request.width != null || request.height != null
      ? (() => {
          const w = Number(request.width);
          const h = Number(request.height);
          if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) {
            throw publicError('invalid_args', 'width 和 height 必须同时给正整数');
          }
          return { width: w, height: h };
        })()
      : null;
  const size: Orientation = explicit
    ? explicit.width >= explicit.height
      ? 'landscape'
      : 'portrait'
    : request.size
      ? normalizeOrientation(request.size)
      : content.size;

  const report = (phase: 'queued' | 'generating' | 'queued-remote' | 'retrying' | 'saving') => {
    try {
      options.onProgress?.({ phase });
    } catch {
      /* 回调异常不连累生成 */
    }
  };

  report(settings.defaultBackend === 'nai' ? 'queued' : 'generating');
  let output;
  try {
    output = await generateImage(
      {
        prompt: content.tag,
        nl: content.nl,
        negative: content.negative,
        characters: content.characters,
        comic: content.comic,
        size,
        width: explicit?.width,
        height: explicit?.height,
        seed,
        artistId: typeof request.artistId === 'string' ? request.artistId : undefined,
      },
      options.signal,
      {
        onStart: () => report('generating'),
        onQueue: () => report('queued-remote'),
        onRetry: retry => report(retry ? 'retrying' : 'generating'),
      },
    );
  } catch (error) {
    throw toPublicError(error);
  }

  const rawTag = serializeImageTag({
    tag: content.tag,
    nl: content.nl,
    negative: content.negative,
    characters: content.characters,
    comic: content.comic,
    size: output.size,
  });

  let path: string | null = null;
  try {
    report('saving');
    // 侧写里的 character 就是画卷分组名（画卷_<作品名>）；没有则退回画卷。
    path = await saveExternalImage(
      sidecar.character || '画卷',
      rawTag,
      seed,
      output.result,
      output.meta,
    );
  } catch (error) {
    console.warn('[柏宝绘] 重画落盘失败（图本身已拿到）', error);
  } finally {
    output.result.revoke();
  }

  return {
    path,
    prompt: rawTag,
    seed,
    width: output.meta.width,
    height: output.meta.height,
    charactersApplied: output.charactersApplied,
  };
}
