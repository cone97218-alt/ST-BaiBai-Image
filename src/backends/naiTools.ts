import { unzipSync } from 'fflate';
import { naiEndpoint, naiRandomSeed, naiSampler, resolveNaiPreset, NaiError } from '@/backends/nai';
import { runNaiWithRetry } from '@/backends/naiRateLimit';
import type { NaiSettings } from '@/state/settings';

function stripDataUrl(raw: string): string {
  const s = String(raw || '').trim();
  const idx = s.indexOf('base64,');
  return idx >= 0 ? s.slice(idx + 7) : s;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function unzipFirstImage(buf: ArrayBuffer): { base64: string; format: string } {
  const files = unzipSync(new Uint8Array(buf));
  const name = Object.keys(files).find((k) => /\.(png|jpe?g|webp)$/i.test(k));
  if (!name) throw new NaiError('返回压缩包中未找到图片');
  const format = (name.split('.').pop() || 'png').toLowerCase();
  return { base64: bytesToBase64(files[name]), format: format === 'jpg' ? 'jpeg' : format };
}

/**
 * NAI 导演工具：Emotion（锁死底图人物与服装，只改表情）。
 * 后台 API 专用，不在柏宝绘主界面新增按钮。
 */
export async function augmentNaiEmotion(
  nai: NaiSettings,
  req: {
    image: string;
    emotion: string;
    prompt?: string;
    width: number;
    height: number;
    defry?: number;
  },
  signal?: AbortSignal,
): Promise<{ base64: string; mime: string }> {
  const key = nai.key?.trim();
  if (!key) throw new NaiError('未配置 NAI API Key');
  const defry = Math.max(0, Math.min(5, Math.round(req.defry ?? 0)));
  const emotion = String(req.emotion || 'neutral').trim().toLowerCase();
  const body = {
    image: stripDataUrl(req.image),
    req_type: 'emotion',
    width: Math.max(64, Math.round(req.width || 832)),
    height: Math.max(64, Math.round(req.height || 1216)),
    prompt: req.prompt ? `${emotion};;${req.prompt.trim()}` : `${emotion};;`,
    defry,
  };

  return runNaiWithRetry(
    async () => {
      const resp = await fetch(naiEndpoint(nai.url, 'augment-image'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify(body),
        signal,
      });
      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        throw new NaiError(`NAI 导演工具失败 (${resp.status}): ${text.slice(0, 120)}`, resp.status);
      }
      const { base64, format } = unzipFirstImage(await resp.arrayBuffer());
      return { base64, mime: `image/${format}` };
    },
    { signal },
  );
}

/**
 * NAI 局部重绘（Inpaint Face）：当渠道不支持导演工具时的备选方案。
 * 后台 API 专用，不在柏宝绘主界面新增按钮。
 */
export async function inpaintNaiImage(
  nai: NaiSettings,
  req: {
    image: string;
    mask: string;
    prompt: string;
    negative?: string;
    width: number;
    height: number;
    strength?: number;
    noise?: number;
    seed?: number;
  },
  signal?: AbortSignal,
): Promise<{ base64: string; mime: string }> {
  const eff = resolveNaiPreset(nai);
  const key = eff.key?.trim();
  if (!key) throw new NaiError('未配置 NAI API Key');
  const rawModel = String(eff.model || 'nai-diffusion-4-5-full');
  const model = rawModel.includes('inpainting') ? rawModel : `${rawModel}-inpainting`;
  const seed = Number.isInteger(req.seed) && (req.seed as number) > 0 ? req.seed : naiRandomSeed();
  const body = {
    input: String(req.prompt || '').trim(),
    model,
    action: 'infill',
    parameters: {
      width: Math.max(64, Math.round(req.width || 832)),
      height: Math.max(64, Math.round(req.height || 1216)),
      scale: eff.scale || 5.5,
      sampler: naiSampler(eff) || 'k_euler_ancestral',
      steps: eff.steps || 28,
      n_samples: 1,
      seed,
      image: stripDataUrl(req.image),
      mask: stripDataUrl(req.mask),
      strength: Math.max(0.05, Math.min(1, req.strength ?? 0.65)),
      noise: Math.max(0, Math.min(1, req.noise ?? 0.1)),
      negative_prompt: String(req.negative || '').trim(),
    },
  };

  return runNaiWithRetry(
    async () => {
      const resp = await fetch(naiEndpoint(nai.url, 'generate-image'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify(body),
        signal,
      });
      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        throw new NaiError(`NAI 局部重绘失败 (${resp.status}): ${text.slice(0, 120)}`, resp.status);
      }
      const { base64, format } = unzipFirstImage(await resp.arrayBuffer());
      return { base64, mime: `image/${format}` };
    },
    { signal },
  );
}
