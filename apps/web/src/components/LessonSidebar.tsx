"use client";

import Link from "next/link";
import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, CirclePlay, Lock, PanelRightClose, PanelRightOpen } from "lucide-react";
import { formatDuration } from "@/lib/format";
import type { ChapterBrief } from "@/lib/types";

interface LessonSidebarProps {
  chapters: ChapterBrief[];
  currentLessonId: string;
  /** 是否已选课（未选课仅试看课时可点击） */
  enrolled: boolean;
  /** 是否为免费试看模式 */
  isPreview?: boolean;
}

/**
 * 选集连播侧边栏：两级章节目录，展示每节完成状态与试看标签，可折叠。
 */
export default function LessonSidebar({ chapters, currentLessonId, enrolled, isPreview = false }: LessonSidebarProps) {
  const [open, setOpen] = useState(true);

  return (
    <aside className="rounded-2xl border border-slate-200 bg-white">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-800"
      >
        {open ? <PanelRightClose className="h-4 w-4 text-slate-400" /> : <PanelRightOpen className="h-4 w-4 text-slate-400" />}
        课程目录
        <span className="ml-auto text-xs font-normal text-slate-400">
          {chapters.length} 章 · {chapters.reduce((n, c) => n + c.lessons.length, 0)} 课时
        </span>
      </button>

      {open && (
        <div className="max-h-[calc(100vh-13rem)] overflow-y-auto p-3">
          {chapters.map((chapter, ci) => (
            <div key={chapter.id} className="mb-3 last:mb-0">
              <div className="mb-1 flex items-center gap-2 px-1.5 text-sm font-medium text-slate-700">
                <span className="flex h-5 w-5 items-center justify-center rounded bg-blue-50 text-xs font-semibold text-blue-700">
                  {ci + 1}
                </span>
                <span className="min-w-0 flex-1 truncate">{chapter.title}</span>
              </div>
              <ul>
                {chapter.lessons.map((lesson) => {
                  const isCurrent = lesson.id === currentLessonId;
                  const canWatch = isCurrent || enrolled || lesson.isFreePreview || isPreview;
                  const item = (
                    <>
                      {lesson.isCompleted ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                      ) : canWatch ? (
                        <CirclePlay className={`h-4 w-4 shrink-0 ${isCurrent ? "text-blue-600" : "text-slate-400"}`} />
                      ) : (
                        <Lock className="h-4 w-4 shrink-0 text-slate-300" />
                      )}
                      <span className={`min-w-0 flex-1 truncate text-xs ${isCurrent ? "font-medium text-blue-700" : "text-slate-600"}`}>
                        {lesson.title}
                      </span>
                      {lesson.isFreePreview && !isCurrent && (
                        <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-700">试看</span>
                      )}
                      <span className="text-[10px] text-slate-400">{formatDuration(lesson.durationSec)}</span>
                    </>
                  );
                  return (
                    <li key={lesson.id}>
                      {canWatch ? (
                        <Link
                          href={`?lesson=${lesson.id}`}
                          onClick={(e) => {
                            // 通过全路径跳转让服务端重新拉取 play-info
                            e.preventDefault();
                            window.location.assign(
                              window.location.pathname.replace(/\/learn\/[^/]+$/, `/learn/${lesson.id}`)
                            );
                          }}
                          className={`flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50 ${isCurrent ? "bg-blue-50" : ""}`}
                        >
                          {item}
                        </Link>
                      ) : (
                        <div className="flex cursor-not-allowed items-center gap-2 rounded-lg px-2 py-1.5 opacity-60">{item}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}

export function SidebarToggleHint() {
  return (
    <span className="flex items-center gap-1 text-xs text-slate-400">
      <ChevronRight className="h-3 w-3" />
      <ChevronDown className="h-3 w-3" />
    </span>
  );
}
