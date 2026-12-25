<script setup lang="ts">
import { computed } from 'vue';
import {
  isNai5,
  naiDefaultQualityTags,
  naiDefaultUndesired,
  naiSamplers,
  NAI_NOISE_SCHEDULES,
} from '@/backends/nai';
import BbiSelect from '@/components/BbiSelect.vue';
import BbiTextarea from '@/components/BbiTextarea.vue';
import { NAI_MODELS, settings, type NaiArtistPreset } from '@/state/settings';

/**
 * 「绘画预设」整包字段编辑器:画师串 + 绑定正/负面提示词 + 模型 + 采样参数。
 *
 * 面板内联编辑与「编辑画师串」弹窗共用同一份,保证两处口径、排版与回落说明完全一致。
 * 直接就地修改传入的 preset 对象(reactive);弹窗侧传草稿副本即可实现「完成才保存」。
 * 所有字段都遵循「留空/不填 = 跟随默认参数」,空值在输入框里以默认值作 placeholder。
 */

const props = withDefaults(
  defineProps<{
    preset: NaiArtistPreset;
    readonly?: boolean;
    /** 是否包含画师串与绑定提示词字段(面板里这两组单独放进折叠区,这里传 false) */
    prompts?: boolean;
  }>(),
  { prompts: true },
);

/** 该预设实际使用的模型(未绑定时跟随渠道默认);决定采样器候选与官方词回落。 */
const effectiveModel = computed(() => (props.preset.model ?? '').trim() || settings.nai.model);
const isV5 = computed(() => isNai5(effectiveModel.value));

const model = computed<string>({
  get: () => props.preset.model ?? '',
  set: v => {
    props.preset.model = v;
  },
});
const noiseSchedule = computed<string>({
  get: () => props.preset.noiseSchedule ?? '',
  set: v => {
    props.preset.noiseSchedule = v;
  },
});

const modelOptions = computed(() => [
  { value: '', label: `跟随默认（${settings.nai.model}）` },
  ...NAI_MODELS,
]);

const samplerOptions = computed(() => {
  const base = naiSamplers(effectiveModel.value);
  const opts = [{ value: '', label: `跟随默认（${settings.nai.sampler}）` }, ...base];
  const bound = (props.preset.sampler ?? '').trim();
  if (bound && !base.some(o => o.value === bound)) {
    opts.push({ value: bound, label: `${bound}（当前模型不支持，将回退）` });
  }
  return opts;
});

const noiseOptions = computed(() => {
  const opts = [
    { value: '', label: `跟随默认（${settings.nai.noiseSchedule}）` },
    ...NAI_NOISE_SCHEDULES,
  ];
  const bound = (props.preset.noiseSchedule ?? '').trim();
  if (bound && !NAI_NOISE_SCHEDULES.some(o => o.value === bound)) {
    opts.push({ value: bound, label: `${bound}（未知噪声表）` });
  }
  return opts;
});

/** 默认正面/负面词:渠道级覆盖值优先,留空取当前模型官方词(与解析链同口径)。 */
const defaultQuality = computed(
  () => settings.nai.qualityTags.trim() || naiDefaultQualityTags(effectiveModel.value),
);
const defaultNegative = computed(
  () => settings.nai.undesiredContent.trim() || naiDefaultUndesired(effectiveModel.value),
);

type NumericKey = 'steps' | 'scale' | 'cfgRescale' | 'seed';
const NUM_BOUNDS: Record<NumericKey, { min: number; max: number; integer?: boolean }> = {
  steps: { min: 1, max: 50, integer: true },
  scale: { min: 0, max: 35 },
  cfgRescale: { min: 0, max: 1 },
  seed: { min: 0, max: 4294967295, integer: true },
};

function currentNumber(key: NumericKey): number | null {
  const v = props.preset[key];
  return typeof v === 'number' ? v : null;
}

/** 数字框走 change:允许中途输入残缺串;清空 = 跟随默认;越界夹回合法范围并回写输入框。 */
function commitNumber(key: NumericKey, event: Event) {
  if (props.readonly) return;
  const input = event.target as HTMLInputElement;
  const raw = input.value.trim();
  if (raw === '') {
    props.preset[key] = null;
    input.value = '';
    return;
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    const cur = currentNumber(key);
    input.value = cur === null ? '' : String(cur);
    return;
  }
  const b = NUM_BOUNDS[key];
  let v = Math.min(b.max, Math.max(b.min, n));
  if (b.integer) v = Math.round(v);
  props.preset[key] = v;
  input.value = String(v);
}
</script>

