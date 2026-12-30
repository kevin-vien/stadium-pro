"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { MessageCircle, X, Send, Bot, ArrowUpRight, RotateCcw } from "lucide-react";
import { getApiUrl } from "@/lib/config";

interface ChatLink {
  label: string;
  href: string;
  meta?: string;
}

interface Msg {
  role: "user" | "bot";
  text: string;
  links?: ChatLink[];
  found?: boolean;
}

const INITIAL_MESSAGE: Msg = {
  role: "bot",
  text: "Xin chào! Mình là trợ lý **StadiumPro**. Bạn cần tìm sân bộ môn nào (**Bóng đá**, **Tennis**, **Golf**, **Cầu lông**, **Bóng bàn**, **Pickleball**), khu vực nào, hay kiểm tra **giá sân / mã giảm giá**?",
  links: [
    { label: "Xem tất cả cụm sân", href: "/#stadiums" },
    { label: "Tra cứu Vé của tôi", href: "/my-bookings" },
  ],
  found: true,
};

const QUICK_PROMPTS = [
  "Sân 7 ở Cầu Giấy",
  "Tìm sân Pickleball",
  "Sân dưới 200k",
  "Mã giảm giá",
  "Đặt sân định kỳ",
  "Xem vé của tôi",
];

function renderFormattedText(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={i} className="font-bold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

export default function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([INITIAL_MESSAGE]);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, loading, open]);

  const sendText = async (rawText: string) => {
    const userText = rawText.trim();
    if (!userText || loading) return;

    setMessages((prev) => [...prev, { role: "user", text: userText }]);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch(`${getApiUrl()}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: userText }),
      });
      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          role: "bot",
          text: data.reply || "Xin lỗi, mình chưa nhận được phản hồi.",
          links: Array.isArray(data.links) ? data.links : [],
          found: typeof data.found === "boolean" ? data.found : true,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          role: "bot",
          text: "Không thể kết nối máy chủ trợ lý. Bạn thử lại sau nhé!",
          found: false,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendText(input);
  };

  return (
    <div className="fixed bottom-5 right-5 z-50">
      {open ? (
        <div className="flex h-[510px] w-[340px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:w-[400px]">
          <div className="flex items-center justify-between bg-emerald-600 px-4 py-3 text-white">
            <div className="flex items-center gap-2 font-bold">
              <Bot className="h-5 w-5" /> Trợ lý đặt sân AI
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setMessages([INITIAL_MESSAGE])}
                className="rounded-lg p-1.5 hover:bg-emerald-700"
                title="Làm mới cuộc trò chuyện"
                aria-label="Làm mới cuộc trò chuyện"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1.5 hover:bg-emerald-700"
                aria-label="Đóng khung chat"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-4 text-sm">
            {messages.map((m, idx) => (
              <div key={idx} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 leading-relaxed ${
                    m.role === "user"
                      ? "bg-emerald-600 text-white"
                      : m.found === false
                      ? "border border-amber-200 bg-amber-50/70 text-slate-800"
                      : "border border-slate-200 bg-white text-slate-800"
                  }`}
                >
                  <div className="whitespace-pre-line">{renderFormattedText(m.text)}</div>

                  {m.role === "bot" && m.links && m.links.length > 0 && (
                    <div className="mt-2.5 space-y-1.5 border-t border-slate-200/70 pt-2.5">
                      {m.links.map((link, lIdx) => (
                        <Link
                          key={`${link.href}-${lIdx}`}
                          href={link.href}
                          onClick={() => setOpen(false)}
                          className="group flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-left transition hover:border-emerald-500 hover:bg-emerald-100"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-emerald-800 group-hover:text-emerald-900">
                              {link.label}
                            </p>
                            {link.meta && (
                              <p className="truncate text-[11px] text-slate-500">{link.meta}</p>
                            )}
                          </div>
                          <ArrowUpRight className="h-4 w-4 shrink-0 text-emerald-600 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {loading && <p className="text-xs text-slate-400">Trợ lý đang tra cứu dữ liệu sân...</p>}
            <div ref={endRef} />
          </div>

          {/* Gợi ý nhanh */}
          <div className="flex gap-1.5 overflow-x-auto border-t border-slate-100 bg-white px-3 py-2">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={loading}
                onClick={() => sendText(prompt)}
                className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="flex gap-2 border-t border-slate-200 bg-white p-3">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Hỏi sân, khu vực, giá, mã giảm giá..."
              className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="rounded-xl bg-emerald-600 px-3.5 text-white transition hover:bg-emerald-700 disabled:opacity-50"
              aria-label="Gửi tin nhắn"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex items-center gap-2 rounded-full bg-emerald-600 px-4 py-3.5 text-sm font-bold text-white shadow-xl transition hover:scale-105 hover:bg-emerald-700"
        >
          <MessageCircle className="h-5 w-5" /> Hỏi AI đặt sân
        </button>
      )}
    </div>
  );
}
