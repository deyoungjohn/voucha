"use client";

import React from "react";

export type MessageAuthor = "user" | "assistant";

export interface MessageGroupProps {
  spacing?: "compact" | "default";
  className?: string;
  children: React.ReactNode;
}

/**
 * BeUI-inspired Message primitives
 * (modeled after beui.dev/components/agents/message).
 */
export function MessageGroup({
  spacing = "default",
  className = "",
  children,
}: MessageGroupProps) {
  return (
    <div
      className={`beui-msg-group beui-msg-group-${spacing} ${className}`.trim()}
      role="log"
      aria-live="polite"
    >
      {children}
    </div>
  );
}

export interface MessageProps {
  from: MessageAuthor;
  animateIn?: boolean;
  className?: string;
  children: React.ReactNode;
}

export function Message({
  from,
  animateIn = true,
  className = "",
  children,
}: MessageProps) {
  return (
    <div
      className={`beui-msg beui-msg-${from} ${animateIn ? "beui-msg-animate" : ""} ${className}`.trim()}
      data-from={from}
    >
      {children}
    </div>
  );
}

export interface MessageAvatarProps {
  from: MessageAuthor;
  label?: string;
}

export function MessageAvatar({ from, label }: MessageAvatarProps) {
  const text = label ?? (from === "assistant" ? "V" : "You");
  return (
    <div
      className={`beui-msg-avatar beui-msg-avatar-${from}`}
      aria-hidden="true"
      title={from === "assistant" ? "Voucha Agent" : "You"}
    >
      {text}
    </div>
  );
}

export interface MessageContentProps {
  className?: string;
  children: React.ReactNode;
}

export function MessageContent({ className = "", children }: MessageContentProps) {
  return <div className={`beui-msg-content ${className}`.trim()}>{children}</div>;
}

export interface MessageHeaderProps {
  author: string;
  timestamp?: string;
  meta?: React.ReactNode;
}

export function MessageHeader({ author, timestamp, meta }: MessageHeaderProps) {
  return (
    <div className="beui-msg-header">
      <div className="beui-msg-header-left">
        <span className="beui-msg-author">{author}</span>
        {timestamp && <span className="beui-msg-time">{timestamp}</span>}
      </div>
      {meta && <div className="beui-msg-header-meta">{meta}</div>}
    </div>
  );
}

export interface MessageBubbleProps {
  from: MessageAuthor;
  variant?: "solid" | "soft";
  className?: string;
  children: React.ReactNode;
}

export function MessageBubble({
  from,
  variant = from === "user" ? "solid" : "soft",
  className = "",
  children,
}: MessageBubbleProps) {
  return (
    <div
      className={`beui-msg-bubble beui-msg-bubble-${from} beui-msg-bubble-${variant} ${className}`.trim()}
    >
      {children}
    </div>
  );
}

export interface MessageFooterProps {
  className?: string;
  children: React.ReactNode;
}

export function MessageFooter({ className = "", children }: MessageFooterProps) {
  return <div className={`beui-msg-footer ${className}`.trim()}>{children}</div>;
}
