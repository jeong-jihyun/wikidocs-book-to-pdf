'use client';
// 화면 맨 위 로고 줄 (폰 앱과 같은 로고: W + PDF)
import React from 'react';

export function Logo({ size = 36 }: { size?: number }) {
  return (
    <span className="logo" style={{ width: size, height: size, borderRadius: size * 0.26, fontSize: size * 0.56 }}>
      W<span className="logo-pdf" style={{ fontSize: size * 0.24 }}>PDF</span>
    </span>
  );
}

export function AppHeader() {
  return (
    <header className="app-header">
      <Logo />
      <div style={{ marginLeft: 16 }}>
        <div style={{ fontWeight: 800, fontSize: 18 }}>위키독스 PDF</div>
        <div style={{ color: 'var(--sub)', fontSize: 12 }}>위키독스 책을 PDF 한 권으로</div>
      </div>
    </header>
  );
}
