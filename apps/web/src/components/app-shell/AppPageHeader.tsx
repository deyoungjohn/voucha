import React from "react";

export function AppPageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <header className="shell-page-header">
      <div className="shell-page-header-inner">
        <div style={{ minWidth: 0 }}>
          <h1 className="shell-page-title">{title}</h1>
          {description ? <div className="shell-page-desc">{description}</div> : null}
        </div>
        {action ? <div className="shell-page-actions">{action}</div> : null}
      </div>
    </header>
  );
}
