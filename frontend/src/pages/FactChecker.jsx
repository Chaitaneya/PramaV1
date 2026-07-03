import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import apiClient from '../api';
import Shell from '../components/Shell';

export default function FactChecker() {
  const { id } = useParams();
  const navigate = useNavigate();
  const messagesEndRef = useRef(null);

  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [caseName, setCaseName] = useState('');
  const [messages, setMessages] = useState([
    {
      sender: 'bot',
      text: "Hello! I am your Prama Fact-Checking Assistant. I can verify historical events, weather reports, flight schedules, and news using Google Search Grounding. How can I assist you with your case facts today?",
      sources: [],
      queries: [],
      provider: 'System'
    }
  ]);

  // Quick prompt suggestions
  const suggestions = [
    { label: "Verify weather in Kochi on July 19th, 2025", text: "Did it rain in Kochi on July 19th, 2025? Tell me about the weather and precipitation levels." },
    { label: "Check sunset time in Paris on May 2nd, 2025", text: "What was the exact sunset time and daylight duration in Paris on May 2nd, 2025?" },
    { label: "Flight delays on March 15th, 2026", text: "Were there any major flight disruptions or delays at Kochi airport on March 15th, 2026?" },
    { label: "Historical events in New Delhi on Jan 26, 2026", text: "What historical events or official celebrations took place in New Delhi on January 26, 2026?" }
  ];

  // Fetch case client details
  useEffect(() => {
    apiClient.get(`/api/cases/${encodeURIComponent(id)}`)
      .then(res => {
        if (res.data && res.data.clientName) {
          setCaseName(res.data.clientName);
        }
      })
      .catch(err => {
        console.error("Failed to fetch case info:", err);
      });
  }, [id]);

  // Scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const handleSend = async (textToSend) => {
    const activeText = textToSend || query;
    if (!activeText.trim() || loading) return;

    // Add user message
    const userMsg = { sender: 'user', text: activeText };
    setMessages(prev => [...prev, userMsg]);
    setQuery('');
    setLoading(true);

    try {
      const res = await apiClient.post(`/api/cases/${encodeURIComponent(id)}/stitch/fact-check`, {
        query: activeText
      });

      const botMsg = {
        sender: 'bot',
        text: res.data.answer,
        sources: res.data.sources || [],
        queries: res.data.queries || [],
        provider: res.data.provider || 'AI Fact Checker',
        warning: res.data.warning || null
      };

      setMessages(prev => [...prev, botMsg]);
    } catch (err) {
      console.error("Fact-check error:", err);
      const errMsg = {
        sender: 'bot',
        text: `Error checking fact: ${err.response?.data?.error || err.message}. Please verify your connection and API key configurations.`,
        sources: [],
        queries: [],
        provider: 'System Error'
      };
      setMessages(prev => [...prev, errMsg]);
    } finally {
      setLoading(false);
    }
  };

  const handleKeyPress = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <Shell>
      <div className="flex flex-col flex-1 w-full bg-[#FAF9F5] overflow-hidden" style={{ fontFamily: "'Inter', sans-serif" }}>
        
        {/* Style tweaks */}
        <style>{`
          .custom-scrollbar::-webkit-scrollbar {
            width: 6px;
            height: 6px;
          }
          .custom-scrollbar::-webkit-scrollbar-track {
            background: transparent;
          }
          .custom-scrollbar::-webkit-scrollbar-thumb {
            background: #cbd5e1;
            border-radius: 999px;
          }
          .custom-scrollbar::-webkit-scrollbar-thumb:hover {
            background: #94a3b8;
          }
        `}</style>

        {/* ── Sub-navigation Header ── */}
        <div className="px-5 py-2.5 border-b border-[#E2E8F0] bg-white flex items-center justify-between shrink-0 z-10">
          <div className="flex items-center gap-3">
            <span className="text-[11px] text-[#64748B] font-mono hidden sm:inline truncate max-w-[180px]">{id}</span>
            <span className="text-[#E2E8F0] hidden sm:inline">·</span>
            <div className="bg-[#F0F0EC] p-0.5 rounded-md flex">
              <button
                onClick={() => navigate(`/case/${encodeURIComponent(id)}/chronology`)}
                className="text-[11px] px-3 py-1 rounded text-[#64748B] hover:text-[#1E293B] font-medium transition-colors">
                Chronology
              </button>
              <button
                onClick={() => navigate(`/case/${encodeURIComponent(id)}/narrative`)}
                className="text-[11px] px-3 py-1 rounded text-[#64748B] hover:text-[#1E293B] font-medium transition-colors">
                Narrative
              </button>
              <button
                onClick={() => navigate(`/case/${encodeURIComponent(id)}/entities`)}
                className="text-[11px] px-3 py-1 rounded text-[#64748B] hover:text-[#1E293B] font-medium transition-colors">
                Entities & Mindmap
              </button>
              <button className="text-[11px] px-3 py-1 rounded bg-white text-[#1E293B] font-semibold shadow-sm">
                Fact Checker
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-[#64748B] font-semibold bg-[#F1F5F9] px-2.5 py-1 rounded-md border border-[#E2E8F0] max-w-[200px] truncate">
              Case: {caseName || id}
            </span>
          </div>
        </div>

        {/* ── Workspace Area ── */}
        <div className="flex flex-1 overflow-hidden">
          
          {/* ── Sidebar (Instructions & Suggestions) ── */}
          <div className="w-80 border-r border-[#E2E8F0] bg-white hidden lg:flex flex-col p-5 overflow-y-auto custom-scrollbar shrink-0">
            <div className="mb-6">
              <h3 className="text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-2">Google Grounded AI</h3>
              <p className="text-xs text-[#64748B] leading-relaxed">
                Use the fact checker to verify weather conditions, news updates, public event times, or flight histories. Answers are grounded with real-time Google search indices.
              </p>
            </div>

            <div className="mb-6">
              <h3 className="text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-3">Quick Suggestions</h3>
              <div className="flex flex-col gap-2.5">
                {suggestions.map((s, idx) => (
                  <button
                    key={idx}
                    disabled={loading}
                    onClick={() => handleSend(s.text)}
                    className="text-left text-xs bg-[#FAF9F5] hover:bg-[#F0EFEB] text-[#475569] p-3 rounded-lg border border-[#E2E8F0] transition-all hover:translate-y-[-1px] active:translate-y-0 disabled:opacity-50">
                    <div className="font-semibold text-[#1E293B] mb-1">{s.label}</div>
                    <div className="text-[11px] italic opacity-85 truncate">"{s.text}"</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-auto bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0]">
              <div className="flex gap-2 items-start">
                <svg className="w-4 h-4 text-[#0EA5E9] shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <div className="text-[11px] text-[#475569] leading-relaxed">
                  <strong className="text-[#1E293B]">Why Grounding matters:</strong> Traditional LLMs hallucinate specific details or are unaware of real-time weather/events. Fact checker bridges this gap instantly.
                </div>
              </div>
            </div>
          </div>

          {/* ── Main Chat Area ── */}
          <div className="flex-1 flex flex-col overflow-hidden bg-[#FAF9F6]">
            
            {/* Chat Messages */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4 custom-scrollbar">
              {messages.map((m, idx) => {
                const isUser = m.sender === 'user';
                return (
                  <div key={idx} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[85%] sm:max-w-2xl rounded-2xl p-4 shadow-sm border transition-all ${
                      isUser
                        ? 'bg-[#5F9EA0] text-white border-[#528d8f]'
                        : 'bg-white text-[#1E293B] border-[#E2E8F0]'
                    }`}>
                      
                      {/* Sender / Provider header */}
                      <div className="flex items-center justify-between gap-4 mb-2 text-[10px] opacity-80 font-mono">
                        <span>{isUser ? 'YOU' : 'PRAMA FORENSIC AI'}</span>
                        {!isUser && m.provider && (
                          <span className="bg-[#E2E8F0] text-[#475569] px-1.5 py-0.5 rounded text-[9px] uppercase font-bold">
                            {m.provider}
                          </span>
                        )}
                      </div>

                      {/* Message Content */}
                      <div className="text-sm leading-relaxed whitespace-pre-wrap">
                        {m.text}
                      </div>

                      {/* Offline Warning banner */}
                      {!isUser && m.warning && (
                        <div className="mt-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg p-2.5 flex items-start gap-2 text-xs text-[#B45309]">
                          <svg className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                          </svg>
                          <div>
                            {m.warning}
                          </div>
                        </div>
                      )}

                      {/* Google Search Queries */}
                      {!isUser && m.queries && m.queries.length > 0 && (
                        <div className="mt-3 pt-3 border-t border-[#F1F5F9]">
                          <div className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider mb-1.5 flex items-center gap-1">
                            <svg className="w-3.5 h-3.5 text-[#3B82F6]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                            </svg>
                            Search Queries
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {m.queries.map((q, qIdx) => (
                              <span key={qIdx} className="bg-[#EFF6FF] text-[#1D4ED8] px-2 py-0.5 rounded text-[10px] border border-[#BFDBFE] font-medium">
                                "{q}"
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Citations & Sources */}
                      {!isUser && m.sources && m.sources.length > 0 && (
                        <div className="mt-3 pt-3 border-t border-[#F1F5F9]">
                          <div className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider mb-1.5">
                            Sources & Citations
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {m.sources.map((src, sIdx) => (
                              <a
                                key={sIdx}
                                href={src.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-2 p-1.5 bg-[#F8FAFC] hover:bg-[#F1F5F9] rounded-lg border border-[#E2E8F0] text-xs text-[#3B82F6] hover:underline truncate transition-colors">
                                <svg className="w-3.5 h-3.5 text-[#64748B] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                                </svg>
                                <span className="truncate text-[#475569] font-medium">{src.title}</span>
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                    </div>
                  </div>
                );
              })}

              {/* Typing Indicator */}
              {loading && (
                <div className="flex justify-start">
                  <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 shadow-sm flex items-center space-x-2">
                    <span className="text-xs text-[#64748B] font-medium">Fact-checking in progress</span>
                    <div className="flex space-x-1">
                      <div className="w-1.5 h-1.5 bg-[#64748B] rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></div>
                      <div className="w-1.5 h-1.5 bg-[#64748B] rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></div>
                      <div className="w-1.5 h-1.5 bg-[#64748B] rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></div>
                    </div>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Input Bar */}
            <div className="p-4 bg-white border-t border-[#E2E8F0] shrink-0">
              <div className="max-w-4xl mx-auto flex gap-3 items-end">
                <div className="flex-1 relative bg-[#FAF9F5] rounded-xl border border-[#E2E8F0] focus-within:border-[#5F9EA0] focus-within:ring-1 focus-within:ring-[#5F9EA0] transition-all">
                  <textarea
                    rows={2}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={handleKeyPress}
                    placeholder="Ask anything (e.g. Did it rain in Kochi on July 19, 2025?)..."
                    className="w-full bg-transparent resize-none border-none outline-none focus:ring-0 p-3 pr-10 text-sm text-[#1E293B] placeholder-[#94A3B8]"
                  />
                  <div className="absolute right-3 bottom-3 text-[10px] text-[#94A3B8] font-mono select-none hidden sm:block">
                    Enter to send
                  </div>
                </div>
                <button
                  disabled={loading || !query.trim()}
                  onClick={() => handleSend()}
                  className="bg-[#5F9EA0] hover:bg-[#4f8e90] text-white p-3 rounded-xl shadow-sm hover:shadow-md transition-all active:scale-95 disabled:opacity-50 disabled:pointer-events-none h-11 w-11 flex items-center justify-center shrink-0">
                  <svg className="w-5 h-5 transform rotate-90 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                  </svg>
                </button>
              </div>
              <div className="text-center text-[10px] text-[#64748B] mt-2">
                Prama connects directly to Google search indexing. Remember to cross-reference critical claims.
              </div>
            </div>

          </div>

        </div>

      </div>
    </Shell>
  );
}
