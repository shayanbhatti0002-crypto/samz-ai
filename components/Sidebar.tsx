"use client";

import { useState, type RefObject } from "react";
import { IconChat, IconClose, IconEdit, IconPlus, IconSearch, IconSettings, IconSpark, IconTrash } from "./Icons";
import { groupChats, type Chat } from "@/lib/client/store";

export function Sidebar({
  chats,
  activeId,
  open,
  searchRef,
  onClose,
  onNew,
  onSelect,
  onRename,
  onDelete,
  onClear,
  onSettings,
  onStudio,
}: {
  chats: Chat[];
  activeId: string | null;
  open: boolean;
  searchRef: RefObject<HTMLInputElement | null>;
  onClose: () => void;
  onNew: () => void;
  onSelect: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onClear: () => void;
  onSettings?: () => void;
  onStudio: () => void;
}) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);

  const q = query.trim().toLowerCase();
  const filtered = q ? chats.filter((c) => c.title.toLowerCase().includes(q) || c.messages.some((m) => m.content.toLowerCase().includes(q))) : chats;
  const groups = groupChats(filtered);

  return (
    <>
      <div className={`scrim ${open ? "show" : ""}`} onClick={onClose} />
      <aside className={`sidebar glass ${open ? "open" : ""}`} aria-label="Conversations">
        <div className="sidebar-brand">
          <span className="mascot-badge" aria-hidden>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/samz-logo.png" alt="" draggable={false} />
          </span>
          <span className="brand-name">SAMZ <b>AI</b></span>
          <button className="icon-btn mobile-only" onClick={onClose} aria-label="Close sidebar">
            <IconClose />
          </button>
        </div>
        <button className="btn ghost wide st-open" onClick={onStudio}>
          <IconSpark size={16} /> 3D Studio
        </button>
        <div className="sidebar-top">
          <button className="btn new-chat" onClick={onNew}>
            <IconPlus size={18} /> New chat
          </button>
        </div>
        <div className="search">
          <IconSearch size={16} />
          <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search chats  (Ctrl K)" aria-label="Search chats" />
        </div>
        <nav className="chat-list">
          {groups.length === 0 && <div className="empty-list">{q ? "No matching chats" : "No conversations yet"}</div>}
          {groups.map((g) => (
            <div key={g.label}>
              <div className="group-label">{g.label}</div>
              {g.items.map((c) => (
                <div key={c.id} className={`chat-item ${c.id === activeId ? "active" : ""}`}>
                  {editing === c.id ? (
                    <input
                      className="rename"
                      autoFocus
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onBlur={() => {
                        if (draft.trim()) onRename(c.id, draft.trim());
                        setEditing(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                        if (e.key === "Escape") setEditing(null);
                      }}
                    />
                  ) : (
                    <>
                      <button className="chat-title" onClick={() => onSelect(c.id)} title={c.title}>
                        <IconChat size={15} className="chat-ico" />
                        <span>{c.title}</span>
                      </button>
                      <span className="chat-actions">
                        <button aria-label="Rename" title="Rename" onClick={() => { setDraft(c.title); setEditing(c.id); }}>
                          <IconEdit size={15} />
                        </button>
                        <button aria-label="Delete" title="Delete" onClick={() => onDelete(c.id)}>
                          <IconTrash size={15} />
                        </button>
                      </span>
                    </>
                  )}
                </div>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          {chats.length > 0 &&
            (confirmClear ? (
              <div className="confirm">
                <span>Delete all chats?</span>
                <button className="btn danger" onClick={() => { onClear(); setConfirmClear(false); }}>
                  Yes, clear
                </button>
                <button className="btn ghost" onClick={() => setConfirmClear(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <button className="btn ghost wide" onClick={() => setConfirmClear(true)}>
                <IconTrash size={15} /> Clear history
              </button>
            ))}
          {onSettings && (
            <button className="btn ghost wide" onClick={onSettings}>
              <IconSettings size={15} /> Settings
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
