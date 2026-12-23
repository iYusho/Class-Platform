import type { Metadata } from "next";
import "./globals.css";
import { SessionProvider } from "@/lib/session";
import Navbar from "@/components/Navbar";

export const metadata: Metadata = {
  title: {
    default: "云课堂 · Class Platform",
    template: "%s · 云课堂"
  },
  description: "ITStudio 在线课程学习平台：HLS 自适应播放、课堂笔记、课时问答与学习进度追踪。"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen flex flex-col antialiased">
        <SessionProvider>
          <Navbar />
          <main className="flex-1">{children}</main>
          <footer className="border-t bg-white/60 mt-10">
            <div className="mx-auto max-w-7xl px-4 py-6 text-sm text-slate-500">
              云课堂 · Class Platform — 基于 HLS 自适应码流与 ITStudio 统一身份认证
            </div>
          </footer>
        </SessionProvider>
      </body>
    </html>
  );
}
