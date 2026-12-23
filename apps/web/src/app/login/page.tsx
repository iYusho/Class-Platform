"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { KeyRound, ShieldCheck, Info, Loader2, LogIn } from "lucide-react";
import { apiGet, apiPost, ApiError, buildApiUrl } from "@/lib/api";
import { MOCK_LOGIN_PRESETS } from "@/lib/mock-presets";
import { ROLE_LABELS } from "@/lib/labels";
import { useSession } from "@/lib/session";

interface AuthConfig {
  authMode: "mock" | "oidc";
  oidcConfigured: boolean;
}

export default function LoginPage() {
  const { refresh } = useSession();
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyPreset, setBusyPreset] = useState<string | null>(null);
  const [redirectTarget, setRedirectTarget] = useState("/");

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.pathname !== "/login") {
      setRedirectTarget(window.location.pathname + window.location.search);
    }
    apiGet<AuthConfig>("/api/auth/config")
      .then(setConfig)
      .catch((err) => setError(err instanceof ApiError ? err.message : "无法获取认证配置"));
  }, []);

  async function mockLogin(preset: string) {
    setError(null);
    setBusyPreset(preset);
    try {
      await apiPost("/api/auth/mock/login", { preset });
      await refresh();
      window.location.href = redirectTarget || "/";
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "登录失败，请重试");
      setBusyPreset(null);
    }
  }

  const oidcLoginUrl = buildApiUrl("/api/auth/oidc/login", { redirect: redirectTarget });

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6 px-4 py-12">
      <div className="text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-lg shadow-blue-600/30">
          <KeyRound className="h-7 w-7" />
        </div>
        <h1 className="text-2xl font-bold text-slate-900">登录云课堂</h1>
        <p className="mt-1.5 text-sm text-slate-500">使用 ITStudio 统一身份认证，无缝同步课程学习记录</p>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
          {error}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <a
          href={oidcLoginUrl}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 font-medium text-white transition hover:bg-blue-700"
        >
          <ShieldCheck className="h-5 w-5" />
          通过 ITStudio 统一身份认证登录
        </a>
        <p className="mt-3 text-center text-xs text-slate-400">
          跳转至 sso.itouc.cn 完成认证，支持本科生、研究生与教工账号
        </p>
      </div>

      {config?.authMode === "mock" && (
        <div className="rounded-2xl border border-dashed border-amber-300 bg-amber-50/60 p-5">
          <div className="mb-1 flex items-center gap-2 font-semibold text-amber-800">
            <Info className="h-4 w-4" />
            开发测试 Mock 登录面板
          </div>
          <p className="mb-4 text-xs text-amber-700/80">
            当前后端处于 AUTH_MODE=mock，仅限开发环境。可一键使用以下预设账号体验不同角色与字段缺失边界：
          </p>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {MOCK_LOGIN_PRESETS.map((preset) => (
              <button
                key={preset.key}
                disabled={busyPreset !== null}
                onClick={() => void mockLogin(preset.key)}
                className="group flex items-start gap-2.5 rounded-xl border border-amber-200 bg-white px-3.5 py-3 text-left transition hover:border-amber-400 hover:shadow-sm disabled:opacity-60"
              >
                {busyPreset === preset.key ? (
                  <Loader2 className="mt-0.5 h-4 w-4 animate-spin text-amber-600" />
                ) : (
                  <LogIn className="mt-0.5 h-4 w-4 text-amber-600" />
                )}
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-slate-800">
                    {preset.label}
                    <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                      {ROLE_LABELS[preset.role]}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-500">
                    {preset.description}
                    {preset.edgeCase && <span className="ml-1 text-amber-600">（{preset.edgeCase}）</span>}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <p className="text-center text-sm text-slate-500">
        暂无账号？ITStudio 账号首次登录后将自动创建。
        <br />
        <Link href="/" className="text-blue-600 hover:underline">
          返回课程广场
        </Link>
      </p>
    </div>
  );
}