<template>
  <div class="np-fields">
    <template v-if="prompts">
    <div class="bbi-field">
      <div class="bbi-field-head">
        <span class="bbi-field-label">画师串</span>
      </div>
      <BbiTextarea
        v-model="preset.prompt"
        :rows="3"
        :max-rows="8"
        mono
        :readonly="readonly"
        placeholder="artist:xxx, artist:yyy"
      />
      <p v-if="isV5" class="bbi-field-hint np-hint np-hint-warn">
        NAI 5 对画师串的响应与 4.5 差异很大，旧画师串直接套用效果可能跑偏，建议重新调试。
      </p>
    </div>

    <div class="bbi-field">
      <div class="bbi-field-head">
        <span class="bbi-field-label">绑定正面提示词</span>
        <span class="bbi-prompt-state" :class="{ 'is-custom': !!preset.quality.trim() }">
          {{ preset.quality.trim() ? '已绑定' : '跟随默认' }}
        </span>
      </div>
      <BbiTextarea
        v-model="preset.quality"
        :rows="2"
        :max-rows="6"
        mono
        :readonly="readonly"
        placeholder="留空 = 跟随默认正面质量词"
      />
      <p class="bbi-field-hint np-hint">
        留空 = 使用「默认参数」里的默认正面质量词（当前：<span class="np-fallback" :title="defaultQuality">{{ defaultQuality || '(空)' }}</span>）。
      </p>
    </div>

    <div class="bbi-field">
      <div class="bbi-field-head">
        <span class="bbi-field-label">绑定负面提示词</span>
        <span class="bbi-prompt-state" :class="{ 'is-custom': !!preset.negative.trim() }">
          {{ preset.negative.trim() ? '已绑定' : '跟随默认' }}
        </span>
      </div>
      <BbiTextarea
        v-model="preset.negative"
        :rows="2"
        :max-rows="6"
        mono
        :readonly="readonly"
        placeholder="留空 = 跟随默认负面提示词"
      />
      <p class="bbi-field-hint np-hint">
        留空 = 使用「默认参数」里的默认负面提示词（当前：<span class="np-fallback" :title="defaultNegative">{{ defaultNegative || '(空)' }}</span>）。
      </p>
    </div>

    <div class="np-divider"></div>
    </template>

    <div class="bbi-field">
      <div class="bbi-field-head">
        <span class="bbi-field-label">模型</span>
      </div>
      <BbiSelect
        class="np-select-full"
        v-model="model"
        :options="modelOptions"
        :disabled="readonly"
        aria-label="预设绑定的模型"
      />
      <p class="bbi-field-hint np-hint">切换预设时模型一起切换；未绑定则跟随默认。</p>
    </div>

    <div class="np-row">
      <div class="bbi-field">
        <div class="bbi-field-head">
          <span class="bbi-field-label">采样器</span>
        </div>
        <BbiSelect
          class="np-select-full"
          v-model="preset.sampler"
          :options="samplerOptions"
          :disabled="readonly"
          aria-label="预设绑定的采样器"
        />
      </div>
      <div class="bbi-field">
        <div class="bbi-field-head">
          <span class="bbi-field-label">噪声表</span>
        </div>
        <BbiSelect
          class="np-select-full"
          v-model="noiseSchedule"
          :options="noiseOptions"
          :disabled="readonly"
          aria-label="预设绑定的噪声表"
        />
      </div>
    </div>

    <div class="np-row np-row--nums">
      <div class="bbi-field">
        <div class="bbi-field-head">
          <span class="bbi-field-label">步数</span>
        </div>
        <input
          class="bbi-input"
          type="number"
          min="1"
          max="50"
          :value="currentNumber('steps') ?? ''"
          :placeholder="String(settings.nai.steps)"
          :readonly="readonly"
          @change="commitNumber('steps', $event)"
        />
      </div>
      <div class="bbi-field">
        <div class="bbi-field-head">
          <span class="bbi-field-label">Scale</span>
        </div>
        <input
          class="bbi-input"
          type="number"
          min="0"
          max="35"
          step="0.1"
          :value="currentNumber('scale') ?? ''"
          :placeholder="String(settings.nai.scale)"
          :readonly="readonly"
          @change="commitNumber('scale', $event)"
        />
      </div>
      <div class="bbi-field">
        <div class="bbi-field-head">
          <span class="bbi-field-label">Rescale</span>
        </div>
        <input
          class="bbi-input"
          type="number"
          min="0"
          max="1"
          step="0.05"
          :value="currentNumber('cfgRescale') ?? ''"
          :placeholder="String(settings.nai.cfgRescale)"
          :readonly="readonly"
          @change="commitNumber('cfgRescale', $event)"
        />
      </div>
      <div class="bbi-field">
        <div class="bbi-field-head">
          <span class="bbi-field-label">种子</span>
        </div>
        <input
          class="bbi-input"
          type="number"
          min="0"
          :value="currentNumber('seed') ?? ''"
          :placeholder="settings.nai.seed > 0 ? String(settings.nai.seed) : '随机'"
          :readonly="readonly"
          @change="commitNumber('seed', $event)"
        />
      </div>
    </div>
    <p class="bbi-field-hint np-hint">
      留空 = 跟随默认参数。Scale = 提示词相关性；Rescale = 相关性调整；种子 0 = 随机。
    </p>

    <label class="bbi-switch-row np-switch">
      <span class="bbi-field-label">Variety Boost（画面多样性，按尺寸自动计算）</span>
      <input
        type="checkbox"
        class="bbi-checkbox"
        :checked="preset.varietyBoost ?? settings.nai.varietyBoost"
        :disabled="readonly"
        @change="preset.varietyBoost = ($event.target as HTMLInputElement).checked"
      />
    </label>
  </div>
</template>

<style scoped>
.np-fields {
  display: flex;
  flex-direction: column;
  gap: 0;
}
.np-fields .bbi-field {
  margin-bottom: 14px;
}
.np-row {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 0 12px;
}
.np-row .bbi-field {
  margin-bottom: 14px;
}
.np-row--nums {
  grid-template-columns: repeat(4, 1fr);
  margin-bottom: 0;
}
.np-row--nums .bbi-field {
  margin-bottom: 10px;
}
.np-select-full {
  width: 100%;
}
.np-divider {
  border-top: 1px dashed var(--bbi-line);
  margin: 2px 0 14px;
}
.np-hint {
  margin-top: 6px;
}
.np-hint-warn {
  color: var(--bbi-warning);
}
.np-fallback {
  display: inline-block;
  max-width: 100%;
  vertical-align: bottom;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--bbi-ink-soft);
}
.np-switch {
  padding-top: 2px;
}
@media (max-width: 640px) {
  .np-row {
    grid-template-columns: 1fr;
  }
  .np-row--nums {
    grid-template-columns: repeat(2, 1fr);
  }
}
</style>
