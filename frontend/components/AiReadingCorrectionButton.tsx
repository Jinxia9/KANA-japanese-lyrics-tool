"use client";

import { useEffect, useRef, useState } from "react";

import {
  correctReadingsWithAi,
  isAiConfigured,
  loadAiSettings,
} from "@/lib/aiApi";
import type { LyricsDocument } from "@/lib/types";

type CorrectionState =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "success"; changedCount: number }
  | { phase: "error"; message: string };

function SparkleIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className="h-3.5 w-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M10 2.5 11.7 8l5.3 2-5.3 2-1.7 5.5L8.3 12 3 10l5.3-2L10 2.5Z" />
    </svg>
  );
}

export default function AiReadingCorrectionButton({
  document,
  onReadingApply,
}: {
  document: LyricsDocument;
  onReadingApply: (
    lineId: string,
    readings: Record<string, string>,
  ) => void;
}) {
  const [state, setState] = useState<CorrectionState>({ phase: "idle" });
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
      controllerRef.current = null;
    };
  }, []);

  const applyCorrections = async () => {
    if (state.phase === "loading") {
      return;
    }
    const settings = loadAiSettings();
    if (!isAiConfigured("reading", settings)) {
      setState({
        phase: "error",
        message: "请先在设置中配置 AI API，并启用读音校正。",
      });
      return;
    }

    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({ phase: "loading" });
    try {
      const result = await correctReadingsWithAi(
        document,
        settings,
        controller.signal,
      );
      if (controllerRef.current !== controller) {
        return;
      }
      for (const [lineId, readings] of Object.entries(
        result.corrections,
      )) {
        onReadingApply(lineId, readings);
      }
      setState({ phase: "success", changedCount: result.changedCount });
    } catch (error) {
      if (controllerRef.current !== controller) {
        return;
      }
      setState({
        phase: "error",
        message:
          error instanceof Error
            ? error.message
            : "AI 读音校正失败，请稍后重试。",
      });
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    }
  };

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => void applyCorrections()}
        disabled={state.phase === "loading"}
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-line px-3 text-[11px] font-medium text-ink transition hover:bg-surface disabled:cursor-wait disabled:opacity-60"
      >
        {state.phase === "loading" ? (
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-line border-t-brand" />
        ) : (
          <SparkleIcon />
        )}
        {state.phase === "loading" ? "AI 校正中…" : "AI 校正读音"}
      </button>
      {state.phase === "success" && (
        <span
          role="status"
          className="text-[10px] leading-4 text-success"
        >
          {state.changedCount > 0
            ? `已校正 ${state.changedCount} 处`
            : "读音已确认"}
        </span>
      )}
      {state.phase === "error" && (
        <span
          role="alert"
          className="max-w-full text-[10px] leading-4 text-brand"
        >
          {state.message}
        </span>
      )}
    </div>
  );
}
