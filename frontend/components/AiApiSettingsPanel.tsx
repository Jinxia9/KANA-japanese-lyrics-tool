"use client";

import { useEffect, useState } from "react";

import {
  DEFAULT_AI_SETTINGS,
  loadAiSettings,
  saveAiSettings,
  type AiApiSettings,
} from "@/lib/aiApi";

const INPUT_CLASS =
  "h-10 w-full rounded-md border border-line bg-surface px-3 text-sm text-ink outline-none transition placeholder:text-muted focus:border-ink focus:bg-canvas";

function SwitchButton({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex min-h-10 w-full items-center justify-between gap-4 rounded-lg text-left transition hover:bg-surface"
    >
      <span className="text-xs font-medium text-ink">{label}</span>
      <span
        aria-hidden="true"
        className={`relative h-6 w-10 shrink-0 rounded-full transition ${
          checked ? "bg-brand" : "bg-surface-strong"
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
            checked ? "translate-x-[18px]" : "translate-x-0.5"
          }`}
        />
      </span>
    </button>
  );
}

export default function AiApiSettingsPanel() {
  const [settings, setSettings] = useState<AiApiSettings>(
    DEFAULT_AI_SETTINGS,
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        setSettings(loadAiSettings());
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const update = (patch: Partial<AiApiSettings>) => {
    setSettings((current) => saveAiSettings({ ...current, ...patch }));
  };
  const configured = Boolean(settings.apiKey.trim());

  return (
    <div className="mt-6 border-t border-line pt-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-ink">
            AI API：校正与翻译
          </h3>
          <p className="mt-1 text-[11px] leading-5 text-muted">
            支持 OpenAI 兼容的 Chat Completions 接口
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] ${
            configured
              ? "bg-[#f1faf3] text-success"
              : "bg-surface text-muted"
          }`}
        >
          {configured ? "已配置" : "未配置"}
        </span>
      </div>

      <div className="mt-4 space-y-3">
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-ink">
            API 地址
          </span>
          <input
            type="url"
            value={settings.baseUrl}
            onChange={(event) => update({ baseUrl: event.target.value })}
            placeholder="https://api.deepseek.com/v1"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className={INPUT_CLASS}
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-ink">
            模型
          </span>
          <input
            type="text"
            value={settings.model}
            onChange={(event) => update({ model: event.target.value })}
            placeholder="deepseek-chat"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className={INPUT_CLASS}
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-ink">
            API Key
          </span>
          <input
            type="password"
            value={settings.apiKey}
            onChange={(event) => update({ apiKey: event.target.value })}
            placeholder="sk-..."
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className={INPUT_CLASS}
          />
        </label>
      </div>

      <div className="mt-3">
        <SwitchButton
          label="使用 AI 校正不确定读音"
          checked={settings.useForReading}
          onChange={(useForReading) => update({ useForReading })}
        />
        <SwitchButton
          label="翻译歌词时优先使用 AI"
          checked={settings.useForTranslation}
          onChange={(useForTranslation) =>
            update({ useForTranslation })
          }
        />
      </div>

      <p className="mt-2 text-[10px] leading-4 text-muted">
        密钥只保存在当前浏览器或设备，不会写入项目或上传到 GitHub。
        未配置、请求失败或返回格式异常时，会自动回退到现有方案。
      </p>
    </div>
  );
}
